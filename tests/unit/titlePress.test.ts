// r13-u4 (U-E8 „Ziehen oder Text“, U-E9 „Entf fragt“): the states of a card's title and what moves them, the keys by state, the
// second Entf in the question, the line rectangles from the same wrap as the height, and whom a press belongs to.

import { describe, expect, it } from 'vitest';

import { wrapLineCount, wrapLines } from '@/core/layout/textWrap';
import { besideTextRects, caretAtLineEnd, caretAtPoint, confirmKeyAction, drawnLineHeight, linePieces, onTitleText, TEXT_HIT_TOLERANCE, textKeepsPress, titleKeyAction, titleLineRects, titlePressOwner, titleStateAfter, type TitleZone } from '@/core/layout/titlePress';

/** 7 px per character: a monospaced stand-in for the canvas measurement. */
const mono = (s: string) => Array.from(s).length * 7;

describe('titleStateAfter (U-E8)', () => {
  it('a click selects; only writing, a key of the text, a double or triple click, a click on the text or a new item write', () => {
    expect(titleStateAfter('rest', 'select')).toBe('selected');
    for (const ev of ['type', 'navigate', 'multiClick', 'clickText', 'fresh'] as const) expect(titleStateAfter('selected', ev)).toBe('writing');
    expect(titleStateAfter('selected', 'select')).toBe('selected');
  });

  it('at rest there is no field: typing, keys and clicks on the text change nothing; a new item and a double click write', () => {
    for (const ev of ['type', 'navigate', 'clickText'] as const) expect(titleStateAfter('rest', ev)).toBe('rest');
    expect(titleStateAfter('rest', 'fresh')).toBe('writing');
    expect(titleStateAfter('rest', 'multiClick')).toBe('writing');
  });

  it('writing ends with Enter or Esc (the selection stays) and with a click away or a view switch (rest); a click keeps it', () => {
    expect(titleStateAfter('writing', 'end')).toBe('selected');
    expect(titleStateAfter('writing', 'away')).toBe('rest');
    expect(titleStateAfter('selected', 'away')).toBe('rest');
    expect(titleStateAfter('writing', 'select')).toBe('writing');
    expect(titleStateAfter('writing', 'type')).toBe('writing');
    expect(titleStateAfter('rest', 'end')).toBe('rest');
  });
});

describe('titleKeyAction (U-E9)', () => {
  const k = (key: string, more: Record<string, boolean> = {}) => ({ key, ...more });

  it('Entf asks at rest and while selected (V331), the Rücktaste at rest; held they act once; while writing they delete characters', () => {
    for (const key of ['Delete', 'Backspace']) {
      expect(titleKeyAction('rest', k(key))).toBe('ask');
      expect(titleKeyAction('rest', k(key, { repeat: true }))).toBe('swallow');
      expect(titleKeyAction('writing', k(key))).toBe('none');
      expect(titleKeyAction('writing', k(key, { repeat: true }))).toBe('none');
    }
    expect(titleKeyAction('selected', k('Delete'))).toBe('ask');
    expect(titleKeyAction('selected', k('Delete', { repeat: true }))).toBe('swallow');
  });

  // N421 (Robin, iPad, the screen keyboard's delete key in the open title: „Das ist Bullshit“): in the open title the Rücktaste is
  // the text's – it deletes a character (the title writes), held it deletes on; it never asks for the element's deletion
  it('N421: the Rücktaste in the open title never asks – it writes, also held, with a modifier, on an empty title', () => {
    expect(titleKeyAction('selected', k('Backspace'))).toBe('write');
    expect(titleKeyAction('selected', k('Backspace', { repeat: true }))).toBe('write');
    for (const mod of ['ctrlKey', 'metaKey', 'altKey', 'shiftKey']) expect(titleKeyAction('selected', k('Backspace', { [mod]: true }))).toBe('write');
    for (const state of ['selected', 'writing'] as const) expect(titleKeyAction(state, k('Backspace'))).not.toBe('ask');
  });

  // N421: a key of an input method's composition (isComposing, iOS/Android keyboards with marked text) belongs to the text alone
  it('N421: Entf and Rücktaste during a composition are the text’s in every state', () => {
    for (const state of ['rest', 'selected', 'writing'] as const) {
      for (const key of ['Delete', 'Backspace']) expect(titleKeyAction(state, { key, isComposing: true })).toBe('none');
    }
  });

  it('with Strg, Cmd or Alt they are keys of the text or the browser, never the card’s; Umschalt+Entf in the title writes', () => {
    for (const mod of ['ctrlKey', 'metaKey', 'altKey']) {
      expect(titleKeyAction('selected', k('Backspace', { [mod]: true }))).not.toBe('ask');
      expect(titleKeyAction('selected', k('Delete', { [mod]: true }))).not.toBe('ask');
      expect(titleKeyAction('rest', k('Delete', { [mod]: true }))).toBe('none');
    }
    expect(titleKeyAction('selected', k('Delete', { shiftKey: true }))).toBe('write');
  });

  it('arrows, Pos1/Ende, Umschalt, Strg/Cmd+A and a character start writing in the selected title', () => {
    for (const key of ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'Shift', 'x', 'Ä', ' ']) expect(titleKeyAction('selected', k(key))).toBe('write');
    expect(titleKeyAction('selected', k('a', { ctrlKey: true }))).toBe('write');
    expect(titleKeyAction('selected', k('A', { metaKey: true }))).toBe('write');
    // Enter, Esc, Tab and shortcuts stay the field's and the app's
    for (const key of ['Enter', 'Escape', 'Tab']) expect(titleKeyAction('selected', k(key))).toBe('none');
    expect(titleKeyAction('selected', k('z', { ctrlKey: true }))).toBe('none');
    // at rest (no field) only Entf and Rücktaste are this rule's
    expect(titleKeyAction('rest', k('ArrowLeft'))).toBe('none');
    expect(titleKeyAction('rest', k('x'))).toBe('none');
  });
});

describe('confirmKeyAction (U-E9)', () => {
  it('a second Entf or Rücktaste confirms the question, held it acts once; with a modifier it is no answer', () => {
    expect(confirmKeyAction({ key: 'Delete' })).toBe('confirm');
    expect(confirmKeyAction({ key: 'Backspace' })).toBe('confirm');
    expect(confirmKeyAction({ key: 'Delete', repeat: true })).toBe('swallow');
    expect(confirmKeyAction({ key: 'Enter' })).toBe('none');
    expect(confirmKeyAction({ key: 'Delete', ctrlKey: true })).toBe('none');
    expect(confirmKeyAction({ key: 'Backspace', shiftKey: true })).toBe('none');
    // N421: a key of a composition never answers the question
    expect(confirmKeyAction({ key: 'Delete', isComposing: true })).toBe('none');
  });
});

describe('wrapLines: the one wrap behind the height and the line rectangles', () => {
  const texts = ['Anrufen & Essen planen mit Oma', 'Kurz', 'Interessen/Projekte App-Konzept 5-10 Seiten', 'Aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', '', 'Zwei  Leer   zeichen am Ende   '];
  it('wrapLineCount is the number of wrapLines at every width (the same computation)', () => {
    for (const t of texts) for (const w of [20, 49, 70, 98, 140, 300]) expect(wrapLineCount(t, w, mono)).toBe(Math.max(1, wrapLines(t, w, mono).length));
  });

  it('each line fits its width, carries no space hanging over its end, and the lines give back the words in order', () => {
    const t = 'Anrufen & Essen planen mit Oma und Opa am Sonntag';
    const lines = wrapLines(t, 98, mono);
    expect(lines.length).toBeGreaterThan(2);
    for (const l of lines) {
      expect(mono(l)).toBeLessThanOrEqual(98);
      expect(l).toBe(l.replace(/ +$/, ''));
    }
    expect(lines.join(' ')).toBe(t);
  });

  it('a word longer than the line breaks between characters; a line feed forces a line; no width = one line per paragraph', () => {
    expect(wrapLines('Aaaaaaaaaaaaaaaa', 35, mono)).toEqual(['Aaaaa', 'aaaaa', 'aaaaa', 'a']);
    expect(wrapLines('eins\nzwei', 300, mono)).toEqual(['eins', 'zwei']);
    expect(wrapLines('eins zwei', 0, mono)).toEqual(['eins zwei']);
    expect(wrapLines('', 100, mono)).toEqual(['']);
  });
});

describe('onTitleText and titlePressOwner (U-E8: „genau auf den Text“ = the drawn lines plus 2 px)', () => {
  // a long first line and a short second one, the text starting at the card's inner padding (14, 6), line height 18
  const zone: TitleZone = { left: 14, top: 6, lineHeight: 18, widths: [150, 40] };

  it('the rectangles: each as wide as its line, one line height tall, one below the other from the padding', () => {
    expect(titleLineRects(zone)).toEqual([
      { x: 14, y: 6, width: 150, height: 18 },
      { x: 14, y: 24, width: 40, height: 18 },
    ]);
    // lines below the shown height are not drawn
    expect(titleLineRects({ ...zone, height: 18 })).toHaveLength(1);
  });

  it('on a line (also its last character) it is text; right of a short line, in the padding and under the last line it is the card', () => {
    expect(onTitleText(zone, 20, 10)).toBe(true);
    expect(onTitleText(zone, 14 + 150, 15)).toBe(true);
    expect(onTitleText(zone, 14 + 30, 30)).toBe(true);
    // right of the short second line, under the long first one
    expect(onTitleText(zone, 14 + 80, 30)).toBe(false);
    // inner padding left and top, the meta line below
    expect(onTitleText(zone, 5, 10)).toBe(false);
    expect(onTitleText(zone, 20, 1)).toBe(false);
    expect(onTitleText(zone, 20, 6 + 36 + 6)).toBe(false);
  });

  it('the tolerance is 2 px around each line – 2 px beyond the end of a line still hits, 3 px do not', () => {
    expect(TEXT_HIT_TOLERANCE).toBe(2);
    expect(onTitleText(zone, 14 + 40 + 2, 30)).toBe(true);
    expect(onTitleText(zone, 14 + 40 + 3, 30)).toBe(false);
    expect(onTitleText(zone, 14 - 2, 10)).toBe(true);
    expect(onTitleText(zone, 14 - 3, 10)).toBe(false);
    expect(onTitleText(zone, 20, 6 - 2)).toBe(true);
    expect(onTitleText(zone, 20, 6 - 3)).toBe(false);
    expect(onTitleText(zone, 20, 6 + 36 + 2)).toBe(true);
    expect(onTitleText(zone, 20, 6 + 36 + 3)).toBe(false);
    // just under the long first line, beside the short second one: the first line's tolerance reaches 2 px into the second row
    expect(onTitleText(zone, 14 + 100, 24 + 2)).toBe(true);
    expect(onTitleText(zone, 14 + 100, 24 + 3)).toBe(false);
  });

  it('an empty title is a caret at the start: only the 2 px around it; no lines or no line height: never text', () => {
    const empty: TitleZone = { left: 14, top: 6, lineHeight: 18, widths: [0] };
    expect(onTitleText(empty, 15, 10)).toBe(true);
    expect(onTitleText(empty, 17, 10)).toBe(false);
    expect(onTitleText({ ...zone, widths: [] }, 20, 10)).toBe(false);
    expect(onTitleText({ ...zone, lineHeight: 0 }, 20, 10)).toBe(false);
  });

  it('a field shorter than its text (typed past the card’s height): lines below what shows are no text', () => {
    expect(onTitleText({ ...zone, height: 18 }, 20, 30)).toBe(false);
    expect(onTitleText({ ...zone, height: 18 }, 20, 10)).toBe(true);
  });

  it('the owner: in writing the text’s on the text, the card’s beside it; at rest, selected or without a field always the card’s', () => {
    expect(titlePressOwner('writing', 20, 10, zone)).toBe('text');
    expect(titlePressOwner('writing', 14 + 80, 30, zone)).toBe('card');
    expect(titlePressOwner('selected', 20, 10, zone)).toBe('card');
    expect(titlePressOwner('rest', 20, 10, zone)).toBe('card');
    expect(titlePressOwner('writing', 20, 10, null)).toBe('card');
  });

  // r14-tz (E56) kept a press on the text of a selected title at the touch; r14-gl2 (G-E2, N214-3
  //) changes that: only a title that writes keeps it, at the touch as with the mouse (L-78)
  it('the text keeps its presses only while the title writes – mouse and touch alike (G-E2, N214-3)', () => {
    expect(textKeepsPress('writing')).toBe(true);
    expect(textKeepsPress('selected')).toBe(false);
    expect(textKeepsPress('rest')).toBe(false);
    // writing: on the text the text's, beside it the element's – it lifts
    expect(titlePressOwner('writing', 20, 10, zone)).toBe('text');
    expect(titlePressOwner('writing', 14 + 80, 30, zone)).toBe('card');
    expect(titlePressOwner('writing', 5, 10, zone)).toBe('card');
    expect(titlePressOwner('writing', 20, 6 + 36 + 6, zone)).toBe('card');
    // selected (just tapped, nothing typed): a hold on the text lifts the element too (before, E56 at the touch: the text's)
    expect(titlePressOwner('selected', 20, 10, zone)).toBe('card');
    expect(titlePressOwner('selected', 14 + 80, 30, zone)).toBe('card');
    expect(titlePressOwner('rest', 20, 10, zone)).toBe('card');
    expect(titlePressOwner('selected', 20, 10, null)).toBe('card');
  });

  it('short and long lines from the wrap: the free surface right of a short last line stays the card’s', () => {
    const widths = wrapLines('Anrufen & Essen planen mit Oma', 98, mono).map(mono);
    const z: TitleZone = { left: 14, top: 6, lineHeight: 18, widths };
    const last = widths.length - 1;
    const y = 6 + last * 18 + 9;
    expect(titlePressOwner('writing', 14 + widths[last] - 1, y, z)).toBe('text');
    expect(titlePressOwner('writing', 14 + widths[last] + 10, y, z)).toBe('card');
  });
});

// r14-tz (E56): the part of the open field beside its text – what the still surfaces cover at the touch
describe('besideTextRects (E56: the field beside its drawn lines)', () => {
  const inside = (r: { x: number; y: number; width: number; height: number }, x: number, y: number) => x > r.x && x < r.x + r.width && y > r.y && y < r.y + r.height;

  it('one short line: everything right of it, from 2 px after its end to the field’s edge', () => {
    expect(besideTextRects({ lineHeight: 18, widths: [60] }, 160, 18)).toEqual([{ x: 62, y: 0, width: 98, height: 18 }]);
  });

  it('a field taller than its lines: the room under the text belongs to the element over the whole width', () => {
    expect(besideTextRects({ lineHeight: 18, widths: [60] }, 160, 40)).toEqual([
      { x: 62, y: 0, width: 98, height: 20 },
      { x: 0, y: 20, width: 160, height: 20 },
    ]);
  });

  it('a line as wide as the field leaves nothing beside it; the longer line’s 2 px reach into the shorter one’s row', () => {
    expect(besideTextRects({ lineHeight: 18, widths: [160, 40] }, 160, 36)).toEqual([{ x: 42, y: 20, width: 118, height: 16 }]);
    expect(besideTextRects({ lineHeight: 18, widths: [158] }, 160, 18)).toEqual([]);
  });

  it('an empty title leaves the caret its 2 px; without lines, line height or room there is nothing', () => {
    expect(besideTextRects({ lineHeight: 18, widths: [0] }, 160, 18)).toEqual([{ x: 2, y: 0, width: 158, height: 18 }]);
    expect(besideTextRects({ lineHeight: 18, widths: [] }, 160, 18)).toEqual([]);
    expect(besideTextRects({ lineHeight: 0, widths: [60] }, 160, 18)).toEqual([]);
    expect(besideTextRects({ lineHeight: 18, widths: [60] }, 0, 18)).toEqual([]);
  });

  it('it is the exact rest of onTitleText inside the field: every point is either on the text or on exactly one rectangle', () => {
    for (const widths of [[60], [150, 40], [40, 150], [90, 20, 130], [160, 160, 5], [0], [70, 70]]) {
      for (const height of [18, 36, 54, 60]) {
        const rects = besideTextRects({ lineHeight: 18, widths }, 160, height);
        const z: TitleZone = { left: 0, top: 0, lineHeight: 18, widths, height };
        // points off the whole pixels: never exactly on an edge
        for (let y = 0.3; y < height; y += 1.1)
          for (let x = 0.3; x < 160; x += 3.1) {
            const hits = rects.filter((r) => inside(r, x, y)).length;
            expect([widths, height, x, y, hits]).toEqual([widths, height, x, y, onTitleText(z, x, y) ? 0 : 1]);
          }
      }
    }
  });
});

describe('drawnLineHeight (R14-TZ-B3: the system’s text size enlarges the lines)', () => {
  it('is the height of one line as drawn; without a usable measurement the normal one', () => {
    expect(drawnLineHeight([{ y: 0, height: 18 }], 18)).toBe(18);
    expect(drawnLineHeight([0, 1, 2, 3].map((i) => ({ y: i * 21.6, height: 21.6 })), 18)).toBeCloseTo(21.6, 6);
    // only the lines count, not where the text starts
    expect(drawnLineHeight([{ y: 4, height: 20 }, { y: 24, height: 20 }], 18)).toBe(20);
    expect(drawnLineHeight([], 18)).toBe(18);
    expect(drawnLineHeight([{ y: 0, height: 0 }], 18)).toBe(18);
    expect(drawnLineHeight([{ y: 0, height: Number.NaN }], 18)).toBe(18);
  });

  it('with enlarged text no surface beside it covers a drawn line', () => {
    // four lines, the second one short: drawn 21.6 px tall in a field of 4 × 18 px
    const widths = [150, 40, 150, 150];
    const lines = widths.map((width, i) => ({ y: i * 21.6, height: 21.6, width }));
    const rects = besideTextRects({ lineHeight: drawnLineHeight(lines, 18), widths }, 160, 72);
    for (const r of rects)
      for (const l of lines) {
        const overlaps = r.y < l.y + l.height - 1e-6 && r.y + r.height > l.y + 1e-6 && r.x < l.width;
        expect(overlaps, `surface ${JSON.stringify(r)} over line ${JSON.stringify(l)}`).toBe(false);
      }
    // reckoned with the normal height (until R14-TZ-B3) the short second line's surface reached over the first line
    expect(besideTextRects({ lineHeight: 18, widths }, 160, 72).some((r) => r.x < 150 && r.y < 21.6)).toBe(true);
  });
});

describe('caretAtLineEnd (E56, natively: a tap beside the text)', () => {
  const lines = ['Anrufen & ', 'Essen planen ', 'mit Oma'];
  it('the caret goes to the end of the tapped line – before the space the wrap hangs over it, at the very end on the last line', () => {
    expect(caretAtLineEnd(lines, 18, 4)).toBe('Anrufen &'.length);
    expect(caretAtLineEnd(lines, 18, 20)).toBe('Anrufen & Essen planen'.length);
    expect(caretAtLineEnd(lines, 18, 40)).toBe('Anrufen & Essen planen mit Oma'.length);
    // below the last line and above the first: the nearest line
    expect(caretAtLineEnd(lines, 18, 400)).toBe('Anrufen & Essen planen mit Oma'.length);
    expect(caretAtLineEnd(lines, 18, -5)).toBe('Anrufen &'.length);
    // a space just typed at the end stays before the caret
    expect(caretAtLineEnd(['Oma '], 18, 4)).toBe(4);
    expect(caretAtLineEnd([], 18, 4)).toBe(0);
  });
});

// r14-gl2 (G-E2, V651): a tap on the text of a selected title at the touch lands on the still surface – the app sets the caret
describe('linePieces and caretAtPoint (G-E2: a tap on the text of a selected title)', () => {
  const title = 'Anrufen & Essen planen mit Oma';
  // the wrap of the card's height leaves out the spaces over a line's end; the system reports them
  const wrapped = wrapLines(title, 98, mono);

  it('linePieces: the drawn lines as pieces of the title, with the spaces and the drawn hyphen over a line’s end', () => {
    expect(wrapped).toEqual(['Anrufen &', 'Essen planen', 'mit Oma']);
    expect(linePieces(title, wrapped)).toEqual(['Anrufen & ', 'Essen planen ', 'mit Oma']);
    expect(linePieces(title, ['Anrufen & ', 'Essen planen ', 'mit Oma'])).toEqual(['Anrufen & ', 'Essen planen ', 'mit Oma']);
    expect(linePieces('Steuererklärung', ['Steuer‐', 'erklärung'])).toEqual(['Steuer', 'erklärung']);
    expect(linePieces('', [''])).toEqual(['']);
    // lines of another text, or none
    expect(linePieces(title, ['Anrufen &', 'Essen'])).toBeUndefined();
    expect(linePieces(title, ['Zahnarzt'])).toBeUndefined();
    expect(linePieces(title, [])).toBeUndefined();
  });

  it('the row hit, and in it the nearest edge of a character', () => {
    // row 1 („Essen planen“): 0 px before „E“, 7 px per character – 10 px is nearer to the edge after „E“ (7) than to 14
    expect(caretAtPoint(title, wrapped, 18, 10, 20, mono)).toBe('Anrufen & E'.length);
    expect(caretAtPoint(title, wrapped, 18, 11, 20, mono)).toBe('Anrufen & Es'.length);
    expect(caretAtPoint(title, wrapped, 18, 0, 20, mono)).toBe('Anrufen & '.length);
    // the first row, its third character
    expect(caretAtPoint(title, wrapped, 18, 3 * 7 - 1, 4, mono)).toBe(3);
    // the last row
    expect(caretAtPoint(title, wrapped, 18, 4 * 7, 40, mono)).toBe('Anrufen & Essen planen mit '.length);
  });

  it('right of a line: its end, before the space the wrap hangs over it; never rounded down to the line’s start', () => {
    expect(caretAtPoint(title, wrapped, 18, 400, 4, mono)).toBe('Anrufen &'.length);
    expect(caretAtPoint(title, wrapped, 18, 400, 20, mono)).toBe('Anrufen & Essen planen'.length);
    expect(caretAtPoint(title, wrapped, 18, 400, 40, mono)).toBe(title.length);
    // left of a line: its start
    expect(caretAtPoint(title, wrapped, 18, -5, 20, mono)).toBe('Anrufen & '.length);
  });

  it('under the last line the end, above the first line the start (GL6’s rule, rowOfPoint)', () => {
    expect(caretAtPoint(title, wrapped, 18, 5, 54, mono)).toBe(title.length);
    expect(caretAtPoint(title, wrapped, 18, 5, 200, mono)).toBe(title.length);
    expect(caretAtPoint(title, wrapped, 18, 40, -1, mono)).toBe(0);
  });

  it('an empty title: 0; lines of another text, no line height or no point: the end', () => {
    expect(caretAtPoint('', [''], 18, 30, 5, mono)).toBe(0);
    expect(caretAtPoint('', wrapLines('', 98, mono), 18, 30, 5, mono)).toBe(0);
    expect(caretAtPoint(title, ['Zahnarzt'], 18, 3, 5, mono)).toBe(title.length);
    expect(caretAtPoint(title, wrapped, 0, 3, 5, mono)).toBe(title.length);
    expect(caretAtPoint(title, wrapped, 18, Number.NaN, 5, mono)).toBe(title.length);
  });

  it('the lines as the system reports them (taller, with their spaces), and an emoji is one character', () => {
    const reported = ['Anrufen & ', 'Essen planen ', 'mit Oma'];
    expect(caretAtPoint(title, reported, 21.6, 7 * 2, 21.6 + 3, mono)).toBe('Anrufen & Es'.length);
    const emoji = 'Oma 🎂 feiern';
    const lines = wrapLines(emoji, 300, mono);
    // „🎂“ is two UTF-16 units, one character: the caret stands before or after it, never inside
    const highSurrogate = (at: number) => at > 0 && emoji.charCodeAt(at - 1) >= 0xd800 && emoji.charCodeAt(at - 1) <= 0xdbff;
    const seen = new Set<number>();
    for (let x = 0; x < 100; x += 1) {
      const at = caretAtPoint(emoji, lines, 18, x, 5, mono);
      expect(highSurrogate(at), `x ${x}: caret ${at}`).toBe(false);
      seen.add(at);
    }
    expect(seen.has('Oma '.length) && seen.has('Oma 🎂'.length)).toBe(true);
  });
});
