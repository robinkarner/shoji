// Ruhe-Geometrie einer Handy-Wochenseite (Plan §6.3; MobilePage baut sie, useMobileDrag trifft und landet darauf):
// Abschnitte je sichtbarer Spalte untereinander, Kasterl als Stapel in voller Breite. Die Lagen werden aus den gemessenen
// Höhen (Abschnitte je Spalten-Id, Kasterl je Element-Id) aufsummiert statt einzeln gemeldet: im Web feuert onLayout nur
// bei einer Größenänderung (ResizeObserver), ein nur verschobener Abschnitt oder ein umsortiertes Kasterl meldete sonst
// nie seine neue Lage. Noch nicht Gemessenes wird NaN (listHitTest/listReflow: Loch) und macht alles darunter unbekannt.
// Eingeklappte Abschnitte haben Höhe 0 und sind damit kein Ziel (ohne Liste gäbe es keine Lücke); ihr Kopf zählt in der
// Summe trotzdem mit.
//
// Dazu closeSourceSpec: die Lücken-Beschreibung einer Seite, die ihr Kasterl beim Drop an eine andere Woche abgibt
// (Drop während des Kanten-Blätterns) – Quelle zu, keine Lücke, also genau das Layout nach dem Commit.
//
// Compartments (r12s/p13 requirement 5 „Handy-Board ebenso“): a column with compartments is one panel with a frame per
// compartment and the cards without one below – in the geometry each of them is a section of its own (pageSections), so the
// phone's hit test, gap and landing (listHitTest, listReflow) work on them unchanged; only the list offset differs per section
// (listOffsets: the head and the frame's inset above the first frame's list, the gap and the inset above the others) and the
// sections of one panel follow each other without the gap between columns. A page without compartments is exactly as before.
//
// Projects on the phone (r13-u8 requirements 6 and 7 „auch am Handy“, R13-U8-B5): in the current week the quiet line „2 offen aus
// KW 43 · holen“ stands between the panel's head and its first stage – its height (PageExtras.leads) is part of the first section's
// list offset; in a past week the folded „Done“ (PageExtras.folds: the done tasks it holds, not laid out) is a narrow row of
// foldListH – a target like an empty compartment, its empty list that row less the frame's inner room.
//
// „Heute“ on the phone (r13-g22, G22-E2): every page reads the cell of its own week (cellSlotSource) – a „Heute“ column carries the
// view field `today` (withTodayView) and has its compartment „Heute“ and „Allgemein“ only on the page of today's week; on every
// other page it is a column without compartments (one section, no frame, no target). r13-g23 (G23-E2): on that page the line
// „holen“ stands above „Heute“ as above a project's first stage (its open dated tasks of past weeks, core todayCarry).

import { cellSections, cellSlotSource, type SlotColumn, slotListOf } from '../domain/slots';
import type { Column, Id, IsoWeek, Item } from '../domain/types';
import type { ListGeometry } from '../physics/listHitTest';
import { makeReflowSpec, type ReflowSpec } from './listReflow';

/** Maße der Handy-Seite (MobilePage); der Drag-Controller rechnet mit denselben Werten (ReflowSpec, Landeposition). */
interface PageMetrics {
  /** Innenabstand oben im Scroll-Inhalt. */
  padTop: number;
  /** Abstand zwischen zwei Abschnitten. */
  sectionGap: number;
  /** Abschnittskopf = Versatz Abschnitts- → Listenoberkante (ListGeometry.listOffset). */
  headerH: number;
  /** Abstand zwischen zwei Kasterln einer Liste (ReflowSpec.spacing). */
  cardGap: number;
  /** Höhe der leeren Liste („+“-Feld; ReflowSpec.emptyHeight). */
  emptyListH: number;
}

export const MOBILE_PAGE: Readonly<PageMetrics> = { padTop: 8, sectionGap: 12, headerH: 44, cardGap: 8, emptyListH: 48 };

/**
 * r14-hw (Auftrag runde14-1.0.2-teil-d Paket HW, E38; Robin N215-7 „… nimmt auch was von der wertvollen Breite oft vielleicht
 * weg“, N273 „diese hässliche vertikale Linie“): the strips of the neighbour weeks stand only while an element is dragged. `shown`
 * (0 at rest … 1 slid in) gives where the strip of `side` (-1 left, 1 right; `width` px wide) stands – `shift`, its translateX
 * from its place at the page's edge: at rest wholly beyond that edge – and how much of the page it lies over (`cover`): at rest
 * nothing, the page's whole width belongs to the elements; slid in it lies over the edge, never beside the elements, so nothing
 * on the page moves or wraps anew while it comes and goes (transform and opacity only).
 */
export function weekStripPlace(side: -1 | 1, shown: number, width: number): { shift: number; cover: number } {
  'worklet';
  const s = shown <= 0 ? 0 : shown >= 1 ? 1 : shown;
  // slid in: 0, not −0 on the left
  return { shift: s === 1 ? 0 : side * width * (1 - s), cover: width * s };
}

/** r14-hw (E38): the width of a page `pageW` px wide that no strip lies over, each strip covering `cover` px of its edge. */
export function phoneFreeWidth(pageW: number, cover: number): number {
  'worklet';
  return Math.max(0, pageW - 2 * Math.max(0, cover));
}

/**
 * Frames of the compartments on the phone (r12s/p13): the label strip on the left of a frame, the frame's border and inner room
 * to its cards (all round), the gap between two frames and between the last frame and the cards without one.
 * r13-u9 (U9 requirement 5, U-E13; VORGABE r13-u9a §2): the grid of the board – frames 4 apart (`gap`, before 6), „Allgemein“ 8
 * below the last (`freeGap`); the hollow is the cards' column widened by `edge` on the left and `edgeRight` on the right (R13-U9A-B3:
 * the panel's right padding is 7 px – 3, so 4 px stay to its outer edge), the cards in a frame `labelW − edge` right of those in
 * „Allgemein“ and flush with them on the right; an empty compartment is one narrow row of `emptyH` with its name across, its list
 * `emptyH − 2 × inset` high (slotEmptyListH).
 */
export const MOBILE_SLOT = { labelW: 20, inset: 4, gap: 4, freeGap: 8, edge: 4, edgeRight: 3, emptyH: 20 } as const;

/** r13-u9: the list height of an empty compartment on the phone (its narrow row less the frame's inner room above and below). */
export const SLOT_EMPTY_LIST_H = MOBILE_SLOT.emptyH - 2 * MOBILE_SLOT.inset;

/** Key of a section's measured height: the column's id, or `<column>/<compartment>` (`<column>/` = the cards without one). */
export function sectionKey(columnId: Id, slotId: string | undefined): string {
  return slotId === undefined ? columnId : `${columnId}/${slotId}`;
}

/**
 * What a page shows of its projects beside the cards (r13-u8, R13-U8-B5): per project column the height of the line „holen“ above
 * its stages (current week only; missing = none) and the done tasks its folded last stage holds (past weeks; missing or 0 = open),
 * with the list height of that folded row (foldListH: its height less the frame's inner room above and below).
 */
export interface PageExtras {
  leads?: Readonly<Record<Id, number>>;
  folds?: Readonly<Record<Id, number>>;
  foldListH?: number;
}

const NO_EXTRAS: PageExtras = {};

/** The list height of a folded „Done“ on the phone: its row (foldHeight, 44 at the touch) less the frame's inner room. */
export function foldListHeight(rowH: number): number {
  return Math.max(0, rowH - 2 * MOBILE_SLOT.inset);
}

/** One section of a page: a column, or – in a column with compartments – one compartment or the cards without one. */
export interface PageSection<T> {
  columnId: Id;
  /** Compartment id; '' = the cards without one; undefined = a column without compartments (or folded). */
  slotId?: string;
  key: string;
  /** First and last section of its column's panel (the head sits in the first; the gap to the next column follows the last). */
  first: boolean;
  last: boolean;
  /** Cards of the section in display order. */
  items: readonly T[];
  /** Section top → list top. */
  listOffset: number;
  /** r13-u8: the first stage of a project in the current week – the height of the line „holen“ above its frame (0 = none). */
  lead?: number;
  /** r13-u8: the folded last stage of a project in a past week – the done tasks it holds (not laid out). */
  folded?: number;
}

/** A column of a page: id, compartments and kind; a „Heute“ column with the view field `today` (r13-g22, withTodayView). */
export type PageColumn = Pick<Column, 'id'> & SlotColumn;

/** The cards a page lays out: id and what the derivation of the compartment reads (week where known: „Heute“, G18-E1). */
type PageCard = Pick<Item, 'id'> & Partial<Pick<Item, 'slotId' | 'date' | 'doneAt' | 'kind' | 'week'>>;

/**
 * The sections of a page in display order: one per column without compartments (or folded), one per compartment and one for the
 * cards without one in a column with compartments (cellSections: a card stands where its reference and date put it). A project
 * (r13-u8, U8 requirement 8 „Handy wie Board“) has no „Allgemein“: its stages only – the last one closes the panel; R13-U8-B5: its
 * line „holen“ (`extras.leads`) moves the first stage's list down, its folded „Done“ (`extras.folds`) is marked on the last.
 * r13-g22 (G22-E2): `week` – the page's week; each column as the cell of that week reads it (cellSlotSource): a „Heute“ column has
 * its compartment and „Allgemein“ only in today's week (with its `today`), elsewhere it is one section. Without `week` the column
 * itself (its compartments in every week).
 */
export function pageSections<T extends PageCard>(
  columns: readonly PageColumn[],
  lists: ReadonlyMap<Id, readonly T[]> | undefined,
  collapsed: Readonly<Record<string, boolean>>,
  m: Readonly<PageMetrics> = MOBILE_PAGE,
  extras: PageExtras = NO_EXTRAS,
  week?: IsoWeek,
): PageSection<T>[] {
  const out: PageSection<T>[] = [];
  for (const col of columns) {
    const folded = !!collapsed[col.id];
    const list: readonly T[] = folded ? NO_CARDS : (lists?.get(col.id) ?? NO_CARDS);
    const source = week === undefined ? col : cellSlotSource(col, week);
    const slots = slotListOf(source);
    if (folded || slots.length === 0) {
      out.push({ columnId: col.id, key: col.id, first: true, last: true, items: list, listOffset: m.headerH });
      continue;
    }
    const { ordered, counts } = cellSections(list, source);
    // a project's cards all stand in a stage (the derivation): no section after them
    const stages = col.slotMode === 'stages';
    const end = stages ? slots.length - 1 : slots.length;
    // r13-g23 (G23-E2): „Heute“ has the line „holen“ above its compartment too (on the page of today's week)
    const lead = stages || col.slotMode === 'today' ? (extras.leads?.[col.id] ?? 0) : 0;
    const doneFold = stages ? (extras.folds?.[col.id] ?? 0) : 0;
    let from = 0;
    counts.forEach((n, s) => {
      if (s > end) return;
      const slotId = s < slots.length ? slots[s].id : '';
      const listOffset = s === 0 ? m.headerH + lead + MOBILE_SLOT.inset : s < slots.length ? MOBILE_SLOT.gap + MOBILE_SLOT.inset : MOBILE_SLOT.freeGap;
      const sec: PageSection<T> = { columnId: col.id, slotId, key: sectionKey(col.id, slotId), first: s === 0, last: s === end, items: ordered.slice(from, from + n), listOffset };
      if (s === 0 && lead > 0) sec.lead = lead;
      if (s === end && doneFold > 0) sec.folded = doneFold;
      out.push(sec);
      from += n;
    });
  }
  return out;
}

/**
 * Ruhe-Geometrie einer Wochenseite (Inhaltskoordinaten des Scroll-Inhalts) im Format von listHitTest: Abschnitte in
 * Spaltenreihenfolge, `count` = sichtbare Spalten; eingeklappte Abschnitte haben Höhe 0 (kein Ziel), Löcher sind NaN.
 */
export interface PageGeom extends ListGeometry {
  week: IsoWeek;
  /** Column of each section. */
  columnIds: Id[];
  /** r12s/p13, only on a page with compartments: compartment of each section ('' = none), list offset of each section. */
  slotIds?: string[];
  listOffsets?: number[];
  /**
   * r13-u8, only on a page with a project: the stage index of each section in its project (-1 for any other section) and the
   * number of its project's stages (0 elsewhere) – stageLockedHit keeps a card out of the stages it may not enter.
   */
  stageAt?: number[];
  stageN?: number[];
  /**
   * r13-u9, only on a page with compartments: per section the height of its empty list (a compartment's narrow row:
   * SLOT_EMPTY_LIST_H; any other the „+“ field, m.emptyListH) and its least list height with cards (a compartment as tall as its
   * name on its side: `floors`; else 0) – the gap model's emptyHeights and floors (makeReflowSpec).
   */
  emptyHs?: number[];
  floors?: number[];
  tops: number[];
  heights: number[];
  cardYs: number[][];
  cardHs: number[][];
  cardCounts: number[];
}

const NO_CARDS: readonly never[] = [];

/**
 * Ruhe-Geometrie aus Datenstand und gemessenen Höhen: Abschnitts-Oberkanten = Innenabstand + Σ (Höhe + Abstand) der
 * Abschnitte darüber, Kasterl-Lagen = Σ (Höhe + Kasterl-Abstand) der Kasterl darüber. Fehlt eine Messung, ist ihre Höhe
 * NaN (Kasterl) bzw. 0 (Abschnitt) und jede Lage dahinter NaN. `lists` = Elemente je Spalten-Id in Anzeige-Reihenfolge
 * (fehlt eine Spalte, ist ihre Liste leer); eingeklappte Abschnitte zählen ohne Kasterl. r13-u9: `floors` = least list height
 * of a compartment with cards per section key (MobilePage: its name on its side); missing = 0. r13-u8 (R13-U8-B5): `extras` as in
 * pageSections – a folded „Done“ has the empty list of its row (extras.foldListH). r13-g22: the sections of the cells of `week`
 * (pageSections with the page's week – a „Heute“ column has its compartment only on the page of today's week).
 */
export function buildPageGeom(
  week: IsoWeek,
  columns: readonly PageColumn[],
  lists: ReadonlyMap<Id, readonly PageCard[]> | undefined,
  collapsed: Readonly<Record<string, boolean>>,
  sectionH: ReadonlyMap<string, number>,
  cardH: ReadonlyMap<Id, number>,
  m: Readonly<PageMetrics> = MOBILE_PAGE,
  floorsByKey?: ReadonlyMap<string, number>,
  extras: PageExtras = NO_EXTRAS,
): PageGeom {
  const columnIds: Id[] = [];
  const slotIds: string[] = [];
  const listOffsets: number[] = [];
  const emptyHs: number[] = [];
  const floors: number[] = [];
  const tops: number[] = [];
  const heights: number[] = [];
  const cardYs: number[][] = [];
  const cardHs: number[][] = [];
  const cardCounts: number[] = [];
  const stageAt: number[] = [];
  const stageN: number[] = [];
  let anySlots = false;
  let anyStages = false;
  let y = m.padTop;
  const byId = new Map(columns.map((c) => [c.id, c] as const));
  for (const sec of pageSections(columns, lists, collapsed, m, extras, week)) {
    const h = sectionH.get(sec.key);
    const folded = !!collapsed[sec.columnId];
    columnIds.push(sec.columnId);
    slotIds.push(sec.slotId ?? '');
    listOffsets.push(sec.listOffset);
    if (sec.slotId !== undefined) anySlots = true;
    // r13-u9: a compartment's empty list is its narrow row; its least height with cards the name on its side
    const compartment = sec.slotId !== undefined && sec.slotId !== '';
    // r13-u8: a folded „Done“ is a row of its own height (44 px at the touch: its face is a button)
    emptyHs.push(sec.folded ? (extras.foldListH ?? SLOT_EMPTY_LIST_H) : compartment ? SLOT_EMPTY_LIST_H : m.emptyListH);
    floors.push(compartment ? (floorsByKey?.get(sec.key) ?? 0) : 0);
    // r13-u8: a project's stage (its index and the number of stages) for the drag's stage lock
    const col = byId.get(sec.columnId);
    const stages = col?.slotMode === 'stages' ? (col.slots ?? []) : [];
    const at = stages.length > 0 && sec.slotId ? stages.findIndex((s) => s.id === sec.slotId) : -1;
    stageAt.push(at);
    stageN.push(at >= 0 ? stages.length : 0);
    if (at >= 0) anyStages = true;
    tops.push(y);
    heights.push(h !== undefined && y === y && !folded ? h : 0);
    // the sections of one panel follow each other; the gap between columns comes after its last one
    y = h !== undefined ? y + h + (sec.last ? m.sectionGap : 0) : Number.NaN;
    const list = sec.items;
    const ys: number[] = [];
    const hs: number[] = [];
    let cy = 0;
    for (const item of list) {
      const ch = cardH.get(item.id);
      ys.push(cy);
      hs.push(ch ?? Number.NaN);
      cy = ch !== undefined ? cy + ch + m.cardGap : Number.NaN;
    }
    cardYs.push(ys);
    cardHs.push(hs);
    cardCounts.push(list.length);
  }
  const g: PageGeom = { week, columnIds, tops, heights, count: columnIds.length, listOffset: m.headerH, cardYs, cardHs, cardCounts };
  if (anySlots) {
    g.slotIds = slotIds;
    g.listOffsets = listOffsets;
    g.emptyHs = emptyHs;
    g.floors = floors;
  }
  if (anyStages) {
    g.stageAt = stageAt;
    g.stageN = stageN;
  }
  return g;
}

/**
 * The phone's hit on a project's stage the dragged card may not enter (r13-u8, U8 requirement 4; R13-U8-B4/B5), as the board's
 * hit test (core/physics/hitTest stageBounds): `lock` 1 (an appointment, an open routine card with points) takes the last but one
 * over the last stage, `lock` 2 (a done routine card with points) the last over every stage – at the end of that stage (`srcSection`
 * = the lifted card's section, it does not count there). `out` = [section, index]; a hit it may take stays as it is.
 */
export function stageLockedHit(g: Pick<PageGeom, 'stageAt' | 'stageN' | 'cardCounts'>, section: number, index: number, lock: number, srcSection: number, out: number[]): void {
  'worklet';
  out[0] = section;
  out[1] = index;
  const at = section >= 0 && g.stageAt !== undefined && section < g.stageAt.length ? g.stageAt[section] : -1;
  if (at < 0 || lock === 0 || g.stageN === undefined) return;
  const n = g.stageN[section];
  const lo = lock === 2 ? n - 1 : 0;
  const hi = lock === 1 && n > 1 ? n - 2 : n - 1;
  const to = Math.max(lo, Math.min(hi, at));
  if (to === at) return;
  const s = section + (to - at);
  out[0] = s;
  out[1] = Math.max(0, (g.cardCounts[s] ?? 0) - (s === srcSection ? 1 : 0));
}

/**
 * Lücken-Beschreibung „Quelle zu, keine Lücke“: das Layout einer Seite, nachdem ihr Kasterl an eine andere Woche
 * gegangen ist. Ausgedrückt als Lücke an der Quellstelle, deren Höhe die Quelle genau aufhebt – Lücke + Abstand = 0, bzw.
 * die leere Liste, wenn die Quelle das einzige Kasterl war. Damit gilt neue Ruhe = alte Ruhe + Versatz (wie beim Drop in
 * die Lücke), und der Commit übernimmt ohne Sprung. Ohne gültige Quelle: Ruhe-Layout (es schließt sich nichts).
 * Argumente wie makeReflowSpec. r13-u9: with per-section empty heights and floors the section's list becomes exactly its list
 * without the source (`close`: no gap – an empty compartment its narrow row, never its floor).
 */
export function closeSourceSpec(
  heights: readonly ArrayLike<number>[],
  counts: ArrayLike<number>,
  sectionCount: number,
  srcSection: number,
  srcIndex: number,
  spacing: number,
  emptyHeight: number,
  emptyHeights?: ArrayLike<number>,
  floors?: ArrayLike<number>,
): ReflowSpec {
  'worklet';
  const src = makeReflowSpec(heights, counts, sectionCount, srcSection, srcIndex, -1, -1, 0, spacing, emptyHeight, emptyHeights, floors);
  if (src.srcSection < 0) return src;
  const gap = src.srcCount <= 1 ? src.srcEmpty : -spacing;
  const spec = makeReflowSpec(heights, counts, sectionCount, src.srcSection, src.srcIndex, src.srcSection, src.srcIndex, gap, spacing, emptyHeight, emptyHeights, floors);
  spec.close = 1;
  return spec;
}

/**
 * Heights of the gap a lifted card opens in each section of a page (r12s/p13 P13-B6): the card as it will land there, measured by
 * that section's placeholder (MobilePage GapSlot draws droppedItem in the section's width). A weekday compartment gives an
 * undated card its date line, a frame is narrower than a plain section and can wrap the title once more – a gap of the ghost's
 * height would leave the rest to a jump after the commit. `heights[i]` ≤ 0 = not measured yet; `week` = the page they belong to.
 */
export interface GapHeights {
  week: string;
  heights: number[];
}

export const NO_GAP_HEIGHTS: GapHeights = { week: '', heights: [] };

/** The measurements with section `section` of page `week` set to `h` (another page's measurements are dropped); a new object. */
export function withGapHeight(g: GapHeights, week: string, section: number, h: number): GapHeights {
  'worklet';
  if (section < 0) return g;
  const old = g.week === week ? g.heights : [];
  const n = Math.max(old.length, section + 1);
  const heights: number[] = [];
  for (let i = 0; i < n; i++) heights.push(i === section ? h : i < old.length ? old[i] : 0);
  return { week, heights };
}

/** Height of the gap in `section` of page `week`: the measured landing height, else (not measured yet, other page) `ghostH`. */
export function landedGapHeight(g: GapHeights, week: string, section: number, ghostH: number): number {
  'worklet';
  if (g.week !== week || section < 0 || section >= g.heights.length) return ghostH;
  const h = g.heights[section];
  return h > 0 ? h : ghostH;
}
