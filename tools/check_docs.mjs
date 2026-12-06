#!/usr/bin/env node
// tools/check_docs.mjs — docs consistency checker.
//
// The docs follow a "one normative owner per fact" model (see the
// tsume-sleep-docs-sync skill): the payload README is canonical for
// user-facing behaviour, docs/DEVELOPMENT.md (repo-only) is canonical for
// technical detail, and the payload DETAILS.md is the short on-device
// description for the Plugin Hub. The root README links to them instead of
// restating them, and skills carry procedures, not specs. A few facts are
// still repeated on purpose; this tool machine-checks those repetitions so
// drift fails CI instead of rotting silently.
//
// Checks:
//   - the root README's publishing note references the current release tag
//     (v<manifest.version>)
//   - every relative markdown link (including images) in the repo docs
//     resolves to an existing file, and #anchor targets exist as headings
//   - the docs/DEVELOPMENT.md "Screen sizes" table matches the
//     DEVICE_SCREEN/SCREENS tables in plugin.js (same devices, same sizes)
//   - the plugin README's "force WxH / ..." screen list matches the SCREENS
//     keys in plugin.js
//
// Usage:
//   node tools/check_docs.mjs
//
// Exit code 0 = pass, 1 = failure.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const errors = [];
const ok = (msg) => console.log('  [ok]   ' + msg);
const fail = (msg) => { errors.push(msg); console.log('  [FAIL] ' + msg); };

const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

// ---------------------------------------------------------------------------
// Markdown helpers
// ---------------------------------------------------------------------------

const stripCodeFences = (text) => text
  .replace(/^```[^\n]*\n[\s\S]*?^```\s*$/gm, '') // fenced blocks first
  .replace(/^```[^\n]*$/gm, '');                  // then any stray markers

// GitHub-style heading slug: lowercase, drop punctuation, spaces -> hyphens.
function slugify(heading) {
  return heading.trim().toLowerCase()
    .replace(/[^\p{L}\p{N}\- _]/gu, '')
    .replace(/ /g, '-');
}

function headingSlugs(text) {
  const slugs = new Set();
  for (const m of stripCodeFences(text).matchAll(/^#{1,6}\s+(.+?)\s*#*\s*$/gm)) {
    slugs.add(slugify(m[1]));
  }
  return slugs;
}

// Percent-decode a link target; returns null on a malformed escape so the
// caller can fail cleanly instead of throwing URIError.
function safeDecode(s) {
  try { return decodeURIComponent(s); } catch { return null; }
}

// [text](target) and ![alt](target); skip external/absolute/mailto targets.
function mdLinks(text) {
  const out = [];
  for (const m of stripCodeFences(text).matchAll(/!?\[[^\]]*\]\(([^)\s]+)\)/g)) {
    const target = m[1];
    if (/^(https?:|mailto:|\/\/)/i.test(target)) continue;
    out.push(target);
  }
  return out;
}

// ---------------------------------------------------------------------------
// 1. Release tag in the root README
// ---------------------------------------------------------------------------

const manifest = JSON.parse(read('tsume-sleep.crosspoint-plugin/manifest.json'));
const rootReadme = read('README.md');
{
  const tag = 'v' + manifest.version;
  if (rootReadme.includes('`' + tag + '`')) {
    ok('root README references the current release tag ' + tag);
  } else {
    fail('root README does not reference the release tag `' + tag + '` ' +
      '(backtick-formatted) — manifest version is ' + manifest.version +
      '; update the publishing note');
  }
}

// ---------------------------------------------------------------------------
// 2. Relative markdown links resolve (files + anchors)
// ---------------------------------------------------------------------------

const docFiles = [
  'README.md',
  'AGENTS.md',
  'docs/DEVELOPMENT.md',
  'tsume-sleep.crosspoint-plugin/README.md',
  'tsume-sleep.crosspoint-plugin/DETAILS.md',
  ...fs.readdirSync(path.join(ROOT, '.agents/skills'))
    .filter((d) => fs.existsSync(path.join(ROOT, '.agents/skills', d, 'SKILL.md')))
    .map((d) => '.agents/skills/' + d + '/SKILL.md')
];

{
  let count = 0;
  for (const rel of docFiles) {
    const text = read(rel);
    const baseDir = path.dirname(path.join(ROOT, rel));
    for (const target of mdLinks(text)) {
      const hash = target.indexOf('#');
      const filePart = hash === -1 ? target : target.slice(0, hash);
      const anchor = hash === -1 ? null : target.slice(hash + 1);
      if (filePart === '') {
        // Same-file anchor.
        const a = anchor === null ? null : safeDecode(anchor);
        if (a === null || !headingSlugs(text).has(a)) {
          fail(rel + ': link target "#' + anchor + '" has no matching heading');
        }
        count++;
        continue;
      }
      const file = safeDecode(filePart);
      const a = anchor === null ? null : safeDecode(anchor);
      if (file === null || (anchor !== null && a === null)) {
        fail(rel + ': link target "' + target + '" contains a malformed percent-escape');
        continue;
      }
      const resolved = path.resolve(baseDir, file);
      if (!fs.existsSync(resolved)) {
        fail(rel + ': broken link target "' + target + '" (' +
          path.relative(ROOT, resolved) + ' does not exist)');
        continue;
      }
      if (a !== null && /\.md$/i.test(resolved)) {
        const targetText = fs.readFileSync(resolved, 'utf8');
        if (!headingSlugs(targetText).has(a)) {
          fail(rel + ': link target "' + target + '" — no heading #' + a +
            ' in ' + path.relative(ROOT, resolved));
        }
      }
      count++;
    }
  }
  ok(count + ' relative markdown links checked across ' + docFiles.length + ' docs');
}

// ---------------------------------------------------------------------------
// 3. docs/DEVELOPMENT.md screen table vs plugin.js
// ---------------------------------------------------------------------------

const pluginJs = read('tsume-sleep.crosspoint-plugin/plugin.js');

function jsTable(name) {
  const m = pluginJs.match(new RegExp('const ' + name + ' = \\{([\\s\\S]*?)\\n  \\};'));
  if (!m) { fail('could not find const ' + name + ' in plugin.js'); return null; }
  return m[1];
}

const screensBody = jsTable('SCREENS');
const deviceBody = jsTable('DEVICE_SCREEN');

if (screensBody && deviceBody) {
  const screenKeys = new Set([...screensBody.matchAll(/'(\d+x\d+)':\s*\{\s*w:/g)].map((m) => m[1]));
  const codeMap = new Map([...deviceBody.matchAll(/'([a-z0-9_]+)':\s*'(\d+x\d+)'/g)]
    .map((m) => [m[1], m[2]]));

  // Parse the docs/DEVELOPMENT.md "## Screen sizes" table: rows of
  // | `dev-a`, `dev-b` | 480×800 |
  const devDoc = read('docs/DEVELOPMENT.md');
  const section = devDoc.match(/## Screen sizes\n([\s\S]*?)\n## /);
  if (!section) {
    fail('docs/DEVELOPMENT.md has no "## Screen sizes" section');
  } else {
    const docMap = new Map(); // device -> size key
    let rows = 0;
    for (const m of section[1].matchAll(/^\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|\s*$/gm)) {
      const [, devCell, sizeCell] = m;
      if (!devCell.includes('`')) continue; // header/separator rows
      const size = sizeCell.replace(/×/g, 'x').trim();
      if (!/^\d+x\d+$/.test(size)) continue;
      rows++;
      for (const dev of devCell.match(/`([^`]+)`/g) || []) {
        const name = dev.slice(1, -1).toLowerCase();
        if (docMap.has(name)) fail('docs/DEVELOPMENT.md screen table lists device "' + name + '" twice');
        docMap.set(name, size);
      }
    }
    if (rows === 0) {
      fail('docs/DEVELOPMENT.md "Screen sizes" table has no device rows');
    } else {
      let mismatch = 0;
      for (const [dev, size] of codeMap) {
        if (!docMap.has(dev)) { fail('plugin.js maps device "' + dev + '" but the docs/DEVELOPMENT.md screen table does not list it'); mismatch++; }
        else if (docMap.get(dev) !== size) { fail('docs/DEVELOPMENT.md screen table says ' + dev + ' = ' + docMap.get(dev) + ' but plugin.js says ' + size); mismatch++; }
      }
      for (const dev of docMap.keys()) {
        if (!codeMap.has(dev)) { fail('docs/DEVELOPMENT.md screen table lists device "' + dev + '" but plugin.js DEVICE_SCREEN does not'); mismatch++; }
      }
      if (!mismatch) ok('docs/DEVELOPMENT.md screen table matches plugin.js (' +
        codeMap.size + ' devices, ' + screenKeys.size + ' screen sizes)');
      for (const size of screenKeys) {
        if (![...codeMap.values()].includes(size)) {
          fail('plugin.js SCREENS key ' + size + ' is not used by any device in DEVICE_SCREEN');
        }
      }
    }
  }
}

// ---------------------------------------------------------------------------
// 4. Plugin README screen list vs plugin.js SCREENS keys
// ---------------------------------------------------------------------------

{
  const pluginReadme = read('tsume-sleep.crosspoint-plugin/README.md');
  const m = pluginReadme.match(/force ((?:\d+x\d+)(?: \/ \d+x\d+)*)/);
  if (!m) {
    fail('plugin README has no "force WxH / ..." screen list to check');
  } else {
    const listed = m[1].split(' / ');
    const screensBody2 = jsTable('SCREENS');
    if (screensBody2) {
      const screenKeys = [...screensBody2.matchAll(/'(\d+x\d+)':\s*\{\s*w:/g)].map((m2) => m2[1]);
      const missing = screenKeys.filter((k) => !listed.includes(k));
      const extra = listed.filter((k) => !screenKeys.includes(k));
      if (missing.length || extra.length) {
        fail('plugin README screen list (' + listed.join(', ') + ') does not match ' +
          'plugin.js SCREENS keys (' + screenKeys.join(', ') + ')');
      } else {
        ok('plugin README screen list matches plugin.js SCREENS (' + listed.join(', ') + ')');
      }
    }
  }
}

console.log('\n' + (errors.length
  ? 'FAIL — ' + errors.length + ' error(s)'
  : 'PASS — docs are consistent'));
process.exit(errors.length ? 1 : 0);
