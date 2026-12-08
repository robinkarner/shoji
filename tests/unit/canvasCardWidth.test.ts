// The width limits of pinboard cards (r14-pw, Auftrag runde14-1.0.2-teil-c Paket PW, E28; Robin N214 „aber die Breite, die
// maximale, wieso?“, N237 with the accepted catch, N079 Datenerhalt): the READ limit 4000 of every kind (validateCanvasCard – sync,
// import, merge, actions), CARD_SIZES[kind].maxWidth unchanged as the write limit of today, the condition after a sync run
// (devicesReadWide: every device active in the last 90 days from 1.0.2 on, numerically per part; empty or unreadable = old), the
// write limit (writesWideCards, cardWriteMaxWidth) and every write path with it – „nie schmaler“ for a pull and „Größe ändern“.

import { describe, expect, it } from 'vitest';

import { CARD_SIZES, cardResizeMax, clampCardWidth } from '../../src/core/canvas/autoSize';
import { canvasCardId, copiedCard, resizeCardEdit } from '../../src/core/canvas/cardRules';
import { cardWriteMaxWidth, devicesReadWide, FIRST_VERSION_READING_WIDE, versionAtLeast, versionParts, writesWideCards } from '../../src/core/canvas/cardWidth';
import { noteFromMarquee } from '../../src/core/canvas/selection';
import { CANVAS_CARD_MAX_HEIGHT_PX, CANVAS_CARD_READ_MAX_WIDTH_PX } from '../../src/core/domain/limits';
import { CANVAS_CARD_KINDS, type CanvasCard, type CanvasCardKind } from '../../src/core/domain/types';
import { validateCanvasCard } from '../../src/core/domain/validate';
import { COMPACTION_WAIT_MS } from '../../src/core/sync/snapshot';

const T = Date.UTC(2026, 10, 26, 9, 0, 0);
const DAY = 86_400_000;
const card = (kind: CanvasCardKind, width: number, over: Partial<CanvasCard> = {}): CanvasCard => {
  const c: CanvasCard = { id: '', canvasId: 'cv', kind, refId: 'r1', x: 0, y: 0, width, z: 'a0', collapsed: false, createdAt: 1, updatedAt: 1, ...over };
  return { ...c, id: canvasCardId(c.canvasId, c.kind, c.refId) };
};
const device = (deviceId: string, appVersion: string, daysAgo: number) => ({ deviceId, appVersion, lastSyncAt: new Date(T - daysAgo * DAY).toISOString() });

describe('read limit (E28 (1))', () => {
  it('4000 for every kind beside the height limit; CARD_SIZES[kind].maxWidth stays the limit of today', () => {
    expect(CANVAS_CARD_READ_MAX_WIDTH_PX).toBe(4000);
    expect(CANVAS_CARD_READ_MAX_WIDTH_PX).toBe(CANVAS_CARD_MAX_HEIGHT_PX);
    expect(Object.fromEntries(CANVAS_CARD_KINDS.map((k) => [k, CARD_SIZES[k].maxWidth]))).toEqual({ note: 640, document: 960, item: 480, image: 1280 });
    const ctx = { canvasIds: new Set(['cv']) };
    for (const kind of CANVAS_CARD_KINDS) {
      expect(validateCanvasCard(card(kind, 4000), ctx), `${kind} 4000`).toEqual([]);
      expect(validateCanvasCard(card(kind, CARD_SIZES[kind].maxWidth + 8), ctx), `${kind} above today's limit`).toEqual([]);
      expect(validateCanvasCard(card(kind, 4008), ctx).map((e) => e.code), `${kind} 4008`).toEqual(['CARD_SIZE']);
      expect(validateCanvasCard(card(kind, CARD_SIZES[kind].minWidth - 1), ctx).map((e) => e.code), `${kind} below its least`).toEqual(['CARD_SIZE']);
    }
    expect(validateCanvasCard(card('note', 4008), ctx)[0].message).toBe('Größe der Karte außerhalb 160–4000 px Breite bzw. ab 48 px Höhe');
  });
});

describe('the condition after a sync run (E28 (3))', () => {
  it('app versions numerically per part: 1.0.10 after 1.0.2; empty or malformed = old', () => {
    expect(FIRST_VERSION_READING_WIDE).toBe('1.0.2');
    expect(versionParts('1.0.10')).toEqual([1, 0, 10]);
    expect([versionParts(''), versionParts('1.0.2-beta'), versionParts('v1.0'), versionParts('1..2')]).toEqual([undefined, undefined, undefined, undefined]);
    expect(versionAtLeast('1.0.10', '1.0.2'), 'numerically, not as text').toBe(true);
    expect(['1.0.2', '1.0.3', '1.1', '2', ' 1.0.2 '].map((v) => versionAtLeast(v, '1.0.2'))).toEqual([true, true, true, true, true]);
    expect(['1.0.1', '1.0.0', '1.0', '0.9.9', '', 'abc'].map((v) => versionAtLeast(v, '1.0.2'))).toEqual([false, false, false, false, false, false]);
  });

  it('every device active in the last 90 days from 1.0.2 on → wide; an active 1.0.0, an empty version or an unreadable file → not', () => {
    const now = T;
    expect(devicesReadWide({ devices: [device('dev-a', '1.0.2', 0), device('dev-b', '1.0.10', 3)], unreadable: [] }, now)).toBe(true);
    expect(devicesReadWide({ devices: [], unreadable: [] }, now), 'no other device').toBe(true);
    expect(devicesReadWide({ devices: [device('dev-a', '1.0.2', 0), device('dev-b', '1.0.0', 1)], unreadable: [] }, now), 'iPad on 1.0.0').toBe(false);
    expect(devicesReadWide({ devices: [device('dev-b', '1.0.1', 1)], unreadable: [] }, now)).toBe(false);
    expect(devicesReadWide({ devices: [device('dev-b', '', 1)], unreadable: [] }, now), 'empty version').toBe(false);
    expect(devicesReadWide({ devices: [device('dev-a', '1.0.2', 0)], unreadable: ['dev-c'] }, now), 'an unreadable device file').toBe(false);
    // a device last seen 91 days ago no longer counts; 90 days still does
    expect(devicesReadWide({ devices: [device('dev-b', '1.0.0', 91)], unreadable: [] }, now)).toBe(true);
    expect(devicesReadWide({ devices: [{ ...device('dev-b', '1.0.0', 0), lastSyncAt: new Date(now - COMPACTION_WAIT_MS).toISOString() }], unreadable: [] }, now)).toBe(false);
    expect(devicesReadWide({ devices: [{ ...device('dev-b', '1.0.0', 0), lastSyncAt: 'gestern' }], unreadable: [] }, now), 'a time that does not parse counts as active').toBe(false);
    // the own device runs this code: its file of before (an old version) never holds it
    expect(devicesReadWide({ devices: [device('dev-a', '1.0.1', 0), device('dev-b', '1.0.2', 0)], unreadable: [] }, now, 'dev-a')).toBe(true);
  });

  it('the write limit: without a target at once (once the flags are read); with one only after a run with the condition', () => {
    expect(writesWideCards({ loaded: true, syncTarget: false, afterRun: false }), 'ohne Sync-Ziel').toBe(true);
    expect(writesWideCards({ loaded: false, syncTarget: false, afterRun: false }), 'before the flags: a target may still come').toBe(false);
    expect(writesWideCards({ loaded: true, syncTarget: true, afterRun: false }), 'Sync-Ziel ohne Abgleich seit dem Start, nach einem Fehler').toBe(false);
    expect(writesWideCards({ loaded: true, syncTarget: true, afterRun: true }), 'alle Geräte ab 1.0.2').toBe(true);
    for (const kind of CANVAS_CARD_KINDS) {
      expect(cardWriteMaxWidth(kind, true)).toBe(4000);
      expect(cardWriteMaxWidth(kind, false)).toBe(CARD_SIZES[kind].maxWidth);
    }
  });
});

describe('the write paths with the write limit (E28 (2))', () => {
  const NOTE = CARD_SIZES.note.maxWidth;
  const at = 99;

  it('„nie schmaler“: a note 1200 wide at the limit of today – a pull or „Größe ändern“ to 1096 gives 1096, to 1300 stays 1200', () => {
    const wide = card('note', 1200);
    expect(cardResizeMax(NOTE, 1200)).toBe(1200);
    expect(cardResizeMax(4000, 1200)).toBe(4000);
    expect(cardResizeMax(NOTE, 300)).toBe(NOTE);
    // narrower as far as the hand goes – on the 8-px grid as every width (1100 → 1104)
    expect(resizeCardEdit(wide, { width: 1096 }, at, NOTE)?.after?.width).toBe(1096);
    expect(resizeCardEdit(wide, { width: 1100 }, at, NOTE)?.after?.width).toBe(1104);
    expect(resizeCardEdit(wide, { width: 1300 }, at, NOTE)).toBeUndefined(); // stays 1200: no edit
    expect(resizeCardEdit(wide, { width: 600 }, at, NOTE)?.after?.width).toBe(600);
    // wide: on up to 4000
    expect(resizeCardEdit(wide, { width: 1300 }, at, 4000)?.after?.width).toBe(1304);
    expect(resizeCardEdit(wide, { width: 9000 }, at, 4000)?.after?.width).toBe(4000);
    // a card of today's width stops at the limit of today; an item at 480, wide over 640
    expect(resizeCardEdit(card('note', 600), { width: 900 }, at, NOTE)?.after?.width).toBe(640);
    expect(resizeCardEdit(card('item', 220), { width: 900 }, at, cardWriteMaxWidth('item', false))?.after?.width).toBe(480);
    expect(resizeCardEdit(card('item', 220), { width: 900 }, at, cardWriteMaxWidth('item', true))?.after?.width).toBe(904);
    // a width off the grid read wider keeps itself as the most
    expect(clampCardWidth('note', 1208, cardResizeMax(NOTE, 1203))).toBe(1203);
  });

  it('copies are new cards: at most the write limit (the source keeps its width)', () => {
    const source = card('note', 1200);
    const copy = (maxWidth: number) => copiedCard(source, { canvasId: 'cv', kind: 'note', refId: 'r2', x: 16, y: 16, z: 'b0', at, maxWidth }).width;
    expect(copy(NOTE)).toBe(640);
    expect(copy(4000)).toBe(1200);
    expect(source.width).toBe(1200);
  });

  it('noteFromMarquee with the limit 640 and 4000', () => {
    expect(noteFromMarquee(0, 0, 900, 200, 1, 640)?.width).toBe(640);
    expect(noteFromMarquee(0, 0, 900, 200, 1, 4000)?.width).toBe(900);
    expect(noteFromMarquee(0, 0, 5000, 200, 1, 4000)?.width).toBe(4000);
    expect(noteFromMarquee(0, 0, 9000, 200, 0.5, 4000)?.width).toBe(4000);
  });
});
