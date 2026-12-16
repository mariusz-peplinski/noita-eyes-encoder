// node test/test.js
const assert = require('assert');
const E = require('../eyes.js');
const game = require('./game.json');

// The nine messages of the game: text -> symbols -> eye rows, and back.
for (const m of game) {
  const symbols = E.encode(m.text);
  assert.deepStrictEqual(symbols, m.symbols, m.name + ': symbols');
  const rows = E.symbolsToRows(symbols);
  assert.deepStrictEqual(rows.map(r => r.join('')), m.rows, m.name + ': eye rows');
  assert.deepStrictEqual(E.rowsToSymbols(rows), m.symbols, m.name + ': rows back to symbols');
  assert.strictEqual(E.decode(m.symbols), m.text, m.name + ': decode');
}

// Images: every zoom, single and several messages, short and odd lengths.
const texts = ['a', 'ab', 'abc', 'Hello, world.', game[0].text, game[4].text, '{30}{46} x'];
const sets = texts.map(t => [t]).concat([texts, game.map(m => m.text)]);
let images = 0;
for (const set of sets) {
  const symbols = set.map(E.encode);
  for (const scale of [1, 2, 3, 4]) for (const theme of ['white', 'black', 'transparent']) {
    const img = E.render(symbols.map(s => E.symbolsToRows(s)), scale, theme);
    const back = E.readImage(img).map(E.rowsToSymbols);
    assert.deepStrictEqual(back, symbols, 'image round trip at ' + scale + 'x: ' + JSON.stringify(set).slice(0, 60));
    assert.deepStrictEqual(back.map(E.decode), set);
    images++;
  }
}

// A different background and ink colour (for example an inverted copy) still reads.
{
  const symbols = [E.encode(game[1].text)];
  const img = E.render(symbols.map(s => E.symbolsToRows(s)), 2);
  for (let i = 0; i < img.data.length; i += 4) for (let k = 0; k < 3; k++) img.data[i + k] = 255 - img.data[i + k];
  assert.deepStrictEqual(E.readImage(img).map(E.rowsToSymbols), symbols);
}

// Spacing as in the game: rows 7 px apart, eyes 12 px apart, second row shifted by 6.
{
  const img = E.render([E.symbolsToRows(E.encode(game[0].text))], 1);
  assert.deepStrictEqual([img.width, img.height], [6 + 38 * 12 + 11 + 8, 8 * 7 + 8]);
}

// Input checks.
assert.throws(() => E.encode('café!'), /Unsupported/);
assert.throws(() => E.parseNumbers('1 2 83'), /0 to 82/);
assert.deepStrictEqual(E.parseNumbers('50, 66 5\n\n80 66'), [[50, 66, 5], [80, 66]]);
assert.throws(() => E.readImage({ width: 4, height: 4, data: new Uint8ClampedArray(64) }));

console.log('ok: 9 game messages, ' + images + ' image round trips');
