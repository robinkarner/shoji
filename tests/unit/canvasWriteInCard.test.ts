// r13-u3 (Auftrag runde13-oberflaeche, Paket U3, requirements 1 and 2; U-E4): what a tap on a pinboard card does from 768 px –
// it chooses without the panel, a second tap on the card chosen alone writes a note or a document in the card – how high a card
// is while its text is written in it, the wheel over a document's scrolling field, the key I and the panel wish. r13-g1 (Auftrag
// runde13-gestaltung, Paket G1; G1-E1 to G1-E3): no card gets lower when its writing begins (a fixed height stays, the field
// fills it), large text keeps the zoom, „Ganz zeigen“ over a fixed height and the fade only where the text runs past the card.

import { afterEach, describe, expect, it } from 'vitest';

import { CARD_MAX_HEIGHT, cardHeight, DOCUMENT_PREVIEW_MAX, DOCUMENT_WRITE_FIELD_MAX, textCut, writeFieldBounds, type WriteFieldInput } from '../../src/core/canvas/autoSize';
import { cameraFollowingLine, cameraForWriting, cameraForWritingCard, cameraWithToolbarRoom, WRITE_LINE_MARGIN, WRITE_TEXT_MIN } from '../../src/core/canvas/camera';
import { cardPressOwner, cardTapAction, type CardTapInput, writesInCard } from '../../src/core/canvas/cardTap';
import { wheelScrollsField } from '../../src/core/canvas/gestures';
import type { KeyLike } from '../../src/ui/state/appStore';
import { canvasKeyboardCommand } from '../../src/ui/canvas/canvasCommands';
import { useCanvasUi, writesText } from '../../src/ui/canvas/canvasUi';

const tap = (over: Partial<CardTapInput> = {}): CardTapInput => ({ kind: 'note', toggle: false, narrow: false, sizing: false, chosenAlone: false, editing: false, level: 'full', ...over });

describe('a tap on a card (cardTapAction, U-E4)', () => {
  it('a first tap chooses a note or a document; the second tap on the card chosen alone writes in it', () => {
    for (const kind of ['note', 'document'] as const) {
      expect(cardTapAction(tap({ kind })), `${kind}: first tap`).toBe('choose');
      expect(cardTapAction(tap({ kind, chosenAlone: true })), `${kind}: second tap`).toBe('write');
      // at every zoom level (the camera's flight to 100 % is requirement 4)
      expect(cardTapAction(tap({ kind, chosenAlone: true, level: 'preview' }))).toBe('write');
      expect(cardTapAction(tap({ kind, chosenAlone: true, level: 'title' }))).toBe('write');
    }
  });

  it('an item card puts the caret into its title (not at the title level, not while it is edited); an image only chooses', () => {
    expect(cardTapAction(tap({ kind: 'item' }))).toBe('title');
    expect(cardTapAction(tap({ kind: 'item', chosenAlone: true }))).toBe('title');
    expect(cardTapAction(tap({ kind: 'item', level: 'title' }))).toBe('choose');
    expect(cardTapAction(tap({ kind: 'item', editing: true }))).toBe('choose');
    expect(cardTapAction(tap({ kind: 'image', chosenAlone: true }))).toBe('choose');
  });

  it('Shift or „Auswählen“ add or take out, whatever was chosen; the phone opens the route, after „Größe ändern“ it chooses', () => {
    expect(cardTapAction(tap({ toggle: true, chosenAlone: true }))).toBe('toggle');
    expect(cardTapAction(tap({ narrow: true, chosenAlone: true }))).toBe('route');
    expect(cardTapAction(tap({ narrow: true, sizing: true, chosenAlone: true }))).toBe('choose');
    expect(cardTapAction(tap({ kind: 'item', narrow: true }))).toBe('route');
  });

  it('a card being written is not asked again (its own taps rest); notes and documents write in the card, items and images not', () => {
    expect(cardTapAction(tap({ chosenAlone: true, editing: true }))).toBe('choose');
    expect(writesInCard('note') && writesInCard('document')).toBe(true);
    expect(writesInCard('item') || writesInCard('image')).toBe(false);
    expect(writesText('note') && writesText('doc')).toBe(true);
    expect(writesText('title') || writesText(undefined)).toBe(false);
  });
});

describe('the height of a card while its text is written in it (requirement 2; r13-g1 G1-E1)', () => {
  const doc = { kind: 'document' as const, collapsed: false };
  const note = { kind: 'note' as const, collapsed: false };
  it('a document by content is as high as its writer – past the 480-px preview; afterwards the preview again', () => {
    expect(cardHeight(doc, 700, { density: 'compact' })).toBe(DOCUMENT_PREVIEW_MAX);
    expect(cardHeight(doc, 700, { density: 'compact', writing: true })).toBe(700);
    expect(cardHeight(doc, 60, { density: 'compact', writing: true }), 'never below the least height').toBe(120);
  });

  it('a fixed height stays while written (the field fills it); only a writer that needs more for one line grows it', () => {
    for (const card of [
      { ...doc, height: 720 },
      { ...note, height: 400 },
    ]) {
      // the writer filling the card is exactly as high as it
      expect(cardHeight(card, card.height, { density: 'compact', writing: true, start: card.height }), `${card.kind} while written`).toBe(card.height);
      expect(cardHeight(card, 1200, { density: 'compact' }), `${card.kind} afterwards`).toBe(card.height);
    }
    // a document 120 high whose head and one line need 128: the card is 128 while written, 120 again afterwards
    expect(cardHeight({ ...doc, height: 120 }, 128, { density: 'compact', writing: true, start: 120 })).toBe(128);
    expect(cardHeight({ ...doc, height: 120 }, 128, { density: 'compact' })).toBe(120);
    // a collapsed card stays its title row (it is never written in place)
    expect(cardHeight({ ...doc, collapsed: true }, 640, { density: 'compact', writing: true })).toBe(32);
  });

  it('by content no card gets lower than at the start of its writing – a note without a cap, a document with a picture', () => {
    expect(cardHeight(note, 120, { density: 'compact', writing: true, start: 300 }), 'a note read higher than its writer').toBe(300);
    expect(cardHeight(note, 900, { density: 'compact', writing: true, start: 300 }), 'a note grows with its text, no cap').toBe(900);
    expect(cardHeight(doc, 128, { density: 'compact', writing: true, start: 454 }), 'a document whose picture made it high').toBe(454);
    // a new card written from its birth: nothing to keep
    expect(cardHeight(note, 44, { density: 'compact', writing: true })).toBe(48);
  });

  it('„Ganz zeigen“ goes before a fixed height (never below it), also while written; „Vorschau“ brings the fixed height back', () => {
    expect(cardHeight({ ...doc, height: 300 }, 700, { density: 'compact', full: true })).toBe(700);
    expect(cardHeight({ ...doc, height: 300 }, 700, { density: 'compact' })).toBe(300);
    expect(cardHeight({ ...doc, height: 900 }, 700, { density: 'compact', full: true }), 'never below the fixed height').toBe(900);
    expect(cardHeight(doc, 1200, { density: 'compact', full: true, writing: true, start: 1858 })).toBe(1858);
    expect(cardHeight(doc, 1900, { density: 'compact', full: true, writing: true, start: 1858 })).toBe(1900);
  });

  it('the field grows above the preview and fits a 1024 × 768 window with its head', () => {
    expect(DOCUMENT_WRITE_FIELD_MAX).toBeGreaterThan(DOCUMENT_PREVIEW_MAX);
    expect(DOCUMENT_WRITE_FIELD_MAX + 160).toBeLessThanOrEqual(768);
  });
});

describe('the field of a text written in its card (writeFieldBounds, r13-g1 G1-E1)', () => {
  // a document's head of 44 (eyebrow and a title line with its gap) plus border and padding 24; a note has no head
  const docIn = (over: Partial<WriteFieldInput> = {}): WriteFieldInput => ({ kind: 'document', height: undefined, whole: false, start: undefined, around: 68, line: 20, ...over });
  const noteIn = (over: Partial<WriteFieldInput> = {}): WriteFieldInput => ({ kind: 'note', height: undefined, whole: false, start: undefined, around: 24, line: 20, ...over });

  it('a fixed height: the field fills the card below its head – least = largest, longer text scrolls inside', () => {
    expect(writeFieldBounds(docIn({ height: 720 }))).toEqual({ min: 652, max: 652 });
    expect(writeFieldBounds(noteIn({ height: 400 }))).toEqual({ min: 376, max: 376 });
    // with a start lower than the fixed height (the frame before): the fixed height rules
    expect(writeFieldBounds(docIn({ height: 720, start: 480 }))).toEqual({ min: 652, max: 652 });
    // a measured head of 44.4 px: whole px, the card around the field is never higher than its fixed height
    expect(writeFieldBounds(docIn({ height: 720, around: 68.4 }))).toEqual({ min: 651, max: 651 });
  });

  it('a fixed height too low for one line: the field shows one line (the card grows while written)', () => {
    expect(writeFieldBounds(docIn({ height: 120, around: 108 }))).toEqual({ min: 20, max: 20 });
    expect(writeFieldBounds(noteIn({ height: 48 }))).toEqual({ min: 24, max: 24 });
  });

  it('a document by content: at least its height at the start, growing up to 560 – or to that start when it is larger', () => {
    expect(writeFieldBounds(docIn({ start: 480 }))).toEqual({ min: 412, max: DOCUMENT_WRITE_FIELD_MAX });
    expect(writeFieldBounds(docIn({ start: 900 }))).toEqual({ min: 832, max: 832 });
    expect(writeFieldBounds(docIn())).toEqual({ min: 20, max: DOCUMENT_WRITE_FIELD_MAX });
  });

  it('shown whole: no 560 cap – the field grows up to the card’s largest height, also over a fixed height', () => {
    expect(writeFieldBounds(docIn({ whole: true, start: 1858 }))).toEqual({ min: 1790, max: CARD_MAX_HEIGHT - 68 });
    expect(writeFieldBounds(docIn({ whole: true, height: 300, start: 700 }))).toEqual({ min: 632, max: CARD_MAX_HEIGHT - 68 });
  });

  it('a note by content has no cap and never scrolls inside; it fills at least its height at the start', () => {
    expect(writeFieldBounds(noteIn({ start: 300 }))).toEqual({ min: 276, max: undefined });
    expect(writeFieldBounds(noteIn())).toEqual({ min: 20, max: undefined });
  });
});

describe('the fade and „Ganz zeigen“ of a document card (textCut, r13-g1 G1-E3)', () => {
  const doc = { kind: 'document' as const, collapsed: false };
  const at = { whole: false, writing: false };
  it('only where the measured text runs past the height the card shows', () => {
    expect(textCut(doc, 700, 900, at), 'a fixed height of 900 above 700 px of text (N1)').toBe(false);
    expect(textCut(doc, 700, 300, at), 'a fixed height of 300').toBe(true);
    expect(textCut(doc, 700, 480, at), 'the preview').toBe(true);
    expect(textCut(doc, 481, 480, at), 'a pixel of rounding is no text').toBe(false);
  });

  it('never shown whole, written, collapsed or unmeasured; never for an item or an image card', () => {
    expect(textCut(doc, 700, 300, { whole: true, writing: false })).toBe(false);
    expect(textCut(doc, 700, 300, { whole: false, writing: true })).toBe(false);
    expect(textCut({ ...doc, collapsed: true }, 700, 32, at)).toBe(false);
    expect(textCut(doc, undefined, 300, at)).toBe(false);
    expect(textCut({ kind: 'item', collapsed: false }, 700, 300, at)).toBe(false);
    expect(textCut({ kind: 'image', collapsed: false }, 700, 300, at)).toBe(false);
  });

  // r14-gl6 (PW-9, N378): a note of a fixed height whose text runs past it shows the fade and „Ganz
  // zeigen“ like a document – before (r13-g1) never for a note, its text was cut without a sign. Stopgap, a deviation from
  // KONZEPT-LEINWAND §3 until Robin's choice (R4)
  it('a note of a fixed height whose text runs past it: the fade and „Ganz zeigen“ (PW-9)', () => {
    const note = { kind: 'note' as const, collapsed: false };
    expect(textCut(note, 264, 80, at), '12 lines in 80 px').toBe(true);
    expect(textCut(note, 80, 80, at), 'its text fits').toBe(false);
    expect(textCut(note, 264, 80, { whole: false, writing: true }), 'written: the field scrolls').toBe(false);
  });
});

describe('the wheel over the field of a document written in its card', () => {
  it('scrolls the field while it has more text than it shows; Ctrl/Cmd zooms the view; elsewhere the view pans', () => {
    expect(wheelScrollsField({ scrollHeight: 900, clientHeight: 560 }, false)).toBe(true);
    expect(wheelScrollsField({ scrollHeight: 900, clientHeight: 560 }, true)).toBe(false);
    expect(wheelScrollsField({ scrollHeight: 561, clientHeight: 560 }, false), 'a pixel of rounding is no text').toBe(false);
    expect(wheelScrollsField(undefined, false)).toBe(false);
  });
});

describe('the details panel only on request (key I, „⋯ › Details“)', () => {
  const key = (k: string, over: Partial<KeyLike> = {}): KeyLike => ({ key: k, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, repeat: false, ...over }) as KeyLike;
  afterEach(() => useCanvasUi.setState({ selected: [], panelOpen: false, editing: undefined }));

  it('I is the pinboard key for the details; with a modifier it is not', () => {
    expect(canvasKeyboardCommand(key('i'))).toEqual({ kind: 'details' });
    expect(canvasKeyboardCommand(key('I', { shiftKey: true }))).toBeUndefined();
    expect(canvasKeyboardCommand(key('i', { ctrlKey: true }))).toBeUndefined();
  });

  it('the wish holds while a card is chosen; letting go of the choice ends it, another choice keeps it (the panel follows)', () => {
    const ui = useCanvasUi.getState();
    ui.select(['a']);
    ui.setPanelOpen(true);
    ui.select(['b']);
    expect(useCanvasUi.getState().panelOpen).toBe(true);
    ui.select([]);
    expect(useCanvasUi.getState().panelOpen).toBe(false);
  });

  it('a document written in the card is an edit of its own kind; another choice ends it', () => {
    const ui = useCanvasUi.getState();
    ui.select(['d']);
    ui.startEdit('d', 'doc', 4);
    expect(useCanvasUi.getState().editing).toMatchObject({ id: 'd', kind: 'doc', caret: 4 });
    ui.select(['e']);
    expect(useCanvasUi.getState().editing).toBeUndefined();
  });
});

// r13-u3, rest of the package: requirement 5 (U-E8 on the pinboard), requirement 4 (the camera when writing) and the word of a
// double click (R13-U3-B1).
describe('whom a press on a card belongs to (cardPressOwner, requirement 5)', () => {
  const zone = { band: 12, head: 40 };
  it('at rest and chosen every press inside the card is the card\'s – also over its text', () => {
    expect(cardPressOwner(null, 120, 60, 240, 120)).toBe('card');
    expect(cardPressOwner(null, 2, 2, 240, 120)).toBe('card');
  });

  it('while the text is written: the text belongs to the text, the head band and the edge band to the card', () => {
    expect(cardPressOwner(zone, 120, 60, 240, 120), 'the text').toBe('text');
    expect(cardPressOwner(zone, 120, 20, 240, 120), 'the head band (eyebrow, title)').toBe('card');
    expect(cardPressOwner(zone, 6, 60, 240, 120), 'the left edge').toBe('card');
    expect(cardPressOwner(zone, 235, 60, 240, 120), 'the right edge').toBe('card');
    expect(cardPressOwner(zone, 120, 115, 240, 120), 'the bottom edge').toBe('card');
    expect(cardPressOwner(zone, 12, 40, 240, 120), 'the band\'s inner border is the text\'s').toBe('text');
  });

  it('a press outside the card\'s box (its floating toolbar) is neither the card\'s nor the text\'s', () => {
    expect(cardPressOwner(zone, 40, -20, 240, 120)).toBe('outside');
    expect(cardPressOwner(null, 40, -20, 240, 120)).toBe('outside');
    expect(cardPressOwner(zone, 260, 60, 240, 120)).toBe('outside');
  });
});

describe('the camera when writing starts (cameraForWriting, requirement 4; r13-g1 G1-E2)', () => {
  const size = { width: 1440, height: 836 };
  const rect = { x: 48, y: 48, width: 240, height: 48 };
  it('readable text (from 12 px on the screen) leaves the camera as it is – also large text at 250 % and 400 %', () => {
    for (const zoom of [1, 0.93, 1.8, 2.5, 3, 4]) {
      const cam = { x: 0, y: 0, zoom };
      expect(cameraForWriting(cam, size, rect, 13, { x: 100, y: 80 }), `zoom ${zoom}`).toBe(cam);
      expect(cameraForWriting(cam, size, rect, 13), `zoom ${zoom}, no point`).toBe(cam);
    }
    expect(WRITE_TEXT_MIN).toBe(12);
  });

  it('too small: 100 % about the clicked point (it stays under the pointer), the card in view', () => {
    const cam = { x: -400, y: -200, zoom: 0.5 };
    const at = { x: (100 - cam.x) * cam.zoom, y: (60 - cam.y) * cam.zoom };
    const next = cameraForWriting(cam, size, rect, 13, at);
    expect(next.zoom).toBe(1);
    // the world point under the pointer before is under it after (no card edge outside the view to correct)
    expect(next.x + at.x / next.zoom).toBeCloseTo(100, 6);
    expect(next.y + at.y / next.zoom).toBeCloseTo(60, 6);
  });

  it('a card that fits the view is shown whole after the flight', () => {
    // zoomed out far right of the card: at 100 % about the point the card would lie left of the view – it is brought in
    const cam = { x: 2000, y: 0, zoom: 0.25 };
    const next = cameraForWriting(cam, size, { x: 2000, y: 100, width: 360, height: 400 }, 13, { x: 10, y: 50 });
    expect(next.zoom).toBe(1);
    expect(next.x).toBeLessThanOrEqual(2000 - 48);
  });
});

describe('the camera follows the line written (cameraFollowingLine, requirement 4)', () => {
  const cam = { x: 0, y: 100, zoom: 2 };
  it('a line in the visible band: nothing moves', () => {
    expect(cameraFollowingLine(cam, { top: 200, bottom: 220 }, 0, 800)).toBe(cam);
  });

  it('a line under the keyboard\'s top comes above it with the margin; only y moves, by screen px over the zoom', () => {
    const next = cameraFollowingLine(cam, { top: 500, bottom: 520 }, 0, 480);
    expect(next.x).toBe(0);
    expect(next.zoom).toBe(2);
    expect(next.y).toBeCloseTo(100 + (520 + WRITE_LINE_MARGIN - 480) / 2, 6);
  });

  it('a line above the band comes down into it; a line taller than the band keeps its top in view', () => {
    expect(cameraFollowingLine(cam, { top: -40, bottom: -20 }, 0, 800).y).toBeCloseTo(100 + (-40 - WRITE_LINE_MARGIN) / 2, 6);
    const tall = cameraFollowingLine(cam, { top: 100, bottom: 1000 }, 0, 600);
    expect(tall.y).toBeCloseTo(100 + (100 - WRITE_LINE_MARGIN) / 2, 6);
  });
});

describe('the toolbar’s room above a card written in (cameraWithToolbarRoom, R14-GL6-G1, G2)', () => {
  const cam = { x: 5, y: 100, zoom: 2 };
  const line = { top: 70, bottom: 90 };
  it('a card whose top leaves the room: nothing moves', () => {
    expect(cameraWithToolbarRoom(cam, 64, line, 64, 800)).toBe(cam);
    expect(cameraWithToolbarRoom(cam, 300, line, 64, 800)).toBe(cam);
  });

  it('a card too near the area’s top (the touch’s toolbar at 48): down by the least amount, only y, by screen px over the zoom', () => {
    const next = cameraWithToolbarRoom(cam, 48, line, 64, 800);
    expect(next).toEqual({ x: 5, y: 100 - 16 / 2, zoom: 2 });
    // a top just out of view: down to the room as well
    expect(cameraWithToolbarRoom(cam, -40, line, 64, 800).y).toBeCloseTo(100 - 104 / 2, 6);
  });

  it('a top further out (the user scrolled it there) or a caret line that would leave the view: it stays (the toolbar docks)', () => {
    expect(cameraWithToolbarRoom(cam, -65, line, 64, 800)).toBe(cam);
    expect(cameraWithToolbarRoom(cam, 48, { top: 760, bottom: 780 }, 64, 800)).toBe(cam);
  });
});

describe('the native writing camera (cameraForWritingCard, R14-GL6-B10)', () => {
  const cam = { x: 5, y: 100, zoom: 2 };
  it('without a floating toolbar (iOS): the card above the keyboard as before, nothing else', () => {
    expect(cameraForWritingCard(cam, { top: 200, height: 100 }, 600, 0, 22)).toBe(cam);
    expect(cameraForWritingCard(cam, { top: 500, height: 100 }, 600, 0, 22)).toEqual(cameraFollowingLine(cam, { top: 500, bottom: 600 }, 0, 600));
  });

  it('Android: a high note at the area’s top gets the toolbar’s room above it (G1), the first line stays above the keyboard', () => {
    // the card's top at 10 px, a tall note: the camera moves down by 54 screen px (room 64), the zoom stays
    const next = cameraForWritingCard(cam, { top: 10, height: 900 }, 600, 64, 22);
    expect(next).toEqual({ x: 5, y: 100 - 54 / 2, zoom: 2 });
    // a card with room already: nothing moves
    expect(cameraForWritingCard(cam, { top: 120, height: 100 }, 600, 64, 22)).toBe(cam);
  });

  it('the keyboard lifts the card first; its new top is given the room only where it ends too near the top', () => {
    // a card at 500..600 above a keyboard at 560: up by 64 (its bottom 24 above the keyboard) – its top at 436 keeps its room
    const up = cameraForWritingCard(cam, { top: 500, height: 100 }, 560, 64, 22);
    expect(up).toEqual(cameraFollowingLine(cam, { top: 500, bottom: 600 }, 0, 560));
  });
});

describe('the word a double click on a card marks (startEdit `word`, U-E8)', () => {
  afterEach(() => useCanvasUi.setState({ selected: [], editing: undefined }));
  it('the edit carries the word and the tap it began with; a new request keeps the caret', () => {
    const ui = useCanvasUi.getState();
    ui.select(['n']);
    ui.startEdit('n', 'note', 7, { tap: { x: 10, y: 20, at: 1000 } });
    expect(useCanvasUi.getState().editing).toMatchObject({ id: 'n', kind: 'note', caret: 7, tap: { x: 10, y: 20, at: 1000 } });
    const first = useCanvasUi.getState().editing!.request;
    ui.startEdit('n', 'note', 7, { word: true });
    expect(useCanvasUi.getState().editing).toMatchObject({ caret: 7, word: true, request: first + 1 });
    expect(useCanvasUi.getState().editing?.tap, 'the second press is taken once').toBeUndefined();
  });
});
