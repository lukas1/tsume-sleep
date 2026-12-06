// node test/test.js — checks SFEN/PSN parsing, problem-pack selection, data-file
// sampling, the BMP encoder, screen detection, sleep-folder planning, the
// publishing validator's Plugin Hub details-size checks, and validates every
// line of the bundled data.
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const c = require('../tsume-sleep.crosspoint-plugin/plugin.js');

// --- SFEN parsing -----------------------------------------------------------

const startSfen = 'lns+R4l/1p1p5/p1pkppB1p/6p2/1R7/6P1P/P1PPnPS2/2+b1G1g2/L3K1sNL b 2GS3Pnp 51';
{
  const p = c.parseSfen(startSfen);
  assert.strictEqual(p.board.length, 9);
  assert.strictEqual(p.board[0].length, 9);
  // row 0: l n s +R 4 empty l  -> L@9a N@8a S@7a +R@6a, 5a..2a empty, l@1a
  assert.strictEqual(p.board[0][0], 'l');
  assert.strictEqual(p.board[0][1], 'n');
  assert.strictEqual(p.board[0][2], 's');
  assert.strictEqual(p.board[0][3], '+R');
  assert.strictEqual(p.board[0][7], undefined);
  assert.strictEqual(p.board[0][8], 'l');
  // gote pieces lowercase, promoted gote lowercase with +
  const p2 = c.parseSfen('9/9/9/9/4k4/9/2P1P4/9/3K2R2 b - - 1 1');
  assert.strictEqual(p2.board[4][4], 'k');
  assert.strictEqual(p2.board[6][2], 'P');
  // the turn field is standard SFEN: b = black = sente, w = white = gote
  assert.strictEqual(p.turn, 'b');
  assert.strictEqual(c.parseSfen('9/9/9/9/4k4/9/2P1P4/9/3K2R2 w - - 1 1').turn, 'w');
  assert.throws(() => c.parseSfen('9/9/9/9/9/9/9/9/9 x - - 1 1'), /turn/); // not b/w
  assert.throws(() => c.parseSfen('9/9/9/9/9/9/9/9/9 B - - 1 1'), /turn/); // case matters
  // hands: 2G S 3P are sente, n p are gote
  assert.strictEqual(p.senteHand, '金2 銀 歩3');
  assert.strictEqual(p.goteHand, '桂 歩');
  assert.throws(() => c.parseSfen('9/9/9/9/9/9/9/9/9 w'));          // no hand part
  assert.throws(() => c.parseSfen('8/9/9/9/9/9/9/9/9 w - - 1 1')); // short row
  assert.throws(() => c.parseSfen('l1l1l1l1l/9/9/9/9/9/9/9 w - - 1 1')); // too few rows
  assert.throws(() => c.parseSfen('a1l1l1l1l/9/9/9/9/9/9/9/9 w - - 1 1')); // unknown piece
  assert.throws(() => c.parseSfen('9/9/9/9/9/9/9/9/99 w - - 1 1')); // row overflow
}
// hand parsing
assert.deepStrictEqual(c.parseHand('2GS3Pnp'), ['金2 銀 歩3', '桂 歩']);
assert.deepStrictEqual(c.parseHand('12P'), ['歩12', 'なし']);
assert.deepStrictEqual(c.parseHand('-'), ['なし', 'なし']);

// --- PSN moves --------------------------------------------------------------

assert.deepStrictEqual(c.parseMoves('S*5b K-5d G*5e'), ['S*5b', 'K-5d', 'G*5e']);
assert.deepStrictEqual(c.parseMoves('  +Rx3c+   Sx3c '), ['+Rx3c+', 'Sx3c']);
assert.throws(() => c.parseMoves(''));
assert.throws(() => c.parseMoves('S*5b Q-5d'));   // no queen in shogi
assert.throws(() => c.parseMoves('S*5j'));        // bad file letter
assert.throws(() => c.parseMoves('S-5b5'));       // garbled
assert.throws(() => c.parseMoves('P*5b+'));       // drops never promote in PSN
assert.strictEqual(c.parseMoves('L-3e+').length, 1); // promotion suffix is fine

// --- data lines ---------------------------------------------------------------

const line = '"lns+R4l/1p1p5/p1pkppB1p/6p2/1R7/6P1P/P1PPnPS2/2+b1G1g2/L3K1sNL b 2GS3Pnp 51";"xxxx";"S*5b K-5d G*5e"';
{
  const p = c.parseLine(line);
  assert.strictEqual(p.mateIn, 3);
  assert.strictEqual(p.moves, 'S*5b K-5d G*5e');
  assert.strictEqual(p.senteHand, '金2 銀 歩3');
  assert.strictEqual(p.goteHand, '桂 歩');
  assert.strictEqual(p.turn, 'b');
  assert.ok(Array.isArray(p.board));
}
// a gote-to-move line parses and carries its turn through
{
  const pw = c.parseLine('"lns+R4l/1p1p5/p1pkppB1p/6p2/1R7/6P1P/P1PPnPS2/2+b1G1g2/L3K1sNL w 2GS3Pnp 51";"xxxx";"S*5b K-5d G*5e"');
  assert.ok(pw, 'a w-turn line must parse');
  assert.strictEqual(pw.turn, 'w');
}
// an invalid turn field makes the whole line unparseable
assert.strictEqual(c.parseLine('"lns+R4l/1p1p5/p1pkppB1p/6p2/1R7/6P1P/P1PPnPS2/2+b1G1g2/L3K1sNL x 2GS3Pnp 51";"xxxx";"S*5b K-5d G*5e"'), null);
assert.strictEqual(c.parseLine(''), null);
assert.strictEqual(c.parseLine('no quotes here'), null);
assert.strictEqual(c.parseLine('"a";"b"'), null);                    // 2 fields
assert.strictEqual(c.parseLine('"a";"b";"c";"d"'), null);            // 4 fields
assert.strictEqual(c.parseLine('"a";"b";"S*5b Q-5d"'), null);        // bad move
assert.strictEqual(c.parseLine('"9/9/9/9/9/9/9/9 w - - 1 1";"b";"S*5b"'), null); // bad SFEN (8 rows)

// --- mate length / names -------------------------------------------------------

assert.strictEqual(c.inferMateLength('sente-mate3.solutions'), 3);
assert.strictEqual(c.inferMateLength('MATE11.csv'), 11);
assert.strictEqual(c.inferMateLength('mate 7 .solutions'), 7);
assert.strictEqual(c.inferMateLength('puzzles.solutions'), null);
assert.strictEqual(c.inferMateLength('mate2.solutions'), null);  // even
assert.strictEqual(c.inferMateLength('mate15.solutions'), null); // out of range
assert.strictEqual(c.inferMateLength('mate130.solutions'), null); // no digit truncation
assert.strictEqual(c.inferMateLength('mate130-collection.solutions'), null);
assert.strictEqual(c.inferMateLength('mate13x.solutions'), 13); // non-digit boundary is fine
// data file names accepted from data/ and from imports
assert.ok(c.isValidDataFileName('mate3.solutions'));
assert.ok(c.isValidDataFileName('Sente-Mate5.CSV'));
assert.ok(!c.isValidDataFileName('puzzles.txt'));
assert.ok(!c.isValidDataFileName('mate3.solutions.bak'));
assert.ok(!c.isValidDataFileName('noext'));
assert.strictEqual(c.packFileName(0), 'tsume-sleep-01.bmp');
assert.strictEqual(c.packFileName(99), 'tsume-sleep-100.bmp');
assert.ok(c.PACK_RE.test('tsume-sleep-07.bmp'));
assert.ok(!c.PACK_RE.test('sleep-07.bmp'));
assert.ok(!c.PACK_RE.test('tsume-sleep-1000.bmp'));
// PACK_RE must match every name packFileName() can emit (incl. the
// 3-digit tsume-sleep-100.bmp) — otherwise that file is orphaned forever.
for (let i = 0; i < c.MAX_PACK; i++) {
  assert.ok(c.PACK_RE.test(c.packFileName(i)), 'PACK_RE must match ' + c.packFileName(i));
}
assert.strictEqual(c.clampPackSize(101), 100);
assert.strictEqual(c.clampPackSize(0), 1);
assert.strictEqual(c.clampPackSize('abc'), 1);
assert.strictEqual(c.clampPackSize(50), 50);

// --- problem-pack selection (one checkbox per data file) ----------------------

{
  const files = [
    { name: 'mate3.solutions', size: 1 },
    { name: 'mate5.solutions', size: 1 },
    { name: 'mate9.solutions', size: 1 },
    { name: 'mate11.solutions', size: 1 },
    { name: 'sente-mate7.solutions', size: 1 },
    { name: 'puzzles.csv', size: 1 }
  ];
  const allOn = {
    'mate3.solutions': true, 'mate5.solutions': true, 'mate9.solutions': true,
    'mate11.solutions': true, 'sente-mate7.solutions': true, 'puzzles.csv': true
  };
  // First runs (no config) and empty configs enable every pack.
  assert.deepStrictEqual(c.normalizeFileSelections(undefined, files), allOn);
  assert.deepStrictEqual(c.normalizeFileSelections({}, files), allOn);
  // An empty files map is not an explicit selection — legacy keys still apply.
  assert.deepStrictEqual(c.normalizeFileSelections({ files: {}, type: 3 }, files), {
    'mate3.solutions': true, 'mate5.solutions': false, 'mate9.solutions': false,
    'mate11.solutions': false, 'sente-mate7.solutions': false, 'puzzles.csv': false
  });
  // Legacy radio configs: 'mix' enables all, a single length only its files.
  assert.deepStrictEqual(c.normalizeFileSelections({ type: 'mix' }, files), allOn);
  assert.deepStrictEqual(c.normalizeFileSelections({ type: 3 }, files), {
    'mate3.solutions': true, 'mate5.solutions': false, 'mate9.solutions': false,
    'mate11.solutions': false, 'sente-mate7.solutions': false, 'puzzles.csv': false
  });
  // Legacy per-length maps apply via the mate length inferred from the name;
  // lengths not in the old map (7, and uninferrable names) stay disabled.
  const legacyTypes = c.normalizeFileSelections({ types: { 3: true, 5: false, 9: true, 11: false } }, files);
  assert.strictEqual(legacyTypes['mate9.solutions'], true);
  assert.strictEqual(legacyTypes['mate5.solutions'], false);
  assert.strictEqual(legacyTypes['sente-mate7.solutions'], false);
  assert.strictEqual(legacyTypes['puzzles.csv'], false);
  // New per-file maps are respected; unlisted files default to enabled.
  const fresh = c.normalizeFileSelections({ files: { 'mate3.solutions': true, 'mate5.solutions': false } }, files);
  assert.strictEqual(fresh['mate5.solutions'], false);
  assert.strictEqual(fresh['mate9.solutions'], true);
  assert.strictEqual(fresh['puzzles.csv'], true);
}
{
  const dataFiles = [
    { name: 'mate9.solutions', size: 1 },
    { name: 'mate11.solutions', size: 1 },
    { name: 'mate3.solutions', size: 1 },
    { name: 'sente-mate7.solutions', size: 1 }
  ];
  // Requested names come back in natural order — numeric parts compare
  // numerically, so mate3 sorts before mate11 (not lexicographically).
  assert.deepStrictEqual(
    c.pickSources(dataFiles, ['sente-mate7.solutions', 'mate11.solutions', 'mate3.solutions']),
    [{ name: 'mate3.solutions', size: 1 }, { name: 'mate11.solutions', size: 1 }, { name: 'sente-mate7.solutions', size: 1 }]);
  // Duplicates collapse; an unknown file is an error.
  assert.strictEqual(c.pickSources(dataFiles, ['mate3.solutions', 'mate3.solutions']).length, 1);
  assert.throws(() => c.pickSources(dataFiles, ['missing.solutions']), /data file not found/);
}

// --- screen detection ----------------------------------------------------------

assert.strictEqual(c.screenForDevice('X3'), '528x792');
assert.strictEqual(c.screenForDevice('X4'), '480x800');
assert.strictEqual(c.screenForDevice('xteink_x3_uc8279'), '528x792');
assert.strictEqual(c.screenForDevice('xteink_x4_pro'), '480x800');
assert.strictEqual(c.screenForDevice('xteink_x4_classic'), '480x800');
assert.strictEqual(c.screenForDevice('sticky'), '480x800');
assert.strictEqual(c.screenForDevice('m5stack_paper_mono'), '480x800');
assert.strictEqual(c.screenForDevice('metalio_eink4'), '480x800');
assert.strictEqual(c.screenForDevice('metalio_eink4_plus'), '684x1216');
assert.strictEqual(c.screenForDevice('picco'), '480x800');
assert.strictEqual(c.screenForDevice('eego_a4'), '552x768');
assert.strictEqual(c.screenForDevice(undefined), '480x800');
// The lookup is an exact table, not a substring heuristic: strings that only
// contain device-ish fragments must fall through to the default screen.
assert.strictEqual(c.screenForDevice('foo_a4x'), '480x800');
assert.strictEqual(c.screenForDevice('not-a-real-x3-device'), '480x800');
assert.strictEqual(c.screenForDevice(''), '480x800');
// Matching is case-insensitive.
assert.strictEqual(c.screenForDevice('METALIO_EINK4_PLUS'), '684x1216');
assert.strictEqual(c.screenForDevice('EEGO_A4'), '552x768');
assert.deepStrictEqual(c.screenSize('528x792'), { w: 528, h: 792 });
assert.deepStrictEqual(c.screenSize('nonsense'), { w: 480, h: 800 });

// --- reservoir sampling ----------------------------------------------------------

{
  // every item appears exactly once when count >= total
  const res = c.makeReservoir(10);
  for (let i = 0; i < 7; i++) res.add(i);
  assert.deepStrictEqual(res.items, [0, 1, 2, 3, 4, 5, 6]);
  assert.strictEqual(res.total, 7);

  // exact coverage: sample the whole stream with count == total
  const n = 500;
  const res2 = c.makeReservoir(n);
  for (let i = 0; i < n; i++) res2.add(i);
  assert.strictEqual(res2.items.length, n);
  const seen = new Set(res2.items);
  assert.strictEqual(seen.size, n);

  // uniformity: pick 1 of N over many rounds; each index should be chosen ~equally
  const N = 500;
  const rounds = 30000;
  const counts = new Array(N).fill(0);
  for (let r = 0; r < rounds; r++) {
    const res3 = c.makeReservoir(1);
    for (let i = 0; i < N; i++) res3.add(i);
    counts[res3.items[0]]++;
  }
  const expected = rounds / N; // 60
  const sd = Math.sqrt(rounds * (1 / N) * (1 - 1 / N)); // ~7.75
  let min = Infinity, max = 0;
  for (const x of counts) { min = Math.min(min, x); max = Math.max(max, x); }
  // 8 sigma margin — flake probability ~1e-14
  assert.ok(min > expected - 8 * sd, 'reservoir low count ' + min + ' (expected ~' + expected + ')');
  assert.ok(max < expected + 8 * sd, 'reservoir high count ' + max + ' (expected ~' + expected + ')');
}

// --- BMP encoder -------------------------------------------------------------------

{
  const W = 480, H = 800;
  const rgba = new Uint8ClampedArray(W * H * 4).fill(255); // all white
  // black: top-left pixel and the pixel at (100, 200)
  rgba[0] = 0; rgba[1] = 0; rgba[2] = 0;
  const o2 = (200 * W + 100) * 4;
  rgba[o2] = 0; rgba[o2 + 1] = 0; rgba[o2 + 2] = 0;
  const bmp = c.encodeMonoBmp(rgba, W, H);
  const rowBytes = ((W + 31) >> 5) * 4; // 60
  assert.strictEqual(String.fromCharCode(bmp[0], bmp[1]), 'BM');
  const dv = new DataView(bmp.buffer);
  assert.strictEqual(dv.getUint32(2, true), bmp.length);       // file size
  assert.strictEqual(dv.getUint32(10, true), 62);              // data offset
  assert.strictEqual(dv.getInt32(18, true), W);
  assert.strictEqual(dv.getInt32(22, true), H);                // positive: bottom-up
  assert.strictEqual(dv.getUint16(28, true), 1);               // 1 bpp
  assert.strictEqual(dv.getUint32(30, true), 0);               // BI_RGB
  assert.strictEqual(dv.getUint32(46, true), 2);               // 2 colours
  // palette: colour 0 black, colour 1 white
  assert.strictEqual(bmp[54], 0); assert.strictEqual(bmp[55], 0); assert.strictEqual(bmp[56], 0);
  assert.strictEqual(bmp[58], 255); assert.strictEqual(bmp[59], 255); assert.strictEqual(bmp[60], 255);
  // pixel bits: bit 7 = leftmost pixel of the row; bit set = palette 1 = white
  const topRow = 62 + (H - 1) * rowBytes;
  assert.strictEqual(bmp[topRow] & 0x80, 0);                   // (0,0) black
  const row200 = 62 + (H - 1 - 200) * rowBytes;
  assert.strictEqual(bmp[row200 + (100 >> 3)] & (0x80 >> (100 & 7)), 0);                  // (100,200) black
  assert.strictEqual(bmp[row200 + ((101) >> 3)] & (0x80 >> ((101) & 7)), 0x80 >> ((101) & 7)); // neighbour white
  // grey below the threshold is black, above is white
  const g1 = new Uint8ClampedArray(4 * 4 * 4).fill(149);
  const g2 = new Uint8ClampedArray(4 * 4 * 4).fill(151);
  assert.strictEqual(c.encodeMonoBmp(g1, 4, 4)[62], 0x00);
  assert.strictEqual(c.encodeMonoBmp(g2, 4, 4)[62], 0xf0); // all four pixels of the bottom row white
}

// --- sleep folder planning ----------------------------------------------------

// Build a snapshot tree from a list of absolute SD paths (files and dirs).
function treeOf(paths) {
  const t = {};
  for (const p of paths) t[p] = { isDirectory: false };
  for (const p of paths) {
    if (paths.some((q) => q !== p && q.startsWith(p + '/'))) t[p].isDirectory = true;
  }
  return t;
}

// Replay a planned op list on a tree the way the device would, enforcing the
// firmware's endpoint rules the planner must respect:
//  - /delete removes files and empty folders (dot names allowed);
//  - /mkdir creates one non-hidden folder whose parent exists;
//  - /move moves a file into an existing folder that is not hidden,
//    keeping the file name, and refuses when the target exists;
//  - /rename renames a file within its folder to a non-hidden name;
//  - plugin writes (sentinel) create the parent folder and the file;
//  - copy (download + upload) moves a file into an existing folder, hidden
//    or not.
function applyOps(tree, ops) {
  for (const op of ops) {
    const parentOf = (p) => p.slice(0, p.lastIndexOf('/')) || '/';
    switch (op.type) {
      case 'rmfile':
        if (!tree[op.path] || tree[op.path].isDirectory) throw new Error('rmfile: ' + op.path + ' is not a file');
        delete tree[op.path];
        break;
      case 'rmdir':
        if (!tree[op.path]) break; // device answers "not found": the executor skips
        if (!tree[op.path].isDirectory) throw new Error('rmdir: ' + op.path + ' is a file');
        if (c.treeList(tree, op.path).length > 0) throw new Error('rmdir: ' + op.path + ' is not empty');
        delete tree[op.path];
        break;
      case 'mkdir':
        if (c.isDotName(op.path)) throw new Error('mkdir of hidden folder: ' + op.path);
        if (tree[op.path]) throw new Error('mkdir: ' + op.path + ' already exists');
        if (parentOf(op.path) !== '/' && !tree[parentOf(op.path)]) throw new Error('mkdir: parent missing for ' + op.path);
        tree[op.path] = { isDirectory: true };
        break;
      case 'sentinel':
        if (tree[op.path]) throw new Error('sentinel: ' + op.path + ' already exists');
        if (!tree[parentOf(op.path)]) tree[parentOf(op.path)] = { isDirectory: true };
        tree[op.path] = { isDirectory: false };
        break;
      case 'move':
        if (!tree[op.from] || tree[op.from].isDirectory) throw new Error('move: ' + op.from + ' is not a file');
        if (c.isDotName(op.from)) throw new Error('move of hidden file: ' + op.from);
        if (c.isDotName(op.to)) throw new Error('move into hidden folder: ' + op.to);
        if (!tree[op.to] || !tree[op.to].isDirectory) throw new Error('move: destination missing ' + op.to);
        if (tree[op.to + '/' + op.from.split('/').pop()]) throw new Error('move: target already exists ' + op.to + '/' + op.from.split('/').pop());
        delete tree[op.from];
        tree[op.to + '/' + op.from.split('/').pop()] = { isDirectory: false };
        break;
      case 'rename':
        if (!tree[op.path] || tree[op.path].isDirectory) throw new Error('rename: ' + op.path + ' is not a file');
        if (op.name.charAt(0) === '.') throw new Error('rename to hidden name: ' + op.name);
        if (op.name.indexOf('/') !== -1) throw new Error('rename with path: ' + op.name);
        if (tree[parentOf(op.path) + '/' + op.name]) throw new Error('rename: target exists ' + parentOf(op.path) + '/' + op.name);
        delete tree[op.path];
        tree[parentOf(op.path) + '/' + op.name] = { isDirectory: false };
        break;
      case 'copy':
        if (!tree[op.from] || tree[op.from].isDirectory) throw new Error('copy: ' + op.from + ' is not a file');
        if (!tree[op.to] || !tree[op.to].isDirectory) throw new Error('copy: destination missing ' + op.to);
        delete tree[op.from];
        tree[op.to + '/' + op.from.split('/').pop()] = { isDirectory: false };
        break;
      default:
        throw new Error('unknown op: ' + op.type);
    }
  }
}

// Plan on a copy, replay the ops on the original tree, and check both end in
// the same state (and that every op is legal for the device endpoints).
function planAndSimulate(paths, planFn) {
  const orig = treeOf(paths);
  const work = JSON.parse(JSON.stringify(orig));
  const r = planFn(work);
  const sim = JSON.parse(JSON.stringify(orig));
  applyOps(sim, r.ops);
  assert.deepStrictEqual(sim, work, 'ops replayed on the original tree must reach the planner\'s final state');
  return { plan: r, final: sim };
}

// tree helpers
{ //
  const t = treeOf(['/a', '/a/b.bmp', '/a/c', '/a/c/d.bmp']);
  assert.deepStrictEqual(c.treeList(t, '/a'), [
    { name: 'b.bmp', isDirectory: false },
    { name: 'c', isDirectory: true }
  ]);
  assert.ok(c.treeExists(t, '/a/c/d.bmp'));
  c.treeRemove(t, '/a/c');
  assert.ok(!c.treeExists(t, '/a/c'));
  c.treeAdd(t, '/x/y', true);
  assert.strictEqual(c.treeList(t, '/x')[0].isDirectory, true);
}
assert.ok(c.isDotName('/.sleep'));
assert.ok(c.isDotName('/.sleep_backup'));
assert.ok(c.isDotName('/.sleep-overlay'));
assert.ok(!c.isDotName('/sleep'));
assert.ok(!c.isDotName('/sleep_backup'));
assert.ok(!c.isDotName('/.sleep/sub')); // leaf decides
assert.strictEqual(c.uniqueBackupName(treeOf(['/x', '/x/a (1).bmp']), '/x', 'a.bmp'), 'a (2).bmp');
assert.strictEqual(c.uniqueBackupName(treeOf(['/x']), '/x', 'a.bmp'), 'a (1).bmp');
assert.strictEqual(c.uniqueBackupName({}, '/x', 'README'), 'README (1)');
assert.strictEqual(c.uniqueBackupName({}, '/x', 'a.bmp.bak'), 'a.bmp (1).bak');

// generate: fresh card — only the (no-op) rmdir probes of the pack dirs
{ //
  const { plan, final } = planAndSimulate([], c.planGenerateSleepFolders);
  assert.deepStrictEqual(plan.backedUp, []);
  assert.deepStrictEqual(final, {});
  const rd = plan.ops.filter((o) => o.type === 'rmdir').map((o) => o.path);
  assert.deepStrictEqual(rd, ['/.sleep', '/sleep']);
}
// generate: old pack in /sleep (pre-.sleep plugin output) is removed, folder dropped
{
  const { plan, final } = planAndSimulate(
    ['/sleep', '/sleep/tsume-sleep-01.bmp', '/sleep/tsume-sleep-02.bmp'], c.planGenerateSleepFolders);
  assert.deepStrictEqual(plan.backedUp, []);
  assert.deepStrictEqual(final, {});
}
// generate: pack in /.sleep is removed, folder dropped
{
  const { plan, final } = planAndSimulate(
    ['/.sleep', '/.sleep/tsume-sleep-01.bmp'], c.planGenerateSleepFolders);
  assert.deepStrictEqual(final, {});
}
// generate: user images in /.sleep survive in .sleep_backup (hidden target:
// sentinel + copy, no mkdir, no /move into the dot folder)
{
  const { plan, final } = planAndSimulate(
    ['/.sleep', '/.sleep/tsume-sleep-01.bmp', '/.sleep/a.bmp', '/.sleep/b.png'],
    c.planGenerateSleepFolders);
  assert.deepStrictEqual(plan.backedUp, [{ from: '/.sleep', to: '/.sleep_backup' }]);
  assert.deepStrictEqual(final, treeOf(['/.sleep_backup', '/.sleep_backup/a.bmp', '/.sleep_backup/b.png']));
  const types = plan.ops.map((o) => o.type);
  assert.ok(types.indexOf('mkdir') === -1, 'no mkdir for a hidden folder');
  assert.ok(types.indexOf('move') === -1, 'no /move into a hidden folder');
  const iSentinel = types.indexOf('sentinel');
  const iFirstCopy = types.indexOf('copy');
  assert.ok(iSentinel !== -1 && iSentinel < iFirstCopy, 'sentinel before the first copy into the new folder');
  assert.deepStrictEqual(plan.ops[plan.ops.length - 1], { type: 'rmdir', path: '/.sleep' });
  assert.strictEqual(plan.ops[plan.ops.length - 2].type, 'rmfile'); // sentinel removed last
  assert.strictEqual(plan.ops[plan.ops.length - 2].path, '/.sleep_backup/' + c.BACKUP_KEEP_NAME);
}
// generate: user images in /sleep go to sleep_backup (plain mkdir + move)
{
  const { plan, final } = planAndSimulate(
    ['/sleep', '/sleep/tsume-sleep-01.bmp', '/sleep/a.bmp'], c.planGenerateSleepFolders);
  assert.deepStrictEqual(plan.backedUp, [{ from: '/sleep', to: '/sleep_backup' }]);
  assert.deepStrictEqual(final, treeOf(['/sleep_backup', '/sleep_backup/a.bmp']));
  const mk = plan.ops.find((o) => o.type === 'mkdir');
  assert.ok(mk && mk.path === '/sleep_backup');
  assert.ok(plan.ops.some((o) => o.type === 'move' && o.from === '/sleep/a.bmp' && o.to === '/sleep_backup'));
}
// generate: old pack and user images in both sleep dirs
{
  const { plan, final } = planAndSimulate(
    ['/.sleep', '/.sleep/tsume-sleep-01.bmp', '/.sleep/a.bmp',
     '/sleep', '/sleep/tsume-sleep-02.bmp', '/sleep/b.bmp'],
    c.planGenerateSleepFolders);
  assert.deepStrictEqual(plan.backedUp.map((p) => p.from), ['/.sleep', '/sleep']);
  assert.deepStrictEqual(final, treeOf(['/.sleep_backup', '/.sleep_backup/a.bmp', '/sleep_backup', '/sleep_backup/b.bmp']));
}
// generate: overlay folders are backed up too, never cleaned for pack files
{
  const { plan, final } = planAndSimulate(
    ['/.sleep-overlay', '/.sleep-overlay/over.png',
     '/sleep-overlay', '/sleep-overlay/over2.png',
     '/.sleep', '/.sleep/tsume-sleep-01.bmp'],
    c.planGenerateSleepFolders);
  assert.deepStrictEqual(plan.backedUp.map((p) => p.from), ['/.sleep-overlay', '/sleep-overlay']);
  assert.deepStrictEqual(final, treeOf([
    '/.sleep-overlay_backup', '/.sleep-overlay_backup/over.png',
    '/sleep-overlay_backup', '/sleep-overlay_backup/over2.png'
  ]));
}
// generate: an existing backup is merged into, not recreated
{
  const { plan, final } = planAndSimulate(
    ['/.sleep', '/.sleep/tsume-sleep-01.bmp', '/.sleep/b.bmp',
     '/.sleep_backup', '/.sleep_backup/a.bmp'],
    c.planGenerateSleepFolders);
  assert.ok(!plan.ops.some((o) => o.type === 'mkdir' || o.type === 'sentinel'));
  assert.deepStrictEqual(final, treeOf(['/.sleep_backup', '/.sleep_backup/a.bmp', '/.sleep_backup/b.bmp']));
}
// generate: same-named file in source and backup — both copies survive
{
  const { plan, final } = planAndSimulate(
    ['/.sleep', '/.sleep/tsume-sleep-01.bmp', '/.sleep/a.bmp',
     '/.sleep_backup', '/.sleep_backup/a.bmp'],
    c.planGenerateSleepFolders);
  assert.deepStrictEqual(final, treeOf(['/.sleep_backup', '/.sleep_backup/a.bmp', '/.sleep_backup/a (1).bmp']));
  const rn = plan.ops.find((o) => o.type === 'rename');
  assert.ok(rn && rn.path === '/.sleep/a.bmp' && rn.name === 'a (1).bmp');
}
// generate: subfolders are moved recursively and dropped when empty
{
  const { plan, final } = planAndSimulate(
    ['/.sleep', '/.sleep/tsume-sleep-01.bmp', '/.sleep/sub', '/.sleep/sub/x.bmp'],
    c.planGenerateSleepFolders);
  assert.deepStrictEqual(final, treeOf(['/.sleep_backup', '/.sleep_backup/sub', '/.sleep_backup/sub/x.bmp']));
  const rd = plan.ops.filter((o) => o.type === 'rmdir').map((o) => o.path);
  assert.deepStrictEqual(rd, ['/sleep', '/.sleep/sub', '/.sleep']);
}
// generate: unrelated folders (including foreign *_backup folders) are untouched
{
  const { plan, final } = planAndSimulate(
    ['/books', '/books/x.epub', '/books_backup', '/books_backup/y.epub',
     '/.sleep', '/.sleep/tsume-sleep-01.bmp'],
    c.planGenerateSleepFolders);
  for (const o of plan.ops) {
    assert.ok(o.path !== '/books' && o.path.indexOf('/books') !== 0 && o.path.indexOf('/books_backup') !== 0,
      'ops touch unrelated folder: ' + JSON.stringify(o));
  }
  assert.ok(final['/books/x.epub'] && final['/books_backup/y.epub']);
}

// delete: pack in /.sleep, backup restored into it
{
  const { plan, final } = planAndSimulate(
    ['/.sleep', '/.sleep/tsume-sleep-01.bmp', '/.sleep/tsume-sleep-02.bmp',
     '/.sleep_backup', '/.sleep_backup/a.bmp'],
    c.planDeleteSleepFolders);
  assert.strictEqual(plan.deleted, 2);
  assert.deepStrictEqual(plan.restored, [{ from: '/.sleep_backup', to: '/.sleep' }]);
  assert.deepStrictEqual(final, treeOf(['/.sleep', '/.sleep/a.bmp']));
}
// delete: no backup — the pack dirs are simply cleaned up
{
  const { plan, final } = planAndSimulate(
    ['/.sleep', '/.sleep/tsume-sleep-01.bmp'], c.planDeleteSleepFolders);
  assert.strictEqual(plan.deleted, 1);
  assert.deepStrictEqual(plan.restored, []);
  assert.deepStrictEqual(final, {});
}
// delete: user files left in /.sleep — folder stays, no restore
{
  const { plan, final } = planAndSimulate(
    ['/.sleep', '/.sleep/tsume-sleep-01.bmp', '/.sleep/a.bmp',
     '/.sleep_backup', '/.sleep_backup/b.bmp'],
    c.planDeleteSleepFolders);
  assert.strictEqual(plan.deleted, 1);
  assert.deepStrictEqual(plan.restored, []);
  assert.deepStrictEqual(final, treeOf(['/.sleep', '/.sleep/a.bmp', '/.sleep_backup', '/.sleep_backup/b.bmp']));
}
// delete: several backups are all restored (hidden and plain)
{
  const { plan, final } = planAndSimulate(
    ['/sleep', '/sleep/tsume-sleep-01.bmp',
     '/.sleep_backup', '/.sleep_backup/a.bmp',
     '/sleep_backup', '/sleep_backup/b.bmp',
     '/.sleep-overlay_backup', '/.sleep-overlay_backup/c.png',
     '/sleep-overlay_backup', '/sleep-overlay_backup/d.png'],
    c.planDeleteSleepFolders);
  assert.deepStrictEqual(plan.restored.map((p) => p.to),
    ['/.sleep', '/sleep', '/.sleep-overlay', '/sleep-overlay']);
  assert.deepStrictEqual(final, treeOf([
    '/.sleep', '/.sleep/a.bmp',
    '/sleep', '/sleep/b.bmp',
    '/.sleep-overlay', '/.sleep-overlay/c.png',
    '/sleep-overlay', '/sleep-overlay/d.png'
  ]));
}
// delete: a foreign _backup folder (books_backup) is never renamed
{
  const { plan, final } = planAndSimulate(
    ['/.sleep', '/.sleep/tsume-sleep-01.bmp', '/books_backup', '/books_backup/x.epub'],
    c.planDeleteSleepFolders);
  assert.deepStrictEqual(final, treeOf(['/books_backup', '/books_backup/x.epub']));
}
// delete: restoring into a folder that still has content merges (both copies kept)
{
  const { plan, final } = planAndSimulate(
    ['/sleep', '/sleep/tsume-sleep-01.bmp',
     '/.sleep', '/.sleep/a.bmp',
     '/.sleep_backup', '/.sleep_backup/a.bmp'],
    c.planDeleteSleepFolders);
  // /sleep ended up empty -> restore runs; /.sleep kept its file and merged in
  assert.deepStrictEqual(final, treeOf(['/.sleep', '/.sleep/a.bmp', '/.sleep/a (1).bmp']));
}
// delete: nothing anywhere — no restore, no state change
{
  const { plan, final } = planAndSimulate(
    ['/books', '/books/x.epub'], c.planDeleteSleepFolders);
  assert.strictEqual(plan.deleted, 0);
  assert.deepStrictEqual(plan.restored, []);
  assert.deepStrictEqual(final, treeOf(['/books', '/books/x.epub']));
}

// --- bundled data files: every line must parse ---------------------------------------

{
  const dataDir = path.join(__dirname, '..', 'tsume-sleep.crosspoint-plugin', 'data');
  for (const n of [3, 5, 9, 11]) {
    const file = path.join(dataDir, 'mate' + n + '.solutions');
    const text = fs.readFileSync(file, 'utf8');
    const lines = text.split('\n').filter((l) => l.trim().length > 0);
    assert.ok(lines.length >= 2000, file + ': only ' + lines.length + ' lines');
    let bad = 0;
    const mateCounts = {};
    const turnCounts = {};
    for (const l of lines) {
      const p = c.parseLine(l);
      if (!p) { bad++; if (bad < 3) console.error('BAD LINE in', file, ':', l.slice(0, 200)); continue; }
      mateCounts[p.mateIn] = (mateCounts[p.mateIn] || 0) + 1;
      turnCounts[p.turn] = (turnCounts[p.turn] || 0) + 1;
    }
    assert.strictEqual(bad, 0, file + ': ' + bad + ' unparseable lines');
    // The bundled packs are sente-to-move throughout (turn 'b').
    assert.deepStrictEqual(turnCounts, { b: lines.length }, file + ': unexpected turn fields ' + JSON.stringify(turnCounts));
    // The file name is the target length: it may contain shorter mates (an
    // aimed-at-mate-N position that was actually a quicker mate), never longer
    // ones. Every length must be odd (sente to move).
    const lens = Object.keys(mateCounts).map(Number);
    for (const len of lens) {
      assert.ok(len % 2 === 1 && len <= n, file + ': impossible mate length ' + len);
    }
    let dominant = 0, dominantCount = -1;
    for (const [len, count] of Object.entries(mateCounts)) {
      if (count > dominantCount) { dominant = Number(len); dominantCount = count; }
    }
    assert.strictEqual(dominant, n, file + ': dominant mate length ' + dominant + ' != ' + n + ' ' + JSON.stringify(mateCounts));
    assert.ok(dominantCount > lines.length * 0.9, file + ': too few lines at target length ' + JSON.stringify(mateCounts));
    console.log('data ok: mate' + n + '.solutions', lines.length, 'lines, lengths=' + JSON.stringify(mateCounts));
  }
}

// --- render smoke test in node (headless canvas stub) ----------------------------------

{
  // Minimal canvas context stub: records calls, measureText ≈ 0.5em per char.
  const calls = [];
  const ctx = {
    canvas: {},
    fillStyle: '', strokeStyle: '', font: '', textAlign: '', textBaseline: '',
    lineWidth: 0, lineJoin: '', letterSpacing: '',
    fillRect(x, y, w, h) { calls.push(['fillRect', x, y, w, h]); },
    beginPath() { }, moveTo() { }, lineTo() { }, closePath() { }, fill() { }, stroke() { },
    save() { }, restore() { }, translate() { }, rotate() { calls.push(['rotate']); }, scale() { },
    fillText(t, x, y) { calls.push(['fillText', t, x, y]); },
    measureText(t) { const m = /(\d+)\s*px/.exec(this.font); return { width: t.length * (m ? Number(m[1]) : 12) * 0.5 }; },
    drawImage() { }, clearRect() { }
  };
  const line = fs.readFileSync(path.join(__dirname, '..', 'tsume-sleep.crosspoint-plugin', 'data', 'mate3.solutions'), 'utf8')
    .split('\n').find((l) => l.trim());
  const problem = c.parseLine(line);
  assert.strictEqual(problem.turn, 'b');
  for (const [W, H] of [[480, 800], [528, 792], [552, 768]]) {
    calls.length = 0;
    c.renderPuzzle(ctx, W, H, problem, {});
    const texts = calls.filter((c2) => c2[0] === 'fillText').map((c2) => c2[1]);
    assert.ok(texts.includes('TSUME SHOGI'), W + 'x' + H + ': no title');
    assert.ok(texts.some((t) => t.startsWith('Sente to play and mate in')), W + 'x' + H + ': no task line');
    assert.ok(texts.some((t) => t.startsWith('Solution:')), W + 'x' + H + ': no solution');
    // gote pieces are rotated 180°; plus one rotation for the upside-down
    // solution line
    const rotations = calls.filter((c2) => c2[0] === 'rotate').length;
    const goteCount = problem.board.flat().filter((pc) => pc && pc === pc.toLowerCase()).length;
    assert.strictEqual(rotations, goteCount + 1, W + 'x' + H + ': expected ' + (goteCount + 1) + ' rotations, got ' + rotations);
    // hand-line icons: U+2616 for gote, U+2617 for sente
    assert.ok(texts.includes('\u2616'), W + 'x' + H + ': no gote icon');
    assert.ok(texts.includes('\u2617'), W + 'x' + H + ': no sente icon');
    // rank labels run a (top) .. i (bottom) down the right of the board
    const rankLabels = calls
      .filter((c2) => c2[0] === 'fillText' && /^[a-i]$/.test(c2[1]) && c2[2] > W * 0.7)
      .sort((p, q) => p[3] - q[3])
      .map((c2) => c2[1]);
    assert.deepStrictEqual(rankLabels, ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'],
      W + 'x' + H + ': rank labels ' + rankLabels.join(''));
    // every drawn fillRect must stay inside the page
    for (const f of calls.filter((c2) => c2[0] === 'fillRect')) {
      assert.ok(f[1] >= 0 && f[2] >= 0 && f[1] + f[3] <= W && f[2] + f[4] <= H,
        W + 'x' + H + ': fillRect out of bounds ' + JSON.stringify(f));
    }
  }
  console.log('render smoke test ok');
}

// --- hand-line re-threshold: branch runs, cutoff is HAND_LINE_THRESHOLD ----------

{
  // Stub that satisfies the drawHandLine guard (numeric canvas size plus
  // getImageData/putImageData) so the real branch executes in node. Pixels
  // are neutral gray, so luma == the channel value; 170 sits between the
  // page-wide cutoff (150) and the hand-line cutoff (190) and must come back
  // black, 200 must come back white.
  const gets = [];
  const puts = [];
  const ctx = {
    canvas: { width: 480, height: 800 },
    fillStyle: '', strokeStyle: '', font: '', textAlign: '', textBaseline: '',
    lineWidth: 0, lineJoin: '', letterSpacing: '',
    fillRect() { },
    beginPath() { }, moveTo() { }, lineTo() { }, closePath() { }, fill() { }, stroke() { },
    save() { }, restore() { }, translate() { }, rotate() { }, scale() { },
    fillText() { },
    measureText(t) { const m = /(\d+)\s*px/.exec(this.font); return { width: t.length * (m ? Number(m[1]) : 12) * 0.5 }; },
    drawImage() { }, clearRect() { },
    getImageData(x, y, w, h) {
      gets.push([x, y, w, h]);
      const data = new Uint8ClampedArray(w * h * 4);
      for (let o = 0; o < data.length; o += 4) {
        const v = (o / 4) % 2 === 0 ? 170 : 200;
        data[o] = data[o + 1] = data[o + 2] = v;
        data[o + 3] = 255;
      }
      return { data, width: w, height: h };
    },
    putImageData(img, x, y) { puts.push({ x, y, data: img.data }); }
  };
  const line = fs.readFileSync(path.join(__dirname, '..', 'tsume-sleep.crosspoint-plugin', 'data', 'mate3.solutions'), 'utf8')
    .split('\n').find((l) => l.trim());
  c.renderPuzzle(ctx, 480, 800, c.parseLine(line), {});
  // one re-threshold per hand line (gote above the board, sente below)
  assert.strictEqual(gets.length, 2, 'hand-line re-threshold ran ' + gets.length + ' times, expected 2');
  assert.strictEqual(puts.length, 2, 'hand-line putImageData ran ' + puts.length + ' times, expected 2');
  for (let i = 0; i < 2; i++) {
    const [x, y, w, h] = gets[i];
    assert.ok(x >= 0 && y >= 0 && x + w <= 480 && y + h <= 800,
      'hand-line box out of bounds: ' + JSON.stringify(gets[i]));
    assert.strictEqual(puts[i].x, x, 'putImageData x disagrees with getImageData');
    assert.strictEqual(puts[i].y, y, 'putImageData y disagrees with getImageData');
    const d = puts[i].data;
    for (let o = 0; o < d.length; o += 4) {
      const v = (o / 4) % 2 === 0 ? 170 : 200;
      const expect = v >= 190 ? 255 : 0; // HAND_LINE_THRESHOLD, not 150
      assert.strictEqual(d[o], expect, 'luma ' + v + ' must map to ' + expect);
      assert.strictEqual(d[o + 1], expect);
      assert.strictEqual(d[o + 2], expect);
    }
  }
  console.log('hand-line re-threshold test ok');
}

// --- solution layout: one source of truth for rules + text ------------------------

{
  // Same stub as the render smoke test.
  const calls = [];
  const ctx = {
    canvas: {},
    fillStyle: '', strokeStyle: '', font: '', textAlign: '', textBaseline: '',
    lineWidth: 0, lineJoin: '', letterSpacing: '',
    fillRect(x, y, w, h) { calls.push(['fillRect', x, y, w, h]); },
    beginPath() { }, moveTo() { }, lineTo() { }, closePath() { }, fill() { }, stroke() { },
    save() { }, restore() { }, translate() { }, rotate() { calls.push(['rotate']); }, scale() { },
    fillText(t, x, y) { calls.push(['fillText', t, x, y, this.font]); },
    measureText(t) { const m = /(\d+)\s*px/.exec(this.font); return { width: t.length * (m ? Number(m[1]) : 12) * 0.5 }; },
    drawImage() { }, clearRect() { }
  };
  const mkMoves = (n) => Array.from({ length: n }, (_, i) => (i + 1) + 'a').join(' ');
  const shortMoves = mkMoves(3);   // comfortably one line on every device
  const longMoves = mkMoves(40);   // ~160 chars: cannot fit even at the min size
  for (const [W, H] of [[480, 800], [528, 792], [552, 768]]) {
    const s = W / 480;
    const M = Math.round(20 * s);
    const tag = W + 'x' + H + ': ';
    for (const moves of [shortMoves, longMoves]) {
      const layout = c.computeSolutionLayout(ctx, moves, W, M, s);
      const isLong = moves === longMoves;
      assert.strictEqual(layout.twoLine, isLong, tag + 'twoLine mismatch for ' + moves.length + ' chars');
      assert.strictEqual(layout.bandHeight, Math.round((isLong ? 76 : 56) * s), tag + 'band height');
      assert.strictEqual(layout.lines.length, isLong ? 2 : 1, tag + 'line count');
      for (const l of layout.lines) {
        assert.ok(l.size >= Math.max(9, Math.round(10 * s)), tag + 'line below min size');
        assert.ok(l.text.length * l.size * 0.5 <= W - 2 * M - Math.round(8 * s),
          tag + 'line overflows the band: ' + JSON.stringify(l));
      }
      // The renderer must place its rules and solution text from this layout.
      calls.length = 0;
      const line = fs.readFileSync(path.join(__dirname, '..', 'tsume-sleep.crosspoint-plugin', 'data', 'mate3.solutions'), 'utf8')
        .split('\n').find((l) => l.trim());
      const problem = c.parseLine(line);
      problem.moves = moves;
      c.renderPuzzle(ctx, W, H, problem, {});
      const rects = calls.filter((c2) => c2[0] === 'fillRect');
      assert.ok(rects.some((f) => f[2] === H - layout.bandHeight),
        tag + 'no top rule at H - bandHeight (' + (H - layout.bandHeight) + ')');
      assert.ok(rects.some((f) => f[2] === H - layout.bottomMargin),
        tag + 'no bottom rule at H - bottomMargin (' + (H - layout.bottomMargin) + ')');
      const solTexts = calls.filter((c2) => c2[0] === 'fillText' && layout.lines.some((l) => l.text === c2[1]));
      assert.deepStrictEqual(solTexts.map((t) => t[1]), layout.lines.map((l) => l.text),
        tag + 'rendered solution text differs from layout');
      solTexts.forEach((t, i) => {
        assert.strictEqual(Number(/(\d+)px/.exec(t[4])[1]), layout.lines[i].size,
          tag + 'drawn font size differs from layout line ' + i);
      });
      if (isLong) {
        assert.deepStrictEqual(solTexts.map((t) => t[3]), [-layout.lineGap, layout.lineGap],
          tag + 'two-line solution not placed at ±lineGap');
      } else {
        assert.deepStrictEqual(solTexts.map((t) => t[3]), [0],
          tag + 'one-line solution not placed at band centre');
      }
    }
  }
  console.log('solution layout test ok');
}

// --- task line follows the SFEN turn field --------------------------------------

{
  const calls = [];
  const ctx = {
    canvas: {},
    fillStyle: '', strokeStyle: '', font: '', textAlign: '', textBaseline: '',
    lineWidth: 0, lineJoin: '', letterSpacing: '',
    fillRect(x, y, w, h) { calls.push(['fillRect', x, y, w, h]); },
    beginPath() { }, moveTo() { }, lineTo() { }, closePath() { }, fill() { }, stroke() { },
    save() { }, restore() { }, translate() { }, rotate() { }, scale() { },
    fillText(t, x, y) { calls.push(['fillText', t, x, y]); },
    measureText(t) { const m = /(\d+)\s*px/.exec(this.font); return { width: t.length * (m ? Number(m[1]) : 12) * 0.5 }; },
    drawImage() { }, clearRect() { }
  };
  const line = fs.readFileSync(path.join(__dirname, '..', 'tsume-sleep.crosspoint-plugin', 'data', 'mate3.solutions'), 'utf8')
    .split('\n').find((l) => l.trim());
  const problem = c.parseLine(line);
  // b -> "Sente to play and mate in N"
  calls.length = 0;
  c.renderPuzzle(ctx, 480, 800, problem, {});
  let texts = calls.filter((c2) => c2[0] === 'fillText').map((c2) => c2[1]);
  assert.ok(texts.some((t) => t === 'Sente to play and mate in ' + problem.mateIn), 'b-turn: no sente task line');
  assert.ok(!texts.some((t) => t.startsWith('Gote to play')), 'b-turn: gote caption leaked');
  // w -> "Gote to play and mate in N"
  calls.length = 0;
  c.renderPuzzle(ctx, 480, 800, Object.assign({}, problem, { turn: 'w' }), {});
  texts = calls.filter((c2) => c2[0] === 'fillText').map((c2) => c2[1]);
  assert.ok(texts.some((t) => t === 'Gote to play and mate in ' + problem.mateIn), 'w-turn: no gote task line');
  assert.ok(!texts.some((t) => t.startsWith('Sente to play')), 'w-turn: sente caption leaked');
}

// --- sleep screen setting parsing ------------------------------------------------
{
  // The firmware answers GET /api/settings with an array of descriptors.
  const doc = [
    { key: 'sleepTimeoutMinutes', type: 'int', value: 10 },
    { key: 'sleepScreen', type: 'enum', value: 2, options: ['Dark', 'Light', 'Custom'] }
  ];
  assert.strictEqual(c.sleepScreenValueFromSettings(doc), 2);
  assert.strictEqual(c.sleepScreenValueFromSettings([{ key: 'sleepScreen', value: 4 }]), 4);
  assert.strictEqual(c.sleepScreenValueFromSettings([]), null);
  assert.strictEqual(c.sleepScreenValueFromSettings([{}, { key: 'other', value: 1 }]), null);
  assert.strictEqual(c.sleepScreenValueFromSettings(null), null);
  assert.strictEqual(c.sleepScreenValueFromSettings('nope'), null);
  // A flat object (the shape the old code wrongly assumed) still parses.
  assert.strictEqual(c.sleepScreenValueFromSettings({ sleepScreen: 2 }), 2);
  assert.strictEqual(c.sleepScreenValueFromSettings({ other: 1 }), null);
}

// --- executor: the core executeFolderOps against a tree-backed device ---------

// Emulates the firmware endpoints' observable behaviour (including their
// refusals: no mkdir/rename/move of dot names, no move into hidden folders,
// delete of non-empty folders) so the planner's ops can be executed exactly
// as the browser would, and the resulting tree must equal the planner's own
// final state.
function makeTreeDevice(tree) {
  const parentOf = (p) => p.slice(0, p.lastIndexOf('/')) || '/';
  return {
    tree: tree,
    async rmfile(path) {
      if (!tree[path]) return 'missing';
      if (tree[path].isDirectory) return 'notEmpty';
      delete tree[path];
      return 'ok';
    },
    async rmdir(path) {
      if (!tree[path]) return 'missing';
      if (!tree[path].isDirectory) return 'notEmpty';
      if (c.treeList(tree, path).length > 0) return 'notEmpty';
      delete tree[path];
      return 'ok';
    },
    async mkdir(path) {
      if (c.isDotName(path)) throw new Error('device: /mkdir refuses hidden folders: ' + path);
      if (tree[path]) return; // the device answers 400, the executor tolerates it
      const parent = parentOf(path);
      if (parent !== '/' && !tree[parent]) throw new Error('device: parent missing for ' + path);
      tree[path] = { isDirectory: true };
    },
    async writeFile(path) {
      const parent = parentOf(path);
      if (!tree[parent]) tree[parent] = { isDirectory: true };
      tree[path] = { isDirectory: false };
    },
    async move(from, toDir) {
      if (!tree[from] || tree[from].isDirectory) throw new Error('device: move source is not a file: ' + from);
      if (c.isDotName(from)) throw new Error('device: /move refuses hidden files: ' + from);
      if (c.isDotName(toDir)) throw new Error('device: /move refuses hidden destination folders: ' + toDir);
      if (!tree[toDir] || !tree[toDir].isDirectory) throw new Error('device: move destination missing: ' + toDir);
      const name = from.split('/').pop();
      if (tree[toDir + '/' + name]) throw new Error('device: move target exists: ' + toDir + '/' + name);
      delete tree[from];
      tree[toDir + '/' + name] = { isDirectory: false };
    },
    async rename(path, name) {
      if (!tree[path] || tree[path].isDirectory) throw new Error('device: rename source is not a file: ' + path);
      if (name.charAt(0) === '.') throw new Error('device: /rename refuses hidden names: ' + name);
      if (name.indexOf('/') !== -1) throw new Error('device: rename name must not contain a path');
      const dir = parentOf(path);
      if (tree[dir + '/' + name]) throw new Error('device: rename target exists: ' + dir + '/' + name);
      delete tree[path];
      tree[dir + '/' + name] = { isDirectory: false };
    },
    async copy(from, toDir) {
      if (!tree[from] || tree[from].isDirectory) throw new Error('device: copy source is not a file: ' + from);
      if (!tree[toDir] || !tree[toDir].isDirectory) throw new Error('device: copy destination missing: ' + toDir);
      const name = from.split('/').pop();
      tree[toDir + '/' + name] = { isDirectory: false };
      delete tree[from]; // the upload is a copy; the source must go afterwards
    }
  };
}

async function runExecutorTests() {
  const scenarios = [
    ['generate fresh card', [], c.planGenerateSleepFolders],
    ['generate old pack in /sleep', ['/sleep', '/sleep/tsume-sleep-01.bmp', '/sleep/tsume-sleep-02.bmp'], c.planGenerateSleepFolders],
    ['generate user images in /.sleep (hidden target)',
      ['/.sleep', '/.sleep/tsume-sleep-01.bmp', '/.sleep/a.bmp', '/.sleep/b.png'], c.planGenerateSleepFolders],
    ['generate user images in /sleep (plain target)',
      ['/sleep', '/sleep/tsume-sleep-01.bmp', '/sleep/a.bmp'], c.planGenerateSleepFolders],
    ['generate both sleep dirs, old pack + user images',
      ['/.sleep', '/.sleep/tsume-sleep-01.bmp', '/.sleep/a.bmp',
       '/sleep', '/sleep/tsume-sleep-02.bmp', '/sleep/b.bmp'], c.planGenerateSleepFolders],
    ['generate overlays backed up',
      ['/.sleep-overlay', '/.sleep-overlay/over.png',
       '/sleep-overlay', '/sleep-overlay/over2.png',
       '/.sleep', '/.sleep/tsume-sleep-01.bmp'], c.planGenerateSleepFolders],
    ['generate merges into an existing backup',
      ['/.sleep', '/.sleep/tsume-sleep-01.bmp', '/.sleep/b.bmp',
       '/.sleep_backup', '/.sleep_backup/a.bmp'], c.planGenerateSleepFolders],
    ['generate name collision keeps both copies',
      ['/.sleep', '/.sleep/tsume-sleep-01.bmp', '/.sleep/a.bmp',
       '/.sleep_backup', '/.sleep_backup/a.bmp'], c.planGenerateSleepFolders],
    ['generate subfolder moved recursively',
      ['/.sleep', '/.sleep/tsume-sleep-01.bmp', '/.sleep/sub', '/.sleep/sub/x.bmp'], c.planGenerateSleepFolders],
    ['delete pack, hidden backup restored',
      ['/.sleep', '/.sleep/tsume-sleep-01.bmp', '/.sleep/tsume-sleep-02.bmp',
       '/.sleep_backup', '/.sleep_backup/a.bmp'], c.planDeleteSleepFolders],
    ['delete pack, several backups restored',
      ['/sleep', '/sleep/tsume-sleep-01.bmp',
       '/.sleep_backup', '/.sleep_backup/a.bmp',
       '/sleep_backup', '/sleep_backup/b.bmp',
       '/.sleep-overlay_backup', '/.sleep-overlay_backup/c.png',
       '/sleep-overlay_backup', '/sleep-overlay_backup/d.png'], c.planDeleteSleepFolders],
    ['delete pack, merge into a folder that kept its content',
      ['/sleep', '/sleep/tsume-sleep-01.bmp',
       '/.sleep', '/.sleep/a.bmp',
       '/.sleep_backup', '/.sleep_backup/a.bmp'], c.planDeleteSleepFolders]
  ];
  for (const [name, paths, planFn] of scenarios) {
    const orig = treeOf(paths);
    const work = JSON.parse(JSON.stringify(orig)); // the planner's working copy
    const plan = planFn(work);                     // ends in the planned final state
    const device = makeTreeDevice(orig);          // the device starts from the original
    await c.executeFolderOps(plan.ops, null, device);
    assert.deepStrictEqual(device.tree, work, name + ': executed ops must reach the planner\'s final state');
  }
  // An rmdir blocked by unlistable (hidden) files is a warning, not an error:
  // the files stay where they are.
  {
    const t = treeOf(['/x', '/x/a.bmp']);
    const device = makeTreeDevice(t);
    const warnings = await c.executeFolderOps([{ type: 'rmdir', path: '/x' }], null, device);
    assert.strictEqual(warnings.length, 1);
    assert.ok(warnings[0].indexOf('/x') !== -1);
    assert.deepStrictEqual(device.tree, t);
  }
  // A missing rmdir target is not a problem (the folder may have vanished).
  {
    const warnings = await c.executeFolderOps([{ type: 'rmdir', path: '/gone' }], null, makeTreeDevice({}));
    assert.deepStrictEqual(warnings, []);
  }
  // Unknown ops are a hard error.
  {
    let threw = false;
    try { await c.executeFolderOps([{ type: 'teleport', path: '/x' }], null, makeTreeDevice({})); }
    catch (e) { threw = /unknown folder op/.test(e.message); }
    assert.ok(threw, 'unknown op must throw');
  }
  // A failing op must not leave the transient sentinels behind: the plan for
  // '/.sleep' with user files is sentinel -> copy(s) -> rmfile(sentinel) ->
  // rmdir; fail the second copy and the sentinel written before it must be
  // removed while the first copy stays in place.
  {
    const t = treeOf(['/.sleep', '/.sleep/a.bmp', '/.sleep/b.bmp']);
    const device = makeTreeDevice(t);
    const plan = c.planGenerateSleepFolders(JSON.parse(JSON.stringify(t)));
    let copyCount = 0;
    const origCopy = device.copy.bind(device);
    device.copy = async (from, toDir) => {
      copyCount++;
      if (copyCount === 2) throw new Error('device: simulated failure');
      return origCopy(from, toDir);
    };
    let threw = false;
    try { await c.executeFolderOps(plan.ops, null, device); }
    catch (e) { threw = /simulated failure/.test(e.message); }
    assert.ok(threw, 'the device error must propagate');
    for (const p of Object.keys(device.tree)) {
      assert.ok(p.indexOf(c.BACKUP_KEEP_NAME) === -1, 'sentinel must be cleaned up: ' + p);
    }
    assert.ok(device.tree['/.sleep_backup/a.bmp'], 'the first copied file must stay in place');
  }
}

// --- Plugin Hub details-size validation (tools/plugin_details.mjs + validator) ---------

// The Plugin Hub catalog builder skips a plugin whose DETAILS.md exceeds the
// source limit (this silently dropped tsume-sleep from the Community catalog
// at v0.5.1) and rejects rendered details HTML over 24 KiB. These tests pin
// the local port of the upstream renderer/limits and the validator's
// end-to-end behaviour on fixture repos (kept outside the payload).
async function runDetailsValidationTests() {
  const tools = await import('../tools/plugin_details.mjs');
  const { renderDetailsHtml, checkDetailsBuffer,
    MAX_DETAILS_SOURCE_BYTES, MAX_DETAILS_HTML_BYTES, DETAILS_TARGET_BYTES } = tools;

  // Renderer: paragraphs, H1–H3, "- " lists, bold/italic, stripped backticks,
  // escaping of & < > only (html.escape(quote=False)), H4+ stays a paragraph.
  const md = '# Title\n' +
    '\nSome **bold** and *italic* and `code` with <angle> & "quotes".\n' +
    'Continued on the next line.\n' +
    '\n- first\n- second\n' +
    '\n#### H4 is a paragraph\n';
  const html = renderDetailsHtml(md);
  assert.strictEqual(html,
    '<h1>Title</h1>\n' +
    '<p>Some <strong>bold</strong> and <em>italic</em> and code with &lt;angle&gt; '
    + '&amp; "quotes". Continued on the next line.</p>\n' +
    '<ul>\n<li>first</li>\n<li>second</li>\n</ul>\n' +
    '<p>#### H4 is a paragraph</p>\n');

  // Small valid file: no errors, no warnings, renders to HTML.
  {
    const res = checkDetailsBuffer(Buffer.from('# Hello\n\nA short pack.\n', 'utf8'));
    assert.deepStrictEqual(res.errors, []);
    assert.deepStrictEqual(res.warnings, []);
    assert.ok(res.utf8Valid);
    assert.ok(res.htmlBytes > 0);
  }

  // Source limit: exactly at the byte limit passes, one byte over fails.
  {
    const at = Buffer.alloc(MAX_DETAILS_SOURCE_BYTES, 0x78); // 'x' * limit
    const res = checkDetailsBuffer(at);
    assert.deepStrictEqual(res.errors, [], 'exact-limit source must pass');
    const over = checkDetailsBuffer(Buffer.concat([at, Buffer.from('x')]));
    assert.strictEqual(over.errors.length, 1);
    assert.ok(/16385/.test(over.errors[0]) && /16384/.test(over.errors[0]),
      'diagnostic must state actual size and max: ' + over.errors[0]);
  }

  // Byte counts, not character counts: 3-byte UTF-8 chars.
  {
    const chars = Math.floor(MAX_DETAILS_SOURCE_BYTES / 3); // 5461 chars = 16383 bytes
    const fits = checkDetailsBuffer(Buffer.from('\u3042'.repeat(chars), 'utf8'));
    assert.strictEqual(fits.sourceBytes, chars * 3);
    assert.deepStrictEqual(fits.errors, [], 'multibyte source at the byte limit must pass');
    const over = checkDetailsBuffer(Buffer.from('\u3042'.repeat(chars + 1), 'utf8'));
    assert.strictEqual(over.sourceBytes, (chars + 1) * 3);
    assert.strictEqual(over.errors.length, 1, 'one 3-byte char over the byte limit must fail');
  }

  // Invalid UTF-8 fails (the Hub decodes strictly).
  {
    const res = checkDetailsBuffer(Buffer.from([0x23, 0x20, 0xFF, 0xFE]));
    assert.strictEqual(res.utf8Valid, false);
    assert.strictEqual(res.htmlBytes, null);
    assert.ok(res.errors.some((e) => /UTF-8/.test(e)), JSON.stringify(res.errors));
  }

  // HTML limit boundary: a source that fits must render to exactly the limit
  // (passes) or one byte over (fails). One paragraph line of k '<' + m 'x'
  // renders to 4k + m + 8 bytes ('<p>' + escaped + '</p>' + '\n').
  {
    const k = 4096, m = 8184; // 4*4096 + 8184 + 8 = 24576 exactly
    const atLimit = Buffer.from('<'.repeat(k) + 'x'.repeat(m), 'utf8');
    assert.ok(atLimit.length <= MAX_DETAILS_SOURCE_BYTES);
    const resAt = checkDetailsBuffer(atLimit);
    assert.strictEqual(resAt.htmlBytes, MAX_DETAILS_HTML_BYTES,
      'fixture must render to exactly the HTML limit');
    assert.deepStrictEqual(resAt.errors, [], 'HTML at the limit must pass');
    const resOver = checkDetailsBuffer(Buffer.concat([atLimit, Buffer.from('x')]));
    assert.strictEqual(resOver.htmlBytes, MAX_DETAILS_HTML_BYTES + 1);
    assert.strictEqual(resOver.errors.length, 1, 'HTML one byte over must fail');
  }

  // HTML expansion: a source that fits must still fail when the rendered
  // output exceeds the limit ('<' -> '&lt;' triples every such byte).
  {
    const source = Buffer.from('<'.repeat(MAX_DETAILS_SOURCE_BYTES - 1) + '\n', 'utf8');
    assert.ok(source.length <= MAX_DETAILS_SOURCE_BYTES);
    const res = checkDetailsBuffer(source);
    assert.ok(res.sourceBytes <= MAX_DETAILS_SOURCE_BYTES);
    assert.ok(res.htmlBytes > MAX_DETAILS_HTML_BYTES,
      'html must exceed the limit for this fixture: ' + res.htmlBytes);
    assert.strictEqual(res.errors.length, 1);
    assert.ok(new RegExp(String(MAX_DETAILS_HTML_BYTES)).test(res.errors[0]),
      'diagnostic must state the HTML limit: ' + res.errors[0]);
  }

  // Editorial budget: exactly at the target is clean, one byte above warns.
  {
    const exact = checkDetailsBuffer(Buffer.from('x'.repeat(DETAILS_TARGET_BYTES)));
    assert.deepStrictEqual(exact.errors, []);
    assert.deepStrictEqual(exact.warnings, [], 'exactly at the target must not warn');
    const res = checkDetailsBuffer(Buffer.from('x'.repeat(DETAILS_TARGET_BYTES + 1)));
    assert.deepStrictEqual(res.errors, []);
    assert.strictEqual(res.warnings.length, 1);
    assert.ok(new RegExp(String(DETAILS_TARGET_BYTES)).test(res.warnings[0]), res.warnings[0]);
  }

  // The project's real replacement DETAILS.md: valid, within every limit.
  {
    const buf = fs.readFileSync(path.join(__dirname, '..',
      'tsume-sleep.crosspoint-plugin', 'DETAILS.md'));
    const res = checkDetailsBuffer(buf);
    assert.deepStrictEqual(res.errors, [], 'real DETAILS.md must validate: ' + res.errors.join('; '));
    assert.deepStrictEqual(res.warnings, [], 'real DETAILS.md must meet the editorial target');
    assert.ok(res.sourceBytes <= DETAILS_TARGET_BYTES);
    assert.ok(res.htmlBytes <= MAX_DETAILS_HTML_BYTES);
  }

  // --- end-to-end: the validator on fixture repos (copied into a temp dir,
  // since it resolves the repo root from its own location) ---
  const os = require('os');
  const { execFileSync } = require('child_process');
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'tsume-sleep-validate-'));
  const fixtureRoot = path.join(tmpRoot, 'repo');
  fs.mkdirSync(path.join(fixtureRoot, 'tools'), { recursive: true });
  fs.mkdirSync(path.join(fixtureRoot, 'tsume-sleep.crosspoint-plugin'), { recursive: true });
  for (const f of ['validate_plugin.mjs', 'plugin_details.mjs']) {
    fs.copyFileSync(path.join(__dirname, '..', 'tools', f), path.join(fixtureRoot, 'tools', f));
  }
  const payloadDir = path.join(fixtureRoot, 'tsume-sleep.crosspoint-plugin');
  const writeManifest = (files) => {
    fs.writeFileSync(path.join(payloadDir, 'manifest.json'), JSON.stringify({
      name: 'tsume-sleep', title: 't', description: 'd', author: 'a',
      version: '1.0.0', files
    }));
  };
  fs.writeFileSync(path.join(payloadDir, 'plugin.js'), '// stub\n');
  const runValidator = () => {
    try {
      return { code: 0, out: execFileSync(process.execPath, ['tools/validate_plugin.mjs'],
        { cwd: fixtureRoot, encoding: 'utf8' }) };
    } catch (e) {
      return { code: e.status == null ? -1 : e.status, out: (e.stdout || '') + (e.stderr || '') };
    }
  };
  try {
    // Oversized DETAILS.md: nonzero exit, actionable diagnostic.
    writeManifest(['manifest.json', 'plugin.js', 'DETAILS.md']);
    fs.writeFileSync(path.join(payloadDir, 'DETAILS.md'),
      Buffer.alloc(MAX_DETAILS_SOURCE_BYTES + 1, 0x78));
    const bad = runValidator();
    assert.strictEqual(bad.code, 1, 'oversized DETAILS.md must fail validation');
    assert.ok(/16385/.test(bad.out) && /16384/.test(bad.out),
      'validator diagnostic must state actual size and max: ' + bad.out);

    // Valid short DETAILS.md: passes.
    fs.writeFileSync(path.join(payloadDir, 'DETAILS.md'), '# Hi\n\nShort.\n');
    const good = runValidator();
    assert.strictEqual(good.code, 0, 'valid details must pass: ' + good.out);

    // DETAILS.md is optional: undeclared/absent must not fail.
    fs.unlinkSync(path.join(payloadDir, 'DETAILS.md'));
    writeManifest(['manifest.json', 'plugin.js']);
    const optional = runValidator();
    assert.strictEqual(optional.code, 0, 'absent DETAILS.md must pass: ' + optional.out);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
  console.log('details validation ok');
}

// --- sampleProblems: skipped-line counting ---------------------------------------

// sampleProblems streams via fetch; stub global.fetch with a fake reader and
// check that non-blank unparseable lines are counted while blanks are not.
async function runSampleProblemsTests() {
  const goodLine = '"lns+R4l/1p1p5/p1pkppB1p/6p2/1R7/6P1P/P1PPnPS2/2+b1G1g2/L3K1sNL b 2GS3Pnp 51";"xxxx";"S*5b K-5d G*5e"';
  const origFetch = global.fetch;
  // Stub fetch with a single-chunk reader over body; returns {r, progress}.
  const sampleWithBody = async (body) => {
    const progress = [];
    global.fetch = async () => ({
      ok: true,
      headers: { get: () => null },
      body: {
        getReader: () => {
          const bytes = new TextEncoder().encode(body);
          let done = false;
          return { read: async () => done ? { done: true, value: undefined } : (done = true, { done: false, value: bytes }) };
        }
      }
    });
    try {
      const r = await c.sampleProblems('http://fake/mate3.solutions', 10, (p) => progress.push(p));
      return { r, progress };
    } finally {
      global.fetch = origFetch;
    }
  };
  {
    const body = [goodLine, '', '   ', 'not a problem', 'also;;bad', goodLine, ''].join('\n') + '\n';
    const { r, progress } = await sampleWithBody(body);
    assert.strictEqual(r.items.length, 2, 'both valid lines must be sampled');
    assert.strictEqual(r.skipped, 2, 'only the two non-blank unparseable lines count');
    assert.strictEqual(r.total, 2, 'total counts every valid problem in the file');
    // The stub delivers the whole body in one chunk, so the single progress
    // callback fires after every line has been parsed: skipped is already 2.
    assert.strictEqual(progress[0].skipped, 2, 'single-chunk progress payload carries the final skipped count');
  }
  {
    // A tail without a trailing newline: parseLine must still run on it, so an
    // unparseable final line counts as skipped.
    const body = [goodLine, 'not a problem'].join('\n');
    const { r } = await sampleWithBody(body);
    assert.strictEqual(r.items.length, 1, 'the valid line is sampled');
    assert.strictEqual(r.skipped, 1, 'the unparseable final line without a newline counts as skipped');
  }
  {
    // A valid final line without a trailing newline must be sampled too.
    const body = [goodLine, goodLine].join('\n');
    const { r } = await sampleWithBody(body);
    assert.strictEqual(r.items.length, 2, 'a valid final line without a newline is sampled');
    assert.strictEqual(r.skipped, 0, 'nothing is skipped');
    assert.strictEqual(r.total, 2, 'the un-newlined tail counts toward the total');
  }
  {
    // total is the true problem count even when the reservoir caps the items:
    // pickProblems weights shares by total, not by items.length.
    const lines = [];
    for (let i = 0; i < 15; i++) lines.push(goodLine);
    const { r } = await sampleWithBody(lines.join('\n') + '\n');
    assert.strictEqual(r.items.length, 10, 'the reservoir holds at most the requested count');
    assert.strictEqual(r.total, 15, 'total reports every valid problem, beyond the reservoir size');
  }
}

// --- fitPool: shortfall is never padded with empty slots -----------------------

// pickProblems fits the sampled pool to the pack size via fitPool. Sampling
// can legitimately return fewer puzzles than requested (a one-puzzle pack
// asked for size 3, or custom lines rejected by the strict SFEN b/w turn
// validation); padding the array would crash generate() on empty slots after
// the sleep folders were already moved. fitPool must trim, never pad.
{
  const short = [{ id: 1 }];
  const fitted = c.fitPool(short, 3);
  assert.strictEqual(fitted.length, 1, 'a shortfall yields exactly the available puzzles');
  assert.strictEqual(Object.keys(fitted).length, fitted.length, 'no holes in the fitted pool');

  const over = [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }, { id: 5 }];
  const trimmed = c.fitPool(over, 3);
  assert.strictEqual(trimmed.length, 3, 'an over-sampled pool is trimmed to count');
  assert.ok(trimmed.every((p) => over.indexOf(p) !== -1), 'trimming keeps only sampled puzzles');

  const exact = c.fitPool([{ id: 1 }, { id: 2 }], 2);
  assert.strictEqual(exact.length, 2, 'an exact pool passes through');
}

// --- allocateProportional: size-weighted shares, never over-representing -------

// pickProblems used to give every selected file the same quota of
// ceil(count / k): small packs were over-represented and a small pack that
// ran dry stranded its unused quota (review bug 8). Shares are now
// proportional to the problems actually found in each file.
{
  // Proportional split: 90/10 of a 20-pack is ~18/2, not 10/10.
  assert.deepStrictEqual(c.allocateProportional([90, 10], 20), [18, 2]);

  // A pack far smaller than the others contributes nothing rather than
  // inflating its weight: pickProblems weights by the true per-file problem
  // counts (reservoir totals), so 536 vs 10 for a 20-pack gives [20, 0].
  assert.deepStrictEqual(c.allocateProportional([536, 10], 20), [20, 0]);

  // Equal sizes split evenly, with the remainder going by tie-break order.
  assert.deepStrictEqual(c.allocateProportional([10, 10], 3), [2, 1]);

  // Largest remainder, capped: 1 vs 100 for a 10-pack gives the big pack
  // everything it is owed (0 + 10) — the small pack's share is 0, and no
  // quota is stranded the old way.
  assert.deepStrictEqual(c.allocateProportional([1, 100], 10), [0, 10]);

  // The edge case from the review: 1 vs 10 asked for 4 must yield 4 images,
  // not 3 — the small pack's unfillable share goes to the big pack.
  assert.deepStrictEqual(c.allocateProportional([1, 10], 4), [0, 4]);

  // Pools holding fewer problems than requested: everyone contributes all
  // of it and the shortfall is left to fitPool (never padded).
  assert.deepStrictEqual(c.allocateProportional([1, 2], 10), [1, 2]);
  assert.deepStrictEqual(c.allocateProportional([0, 5], 4), [0, 4]);
  assert.deepStrictEqual(c.allocateProportional([], 5), []);
  assert.deepStrictEqual(c.allocateProportional([0, 0], 5), [0, 0]);

  // Property: for random size vectors the quotas never exceed a file's size,
  // and the total is exactly min(count, sum of sizes).
  for (let trial = 0; trial < 500; trial++) {
    const k = 1 + ((Math.random() * 5) | 0);
    const sizes = [];
    for (let i = 0; i < k; i++) sizes.push((Math.random() * 600) | 0);
    const count = 1 + ((Math.random() * 100) | 0);
    const q = c.allocateProportional(sizes, count);
    assert.strictEqual(q.length, k);
    let sum = 0;
    for (let i = 0; i < k; i++) {
      assert.ok(q[i] >= 0 && q[i] <= sizes[i], 'quota within [0, size]: ' + JSON.stringify({ sizes, count, q }));
      sum += q[i];
    }
    const total = sizes.reduce((a, b) => a + b, 0);
    assert.strictEqual(sum, Math.min(count, total), 'quotas sum to min(count, total): ' + JSON.stringify({ sizes, count, q }));
  }
}

runExecutorTests()
  .then(runSampleProblemsTests)
  .then(runDetailsValidationTests)
  .then(() => console.log('ok'))
  .catch((e) => { console.error(e && e.message ? e.message : e); process.exit(1); });
