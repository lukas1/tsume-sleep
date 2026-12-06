#!/usr/bin/env node
// tools/validate_plugin.mjs — author-side Plugin Hub contract validator.
//
// Implements the plugin publishing checks from
// https://github.com/crosspoint-reader/crosspoint-plugin-hub/blob/main/PLUGIN_HUB_CONTRACT.md
// (and the agent guide checklist) for this repository, with zero dependencies.
//
// Checks:
//   - exactly one direct-child *.crosspoint-plugin/ payload directory
//   - payload stem === manifest.json -> name
//   - name: safe lowercase id (letters, digits, hyphens)
//   - version: MAJOR.MINOR.PATCH
//   - at least one of device.json / plugin.js in the payload
//   - manifest.json -> files: safe relative paths, every entry exists
//   - install set contains manifest.json + at least one of device/plugin.js
//   - catalog metadata: title, description, author present and non-empty
//   - text payload files are valid UTF-8
//   - declared DETAILS.md: upstream size limits from the Plugin Hub catalog
//     builder — <= 16,384 source bytes, <= 24,576 rendered HTML bytes (a port
//     of the upstream renderer lives in tools/plugin_details.mjs); above the
//     repo's 2,048-byte editorial target is a warning. DETAILS.md itself is
//     optional for Hub compliance; this repo declares it on purpose.
//   - compatibility block structure (if present)
//   - undeclared payload files (warn: they would not be installed)
//
// Optional:
//   --zip [OUT]        build a verification ZIP (exactly the declared install
//                      set, root <name>.crosspoint-plugin/), re-open it and
//                      byte-verify every member against the payload
//   --list-zip ZIP     inspect members of an existing ZIP (release asset audit)
//   --expect-tag TAG   assert a release tag matches the manifest version
//                      (optional leading 'v')
//
// Usage:
//   node tools/validate_plugin.mjs [--zip [OUT]] [--list-zip ZIP] [--expect-tag TAG]
//
// Exit code 0 = pass, 1 = failure.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  checkDetailsBuffer,
  MAX_DETAILS_SOURCE_BYTES,
  MAX_DETAILS_HTML_BYTES,
  DETAILS_TARGET_BYTES
} from './plugin_details.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SUFFIX = '.crosspoint-plugin';
const UTF8 = new TextDecoder('utf-8', { fatal: true });

const errors = [];
const warnings = [];
const ok = (msg) => console.log('  [ok]   ' + msg);
const fail = (msg) => { errors.push(msg); console.log('  [FAIL] ' + msg); };
const warn = (msg) => { warnings.push(msg); console.log('  [warn] ' + msg); };

function isSafeRelPath(p) {
  if (typeof p !== 'string' || p.length === 0) return 'empty path';
  if (p.startsWith('/') || /^[A-Za-z]:[\\/]/.test(p)) return 'absolute path: ' + p;
  if (p.includes('\\')) return 'backslash in path: ' + p;
  const parts = p.split('/');
  for (const c of parts) {
    if (c === '' || c === '.' || c === '..') return 'bad component in path: ' + p;
  }
  return null;
}

function utf8Text(file) {
  const buf = fs.readFileSync(file);
  try {
    return UTF8.decode(buf);
  } catch (e) {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Minimal store-method ZIP writer/reader (no dependencies, deterministic).
// ---------------------------------------------------------------------------

let crcTable = null;
function crc32(buf) {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let c = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

function buildZip(entries) {
  // entries: [{ name: string, data: Buffer }]
  const chunks = [];
  const central = [];
  let offset = 0;
  // Fixed timestamp so rebuilds of the same content are byte-identical.
  const time = 0;                          // 00:00:00
  const date = ((1980 - 1980) << 9) | (1 << 5) | 1; // 1980-01-01
  for (const e of entries) {
    const name = Buffer.from(e.name, 'ascii');
    const data = Buffer.from(e.data);
    const crc = crc32(data);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);               // version needed
    lh.writeUInt16LE(0, 6);                // flags
    lh.writeUInt16LE(0, 8);                // method: store
    lh.writeUInt16LE(time, 10);
    lh.writeUInt16LE(date, 12);
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(data.length, 18);
    lh.writeUInt32LE(data.length, 22);
    lh.writeUInt16LE(name.length, 26);
    lh.writeUInt16LE(0, 28);
    chunks.push(lh, name, data);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(20, 4);               // version made by
    ch.writeUInt16LE(20, 6);               // version needed
    ch.writeUInt16LE(0, 8);                // flags
    ch.writeUInt16LE(0, 10);               // method
    ch.writeUInt16LE(time, 12);
    ch.writeUInt16LE(date, 14);
    ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(data.length, 20);
    ch.writeUInt32LE(data.length, 24);
    ch.writeUInt16LE(name.length, 28);
    ch.writeUInt32LE(offset, 42);
    central.push(Buffer.concat([ch, name]));
    offset += 30 + name.length + data.length;
  }
  const centralBuf = Buffer.concat(central);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...chunks, centralBuf, eocd]);
}

function readZip(buf) {
  // Returns [{ name, method, bytes, data }] (data = raw stored bytes).
  let eocd = -1;
  for (let i = buf.length - 22; i >= 0; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('not a ZIP: no EOCD record');
  const count = buf.readUInt16LE(eocd + 10);
  let off = buf.readUInt32LE(eocd + 16);
  const members = [];
  for (let i = 0; i < count; i++) {
    if (buf.readUInt32LE(off) !== 0x02014b50) throw new Error('corrupt central directory');
    const method = buf.readUInt16LE(off + 10);
    const compSize = buf.readUInt32LE(off + 20);
    const nameLen = buf.readUInt16LE(off + 28);
    const extraLen = buf.readUInt16LE(off + 30);
    const commentLen = buf.readUInt16LE(off + 32);
    const localOffset = buf.readUInt32LE(off + 42);
    const name = buf.toString('utf8', off + 46, off + 46 + nameLen);
    if (buf.readUInt32LE(localOffset) !== 0x04034b50) throw new Error('corrupt local header for ' + name);
    const ln = buf.readUInt16LE(localOffset + 26);
    const le = buf.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + ln + le;
    members.push({ name, method, bytes: compSize, data: buf.subarray(dataStart, dataStart + compSize) });
    off += 46 + nameLen + extraLen + commentLen;
  }
  return members;
}

function printZip(members, label) {
  console.log('\n  ' + label);
  let total = 0;
  for (const m of members.sort((a, b) => a.name.localeCompare(b.name))) {
    total += m.bytes;
    const mnote = m.method === 0 ? 'store' : 'method ' + m.method;
    console.log('    ' + String(m.bytes).padStart(10) + ' B  [' + mnote + ']  ' + m.name);
  }
  console.log('    ' + String(total).padStart(10) + ' B  total, ' + members.length + ' members');
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

const argv = process.argv.slice(2);
function takeArg(flag) {
  const i = argv.indexOf(flag);
  if (i === -1) return null;
  return argv[i + 1] || null;
}

const listZipPath = takeArg('--list-zip');
const expectTag = takeArg('--expect-tag');
let zipOut = null;
{
  const i = argv.indexOf('--zip');
  if (i !== -1) {
    const next = argv[i + 1];
    zipOut = next && !next.startsWith('--') ? next : null;
  }
}

// Inspect an existing ZIP without validating the repo.
if (listZipPath) {
  const p = path.resolve(ROOT, listZipPath);
  try {
    const members = readZip(fs.readFileSync(p));
    printZip(members, 'ZIP members of ' + listZipPath + ':');
    const fileNames = members.filter((m) => !m.name.endsWith('/')).map((m) => m.name);
    const dirEntries = members.length - fileNames.length;
    if (dirEntries) console.log('    (plus ' + dirEntries + ' directory ent' + (dirEntries === 1 ? 'ry' : 'ries') + ')');
    const rootDirs = new Set(fileNames.map((n) => n.split('/')[0]));
    if (rootDirs.size !== 1) {
      fail('ZIP has more than one root directory: ' + [...rootDirs].join(', '));
    } else {
      const root = [...rootDirs][0];
      if (!root.endsWith(SUFFIX)) fail('ZIP root is not a *.crosspoint-plugin/ directory: ' + root);
      for (const n of fileNames) {
        if (isSafeRelPath(n.slice(root.length + 1))) fail('unsafe ZIP member path: ' + n);
      }
    }
  } catch (e) {
    fail('cannot read ' + listZipPath + ': ' + e.message);
  }
  console.log('\n' + (errors.length ? 'FAIL (' + errors.length + ' error(s))' : 'PASS'));
  process.exit(errors.length ? 1 : 0);
}

// ---------------------------------------------------------------------------
// Repository validation
// ---------------------------------------------------------------------------

console.log('Validating repo: ' + ROOT);

const payloadDirs = fs.readdirSync(ROOT, { withFileTypes: true })
  .filter((d) => d.isDirectory() && d.name.endsWith(SUFFIX))
  .map((d) => d.name);

if (payloadDirs.length !== 1) {
  fail('expected exactly one direct-child *.crosspoint-plugin/ directory, found: ' +
    (payloadDirs.length ? payloadDirs.join(', ') : '(none)'));
} else {
  const payloadName = payloadDirs[0];
  const payloadDir = path.join(ROOT, payloadName);
  console.log('\nPayload: ' + payloadName + '/');

  const manifestPath = path.join(payloadDir, 'manifest.json');
  if (!fs.existsSync(manifestPath)) {
    fail('manifest.json missing from payload');
  } else {
    let manifest;
    const raw = fs.readFileSync(manifestPath);
    try {
      manifest = JSON.parse(UTF8.decode(raw));
      ok('manifest.json is valid UTF-8 JSON');
    } catch (e) {
      manifest = null;
      fail('manifest.json does not parse: ' + e.message);
    }

    if (manifest) {
      // -- identity ----------------------------------------------------------
      const name = manifest.name;
      const stem = payloadName.slice(0, -SUFFIX.length);
      if (typeof name !== 'string' || !/^[a-z0-9][a-z0-9-]*$/.test(name)) {
        fail('manifest.name is not a safe lowercase id (letters, digits, hyphens): ' + JSON.stringify(name));
      } else if (name !== stem) {
        fail('payload directory stem "' + stem + '" !== manifest.name "' + name + '"');
      } else {
        ok('stable id: ' + name + ' (payload stem matches)');
      }

      const version = manifest.version;
      if (typeof version !== 'string' || !/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version)) {
        fail('manifest.version is not MAJOR.MINOR.PATCH: ' + JSON.stringify(version));
      } else {
        ok('version: ' + version);
        if (expectTag) {
          const tag = String(expectTag).replace(/^v/, '');
          if (tag !== version) fail('release tag "' + expectTag + '" does not match manifest version ' + version);
          else ok('release tag "' + expectTag + '" matches manifest version');
        }
      }

      // -- required metadata -------------------------------------------------
      for (const key of ['title', 'description', 'author']) {
        if (typeof manifest[key] !== 'string' || manifest[key].trim() === '') {
          fail('manifest.' + key + ' missing or empty (required for the catalog listing)');
        } else {
          ok(key + ': ' + manifest[key]);
        }
      }

      // -- entry points --------------------------------------------------------
      const hasPluginJs = fs.existsSync(path.join(payloadDir, 'plugin.js'));
      const hasDevice = fs.existsSync(path.join(payloadDir, 'device.json'));
      if (!hasPluginJs && !hasDevice) {
        fail('payload has neither plugin.js nor device.json');
      } else {
        ok('entry points: ' + [hasPluginJs && 'plugin.js', hasDevice && 'device.json'].filter(Boolean).join(', '));
      }

      // -- install set ---------------------------------------------------------
      let installSet;
      if (manifest.files === undefined) {
        installSet = ['manifest.json', 'device.json', 'plugin.js', 'README.md']
          .filter((f) => fs.existsSync(path.join(payloadDir, f)));
        warn('manifest.files omitted; using conventional install set: ' + installSet.join(', '));
      } else if (!Array.isArray(manifest.files)) {
        installSet = null;
        fail('manifest.files is present but not an array');
      } else {
        installSet = [];
        for (const f of manifest.files) {
          const bad = isSafeRelPath(f);
          if (bad) {
            fail('manifest.files entry unsafe: ' + bad);
            continue;
          }
          const p = path.join(payloadDir, f);
          if (!fs.existsSync(p)) {
            fail('manifest.files entry does not exist: ' + f);
            continue;
          }
          if (!fs.statSync(p).isFile()) {
            fail('manifest.files entry is not a regular file: ' + f);
            continue;
          }
          installSet.push(f);
        }
        const dupes = installSet.filter((f, i) => installSet.indexOf(f) !== i);
        if (dupes.length) fail('duplicate manifest.files entries: ' + dupes.join(', '));
        else ok('manifest.files: ' + installSet.length + ' declared runtime files, all present and safe');
      }

      if (installSet) {
        if (!installSet.includes('manifest.json')) fail('install set missing manifest.json');
        if (!installSet.includes('device.json') && !installSet.includes('plugin.js')) {
          fail('install set has neither device.json nor plugin.js');
        }
        if (!installSet.includes('README.md')) warn('no installable README.md declared (recommended)');
        if (!installSet.includes('DETAILS.md')) warn('no DETAILS.md declared (optional rich details)');

        // Undeclared files inside the payload would not be installed.
        const walk = (dir) => {
          const out = [];
          for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
            const p = path.join(dir, e.name);
            if (e.isDirectory()) out.push(...walk(p));
            else out.push(path.relative(payloadDir, p));
          }
          return out;
        };
        const present = walk(payloadDir);
        const undeclared = present.filter((f) => !installSet.includes(f));
        if (undeclared.length) {
          warn('files present in the payload but not declared in manifest.files (not installed): ' +
            undeclared.join(', '));
        } else {
          ok('no undeclared files in the payload');
        }
      }

      // -- text payload files: valid UTF-8 --------------------------------------
      if (installSet) {
        for (const f of installSet) {
          if (!/\.(json|md|txt|js)$/i.test(f)) continue;
          if (utf8Text(path.join(payloadDir, f)) === null) fail('not valid UTF-8: ' + f);
        }
        ok('declared text files are valid UTF-8');
      }

      // -- DETAILS.md size limits (Plugin Hub catalog builder) --------------------
      // The Hub fetches the declared DETAILS.md with a 16 KiB source cap and
      // renders it to HTML with a 24 KiB cap; exceeding either drops the
      // plugin from the catalog (an oversized source is silently skipped).
      // DETAILS.md is optional in general, but this repo declares it.
      if (installSet && installSet.includes('DETAILS.md')) {
        const detailsPath = path.join(payloadDir, 'DETAILS.md');
        const detailsBuf = fs.readFileSync(detailsPath);
        const res = checkDetailsBuffer(detailsBuf);
        for (const e of res.errors) fail('PLUGIN_HUB details: ' + e + ' (' + detailsPath + ')');
        for (const w of res.warnings) warn('PLUGIN_HUB details: ' + w + ' (' + detailsPath + ')');
        if (!res.errors.length) {
          ok('DETAILS.md within Plugin Hub limits: ' + res.sourceBytes + ' source bytes '
            + '(max ' + MAX_DETAILS_SOURCE_BYTES + '), '
            + res.htmlBytes + ' rendered HTML bytes (max ' + MAX_DETAILS_HTML_BYTES + ')'
            + (res.sourceBytes > DETAILS_TARGET_BYTES
              ? ' — above the ' + DETAILS_TARGET_BYTES + '-byte editorial target'
              : ''));
        }
      }

      // -- compatibility block ---------------------------------------------------
      if (manifest.compatibility !== undefined) {
        const c = manifest.compatibility;
        if (typeof c !== 'object' || c === null || Array.isArray(c)) {
          fail('compatibility must be an object');
        } else {
          const known = new Set(['firmware_family', 'plugin_api_min', 'requires',
            'devices', 'exclude_devices', 'recommended']);
          for (const k of Object.keys(c)) {
            if (!known.has(k)) warn('unknown compatibility field: ' + k);
          }
          if (c.firmware_family !== undefined &&
              (!Array.isArray(c.firmware_family) || c.firmware_family.some((x) => typeof x !== 'string' || !x))) {
            fail('compatibility.firmware_family must be an array of non-empty strings');
          }
          if (c.plugin_api_min !== undefined && (!Number.isInteger(c.plugin_api_min) || c.plugin_api_min < 1)) {
            fail('compatibility.plugin_api_min must be an integer >= 1');
          }
          if (c.requires !== undefined &&
              (!Array.isArray(c.requires) || c.requires.some((x) => typeof x !== 'string' || !x))) {
            fail('compatibility.requires must be an array of non-empty capability names');
          }
          const declared = Object.keys(c).map((k) => k + '=' + JSON.stringify(c[k])).join(', ');
          ok('compatibility: ' + (declared || '(empty)'));
        }
      }
    }

    // -- ZIP verification ---------------------------------------------------------
    if (zipOut && manifest) {
      const zipPath = path.resolve(ROOT, zipOut);
      const installSet = Array.isArray(manifest.files)
        ? manifest.files
        : ['manifest.json', 'device.json', 'plugin.js', 'README.md']
            .filter((f) => fs.existsSync(path.join(payloadDir, f)));
      const root = manifest.name + SUFFIX + '/';
      const entries = installSet.map((f) => ({
        name: root + f,
        data: fs.readFileSync(path.join(payloadDir, f))
      }));
      const zipBuf = buildZip(entries);
      fs.mkdirSync(path.dirname(zipPath), { recursive: true });
      fs.writeFileSync(zipPath, zipBuf);
      console.log('\nVerification ZIP: ' + path.relative(ROOT, zipPath) + ' (' + zipBuf.length + ' bytes)');

      const members = readZip(fs.readFileSync(zipPath));
      printZip(members, 'ZIP members:');

      const expected = installSet.map((f) => root + f).sort();
      const actual = members.map((m) => m.name).sort();
      const missing = expected.filter((n) => !actual.includes(n));
      const extra = actual.filter((n) => !expected.includes(n));
      if (missing.length || extra.length) {
        if (missing.length) fail('ZIP members missing vs manifest.files: ' + missing.join(', '));
        if (extra.length) fail('unexpected ZIP members vs manifest.files: ' + extra.join(', '));
      } else {
        ok('ZIP members exactly match manifest.files (' + actual.length + ' members)');
      }
      let byteOk = true;
      for (const m of members) {
        const f = m.name.slice(root.length);
        const src = fs.readFileSync(path.join(payloadDir, f));
        if (m.data.length !== src.length || !m.data.equals(src)) {
          fail('ZIP member bytes differ from payload: ' + m.name);
          byteOk = false;
        }
      }
      if (byteOk) ok('every ZIP member is byte-identical to the payload file');
    }
  }
}

console.log('\n' + (errors.length
  ? 'FAIL — ' + errors.length + ' error(s)' + (warnings.length ? ', ' + warnings.length + ' warning(s)' : '')
  : 'PASS — payload conforms to the Plugin Hub plugin contract' +
    (warnings.length ? ' (' + warnings.length + ' warning(s))' : '')));
process.exit(errors.length ? 1 : 0);
