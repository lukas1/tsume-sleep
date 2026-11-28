// node test/test.js — checks SFEN/PSN parsing, problem-pack selection, data-file
// sampling, the BMP encoder, screen detection and validates every line of the
// bundled data.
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
  assert.ok(Array.isArray(p.board));
}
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
    for (const l of lines) {
      const p = c.parseLine(l);
      if (!p) { bad++; if (bad < 3) console.error('BAD LINE in', file, ':', l.slice(0, 200)); continue; }
      mateCounts[p.mateIn] = (mateCounts[p.mateIn] || 0) + 1;
    }
    assert.strictEqual(bad, 0, file + ': ' + bad + ' unparseable lines');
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

console.log('ok');
