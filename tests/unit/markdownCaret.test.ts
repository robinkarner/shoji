// r13-u1 (U-E1, Anforderung 1): a click into read Markdown writes at that place – the point's rendered context (the DOM text
// before and after it) is found in the source, marks and hidden parts do not count; natively the share of the card's height
// gives the paragraph start.

import { describe, expect, it } from 'vitest';

import { caretFromFraction, caretFromPoint, caretFromRendered, isRenderedKey, renderedKeyAt, type RenderedPoint, rowOfPoint } from '../../src/core/domain/markdownCaret';

/**
 * The rendered text of `shown` split at „|“ (the clicked point) – the DOM text of the read card joins blocks without a separator,
 * written here as they come; `lean` for a point at a block edge.
 */
function point(shown: string, lean?: RenderedPoint['lean']): RenderedPoint {
  const i = shown.indexOf('|');
  return { before: shown.slice(0, i), after: shown.slice(i + 1), lean };
}

/** The source with the caret shown as „|“. */
function caret(md: string, at: number | undefined): string {
  return at === undefined ? 'undefined' : `${md.slice(0, at)}|${md.slice(at)}`;
}

describe('caretFromRendered: plain text', () => {
  const md = 'Hallo Welt, und mehr Text.';

  it('a point between letters, after a space, before a comma: exactly there', () => {
    expect(caret(md, caretFromRendered(md, point('Hallo We|lt, und mehr Text.')))).toBe('Hallo We|lt, und mehr Text.');
    expect(caret(md, caretFromRendered(md, point('Hallo Welt, |und mehr Text.')))).toBe('Hallo Welt, |und mehr Text.');
    expect(caret(md, caretFromRendered(md, point('Hallo Welt|, und mehr Text.')))).toBe('Hallo Welt|, und mehr Text.');
    expect(caret(md, caretFromRendered(md, point('Hallo Welt,| und mehr Text.')))).toBe('Hallo Welt,| und mehr Text.');
  });

  it('start and end of the text', () => {
    expect(caretFromRendered(md, point('|Hallo Welt, und mehr Text.'))).toBe(0);
    expect(caretFromRendered(md, point('Hallo Welt, und mehr Text.|'))).toBe(md.length);
    expect(caretFromRendered('', point('|'))).toBe(0);
  });
});

describe('caretFromRendered: marks the reader does not show', () => {
  it('bold, italic, code and a heading marker', () => {
    const md = '# Titel\n\nEin **fettes** Wort und `code` hier.';
    expect(caret(md, caretFromRendered(md, point('TitelEin fet|tes Wort und code hier.')))).toBe('# Titel\n\nEin **fet|tes** Wort und `code` hier.');
    expect(caret(md, caretFromRendered(md, point('TitelEin fettes Wort und co|de hier.')))).toBe('# Titel\n\nEin **fettes** Wort und `co|de` hier.');
    expect(caret(md, caretFromRendered(md, point('Ti|telEin fettes Wort und code hier.')))).toBe('# Ti|tel\n\nEin **fettes** Wort und `code` hier.');
  });

  it('at a block edge the side of the point decides (the DOM joins blocks without a separator)', () => {
    const md = '# Titel\n\nAbsatz';
    expect(caret(md, caretFromRendered(md, point('Titel|Absatz', 'after')))).toBe('# Titel\n\n|Absatz');
    expect(caret(md, caretFromRendered(md, point('Titel|Absatz', 'before')))).toBe('# Titel|\n\nAbsatz');
  });

  it('list and task markers, list numbers and the „x“ of a ticked box are no text', () => {
    const md = '- [x] erledigt\n- [ ] offen\n1. eins\n2. zwei';
    expect(caret(md, caretFromRendered(md, point('erledigtof|feneinszwei')))).toBe('- [x] erledigt\n- [ ] of|fen\n1. eins\n2. zwei');
    expect(caret(md, caretFromRendered(md, point('erledigtoffeneinszw|ei')))).toBe('- [x] erledigt\n- [ ] offen\n1. eins\n2. zw|ei');
  });

  it("a link's address and an image are not text; the label is", () => {
    const md = 'Siehe [die Seite](https://beispiel.at/seite) und ![Bild](asset:abc) danach.';
    expect(caret(md, caretFromRendered(md, point('Siehe die Se|ite und  danach.')))).toBe('Siehe [die Se|ite](https://beispiel.at/seite) und ![Bild](asset:abc) danach.');
    expect(caret(md, caretFromRendered(md, point('Siehe die Seite und  da|nach.')))).toBe('Siehe [die Seite](https://beispiel.at/seite) und ![Bild](asset:abc) da|nach.');
  });

  it('a code fence shows its code, not its fence or language', () => {
    const md = 'Vor\n\n```js\nconst wert = 1;\n```\n\nNach';
    expect(caret(md, caretFromRendered(md, point('Vorconst we|rt = 1;Nach')))).toBe('Vor\n\n```js\nconst we|rt = 1;\n```\n\nNach');
  });

  it('a table: cells without the pipes; case does not count (an admonition renders its kind capitalised)', () => {
    const md = '| Name | Wert |\n| --- | --- |\n| Alpha | 12 |';
    expect(caret(md, caretFromRendered(md, point('NameWertAl|pha12')))).toBe('| Name | Wert |\n| --- | --- |\n| Al|pha | 12 |');
    expect(caret('> [!NOTE]\n> Text', caretFromRendered('> [!NOTE]\n> Text', point('No|teText')))).toBe('> [!NO|TE]\n> Text');
  });
});

describe('caretFromRendered: repeated words', () => {
  it('of equal contexts the one at the same share of the text wins', () => {
    const md = 'Punkt\n\nPunkt\n\nPunkt';
    expect(caret(md, caretFromRendered(md, point('PunktPun|ktPunkt')))).toBe('Punkt\n\nPun|kt\n\nPunkt');
    expect(caret(md, caretFromRendered(md, point('PunktPunktPun|kt')))).toBe('Punkt\n\nPunkt\n\nPun|kt');
  });

  it('a context not in the source gives undefined (the caller falls back to the height)', () => {
    expect(caretFromRendered('abc', point('xyz|uvw'))).toBeUndefined();
    expect(caretFromRendered('***', point('ab|c'))).toBeUndefined();
  });

  it('a long document: still exact (200 kB, the point in the last third)', () => {
    const para = (i: number) => `Absatz ${i} mit etwas Text und **Betonung** darin.`;
    const md = Array.from({ length: 4000 }, (_, i) => para(i)).join('\n\n');
    const shown = Array.from({ length: 4000 }, (_, i) => para(i).replace(/\*\*/g, '')).join('');
    const at = shown.indexOf('Absatz 3100 mit') + 'Absatz 31'.length;
    const c = caretFromRendered(md, { before: shown.slice(0, at), after: shown.slice(at) });
    expect(md.slice(c! - 9, c! + 4)).toBe('Absatz 3100 m'.slice(0, 13));
    expect(md.slice(c! - 9, c!)).toBe('Absatz 31');
  });
});

describe('caretFromFraction (native: share of the read card’s height)', () => {
  const md = 'eins\nzwei\n\ndrei\nvier';

  it('the paragraph start of that line; top 0, at or below the bottom the end', () => {
    expect(caretFromFraction(md, 0)).toBe(0);
    expect(caretFromFraction(md, -1)).toBe(0);
    expect(caretFromFraction(md, 0.3)).toBe(0);
    expect(caretFromFraction(md, 0.7)).toBe(md.indexOf('drei'));
    expect(caretFromFraction(md, 1)).toBe(md.length);
    expect(caretFromFraction(md, Number.NaN)).toBe(0);
  });
});

describe('caretFromPoint (r14-gl6, G-E15: where writing starts for a point of the read text box)', () => {
  const three = 'Eins\n\nZwei\n\nDrei';

  it('1 · below the drawn text: the end; at its bottom edge too', () => {
    expect(caretFromPoint(three, 120, 100)).toBe(three.length);
    expect(caretFromPoint(three, 100, 100)).toBe(three.length);
  });

  it('2 · above the text: the start', () => {
    expect(caretFromPoint(three, -4, 100)).toBe(0);
    expect(caretFromPoint(three, Number.NaN, 100)).toBe(0);
  });

  it('3 · one paragraph, the point at 50 %: its end, never its start (PW-3)', () => {
    const md = 'Milch, Brot, Kaffee';
    expect(caretFromPoint(md, 10, 20)).toBe(md.length);
    // the old rule rounded down to the paragraph's start
    expect(caretFromFraction(md, 0.5)).toBe(0);
  });

  it('4 · several paragraphs at 75 %: the end of the third (SYNTHESE S8: 16, before 6)', () => {
    expect(caretFromPoint(three, 75, 100)).toBe(16);
  });

  it('5 · at the top line and the middle one: the end of the line hit', () => {
    expect(caretFromPoint(three, 10, 100)).toBe(three.indexOf('Eins') + 4);
    expect(caretFromPoint(three, 40, 100)).toBe(three.indexOf('Zwei') + 4);
  });

  it('6 · in the gap between two paragraphs: the end of the one above', () => {
    expect(caretFromPoint(three, 30, 100)).toBe(4);
  });

  it('7 · a long line wraps into rows (perLine): its rows count, the point on them gives its end', () => {
    const md = `${'a'.repeat(10)} ${'b'.repeat(10)}\nccc`;
    // 21 letters at 10 a row: 3 rows of 4 – the line takes ¾ of the height
    expect(caretFromPoint(md, 50, 100, 10)).toBe(21);
    expect(caretFromPoint(md, 80, 100, 10)).toBe(md.length);
  });

  it('8 · an empty text and an empty box: 0 and the end', () => {
    expect(caretFromPoint('', 10, 100)).toBe(0);
    expect(caretFromPoint(three, 10, 0)).toBe(three.length);
  });

  it('9 · blank lines before the text belong to its start', () => {
    expect(caretFromPoint('\n\nabc', 1, 100)).toBe(0);
    expect(caretFromPoint('\n\nabc', 90, 100)).toBe(5);
  });

  it('rowOfPoint (the row rule GL2’s caretAtPoint takes too): −1 above, `rows` below, else the row hit', () => {
    expect([rowOfPoint(-1, 20, 3), rowOfPoint(0, 20, 3), rowOfPoint(39.9, 20, 3), rowOfPoint(60, 20, 3), rowOfPoint(Number.NaN, 20, 3)]).toEqual([-1, 0, 1, 3, -1]);
  });
});

describe('renderedKeyAt (r13-g10: the way back, write → read)', () => {
  /** The rendered key at `index` with its neighbours, as „ab[c]de“ (keys only, lower case). */
  function keyAround(rendered: string, index: number | undefined): string {
    if (index === undefined) return 'undefined';
    const keys = [...rendered].filter((ch) => isRenderedKey(ch)).join('').toLowerCase();
    return `${keys.slice(Math.max(0, index - 3), index)}[${keys[index]}]${keys.slice(index + 1, index + 4)}`;
  }

  const md = '# Titel\n\nErste **Zeile** mit [Link](https://example.com) und Text.\n\n- [x] Kästchen eins\n- [ ] Kästchen zwei\n\n1. Punkt\n2. Punkt';
  const shown = 'TitelErste Zeile mit Link und Text.Kästchen einsKästchen zweiPunktPunkt';

  it('a caret inside a word: the key before it, on its line', () => {
    expect(keyAround(shown, renderedKeyAt(md, md.indexOf('Zeile') + 2, shown))).toBe('tez[e]ile');
    expect(keyAround(shown, renderedKeyAt(md, md.indexOf('eins') + 1, shown))).toBe('hen[e]ins');
  });

  it('a caret at the end of a paragraph stays on it; at the start of a line it takes the key after it', () => {
    expect(keyAround(shown, renderedKeyAt(md, md.indexOf('Text.') + 5, shown))).toBe('tex[t]käs');
    expect(keyAround(shown, renderedKeyAt(md, md.indexOf('Erste'), shown))).toBe('tel[e]rst');
  });

  it('marks, link addresses, task boxes and list numbers do not count', () => {
    expect(keyAround(shown, renderedKeyAt(md, md.indexOf('und Text') + 1, shown))).toBe('ink[u]ndt');
    expect(keyAround(shown, renderedKeyAt(md, md.indexOf('zwei'), shown))).toBe('che[n]zwe');
    expect(keyAround(shown, renderedKeyAt(md, md.lastIndexOf('Punkt') + 1, shown))).toBe('nkt[p]unk');
  });

  it('a blank line: the end of the block before it; equal paragraphs: the one at the caret', () => {
    const twice = 'Gleich hier\n\nGleich hier\n\nGleich hier';
    const out = 'Gleich hierGleich hierGleich hier';
    expect(renderedKeyAt(twice, twice.indexOf('\n\n') + 1, out)).toBe(9);
    // the third paragraph's „i“ of „hier“ (keys 20–29: g l e i c h h i e r)
    expect(renderedKeyAt(twice, twice.lastIndexOf('hier') + 2, out)).toBe(27);
  });

  it('no keys or no match: undefined', () => {
    expect(renderedKeyAt('', 0, 'x')).toBeUndefined();
    expect(renderedKeyAt('---', 1, 'abc')).toBeUndefined();
    expect(renderedKeyAt('Hallo Welt', 3, 'Ganz anderes')).toBeUndefined();
  });
});
