// tsume-sleep: tsumeshogi puzzles as sleep screen images.
//
// Browser-side plugin for the CrossPoint web UI. It picks random problems from
// ".solutions" files (tsume-generator output: "initial SFEN";"SFEN after
// mate";"PSN solution") and renders them as 1-bit board images with the
// solution printed upside down at the bottom, readable only when the device
// is flipped. The images are written to /.sleep/, which the reader cycles
// through as the Custom sleep screen. Before writing a pack, old tsume images
// in /.sleep/ and /sleep/ (older plugin versions wrote there) are removed and
// the user's own sleep folders are moved to *_backup/ folders; deleting the
// pack moves them back. See planGenerateSleepFolders()/planDeleteSleepFolders().

(function () {
  'use strict';

  // ---------------------------------------------------------------------------
  // Constants
  // ---------------------------------------------------------------------------

  const PACK_PREFIX = 'tsume-sleep-';
  // Two or three digits: packFileName() pads to 2 but MAX_PACK = 100 makes
  // tsume-sleep-100.bmp the last legal name — the regex must match every
  // name packFileName() can emit, or that image would be orphaned forever.
  const PACK_RE = /^tsume-sleep-\d{2,3}\.bmp$/;
  const SLEEP_DIR = '/.sleep';
  const MIN_PACK = 1;
  const MAX_PACK = 100;

  // Sleep-related folders the plugin knows about. The reader cycles the valid
  // images from /.sleep/ and /sleep/ (standard sleep) and from
  // /.sleep-overlay/ and /sleep-overlay/ (transparent overlays).
  const PACK_DIRS = ['/.sleep', '/sleep'];
  const SLEEP_FOLDER_PAIRS = [
    { dir: '/.sleep', backup: '/.sleep_backup' },
    { dir: '/sleep', backup: '/sleep_backup' },
    { dir: '/.sleep-overlay', backup: '/.sleep-overlay_backup' },
    { dir: '/sleep-overlay', backup: '/sleep-overlay_backup' }
  ];
  const KNOWN_SLEEP_DIRS = SLEEP_FOLDER_PAIRS.flatMap((p) => [p.dir, p.backup]);
  // Marker file written so a hidden backup/destination folder exists: the web
  // API refuses to /mkdir dot-named folders, but a plugin file write
  // auto-creates its parent folder.
  const BACKUP_KEEP_NAME = '.tsume-sleep-keep';

  // Portrait screen sizes of the supported e-paper panels, by key.
  const SCREENS = {
    '480x800': { w: 480, h: 800, hint: 'X4, X4 Pro, X4 Classic, Sticky, Paper Mono, Metalio E-Ink 4, Picco' },
    '528x792': { w: 528, h: 792, hint: 'X3' },
    '552x768': { w: 552, h: 768, hint: 'EEGO A4' },
    '684x1216': { w: 684, h: 1216, hint: 'Metalio E-Ink 4 Plus' }
  };
  const DEFAULT_SCREEN = '480x800';

  // Device string -> screen key, mirroring the "Screen sizes" table in
  // docs/DEVELOPMENT.md (the exact /api/status device strings). Keys are
  // lowercase; matching is case-insensitive. Update this table and the
  // developer reference together (check_docs.mjs machine-checks both).
  // Unknown or empty devices fall back to DEFAULT_SCREEN.
  const DEVICE_SCREEN = {
    'x4': '480x800',
    'xteink_x4_pro': '480x800',
    'xteink_x4_classic': '480x800',
    'sticky': '480x800',
    'm5stack_paper_mono': '480x800',
    'metalio_eink4': '480x800',
    'picco': '480x800',
    'x3': '528x792',
    'xteink_x3': '528x792',
    'xteink_x3_uc8279': '528x792',
    'eego_a4': '552x768',
    'metalio_eink4_plus': '684x1216'
  };

  function screenForDevice(device) {
    const d = String(device || '').toLowerCase();
    return DEVICE_SCREEN[d] || DEFAULT_SCREEN;
  }

  function screenSize(screenKey) {
    const s = SCREENS[screenKey] || SCREENS[DEFAULT_SCREEN];
    return { w: s.w, h: s.h };
  }

  // ---------------------------------------------------------------------------
  // Shogi: SFEN, hands, PSN solution moves
  // ---------------------------------------------------------------------------

  // Piece kanji, as on a real set. Uppercase SFEN chars are sente, lowercase
  // gote; "+" prefixes mark promotion.
  const KANJI = {
    K: '玉', R: '飛', B: '角', G: '金', S: '銀', N: '桂', L: '香', P: '歩',
    '+R': '龍', '+B': '馬', '+S': '全', '+N': '圭', '+L': '杏', '+P': 'と'
  };

  function pieceKanji(piece) {
    return KANJI[piece.toUpperCase()] || '?';
  }

  // "4k1R4/9/1l1l1Gp2/..." -> {board: 9x9 of piece chars, turn, senteHand, goteHand}
  function parseSfen(sfen) {
    const parts = String(sfen).trim().split(/\s+/);
    const rows = parts[0].split('/');
    if (parts.length < 3 || rows.length !== 9) throw new Error('not an SFEN: ' + sfen);
    // Standard SFEN: the turn field is 'b' (black = sente) or 'w'
    // (white = gote). Anything else is not a valid position.
    if (parts[1] !== 'b' && parts[1] !== 'w') throw new Error('SFEN turn must be b (sente) or w (gote): ' + sfen);
    const board = [];
    for (let y = 0; y < 9; y++) {
      const row = [];
      let x = 0;
      let i = 0;
      while (i < rows[y].length) {
        const c = rows[y][i];
        if (c >= '1' && c <= '9') {
          x += Number(c);
          i++;
          continue;
        }
        if (x >= 9) throw new Error('SFEN row overflows: ' + rows[y]);
        let piece = c;
        if (c === '+') {
          if (i + 1 >= rows[y].length) throw new Error('dangling + in SFEN');
          piece = c + rows[y][i + 1];
          i++;
        }
        if (!(piece.toUpperCase() in KANJI)) throw new Error('unknown piece in SFEN: ' + piece);
        row[x] = piece;
        x++;
        i++;
      }
      if (x !== 9) throw new Error('SFEN row has ' + x + ' squares: ' + rows[y]);
      board.push(row);
    }
    const [senteHand, goteHand] = parseHand(parts[2]);
    return { board: board, turn: parts[1], senteHand: senteHand, goteHand: goteHand };
  }

  // Hand part of an SFEN ("2GS3Pnp", "-"): number applies to the following
  // piece. Returns [sente text, gote text] in display order "と3 歩".
  function parseHand(handPart) {
    let sente = '';
    let gote = '';
    if (handPart && handPart !== '-') {
      let count = 0;
      for (const ch of handPart) {
        if (ch >= '0' && ch <= '9') {
          count = count * 10 + Number(ch);
          continue;
        }
        const kanji = KANJI[ch.toUpperCase()] || '?';
        const display = count > 1 ? kanji + String(count) : kanji;
        if (ch === ch.toUpperCase()) sente += display + ' ';
        else gote += display + ' ';
        count = 0;
      }
    }
    return [sente.trim() || 'なし', gote.trim() || 'なし'];
  }

  // PSN move token: optional promotion "+", one of the 16 piece letters,
  // action (- move, * drop, x capture), destination "5b". Moves and captures
  // may end in "+" (promoting); drops never do.
  const MOVE_RE_FULL = /^\+?[KRGBSNLPkrgbsnlp](?:[-x][1-9][a-i]\+?|\*[1-9][a-i])$/;

  function parseMoves(movesStr) {
    const tokens = String(movesStr).trim().split(/\s+/).filter(function (t) { return t.length > 0; });
    if (tokens.length === 0) throw new Error('no moves');
    for (const t of tokens) {
      if (!MOVE_RE_FULL.test(t)) throw new Error('bad PSN move: ' + t);
    }
    return tokens;
  }

  // One data line: "initial SFEN";"SFEN after mate";"PSN moves".
  // Returns {sfen, board, turn, senteHand, goteHand, moves, mateIn} or null.
  function parseLine(line) {
    const l = String(line).trim().replace(/\r$/, '');
    if (!l) return null;
    if (l.charAt(0) !== '"' || l.charAt(l.length - 1) !== '"') return null;
    const parts = l.split('";"').map(function (s) { return s.replace(/^"|"$/g, ''); });
    if (parts.length !== 3) return null;
    let sfen;
    let moves;
    try {
      sfen = parseSfen(parts[0]);
      moves = parseMoves(parts[2]);
    } catch (e) {
      return null;
    }
    return {
      sfen: parts[0],
      board: sfen.board,
      turn: sfen.turn,
      senteHand: sfen.senteHand,
      goteHand: sfen.goteHand,
      moves: moves.join(' '),
      mateIn: moves.length
    };
  }

  // Data file name -> mate length in plies (sente-mate7.solutions -> 7).
  // The number must not run into further digits: "mate130.solutions" is not
  // a 13-mate pack (the lookahead stops the 1-2 digit match from silently
  // truncating a longer number).
  function inferMateLength(fileName) {
    const m = String(fileName).match(/mate\s?(\d{1,2})(?!\d)/i);
    if (!m) return null;
    const n = Number(m[1]);
    return n >= 3 && n <= 13 && n % 2 === 1 ? n : null;
  }

  // Derive the per-file enablement from a config object. New configs store
  // `files: {name: enabled}`; legacy configs stored a mate-length map
  // `types` or a single `type` ('mix' or one length), applied via the mate
  // length inferred from the file name. First runs, an empty map, legacy
  // 'mix' and files with no stored selection default to enabled.
  function normalizeFileSelections(config, files) {
    const out = {};
    const raw = config && typeof config.files === 'object' && config.files !== null ? config.files : null;
    const map = raw && Object.keys(raw).length > 0 ? raw : null;
    if (map) {
      for (const f of files) out[f.name] = map[f.name] === undefined ? true : !!map[f.name];
    } else {
      const legacyTypes = config && typeof config.types === 'object' && config.types !== null && Object.keys(config.types).length > 0
        ? config.types : null;
      const legacyType = legacyTypes ? null : (config && config.type !== undefined ? config.type : 'mix');
      for (const f of files) {
        const len = inferMateLength(f.name);
        out[f.name] = legacyTypes
          ? !!legacyTypes[len]
          : (legacyType === 'mix' || (len !== null && String(legacyType) === String(len)));
      }
    }
    return out;
  }

  // Data files the plugin picks up from data/ (imported or bundled).
  function isValidDataFileName(name) {
    return /\.(solutions|csv)$/i.test(String(name));
  }

  // Natural file order: numeric parts compare numerically, so "mate3"
  // sorts before "mate11"; other names follow alphabetically.
  function fileOrder(a, b) {
    return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
  }

  // Resolve a list of data file names to sorted [{name, size}]; throws when a
  // requested file is not in the data folder.
  function pickSources(dataFiles, names) {
    const out = [];
    for (const name of Array.from(new Set(names))) {
      const f = dataFiles.find((d) => d.name === name);
      if (!f) throw new Error('data file not found: ' + name);
      out.push(f);
    }
    out.sort(fileOrder);
    return out;
  }

  function packFileName(i) {
    return PACK_PREFIX + String(i + 1).padStart(2, '0') + '.bmp';
  }

  function clampPackSize(n) {
    n = Math.floor(Number(n) || MIN_PACK);
    return Math.max(MIN_PACK, Math.min(MAX_PACK, n));
  }

  // ---------------------------------------------------------------------------
  // Random sampling: reservoir sample streamed over the whole data file, so a
  // 100 MB file is read once end-to-end without holding it in memory.
  // ---------------------------------------------------------------------------

  function makeReservoir(count) {
    const res = [];
    let total = 0;
    return {
      add(item) {
        total++;
        if (res.length < count) {
          res.push(item);
        } else {
          const j = (Math.random() * total) | 0;
          if (j < count) res[j] = item;
        }
      },
      get total() { return total; },
      items: res
    };
  }

  // Streams the data file and reservoir-samples problems. Blank lines are
  // legitimate; non-blank lines that fail to parse are counted (skipped) and
  // reported back, so callers can surface them. Returns {items, total,
  // skipped}: total is the true number of problems in the file (the reservoir
  // may hold fewer than total when total > count).
  async function sampleProblems(url, count, onProgress) {
    count = clampPackSize(count);
    const r = await fetch(url, { cache: 'no-store' });
    if (!r.ok) throw new Error('HTTP ' + r.status + ' reading ' + url);
    const reader = r.body.getReader();
    const dec = new TextDecoder('utf-8');
    const res = makeReservoir(count);
    let buf = '';
    let received = 0;
    let skipped = 0;
    const totalBytes = Number(r.headers.get('content-length') || 0);
    const feed = (text) => {
      buf += text;
      let nl;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl);
        buf = buf.slice(nl + 1);
        if (!line.trim()) continue; // blank/whitespace-only lines are legitimate
        const problem = parseLine(line);
        if (problem) res.add(problem);
        else skipped++;
      }
    };
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      received += value.byteLength;
      feed(dec.decode(value, { stream: true }));
      if (onProgress) onProgress({ received: received, totalBytes: totalBytes, problems: res.total, skipped: skipped });
    }
    feed(dec.decode());
    // A final line without a trailing newline never reaches the loop in
    // feed(); parse it too, counting an unparseable non-blank tail as skipped.
    if (buf.trim()) {
      const problem = parseLine(buf);
      if (problem) res.add(problem);
      else skipped++;
    }
    if (res.items.length === 0) throw new Error('no valid problems found in data file');
    return { items: res.items, total: res.total, skipped: skipped };
  }

  function shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = (Math.random() * (i + 1)) | 0;
      const t = arr[i];
      arr[i] = arr[j];
      arr[j] = t;
    }
    return arr;
  }

  // Size-weighted allocation for pickProblems: each file gets a share of
  // `count` proportional to the number of problems actually sampled from it
  // (largest-remainder method), capped at that count, with any surplus
  // redistributed to files that still have room. Replaces the old uniform
  // ceil(count / k) quota, which over-represented small packs and stranded
  // unused quota when a small pack ran dry (review bug 8).
  function allocateProportional(sizes, count) {
    const quotas = sizes.map(function () { return 0; });
    const total = sizes.reduce(function (a, b) { return a + b; }, 0);
    count = Math.max(0, Math.floor(Number(count)) || 0);
    if (total === 0) return quotas;
    if (count >= total) {
      // The packs together hold no more problems than requested: everyone
      // contributes everything it has; the rest is a legitimate shortfall
      // (the caller generates a smaller pack, never padded).
      for (let i = 0; i < sizes.length; i++) quotas[i] = sizes[i];
      return quotas;
    }
    let remaining = count;
    let active = [];
    for (let i = 0; i < sizes.length; i++) if (sizes[i] > 0) active.push(i);
    while (remaining > 0 && active.length > 0) {
      const activeTotal = active.reduce(function (a, i) { return a + sizes[i]; }, 0);
      let assigned = 0;
      const order = [];
      for (const i of active) {
        const exact = (remaining * sizes[i]) / activeTotal;
        const base = Math.min(sizes[i], Math.floor(exact));
        quotas[i] += base;
        assigned += base;
        order.push({ i: i, frac: exact - Math.floor(exact) });
      }
      // Hand out the leftover units by largest remainder, never past a file's
      // size. One pass always suffices while remaining < activeTotal: in that
      // regime no base pass reaches a file's size (every exact < size), and the
      // fractional parts sum to exactly the leftover while each staying below 1,
      // so fewer units remain than files with room.
      order.sort(function (a, b) { return b.frac - a.frac || a.i - b.i; });
      for (const o of order) {
        if (assigned >= remaining) break;
        if (quotas[o.i] < sizes[o.i]) { quotas[o.i] += 1; assigned += 1; }
      }
      active = active.filter(function (i) { return quotas[i] < sizes[i]; });
      remaining -= assigned;
    }
    return quotas;
  }

  // Fit a sampled pool to the pack size: shuffle, and trim when the pool is
  // oversized. A shortfall is never padded:
  // when the packs hold fewer parseable puzzles than requested (a one-puzzle
  // file asked for size 3, custom lines rejected by the strict SFEN turn
  // validation), the caller generates exactly the available puzzles. Padding
  // the array to count would hand generate() empty slots and crash it
  // mid-write — after the sleep folders were already moved to backups.
  function fitPool(problems, count) {
    shuffle(problems);
    return problems.length > count ? problems.slice(0, count) : problems;
  }

  // ---------------------------------------------------------------------------
  // Rendering: 1-bit newspaper-style puzzle page, portrait
  // ---------------------------------------------------------------------------

  const SERIF = 'Georgia, "Times New Roman", serif';
  // CJK must come from a font with shogi kanji; every major desktop OS ships one.
  const CJK = '"Hiragino Mincho ProN", "Yu Mincho", "Noto Serif JP", "Source Han Serif JP", "MS Mincho", serif';
  const MARGIN = 20;
  // Hand lines are re-thresholded at this higher white cutoff within their
  // own box: at hand size the page-wide cutoff (150) erases the Mincho
  // hairline inside 日 and a 香 would rasterise as 杏 on the e-ink panel.
  const HAND_LINE_THRESHOLD = 190;

  function rule(ctx, x0, x1, y, w) {
    ctx.fillRect(x0, y, x1 - x0, w);
  }

  function isSentePiece(piece) {
    return piece !== piece.toLowerCase();
  }

  // Hand-line icons: ♖ for gote, ♗ for sente (plain text, no rotation).
  const GOTE_ICON = '\u2616';
  const SENTE_ICON = '\u2617';

  function drawTile(ctx, x, y, c, piece) {
    // Plain kanji centred in the cell. Gote pieces are rotated 180° (as on a
    // physical set — a rotation, not a mirror), so the two sides are
    // distinguishable and the board reads correctly when the reader is turned
    // over to read the solution.
    ctx.save();
    ctx.fillStyle = '#000';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = Math.floor(c * 0.56) + 'px ' + CJK;
    if (isSentePiece(piece)) {
      ctx.fillText(pieceKanji(piece), x + c / 2, y + c / 2);
    } else {
      ctx.translate(x + c / 2, y + c / 2);
      ctx.rotate(Math.PI);
      ctx.fillText(pieceKanji(piece), 0, 0);
    }
    ctx.restore();
  }

  function drawHandLine(ctx, x0, x1, baseline, text, side, s) {
    const size = Math.max(11, Math.round(17 * s));
    const iconSize = Math.round(size * 1.25);
    const label = '持駒: ' + text;
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#000';
    const icon = side === 'gote' ? GOTE_ICON : SENTE_ICON;
    const gap = Math.round(4 * s);
    ctx.font = iconSize + 'px ' + CJK;
    const iconW = ctx.measureText(icon).width;
    ctx.font = size + 'px ' + CJK;
    const w = ctx.measureText(label).width;
    ctx.textAlign = 'left';
    ctx.font = iconSize + 'px ' + CJK;
    if (side === 'gote') {
      ctx.fillText(icon, x0, baseline);
    } else {
      ctx.fillText(icon, x1 - iconW, baseline);
    }
    ctx.font = size + 'px ' + CJK;
    if (side === 'gote') {
      ctx.fillText(label, x0 + iconW + gap, baseline);
    } else {
      ctx.fillText(label, x1 - iconW - gap - w, baseline);
    }
    // The page-wide 1-bit threshold (150) drops the Mincho hairline inside
    // 日 at this size, so a hand 香 rasterises as 杏. Re-threshold just this
    // line's box at HAND_LINE_THRESHOLD (a pixel counts as ink once it is
    // darker than the cutoff, so 190 keeps more ink than 150) so thin
    // strokes survive; the box may graze an adjacent pure-black rule or
    // grid line, which stays black under the monotone cutoff. The pixels
    // are binary afterwards, so the page-wide pass leaves them untouched.
    // Canvas stubs (node tests) have no getImageData and skip this.
    if (typeof ctx.getImageData === 'function' && typeof ctx.putImageData === 'function' &&
        ctx.canvas && typeof ctx.canvas.width === 'number') {
      const bw = Math.ceil(iconW + gap + w) + 2;
      const bx = Math.max(0, Math.min(ctx.canvas.width - bw,
        side === 'gote' ? x0 : x1 - bw));
      const bh = Math.ceil(iconSize * 1.2 + size * 0.5);
      const by = Math.max(0, Math.min(ctx.canvas.height - bh,
        Math.floor(baseline - iconSize * 1.2)));
      const img = ctx.getImageData(bx, by, bw, bh);
      const d = img.data;
      for (let o = 0; o < d.length; o += 4) {
        const v = lumaIsWhite(d[o], d[o + 1], d[o + 2], HAND_LINE_THRESHOLD) ? 255 : 0;
        d[o] = d[o + 1] = d[o + 2] = v;
      }
      ctx.putImageData(img, bx, by);
    }
  }

  // Shared 1-bit ink decision for the sleep image: luma >= threshold is
  // white, below it is black. Used by the page-wide threshold, the hand-line
  // re-threshold and the BMP encoder so the three can never drift apart.
  function lumaIsWhite(r, g, b, threshold) {
    return ((77 * r + 150 * g + 29 * b) >> 8) >= threshold;
  }

  function fitFont(ctx, text, font, maxSize, minSize, maxWidth) {
    let size = maxSize;
    while (size > minSize) {
      ctx.font = size + 'px ' + font;
      if (ctx.measureText(text).width <= maxWidth) break;
      size--;
    }
    ctx.font = size + 'px ' + font;
    return size;
  }

  // Single source of truth for the solution band: whether the full line fits
  // on one line, the band height (top rule measured from the page bottom) and
  // the fitted text lines. renderPuzzle positions the rules and caption from
  // this, drawSolution renders the lines from it — the two can't drift.
  function computeSolutionLayout(ctx, moves, W, M, s) {
    ctx.save(); // textAlign/textBaseline/font here are fit scratch — don't leak to the caller
    const availW = W - 2 * M - Math.round(8 * s);
    const oneLineSize = Math.max(9, Math.round(16 * s));
    const maxSize = Math.max(12, Math.round(19 * s));
    const minSize = Math.max(9, Math.round(10 * s));
    const full = 'Solution: ' + moves;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const fullSize = fitFont(ctx, full, SERIF, maxSize, minSize, availW);
    const twoLine = fullSize < oneLineSize;
    let lines;
    if (!twoLine) {
      lines = [{ text: full, size: fullSize }];
    } else {
      // Two lines: the prefix stays with the first half.
      const tokens = moves.split(' ');
      const mid = Math.ceil(tokens.length / 2);
      const parts = ['Solution: ' + tokens.slice(0, mid).join(' '), tokens.slice(mid).join(' ')];
      lines = parts.map(function (t) {
        return { text: t, size: fitFont(ctx, t, SERIF, maxSize, minSize, availW) };
      });
    }
    const layout = {
      twoLine: twoLine,
      lines: lines,
      bandHeight: Math.round((twoLine ? 76 : 56) * s), // top rule above the page bottom
      bottomMargin: Math.round(16 * s),                // bottom rule above the page bottom
      lineGap: Math.round(13 * s),                     // half-gap between the two lines
      captionGap: Math.round(12 * s)                   // caption clearance above the top rule
    };
    ctx.restore();
    return layout;
  }

  // Solution text, rotated 180°: on the e-paper it looks upside down and runs
  // right to left; flipping the device over makes it read normally.
  function drawSolution(ctx, W, top, bottom, layout) {
    const midY = (top + bottom) / 2;
    ctx.save();
    ctx.translate(W / 2, midY);
    ctx.rotate(Math.PI);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (layout.lines.length === 1) {
      ctx.font = layout.lines[0].size + 'px ' + SERIF;
      ctx.fillText(layout.lines[0].text, 0, 0);
    } else {
      for (let i = 0; i < 2; i++) {
        ctx.font = layout.lines[i].size + 'px ' + SERIF;
        ctx.fillText(layout.lines[i].text, 0, i === 0 ? -layout.lineGap : layout.lineGap);
      }
    }
    ctx.restore();
  }

  // Renders one puzzle page onto ctx (white background, black ink only).
  function renderPuzzle(ctx, W, H, problem, opts) {
    opts = opts || {};
    const showSolution = opts.showSolution !== false;
    const s = W / 480; // type scale relative to the reference 480 px width
    const M = Math.round(MARGIN * s);

    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#000';
    ctx.textBaseline = 'alphabetic';

    // Masthead: double rule, title, double rule — newspaper style.
    let y = Math.round(14 * s);
    rule(ctx, M, W - M, y, Math.max(2, Math.round(3 * s)));
    y += Math.round(5 * s);
    rule(ctx, M, W - M, y, 1);
    y += Math.round(28 * s);
    ctx.font = 'bold ' + Math.round(27 * s) + 'px ' + SERIF;
    ctx.textAlign = 'center';
    ctx.letterSpacing = String(Math.round(3 * s)) + 'px';
    ctx.fillText('TSUME SHOGI', W / 2, y);
    ctx.letterSpacing = '0px';
    y += Math.round(8 * s);
    rule(ctx, M, W - M, y, 1);
    y += Math.round(3 * s);
    rule(ctx, M, W - M, y, Math.max(2, Math.round(3 * s)));
    y += Math.round(24 * s);

    // Gote hand, above the board.
    drawHandLine(ctx, M, W - M, y, problem.goteHand, 'gote', s);
    y += Math.round(20 * s);

    // Board: 9x9 grid, coordinates like a printed problem (9..1 top, a..i right).
    const coord = Math.round(14 * s);
    const cell = Math.floor((W - 2 * M - coord) / 9);
    const boardPx = cell * 9;
    const bx = M + Math.floor((W - 2 * M - coord - boardPx) / 2);
    const by = y;
    ctx.font = Math.max(10, Math.round(12 * s)) + 'px ' + SERIF;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    for (let k = 0; k < 9; k++) {
      ctx.fillText(String(9 - k), bx + k * cell + cell / 2, by - Math.round(4 * s));
      ctx.fillText(String.fromCharCode(97 + k), bx + boardPx + Math.round(9 * s), by + k * cell + cell / 2 + Math.round(4 * s));
    }
    for (let k = 0; k <= 9; k++) {
      ctx.fillRect(bx + k * cell, by, 1, boardPx + 1);
      ctx.fillRect(bx, by + k * cell, boardPx + 1, 1);
    }
    for (let yy = 0; yy < 9; yy++) {
      for (let xx = 0; xx < 9; xx++) {
        const piece = problem.board[yy][xx];
        if (piece) drawTile(ctx, bx + xx * cell, by + yy * cell, cell, piece);
      }
    }
    y = by + boardPx;

    // Sente hand, below the board — well clear of the grid.
    y += Math.round(24 * s);
    drawHandLine(ctx, M, W - M, y, problem.senteHand, 'sente', s);
    y += Math.round(16 * s);

    // Footer: task line, then the upside-down solution between two rules.
    // The band height and the fitted lines come from the same layout the
    // drawer uses, so the rules can never disagree with the text.
    const sol = computeSolutionLayout(ctx, problem.moves, W, M, s);
    const rule1 = H - sol.bandHeight;
    const rule2 = H - sol.bottomMargin;
    const captionSize = Math.round(25 * s);
    ctx.font = 'bold ' + captionSize + 'px ' + SERIF;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    const captionBase = Math.min(rule1 - sol.captionGap, Math.round((y + rule1) / 2 + captionSize / 2));
    // The task line names the side to move from the SFEN turn field:
    // b = black = sente, w = white = gote.
    ctx.fillText((problem.turn === 'w' ? 'Gote' : 'Sente') + ' to play and mate in ' + problem.mateIn, W / 2, captionBase);
    rule(ctx, M, W - M, rule1, 1);
    if (showSolution) drawSolution(ctx, W, rule1, rule2, sol);
    rule(ctx, M, W - M, rule2, Math.max(2, Math.round(3 * s)));
  }

  function renderToCanvas(canvas, W, H, problem, opts) {
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, W, H);
    renderPuzzle(ctx, W, H, problem, opts);
    return ctx;
  }

  // Threshold the canvas to pure black/white so the preview matches the
  // 1-bit image the device will show.
  function thresholdCanvas(ctx, W, H, threshold) {
    threshold = threshold === undefined ? 150 : threshold;
    const img = ctx.getImageData(0, 0, W, H);
    const d = img.data;
    for (let o = 0; o < d.length; o += 4) {
      const v = lumaIsWhite(d[o], d[o + 1], d[o + 2], threshold) ? 255 : 0;
      d[o] = d[o + 1] = d[o + 2] = v;
      d[o + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    return ctx;
  }

  // 1-bit BMP, bottom-up rows, 2-colour palette (0 = black, 1 = white) — the
  // firmware's "native palette" fast path for the sleep screen.
  function encodeMonoBmp(rgba, width, height, threshold) {
    threshold = threshold === undefined ? 150 : threshold;
    const rowBytes = ((width + 31) >> 5) * 4;
    const dataOffset = 14 + 40 + 8;
    const size = dataOffset + rowBytes * height;
    const buf = new Uint8Array(size);
    const dv = new DataView(buf.buffer);
    buf[0] = 0x42; buf[1] = 0x4d; // "BM"
    dv.setUint32(2, size, true);
    dv.setUint32(10, dataOffset, true);
    dv.setUint32(14, 40, true);
    dv.setInt32(18, width, true);
    dv.setInt32(22, height, true); // positive: bottom-up rows
    dv.setUint16(26, 1, true);
    dv.setUint16(28, 1, true); // bpp
    dv.setUint32(30, 0, true); // BI_RGB
    dv.setUint32(34, rowBytes * height, true);
    dv.setInt32(38, 2835, true);
    dv.setInt32(42, 2835, true);
    dv.setUint32(46, 2, true);
    dv.setUint32(50, 2, true);
    // palette: 0 = black, 1 = white (B, G, R, reserved)
    buf.set([0, 0, 0, 0, 255, 255, 255, 0], 54);
    for (let y = 0; y < height; y++) {
      const row = dataOffset + (height - 1 - y) * rowBytes;
      for (let x = 0; x < width; x++) {
        const o = (y * width + x) * 4;
        if (lumaIsWhite(rgba[o], rgba[o + 1], rgba[o + 2], threshold)) {
          buf[row + (x >> 3)] |= 0x80 >> (x & 7);
        }
      }
    }
    return buf;
  }

  function bytesToBase64(bytes) {
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) {
      s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    }
    return btoa(s);
  }

  // ---------------------------------------------------------------------------
  // Sleep folder management
  //
  // Planning is pure: it works on a snapshot "tree" (a plain object mapping
  // absolute SD paths to {isDirectory}) and returns a list of primitive ops.
  // The browser executes those ops against the device web API; the tests
  // apply them to the tree instead. Op types:
  //   {type:'rmfile', path}          delete a file
  //   {type:'rmdir',  path}          delete an (empty) folder
  //   {type:'mkdir',  path}          create a non-hidden folder
  //   {type:'sentinel', path}        write a 1-byte marker file; the plugin
  //                                  write endpoint creates the parent folder
  //                                  (used for hidden folders, which /mkdir
  //                                  refuses to create)
  //   {type:'move',   from, to}      move a file into folder `to` (same name);
  //                                  `to` must not be hidden
  //   {type:'rename', path, name}    rename a file within its folder (used to
  //                                  disambiguate a name collision)
  //   {type:'copy',   from, to}      download a file and upload it into folder
  //                                  `to` (used when `to` is hidden, which
  //                                  /move refuses)
  // ---------------------------------------------------------------------------

  function treeAdd(tree, path, isDirectory) {
    tree[path] = { isDirectory: !!isDirectory };
  }
  function treeRemove(tree, path) {
    delete tree[path];
  }
  function treeExists(tree, path) {
    return tree[path] !== undefined;
  }
  // Entries directly inside dir (one level), sorted by name.
  function treeList(tree, dir) {
    const prefix = dir + '/';
    const out = [];
    for (const p in tree) {
      if (p.indexOf(prefix) !== 0) continue;
      const rest = p.slice(prefix.length);
      if (rest.indexOf('/') !== -1) continue;
      out.push({ name: rest, isDirectory: tree[p].isDirectory });
    }
    out.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    return out;
  }

  // True when the folder's own name is hidden (starts with a dot). The web
  // API refuses to mkdir/move/rename dot-named items, which shapes the ops
  // the planner emits.
  function isDotName(name) {
    const leaf = String(name).split('/').pop();
    return leaf.charAt(0) === '.';
  }

  // "a.bmp" -> "a (1).bmp" (or the next free "a (n).bmp"); used so a name
  // collision between a moved file and an existing one loses nothing.
  function uniqueBackupName(tree, dir, name) {
    const dot = name.lastIndexOf('.');
    const base = dot > 0 ? name.slice(0, dot) : name;
    const ext = dot > 0 ? name.slice(dot) : '';
    for (let i = 1; ; i++) {
      const candidate = base + ' (' + i + ')' + ext;
      if (!treeExists(tree, dir + '/' + candidate)) return candidate;
    }
  }

  function moveEntry(tree, src, dst, name, ops) {
    let from = src + '/' + name;
    if (treeExists(tree, dst + '/' + name)) {
      const unique = uniqueBackupName(tree, dst, name);
      ops.push({ type: 'rename', path: from, name: unique });
      treeRemove(tree, from);
      from = src + '/' + unique;
      treeAdd(tree, from, false);
      name = unique;
    }
    ops.push(isDotName(dst)
      ? { type: 'copy', from: from, to: dst }
      : { type: 'move', from: from, to: dst });
    treeRemove(tree, from);
    treeAdd(tree, dst + '/' + name, false);
  }

  // Move everything visible inside folder src into folder dst (created if
  // missing, merged if present). src is emptied and removed; nothing inside
  // is deleted, and a same-named file already in dst keeps its copy while
  // the incoming one is renamed. `src` must have at least one visible entry.
  function planMoveFolder(tree, src, dst, ops) {
    const sentinel = dst + '/' + BACKUP_KEEP_NAME;
    let sentinelCreated = false;
    if (!treeExists(tree, dst)) {
      if (isDotName(dst)) {
        ops.push({ type: 'sentinel', path: sentinel });
        treeAdd(tree, sentinel, false);
        sentinelCreated = true;
      } else {
        ops.push({ type: 'mkdir', path: dst });
      }
      treeAdd(tree, dst, true);
    }
    const files = treeList(tree, src).filter((e) => !e.isDirectory);
    for (const e of files) moveEntry(tree, src, dst, e.name, ops);
    const dirs = treeList(tree, src).filter((e) => e.isDirectory);
    for (const e of dirs) planMoveFolder(tree, src + '/' + e.name, dst + '/' + e.name, ops);
    if (sentinelCreated) {
      treeRemove(tree, sentinel);
      ops.push({ type: 'rmfile', path: sentinel });
    }
    treeRemove(tree, src);
    ops.push({ type: 'rmdir', path: src });
  }

  // Remove this plugin's pack images (tsume-sleep-NN.bmp) from one folder.
  // Returns the number of images removed.
  function cleanPackFiles(tree, dir, ops) {
    let n = 0;
    for (const e of treeList(tree, dir)) {
      if (!e.isDirectory && PACK_RE.test(e.name)) {
        treeRemove(tree, dir + '/' + e.name);
        ops.push({ type: 'rmfile', path: dir + '/' + e.name });
        n++;
      }
    }
    return n;
  }

  // Plan the SD-card changes a pack generation makes before writing images:
  // 1. remove old tsume pack images from /.sleep/ and /sleep/ (older versions
  //    wrote to /sleep/), dropping each folder if the removal left it empty;
  // 2. move every folder that still has other content into its _backup
  //    sibling (.sleep -> .sleep_backup, sleep -> sleep_backup, and the same
  //    for the two sleep-overlay folders) so the pack's folder holds only the
  //    pack. The generated pack then goes into /.sleep/ (created implicitly
  //    by the first image write).
  // Returns {ops, backedUp: [{from, to}]}.
  function planGenerateSleepFolders(tree) {
    const ops = [];
    const backedUp = [];
    for (const dir of PACK_DIRS) {
      cleanPackFiles(tree, dir, ops);
      if (treeList(tree, dir).length === 0) {
        treeRemove(tree, dir);
        ops.push({ type: 'rmdir', path: dir });
      }
    }
    for (const p of SLEEP_FOLDER_PAIRS) {
      if (treeList(tree, p.dir).length > 0) {
        planMoveFolder(tree, p.dir, p.backup, ops);
        backedUp.push({ from: p.dir, to: p.backup });
      }
    }
    return { ops: ops, backedUp: backedUp };
  }

  // Plan the SD-card changes "Delete pack" makes:
  // 1. remove the tsume pack images from /.sleep/ and /sleep/;
  // 2. drop each of those folders if nothing else is left in it;
  // 3. if the removal deleted files from one of those folders and left it
  //    empty (i.e. the pack was its whole content), move the _backup folders
  //    back to their original names (.sleep_backup -> .sleep, sleep_backup ->
  //    sleep, .sleep-overlay_backup -> .sleep-overlay, sleep-overlay_backup
  //    -> sleep-overlay). No other *_backup folder is ever touched. Merging
  //    into a still-existing original folder keeps both copies of any
  //    same-named file. Returns {ops, deleted, restored: [{from, to}]}.
  function planDeleteSleepFolders(tree) {
    const ops = [];
    const restored = [];
    let deleted = 0;
    let emptied = false;
    for (const dir of PACK_DIRS) {
      const removed = cleanPackFiles(tree, dir, ops);
      deleted += removed;
      const emptyAfter = treeList(tree, dir).length === 0;
      if (emptyAfter) {
        treeRemove(tree, dir);
        ops.push({ type: 'rmdir', path: dir });
      }
      // Restores only run when the pack was the folder's whole content: the
      // removal must have deleted files there and left nothing behind.
      if (removed > 0 && emptyAfter) emptied = true;
    }
    if (emptied) {
      for (const p of SLEEP_FOLDER_PAIRS) {
        if (treeList(tree, p.backup).length > 0) {
          planMoveFolder(tree, p.backup, p.dir, ops);
          restored.push({ from: p.backup, to: p.dir });
        }
      }
    }
    return { ops: ops, deleted: deleted, restored: restored };
  }

  // The planner's ops are executed against a "device" object that wraps the
  // firmware endpoints (in the browser) or a fake in the unit tests. Methods:
  //   rmfile(path)      -> 'ok' | 'missing' | 'notEmpty'
  //   rmdir(path)       -> 'ok' | 'missing' | 'notEmpty'
  //   mkdir(path)       -> ok (throws on error; tolerates an existing folder)
  //   writeFile(path, b64) -> ok (creates the parent folder)
  //   move(from, toDir) -> ok (throws on error)
  //   rename(path, name)  -> ok (throws on error)
  //   copy(from, toDir)  -> ok (browser round-trip; the source file is
  //                          deleted after a successful upload)
  // Returns the list of warnings (e.g. folders that could not be removed
  // because of files the listing cannot see).
  async function executeFolderOps(ops, onProgress, device) {
    const warnings = [];
    // Sentinel files are transient — the plan removes them at the end — but a
    // failing op in between would leave them behind forever, so track them
    // and clean them up best-effort when an op throws.
    const sentinels = [];
    try {
      for (let i = 0; i < ops.length; i++) {
        const op = ops[i];
        if (onProgress && (i === 0 || i % 4 === 0 || i === ops.length - 1)) onProgress(i + 1, ops.length, op);
        switch (op.type) {
          case 'rmfile': {
            const r = await device.rmfile(op.path);
            if (r === 'notEmpty') warnings.push(op.path + ': could not be deleted (not a file)');
            break;
          }
          case 'rmdir': {
            const r = await device.rmdir(op.path);
            if (r === 'notEmpty') {
              // Only hidden (dot) files the listing cannot see can hold a
              // folder back; they stay where they are, so nothing is lost.
              warnings.push(op.path + ' could not be removed (files the listing cannot see are still inside); its files were left in place');
            }
            break;
          }
          case 'mkdir':
            await device.mkdir(op.path);
            break;
          case 'sentinel':
            await device.writeFile(op.path, 'eA=='); // 1 byte: "x"
            sentinels.push(op.path);
            break;
          case 'move':
            await device.move(op.from, op.to);
            break;
          case 'rename':
            await device.rename(op.path, op.name);
            break;
          case 'copy':
            await device.copy(op.from, op.to);
            break;
          default:
            throw new Error('unknown folder op: ' + op.type);
        }
      }
    } catch (e) {
      // Best-effort: rmfile may answer 'missing'/'notEmpty' or throw — the
      // original error is what matters, cleanup failures are swallowed.
      for (const p of sentinels) {
        try { await device.rmfile(p); } catch (_) { /* ignored */ }
      }
      throw e;
    }
    return warnings;
  }

  // GET /api/settings (with or without ?keys=) always answers with a JSON
  // array of descriptor objects ({key, name, type, value, ...}), never a flat
  // object. This extracts the sleepScreen value from such a reply (and
  // tolerates a flat object in case the API shape ever changes).
  function sleepScreenValueFromSettings(doc) {
    if (Array.isArray(doc)) {
      const e = doc.find((x) => x && x.key === 'sleepScreen');
      return e && e.value !== undefined ? e.value : null;
    }
    if (doc && typeof doc === 'object' && doc.sleepScreen !== undefined) {
      return doc.sleepScreen;
    }
    return null;
  }

  // ---------------------------------------------------------------------------
  // Exports for node (tests) and the browser (preview page)
  // ---------------------------------------------------------------------------

  const core = {
    PACK_PREFIX: PACK_PREFIX,
    PACK_RE: PACK_RE,
    SLEEP_DIR: SLEEP_DIR,
    PACK_DIRS: PACK_DIRS,
    SLEEP_FOLDER_PAIRS: SLEEP_FOLDER_PAIRS,
    KNOWN_SLEEP_DIRS: KNOWN_SLEEP_DIRS,
    BACKUP_KEEP_NAME: BACKUP_KEEP_NAME,
    MIN_PACK: MIN_PACK,
    MAX_PACK: MAX_PACK,
    SCREENS: SCREENS,
    DEFAULT_SCREEN: DEFAULT_SCREEN,
    KANJI: KANJI,
    screenForDevice: screenForDevice,
    screenSize: screenSize,
    parseSfen: parseSfen,
    parseHand: parseHand,
    parseMoves: parseMoves,
    parseLine: parseLine,
    inferMateLength: inferMateLength,
    isValidDataFileName: isValidDataFileName,
    normalizeFileSelections: normalizeFileSelections,
    pickSources: pickSources,
    packFileName: packFileName,
    clampPackSize: clampPackSize,
    treeAdd: treeAdd,
    treeRemove: treeRemove,
    treeExists: treeExists,
    treeList: treeList,
    isDotName: isDotName,
    uniqueBackupName: uniqueBackupName,
    moveEntry: moveEntry,
    planMoveFolder: planMoveFolder,
    cleanPackFiles: cleanPackFiles,
    planGenerateSleepFolders: planGenerateSleepFolders,
    planDeleteSleepFolders: planDeleteSleepFolders,
    executeFolderOps: executeFolderOps,
    sleepScreenValueFromSettings: sleepScreenValueFromSettings,
    makeReservoir: makeReservoir,
    sampleProblems: sampleProblems,
    shuffle: shuffle,
    allocateProportional: allocateProportional,
    fitPool: fitPool,
    SERIF: SERIF,
    CJK: CJK,
    renderPuzzle: renderPuzzle,
    computeSolutionLayout: computeSolutionLayout,
    renderToCanvas: renderToCanvas,
    thresholdCanvas: thresholdCanvas,
    encodeMonoBmp: encodeMonoBmp,
    bytesToBase64: bytesToBase64
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = core;
  if (typeof window !== 'undefined') window.TsumeSleep = core;

  // ---------------------------------------------------------------------------
  // CrossPoint plugin UI (browser only)
  // ---------------------------------------------------------------------------

  if (typeof CrossPoint === 'undefined' || !CrossPoint.registerPlugin) return;

  CrossPoint.registerPlugin(function (container, api) {
    const state = {
      device: null,
      busy: false,
      config: {
        // file name -> enabled; normalized at startup, all enabled by default
        files: {},
        packSize: 20,
        screen: 'auto',
        showSolution: true
      },
      // [{name, size}] — every .solutions/.csv file in data/
      dataFiles: [],
      sleepBmp: false
    };

    // --- tiny DOM helpers ----------------------------------------------------
    function el(tag, attrs, children) {
      const node = document.createElement(tag);
      if (attrs) {
        for (const k in attrs) {
          if (k === 'text') node.textContent = attrs[k];
          else if (k === 'style') node.setAttribute('style', attrs[k]);
          else if (k === 'class') node.className = attrs[k];
          else node.setAttribute(k, attrs[k]);
        }
      }
      if (children) {
        for (const c of [].concat(children)) {
          if (c == null) continue;
          node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
        }
      }
      return node;
    }
    const statusLine = el('p', { style: 'min-height:1.4em' });
    const err = (msg) => { statusLine.textContent = String(msg); statusLine.style.color = '#a00'; };
    const ok = (msg) => { statusLine.textContent = String(msg); statusLine.style.color = '#175'; };
    const busyMsg = (msg) => { statusLine.textContent = String(msg); statusLine.style.color = ''; };
    function button(label, onClick, style) {
      const b = el('button', { type: 'button', text: label }, null);
      if (style) b.setAttribute('style', style);
      b.addEventListener('click', onClick);
      return b;
    }

    // --- device / file endpoints --------------------------------------------
    async function getStatus() {
      try {
        const r = await fetch('/api/status');
        if (r.ok) return await r.json();
      } catch (e) { /* not on a device */ }
      return null;
    }
    async function listDir(path) {
      const r = await fetch('/api/files?path=' + encodeURIComponent(path));
      if (!r.ok) throw new Error('listing ' + path + ': HTTP ' + r.status);
      return r.json();
    }
    async function getSleepScreenSetting() {
      const r = await fetch('/api/settings?keys=sleepScreen');
      if (!r.ok) return null;
      const doc = await r.json();
      return sleepScreenValueFromSettings(doc);
    }
    async function setSleepScreenSetting(value) {
      const r = await fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sleepScreen: value })
      });
      if (!r.ok) throw new Error('HTTP ' + r.status);
    }

    // --- sleep folder management (snapshot -> plan -> execute) --------------
    // /api/files answers 200 [] for a missing folder as well as an empty one,
    // and it hides dot-named entries unless "show hidden files" is on — so
    // the snapshot probes each known sleep folder by name instead of scanning
    // the card root. A folder that is absent or holds only hidden files is
    // indistinguishable and simply treated as empty; nothing is ever deleted
    // on that basis.
    async function snapshotSleepDir(dir, tree) {
      let entries;
      try {
        entries = await listDir(dir);
      } catch (e) {
        return;
      }
      if (!entries.length) return;
      treeAdd(tree, dir, true);
      for (const e of entries) {
        const p = dir + '/' + e.name;
        treeAdd(tree, p, e.isDirectory);
        if (e.isDirectory) await snapshotSleepDir(p, tree);
      }
    }
    async function snapshotSleepDirs() {
      const tree = {};
      for (const dir of KNOWN_SLEEP_DIRS) await snapshotSleepDir(dir, tree);
      return tree;
    }

    // /delete answers 200 on success and 500 with a reason otherwise; "not
    // found" is not an error for us (a folder may have vanished already).
    async function tryDelete(path) {
      const r = await fetch('/delete?path=' + encodeURIComponent(path), { method: 'POST' });
      if (r.ok) return 'ok';
      const msg = (await r.text().catch(() => '')).trim();
      if (r.status === 500 && /not found/i.test(msg)) return 'missing';
      if (r.status === 500 && /not empty/i.test(msg)) return 'notEmpty';
      throw new Error('deleting ' + path + ': ' + (msg || 'HTTP ' + r.status));
    }

    // The device implementation of the folder-op interface: the firmware
    // web endpoints. /delete answers 200 on success and 500 with a reason
    // otherwise; "not found" is not an error for us (an item may have
    // vanished already).
    const sleepDevice = {
      async rmfile(path) { return tryDelete(path); },
      async rmdir(path) { return tryDelete(path); },
      async mkdir(path) {
        const leaf = path.split('/').pop();
        const parent = path.slice(0, path.length - leaf.length - 1) || '/';
        const r = await fetch('/mkdir?name=' + encodeURIComponent(leaf) + '&path=' + encodeURIComponent(parent), { method: 'POST' });
        if (!r.ok) {
          const msg = (await r.text().catch(() => '')).trim();
          if (r.status === 400 && /exists/i.test(msg)) return; // already there
          throw new Error('creating ' + path + ': ' + (msg || 'HTTP ' + r.status));
        }
      },
      async writeFile(path, b64) {
        // The plugin write endpoint creates the parent folder, which is how
        // a hidden folder comes into existence (/mkdir refuses dot names).
        await api.writeFile(path, b64);
      },
      async move(from, toDir) {
        const r = await fetch('/move?path=' + encodeURIComponent(from) + '&dest=' + encodeURIComponent(toDir), { method: 'POST' });
        if (!r.ok) {
          const msg = (await r.text().catch(() => '')).trim();
          throw new Error('moving ' + from + ' to ' + toDir + ': ' + (msg || 'HTTP ' + r.status));
        }
      },
      async rename(path, name) {
        const r = await fetch('/rename?path=' + encodeURIComponent(path) + '&name=' + encodeURIComponent(name), { method: 'POST' });
        if (!r.ok) {
          const msg = (await r.text().catch(() => '')).trim();
          throw new Error('renaming ' + path + ' to ' + name + ': ' + (msg || 'HTTP ' + r.status));
        }
      },
      async copy(from, toDir) {
        // /move refuses hidden destination folders, so a file going into one
        // travels through the browser: it is downloaded into memory (one
        // Uint8Array) and uploaded as a single Blob. The whole file is
        // buffered in the browser — fine for sleep-screen-sized images, but
        // not a streaming pipe for arbitrarily large files. The upload is a
        // copy — the source must be deleted afterwards, which /move would
        // have done atomically.
        const dl = await fetch('/download?path=' + encodeURIComponent(from));
        if (!dl.ok) throw new Error('downloading ' + from + ': HTTP ' + dl.status);
        const bytes = new Uint8Array(await dl.arrayBuffer());
        const name = from.split('/').pop();
        const form = new FormData();
        form.append('file', new Blob([bytes]), name);
        const up = await fetch('/upload?path=' + encodeURIComponent(toDir) + '&overwrite=1', { method: 'POST', body: form });
        if (!up.ok) {
          const msg = (await up.text().catch(() => '')).trim();
          throw new Error('uploading ' + from + ' to ' + toDir + ': ' + (msg || 'HTTP ' + up.status));
        }
        const r = await tryDelete(from);
        if (r === 'notEmpty') throw new Error('source ' + from + ' is not a file');
      }
    };

    async function prepareSleepFolders(onProgress) {
      const tree = await snapshotSleepDirs();
      const plan = planGenerateSleepFolders(tree);
      let warnings = [];
      if (plan.ops.length > 0) {
        warnings = await executeFolderOps(plan.ops, (done, total) => {
          if (onProgress) onProgress({ phase: 'tidying existing sleep folders (' + done + ' of ' + total + ')' });
        }, sleepDevice);
      }
      return { backedUp: plan.backedUp, warnings: warnings };
    }

    async function deletePack(onProgress) {
      const tree = await snapshotSleepDirs();
      const plan = planDeleteSleepFolders(tree);
      let warnings = [];
      if (plan.ops.length > 0) {
        warnings = await executeFolderOps(plan.ops, (done, total) => {
          if (onProgress) onProgress({ phase: 'removing the pack (' + done + ' of ' + total + ')' });
        }, sleepDevice);
      }
      return { deleted: plan.deleted, restored: plan.restored, warnings: warnings };
    }

    function dataUrl(name) {
      return '/download?path=' + encodeURIComponent(api.dir + '/data/' + name);
    }
    async function refreshDataFiles() {
      const files = await listDir(api.dir + '/data');
      const list = [];
      for (const f of files) {
        if (f.isDirectory) continue;
        if (!isValidDataFileName(f.name)) continue;
        list.push({ name: f.name, size: f.size || 0 });
      }
      list.sort(fileOrder);
      state.dataFiles = list;
    }

    // --- config persistence ---------------------------------------------------
    async function loadConfig() {
      try {
        const r = await fetch(api.pluginFile('config.json'));
        if (r.ok) Object.assign(state.config, JSON.parse(await r.text()));
      } catch (e) { /* first run */ }
    }
    function saveConfig() {
      // api.writeFile is asynchronous: a synchronous try/catch cannot see
      // its rejection (an unhandled promise rejection instead). Chain the
      // call so both synchronous throws and async failures are reported.
      Promise.resolve()
        .then(() => api.writeFile(api.dir + '/config.json', bytesToBase64(new TextEncoder().encode(JSON.stringify(state.config)))))
        .catch((e) => console.warn('tsume-sleep: config save failed', e));
    }

    // --- generation -------------------------------------------------------------
    function renderOpts() {
      return { showSolution: !!state.config.showSolution };
    }
    function chosenScreen() {
      return screenSize(state.config.screen === 'auto' ? screenForDevice(state.device) : state.config.screen);
    }

    // files: list of data file names to include. Returns
    // {problems, skipped: [{file, skipped}]} — one entry per file that had
    // non-blank unparseable lines.
    async function pickProblems(files, count, onProgress) {
      files = (files || []).filter((n) => typeof n === 'string' && n.length > 0);
      if (files.length === 0) throw new Error('no problem packs selected — tick at least one pack');
      const available = pickSources(state.dataFiles, files);
      // Sample every file once with a reservoir as large as the whole pack:
      // no file's share can exceed `count`, so trimming any file's sample to
      // a smaller share keeps it a uniform sample of that file. Weighting the
      // shares by the true per-file problem counts (the reservoirs' totals,
      // not the capped sample sizes) keeps the mix proportional to pack size
      // (see allocateProportional) instead of over-representing small packs
      // and stranding quota when one runs dry. A quota never exceeds a file's
      // sample: quotas are capped at each file's size and at `count`, and the
      // sample holds min(size, count) items.
      const sampled = [];
      const skipped = [];
      for (const a of available) {
        onProgress({ file: a.name, received: 0, totalBytes: 0, problems: 0, phase: 'reading ' + a.name });
        const got = await sampleProblems(dataUrl(a.name), count, (p) => {
          onProgress(Object.assign({ file: a.name }, p, { phase: 'reading ' + a.name }));
        });
        sampled.push(got);
        if (got.skipped > 0) skipped.push({ file: a.name, skipped: got.skipped });
      }
      const quotas = allocateProportional(sampled.map((got) => got.total), count);
      const problems = [];
      for (let i = 0; i < sampled.length; i++) {
        if (quotas[i] > 0) problems.push.apply(problems, shuffle(sampled[i].items.slice()).slice(0, quotas[i]));
      }
      // Fit the pool to the pack size: shuffle and trim, never pad — a
      // shortfall yields a smaller pack, generated safely before any sleep
      // folder is touched (see fitPool).
      return { problems: fitPool(problems, count), skipped: skipped };
    }

    // holdBusy: when true, generate() leaves state.busy set after it
    // finishes so the caller can keep the flag across post-generation
    // housekeeping (generatePack saves config and prints the status line);
    // that caller then releases the flag in its own finally. Direct callers
    // ('fill' job) pass nothing and get the flag released here.
    async function generate(files, count, onProgress, onImage, holdBusy) {
      // Re-entrancy guard: a second generation (e.g. a 'fill' job arriving
      // while the UI's Generate pack is running) would interleave two runs
      // writing the same tsume-sleep-NN.bmp files. Reject instead.
      if (state.busy) throw new Error('tsume-sleep is busy — wait for the running generation to finish');
      count = clampPackSize(count);
      state.busy = true;
      try {
        // Sample the problems BEFORE touching any folders: if a pack fails
        // to read (HTTP error, bad custom pack), the user's sleep folders
        // are still exactly where they were. Moving folders to backups
        // first and then failing would leave the screens apparently "gone"
        // with nothing in the error message pointing at the backups.
        const picked = await pickProblems(files, count, onProgress);
        const problems = picked.problems;
        // Now move the user's sleep folders out of the way, so the first
        // image write creates a fresh /.sleep/ holding nothing but the pack.
        const prep = await prepareSleepFolders(onProgress);
        const screen = chosenScreen();
        const canvas = document.createElement('canvas');
        for (let i = 0; i < problems.length; i++) {
          const ctx = renderToCanvas(canvas, screen.w, screen.h, problems[i], renderOpts());
          const rgba = ctx.getImageData(0, 0, screen.w, screen.h).data;
          const bmp = encodeMonoBmp(rgba, screen.w, screen.h);
          onProgress({ phase: 'writing image ' + (i + 1) + ' of ' + problems.length });
          await api.writeFile(SLEEP_DIR + '/' + packFileName(i), bytesToBase64(bmp));
          if (onImage && i === 0) onImage(problems[0], ctx, screen);
        }
        return { problems: problems, prep: prep, skipped: picked.skipped };
      } finally {
        if (!holdBusy) state.busy = false;
      }
    }

    function checkedFiles() {
      return state.dataFiles.map((f) => f.name).filter((n) => state.config.files[n]);
    }

    async function generatePack() {
      if (state.busy) return;
      const files = checkedFiles();
      if (files.length === 0) {
        err('Tick at least one problem pack.');
        return;
      }
      // state.busy is set by generate() itself; we pass holdBusy so it stays
      // set through the saveConfig + status line below and is released in
      // the finally — no window where a second click is accepted.
      statusLine.textContent = '';
      statusLine.style.color = '';
      const count = clampPackSize(state.config.packSize);
      try {
        const result = await generate(files, count, (p) => {
          if (p && p.phase) {
            let msg = p.phase;
            if (p.totalBytes) msg += ' — ' + (p.received / 1048576).toFixed(1) + ' MB / ' + (p.totalBytes / 1048576).toFixed(1) + ' MB, ' + p.problems + ' problems read';
            busyMsg(msg + ' …');
          }
        }, showPreview, /* holdBusy */ true);
        saveConfig();
        const problems = result.problems;
        let msg = 'Wrote ' + problems.length + ' image' + (problems.length === 1 ? '' : 's') + ' to /.sleep/ (tsume-sleep-01.bmp … ' + packFileName(problems.length - 1) + ').';
        if (problems.length < count) {
          msg += ' The selected pack(s) held fewer valid puzzles than the requested pack size of ' + count + '. ';
        }
        if (result.prep.backedUp.length > 0) {
          msg += ' Your existing sleep folders were backed up: ' +
            result.prep.backedUp.map((p) => p.from + '/ → ' + p.to + '/').join(', ') + '.';
        }
        if (result.prep.warnings.length > 0) msg += ' ' + result.prep.warnings.join(' ');
        if (result.skipped.length > 0) {
          msg += ' Skipped ' + result.skipped.map(function (s) {
            return s.skipped + (s.skipped === 1 ? ' unparseable line in ' : ' unparseable lines in ') + s.file;
          }).join('; ') + '.';
        }
        ok(msg);
      } catch (e) {
        err('Generate failed: ' + (e && e.message || e));
      } finally {
        state.busy = false;
      }
    }

    async function cleanUp() {
      if (state.busy) return;
      state.busy = true;
      try {
        const r = await deletePack((msg) => busyMsg(msg + ' …'));
        let msg = r.deleted > 0
          ? 'Deleted ' + r.deleted + ' image' + (r.deleted === 1 ? '' : 's') + ' from /sleep/ and /.sleep/.'
          : 'No tsume-sleep images found in /sleep/ or /.sleep/.';
        if (r.restored.length > 0) {
          msg += ' Backups restored: ' + r.restored.map((p) => p.from + '/ → ' + p.to + '/').join(', ') + '.';
        }
        if (r.warnings.length > 0) msg += ' ' + r.warnings.join(' ');
        ok(msg);
      } catch (e) {
        err('Delete failed: ' + (e && e.message || e));
      } finally {
        state.busy = false;
      }
    }

    // --- preview -----------------------------------------------------------------
    const previewNormal = el('canvas', { style: 'border:1px solid #999; max-width:220px' });
    const previewFlipped = el('canvas', { style: 'border:1px solid #999; max-width:220px' });
    function showPreview(problem, ctx, screen) {
      // ctx still holds the anti-aliased page; threshold a copy for the flip.
      const flipped = el('canvas', null, null);
      flipped.width = screen.w;
      flipped.height = screen.h;
      const fctx = flipped.getContext('2d');
      fctx.translate(screen.w, screen.h);
      fctx.rotate(Math.PI);
      fctx.drawImage(ctx.canvas, 0, 0);
      thresholdCanvas(fctx, screen.w, screen.h);
      previewNormal.width = screen.w;
      previewNormal.height = screen.h;
      const nctx = previewNormal.getContext('2d');
      nctx.drawImage(ctx.canvas, 0, 0);
      thresholdCanvas(nctx, screen.w, screen.h);
      previewFlipped.width = screen.w;
      previewFlipped.height = screen.h;
      previewFlipped.getContext('2d').drawImage(flipped, 0, 0);
      document.getElementById('tsm-preview-wrap').hidden = false;
    }

    // --- job queue actions (POST /api/plugin-jobs) --------------------------------
    api.registerAction('fill', function (args) {
      let files = null;
      if (args && Array.isArray(args.files)) {
        files = args.files.map(String).filter((n) => n.length > 0);
      } else if (args && (Array.isArray(args.types) || args.type != null)) {
        // Legacy mate-length selection: every file whose inferred length matches.
        const lens = (Array.isArray(args.types) ? args.types : [args.type]).map(Number)
          .filter((t) => t >= 3 && t <= 13 && t % 2 === 1);
        files = state.dataFiles.map((f) => f.name).filter((n) => {
          const len = inferMateLength(n);
          return len !== null && lens.indexOf(len) !== -1;
        });
      }
      if (!files || files.length === 0) files = checkedFiles();
      const count = clampPackSize(args && args.count != null ? args.count : state.config.packSize);
      return generate(files, count, function () { /* no progress UI needed */ }).then(function (result) {
        return { written: result.problems.length, backedUp: result.prep.backedUp, skipped: result.skipped };
      });
    });
    api.registerAction('clean', async function () {
      if (state.busy) throw new Error('tsume-sleep is busy — wait for the running generation to finish');
      state.busy = true;
      try {
        const r = await deletePack();
        return { deleted: r.deleted, restored: r.restored, warnings: r.warnings };
      } finally {
        state.busy = false;
      }
    });

    // --- UI ------------------------------------------------------------------------
    const fileCheckboxes = {};
    function fileCheckbox(f) {
      // A file with no stored selection yet (e.g. a freshly imported pack)
      // is enabled by default.
      const checked = state.config.files[f.name] === undefined ? true : !!state.config.files[f.name];
      state.config.files[f.name] = checked;
      const cb = el('input', { type: 'checkbox' }, null);
      cb.checked = checked;
      cb.addEventListener('change', function () {
        state.config.files[f.name] = cb.checked;
        saveConfig();
      });
      fileCheckboxes[f.name] = cb;
      return el('label', { style: 'margin-right:12px' }, [cb, ' ' + f.name.replace(/\.(solutions|csv)$/i, '')]);
    }

    const fileRow = el('p', {}, null);
    // One checkbox per data file in data/, named after the file.
    function rebuildFileCheckboxes() {
      fileRow.replaceChildren();
      for (const k in fileCheckboxes) delete fileCheckboxes[k];
      if (state.dataFiles.length === 0) {
        // appendChild() throws on a bare string — wrap it in a text node.
        fileRow.appendChild(el('span', { text: 'No problem packs found. Put .solutions files into the data/ subfolder of this plugin (see the readme) or import one below.' }));
        return;
      }
      for (const f of state.dataFiles) fileRow.appendChild(fileCheckbox(f));
    }

    const packInput = el('input', { type: 'number', min: String(MIN_PACK), max: String(MAX_PACK), style: 'width:5em' }, null);
    packInput.value = String(state.config.packSize);
    packInput.addEventListener('change', function () {
      state.config.packSize = clampPackSize(packInput.value);
      packInput.value = String(state.config.packSize);
      saveConfig();
    });

    const showSolutionChk = el('input', { type: 'checkbox' }, null);
    showSolutionChk.checked = !!state.config.showSolution;
    showSolutionChk.addEventListener('change', function () { state.config.showSolution = showSolutionChk.checked; saveConfig(); });

    const screenSelect = el('select', null, null);
    const autoOpt = el('option', { value: 'auto', text: 'Auto (detect from device)' }, null);
    screenSelect.appendChild(autoOpt);
    for (const key of Object.keys(SCREENS)) {
      screenSelect.appendChild(el('option', { value: key, text: key + ' — ' + SCREENS[key].hint }, null));
    }
    screenSelect.value = state.config.screen || 'auto';
    screenSelect.addEventListener('change', function () {
      state.config.screen = screenSelect.value;
      saveConfig();
    });

    // --- data import (URL download or local file upload) -----------------
    // The firmware caps one /api/plugin-fs upload at 256 KB; larger files
    // must come through fetchToSd (URL import), which resumes in segments.
    const MAX_LOCAL_UPLOAD = 256 * 1024;

    function dataNameFrom(name) {
      return (name || 'import.solutions').replace(/[^A-Za-z0-9._-]/g, '_');
    }
    async function afterDataImport(name) {
      ok('Saved data/' + name + '.');
      await refreshDataFiles();
      rebuildFileCheckboxes();
      saveConfig();
    }

    const urlInput = el('input', { type: 'url', placeholder: 'https://…/sente-mate3.solutions', style: 'width:24em' }, null);
    const urlButton = button('Download to data/', function () {
      const url = urlInput.value.trim();
      if (!url || state.busy) return;
      let name;
      try {
        name = new URL(url, location.origin).pathname.split('/').filter(Boolean).pop();
      } catch (e) {
        name = null;
      }
      name = dataNameFrom(name);
      busyMsg('Downloading ' + name + ' — the device fetches this at Wi-Fi speed, large files take a while …');
      api.fetchToSd(url, api.dir + '/data/' + name, {})
        .then(function () {
          urlInput.value = '';
          return afterDataImport(name);
        })
        .catch(function (e) {
          err('Download failed: ' + (e && e.message || e));
        });
    });

    const fileInput = el('input', { type: 'file', accept: '.solutions,.csv', style: 'max-width:16em' }, null);
    const fileButton = button('Upload to data/', async function () {
      const f = fileInput.files && fileInput.files[0];
      if (!f || state.busy) return;
      const name = dataNameFrom(f.name);
      if (!isValidDataFileName(name)) {
        err('Unsupported file ' + f.name + ' — use a .solutions or .csv file.');
        return;
      }
      if (f.size > MAX_LOCAL_UPLOAD) {
        err('File too large to upload (' + (f.size / 1048576).toFixed(1) + ' MB, max ' + (MAX_LOCAL_UPLOAD / 1024) + ' KB) — use the URL import for large files.');
        return;
      }
      state.busy = true;
      busyMsg('Uploading ' + name + ' …');
      try {
        const bytes = new Uint8Array(await f.arrayBuffer());
        await api.writeFile(api.dir + '/data/' + name, bytesToBase64(bytes));
        fileInput.value = '';
        await afterDataImport(name);
      } catch (e) {
        err('Upload failed: ' + (e && e.message || e));
      } finally {
        state.busy = false;
      }
    });

    const previewWrap = el('div', { id: 'tsm-preview-wrap', style: 'margin-top:10px' }, [
      el('p', { text: 'Preview — left as shown on the e-paper, right with the device flipped (solution reads normally):' }, null),
      el('div', { style: 'display:flex; gap:12px' }, [
        el('div', null, [el('p', { text: 'as shown' }), previewNormal]),
        el('div', null, [el('p', { text: 'device flipped' }), previewFlipped])
      ])
    ]);
    previewWrap.hidden = true;

    const genButton = button('Generate pack', generatePack, 'margin-top:8px');
    const delButton = button('Delete pack & restore backups', cleanUp, 'margin-top:8px; margin-left:8px');

    const sleepBmpWarn = el('p', { style: 'color:#a00' }, null);
    sleepBmpWarn.hidden = true;
    const customWarn = el('p', { style: 'color:#a00' }, null);
    customWarn.hidden = true;

    container.appendChild(el('h2', { text: 'tsume shogi sleep screen' }, null));
    container.appendChild(el('p', {}, [
      'Random tsumeshogi problems as sleep screen images. The solution is printed ',
      el('i', { text: 'upside down' }, null),
      ' at the bottom — flip the device over to read it. Images go to /.sleep/, which the reader cycles through as the Custom sleep screen.'
    ], null));
    container.appendChild(el('p', { style: 'color:#555; font-size:0.92em' }, [
      'Your own sleep screens are kept: before a pack is written, existing ',
      el('code', { text: '.sleep/' }, null), el('code', { text: 'sleep/' }, null), el('code', { text: '.sleep-overlay/' }, null),
      ' or ', el('code', { text: 'sleep-overlay/' }, null),
      ' folders that still contain other files are moved to ',
      el('code', { text: '.sleep_backup/' }, null), el('code', { text: 'sleep_backup/' }, null), el('code', { text: '.sleep-overlay_backup/' }, null),
      ' or ', el('code', { text: 'sleep-overlay_backup/' }, null),
      ' — nothing in them is deleted. Deleting the pack moves those ',
      el('code', { text: '_backup' }, null),
      ' folders back to their original names.'
    ], null));
    container.appendChild(fileRow);
    container.appendChild(el('p', {}, [
      'Pack size: ', packInput, '  (1–' + MAX_PACK + ' images)'
    ], null));
    container.appendChild(el('p', {}, [
      el('label', null, [showSolutionChk, ' show solution (upside down)'])
    ], null));
    container.appendChild(el('p', {}, [el('label', null, ['Screen: ', screenSelect])], null));
    container.appendChild(el('p', { style: 'margin-top:8px' }, [
      'Import data: ', urlInput, ' ', urlButton
    ], null));
    container.appendChild(el('p', { style: 'margin-top:8px' }, [
      'Upload from computer: ', fileInput, ' ', fileButton
    ], null));
    container.appendChild(sleepBmpWarn);
    container.appendChild(customWarn);
    container.appendChild(el('p', null, [genButton, delButton]));
    container.appendChild(previewWrap);
    container.appendChild(statusLine);

    // --- startup -----------------------------------------------------------------
    (async function init() {
      await loadConfig();
      state.config.packSize = clampPackSize(state.config.packSize);
      try {
        const status = await getStatus();
        state.device = status ? status.device : null;
        if (state.device) {
          container.insertBefore(
            el('p', { text: 'Detected device: ' + state.device + (state.config.screen === 'auto' ? ' — screen ' + SCREENS[screenForDevice(state.device)].w + '×' + SCREENS[screenForDevice(state.device)].h : '') }, null),
            container.firstChild.nextSibling
          );
        }
      } catch (e) { /* offline preview */ }
      packInput.value = String(state.config.packSize);
      screenSelect.value = state.config.screen || 'auto';
      try {
        await refreshDataFiles();
        state.config.files = normalizeFileSelections(state.config, state.dataFiles);
        delete state.config.types; // legacy per-length selection
        delete state.config.type; // legacy radio setting
        delete state.config.dataFiles; // legacy per-length file picks
      } catch (e) {
        err('Could not list data files: ' + (e && e.message || e));
      }
      rebuildFileCheckboxes();
      try {
        const rootFiles = await listDir('/');
        state.sleepBmp = rootFiles.some((f) => f.name === 'sleep.bmp');
        if (state.sleepBmp) {
          sleepBmpWarn.textContent = 'A /sleep.bmp file exists: the reader always shows it instead of the pack images in /.sleep/. Delete or rename it in the file manager to use the pack.';
          sleepBmpWarn.hidden = false;
        }
        const sleepScreen = await getSleepScreenSetting();
        if (sleepScreen !== null && Number(sleepScreen) !== 2) {
          const fix = button('Set sleep screen to Custom', function () {
            setSleepScreenSetting(2).then(function () {
              ok('Sleep screen set to Custom. The pack appears the next time the reader sleeps.');
              customWarn.hidden = true;
            }).catch(function (e) {
              err('Could not change the setting: ' + (e && e.message || e));
            });
          });
          customWarn.append('The sleep screen is not set to Custom, so the pack will not be shown. ', fix);
          customWarn.hidden = false;
        }
      } catch (e) { /* settings unavailable */ }
    })();

    // Keep the plugin page responsive while a job runs: the job queue does not
    // need the page to re-render, it only needs this script loaded.
  });
})();
