/* Noita eye messages: cipher, eye layout, image rendering and image reading.
   No dependencies. Works in a browser (window.NoitaEyes) and in Node (require). */
(function (root) {
  'use strict';

  // ---------------------------------------------------------------- cipher

  var N = 83;
  var SEED = 234899046;
  var MOD = 2147483647;

  // Starting deck: cards 0..82 through a backwards Fisher-Yates shuffle
  // driven by the Park-Miller generator.
  function initialDeck() {
    var d = [];
    for (var k = 0; k < N; k++) d.push(k);
    var s = SEED;
    for (var i = N - 1; i > 0; i--) {
      s = (16807 * s) % MOD; // stays below 2^53
      var j = Math.round((i * s) / MOD);
      var t = d[i]; d[i] = d[j]; d[j] = t;
    }
    return d;
  }

  // After each character: the last card moves into the slot that was used,
  // then the two halves are interleaved, starting with the longer half.
  function step(d, p) {
    d.splice(p, 0, d.pop());
    var out = new Array(N);
    for (var k = 0; k < 42; k++) out[2 * k] = d[41 + k];
    for (k = 0; k < 41; k++) out[2 * k + 1] = d[k];
    return out;
  }

  // Slot -> character. 40 of the 83 slots are known from the game's messages.
  var SLOT_CHAR = new Array(N).fill(null);
  var CHAR_SLOT = {};
  (function () {
    var lower = 'zyxwvutsrqponmlkjihgfedcba';
    var upper = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    var i;
    for (i = 0; i < 26; i++) SLOT_CHAR[i] = lower[i];
    SLOT_CHAR[26] = '.'; SLOT_CHAR[27] = ','; SLOT_CHAR[28] = ' '; SLOT_CHAR[33] = '?';
    for (i = 0; i < 26; i++) SLOT_CHAR[47 + i] = upper[i];
    for (i = 0; i < 10; i++) SLOT_CHAR[73 + i] = String(i);
    for (i = 0; i < N; i++) if (SLOT_CHAR[i] !== null) CHAR_SLOT[SLOT_CHAR[i]] = i;
  })();

  // Text -> slots. "{n}" stands for slot n, for the slots with no known character.
  function textToSlots(text) {
    var slots = [], bad = [];
    for (var i = 0; i < text.length; i++) {
      var ch = text[i];
      if (ch === '{') {
        var m = /^\{(\d{1,2})\}/.exec(text.slice(i, i + 4));
        if (m && Number(m[1]) < N) { slots.push(Number(m[1])); i += m[0].length - 1; continue; }
      }
      if (Object.prototype.hasOwnProperty.call(CHAR_SLOT, ch)) slots.push(CHAR_SLOT[ch]);
      else if (bad.indexOf(ch) < 0) bad.push(ch);
    }
    if (bad.length) {
      var e = new Error('Unsupported characters: ' + bad.map(function (c) { return JSON.stringify(c); }).join(' '));
      e.unsupported = bad;
      throw e;
    }
    return slots;
  }

  function encode(text) {
    var d = initialDeck();
    return textToSlots(text).map(function (p) {
      var card = d[p];
      d = step(d, p);
      return card;
    });
  }

  function decode(symbols) {
    var d = initialDeck(), out = '';
    symbols.forEach(function (c) {
      var p = d.indexOf(c);
      if (p < 0) throw new Error('Not a symbol (0-82): ' + c);
      out += SLOT_CHAR[p] === null ? '{' + p + '}' : SLOT_CHAR[p];
      d = step(d, p);
    });
    return out;
  }

  // ---------------------------------------------------------------- layout

  var PER_ROW = 26; // symbols per pair of rows = 39 eyes per row, as in the game

  // Each symbol is three eyes (base 5). Two symbols fill a pair of triangles:
  //     a b f
  //      c e d        symbols abc and def
  function symbolsToRows(symbols, perRow) {
    perRow = perRow || PER_ROW;
    var rows = [];
    for (var s = 0; s < symbols.length; s += perRow) {
      var up = [], low = [];
      symbols.slice(s, s + perRow).forEach(function (v, t) {
        var a = Math.floor(v / 25), b = Math.floor(v / 5) % 5, c = v % 5;
        if (t % 2 === 0) { up.push(a, b); low.push(c); }
        else { low.push(b, a); up.push(c); }
      });
      rows.push(up, low);
    }
    return rows;
  }

  function rowsToSymbols(rows) {
    if (rows.length % 2) throw new Error('Odd number of eye rows');
    var symbols = [];
    for (var r = 0; r < rows.length; r += 2) {
      var up = rows[r], low = rows[r + 1], total = up.length + low.length;
      var k = total / 3;
      if (total % 3 || up.length !== Math.ceil(3 * k / 2)) throw new Error('Eye rows ' + (r + 1) + '-' + (r + 2) + ' do not form whole triangles');
      for (var t = 0; t < k; t++) {
        var m = 3 * Math.floor(t / 2);
        symbols.push(t % 2 === 0
          ? up[m] * 25 + up[m + 1] * 5 + low[m]
          : low[m + 2] * 25 + low[m + 1] * 5 + up[m + 2]);
      }
    }
    return symbols;
  }

  // ---------------------------------------------------------------- image

  // The game's five 11 x 7 eye masks: centre, up, right, down, left.
  var EYES = [
    ['....###....', '..##...##..', '.#...#...#.', '#...###...#', '.#...#...#.', '..##...##..', '....###....'],
    ['....###....', '..##.#.##..', '.#..###..#.', '#....#....#', '.#.......#.', '..##...##..', '....###....'],
    ['....###....', '..##...##..', '.#....#..#.', '#....###..#', '.#....#..#.', '..##...##..', '....###....'],
    ['....###....', '..##...##..', '.#.......#.', '#....#....#', '.#..###..#.', '..##.#.##..', '....###....'],
    ['....###....', '..##...##..', '.#..#....#.', '#..###....#', '.#..#....#.', '..##...##..', '....###....']
  ];
  // Spacing as in the game's wall of eyes: 1 px between eyes, rows touch, every
  // second row is shifted by half an eye.
  var EW = 11, EH = 7, DX = 12, DY = 7, SHIFT = 6, MARGIN = 4, GAP_ROWS = 2;
  var THEMES = {
    white: { bg: [255, 255, 255, 255], fg: [0, 0, 0, 255] },
    black: { bg: [0, 0, 0, 255], fg: [255, 255, 255, 255] },
    transparent: { bg: [0, 0, 0, 0], fg: [0, 0, 0, 255] }
  };

  // messages: one list of eye rows per message. Returns {width, height, data} (RGBA).
  // Every eye pixel is drawn as a scale x scale block, so no size is a resized copy.
  function render(messages, scale, theme) {
    scale = scale || 1;
    var BG = THEMES[theme || 'white'].bg, FG = THEMES[theme || 'white'].fg;
    var all = [];
    messages.forEach(function (rows, i) {
      if (i) for (var g = 0; g < GAP_ROWS; g++) all.push([]);
      rows.forEach(function (r) { all.push(r); });
    });
    var w1 = 0;
    all.forEach(function (r, i) {
      if (r.length) w1 = Math.max(w1, (i % 2) * SHIFT + (r.length - 1) * DX + EW);
    });
    var h1 = all.length ? (all.length - 1) * DY + EH : 0;
    var W = (w1 + 2 * MARGIN) * scale, H = (h1 + 2 * MARGIN) * scale;
    var data = new Uint8ClampedArray(W * H * 4);
    for (var q = 0; q < W * H; q++) {
      data[4 * q] = BG[0]; data[4 * q + 1] = BG[1]; data[4 * q + 2] = BG[2]; data[4 * q + 3] = BG[3];
    }
    all.forEach(function (r, i) {
      r.forEach(function (dir, c) {
        var x0 = MARGIN + (i % 2) * SHIFT + c * DX, y0 = MARGIN + i * DY;
        for (var y = 0; y < EH; y++) for (var x = 0; x < EW; x++) {
          if (EYES[dir][y][x] !== '#') continue;
          for (var sy = 0; sy < scale; sy++) for (var sx = 0; sx < scale; sx++) {
            var o = 4 * (((y0 + y) * scale + sy) * W + (x0 + x) * scale + sx);
            data[o] = FG[0]; data[o + 1] = FG[1]; data[o + 2] = FG[2]; data[o + 3] = FG[3];
          }
        }
      });
    });
    return { width: W, height: H, data: data };
  }

  function gcd(a, b) { while (b) { var t = a % b; a = b; b = t; } return a; }

  // Reads an image made by render() at any whole-number zoom, with any plain
  // background. Returns one list of eye rows per message.
  function readImage(img) {
    var W = img.width, H = img.height, px = img.data;
    var fail = function () {
      return new Error('Could not read eyes from this image. It must be an unscaled image made by this page.');
    };
    var ink = new Uint8Array(W * H);
    var x, y, i;
    for (i = 0; i < W * H; i++) {
      var o = 4 * i;
      ink[i] = Math.abs(px[o] - px[0]) + Math.abs(px[o + 1] - px[1]) + Math.abs(px[o + 2] - px[2]) + Math.abs(px[o + 3] - px[3]) > 96 ? 1 : 0;
    }
    var x0 = W, y0 = H, x1 = -1, y1 = -1, g = 0;
    for (y = 0; y < H; y++) {
      var run = 0;
      for (x = 0; x <= W; x++) {
        if (x < W && ink[y * W + x]) {
          run++;
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        } else if (run) { g = gcd(g, run); run = 0; }
      }
    }
    if (x1 < 0 || !g) throw fail();
    var scale = g;
    var w1 = (x1 - x0 + 1) / scale, h1 = (y1 - y0 + 1) / scale;
    if (w1 % 1 || h1 % 1 || h1 < 2 * EH) throw fail();
    var half = Math.floor(scale / 2);
    var at = function (cx, cy) { // 1x pixel inside the bounding box
      if (cx < 0 || cy < 0 || cx >= w1 || cy >= h1) return 0;
      return ink[(y0 + cy * scale + half) * W + x0 + cx * scale + half];
    };
    var nRows = Math.round((h1 - EH) / DY) + 1;
    if ((nRows - 1) * DY + EH !== h1) throw fail();
    var rows = [];
    for (var r = 0; r < nRows; r++) {
      var row = [], blanks = 0;
      for (var c = 0; (r % 2) * SHIFT + c * DX + EW <= w1; c++) {
        var cx = (r % 2) * SHIFT + c * DX, cy = r * DY;
        var best = -1, bestErr = 1e9, count = 0;
        for (var d = 0; d < 5; d++) {
          var err = 0;
          for (y = 1; y < EH - 1; y++) for (x = 0; x < EW; x++) {
            var v = at(cx + x, cy + y);
            if (d === 0) count += v;
            if (v !== (EYES[d][y][x] === '#' ? 1 : 0)) err++;
          }
          if (err < bestErr) { bestErr = err; best = d; }
        }
        if (count === 0) { blanks++; continue; }
        if (bestErr > 1 || blanks) throw fail();
        row.push(best);
      }
      rows.push(row);
    }
    var messages = [], cur = null;
    rows.forEach(function (row, r) {
      if (!row.length) { cur = null; return; }
      if (!cur) {
        if (r % 2) throw fail();
        cur = [];
        messages.push(cur);
      }
      cur.push(row);
    });
    return messages;
  }

  // ---------------------------------------------------------------- text forms

  function splitMessages(text) {
    return text.split(/\r?\n/).filter(function (l) { return l.length > 0; });
  }

  function parseNumbers(text) {
    return text.split(/\r?\n/).map(function (line) {
      return line.split(/[\s,;]+/).filter(Boolean).map(function (tok) {
        if (!/^\d+$/.test(tok) || Number(tok) >= N) throw new Error('Not a number from 0 to 82: ' + tok);
        return Number(tok);
      });
    }).filter(function (m) { return m.length > 0; });
  }

  var api = {
    initialDeck: initialDeck, encode: encode, decode: decode,
    symbolsToRows: symbolsToRows, rowsToSymbols: rowsToSymbols,
    render: render, readImage: readImage,
    splitMessages: splitMessages, parseNumbers: parseNumbers,
    SLOT_CHAR: SLOT_CHAR, PER_ROW: PER_ROW
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.NoitaEyes = api;
})(typeof self !== 'undefined' ? self : this);
