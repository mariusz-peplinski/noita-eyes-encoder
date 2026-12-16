# Noita eye message encoder

Write any text as a Noita eye message, or read one back.

**Page: https://mariusz-peplinski.github.io/noita-eyes-encoder/**

- **Encode:** type text and get the eyes as an image, laid out as the game draws them (1x, 2x or 4x, copy or download), and the same message as a list of numbers.
- **Decode:** paste the numbers and get the text. An image made by this page can be pasted, dropped or uploaded instead.

Everything runs in the browser. No build step and no dependencies.

## The cipher

The game's nine eye messages use an 83-card deck. The slot of a card stands for a character, and the card in that slot is what gets written.

1. Start with cards 0 to 82 in order and shuffle them with a backwards Fisher-Yates shuffle driven by the Park-Miller generator (seed `234899046`, index `round(i * s / 2147483647)`).
2. For each character, write the card in the character's slot.
3. Move the last card of the deck into that slot, cut the deck into 41 and 42 cards and interleave the halves, starting with the longer one.
4. Start every message with a fresh deck.

Each written card is a number from 0 to 82, drawn as three eyes (base 5: centre, up, right, down, left). Two numbers `abc` and `def` fill a pair of triangles across two staggered rows:

```text
a b f
 c e d
```

A row holds 39 eyes, so 26 numbers fill a pair of rows.

## Characters

| Slot, from 0 | Character |
| --- | --- |
| 0-25 | `z` down to `a` |
| 26, 27, 28 | period, comma, space |
| 33 | question mark |
| 47-72 | `A` to `Z` |
| 73-82 | `0` to `9` |

The game's messages use only these 40 slots, so the characters of the other slots (29-32 and 34-46) are unknown. The decoder shows such a slot as `{30}`, and the encoder accepts the same form.

## Reading images

The decoder reads images made by this page at any whole-number zoom. It finds the plain background, measures the zoom from the pixel runs and matches each eye against the five eye shapes. It is not meant for screenshots of the game, photos, or images that were resized or saved as JPEG.

## Tests

```sh
node test/test.js
```

The test encrypts the nine messages of the game and compares the result with the game's own numbers and eye rows (`test/game.json`), then checks that images at several zooms read back to the same text.

## Credits

- The seed `234899046` was first published by Chase Brower ([camelCase12/noita-brief](https://github.com/camelCase12/noita-brief)).
- The full method, including the deck update and the alphabet, is from [Amon0x/noita-eyes](https://github.com/Amon0x/noita-eyes).
- Both build on years of research by the Noita eye community, collected in [Lymm's wiki](https://github.com/Lymm37/eye-messages/wiki).
- Noita and the eye glyphs are by Nolla Games. This is an unofficial fan tool.
