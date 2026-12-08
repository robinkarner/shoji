// Federnde Lücke am Handy (Plan §6.3 „Zielabschnitt öffnet Lücke (Feder)“, §5.5 Reflow = Transform-Deltas):
// Abschnitte liegen untereinander, ihre Kasterl als Stapel mit Abstand `spacing`. Ist ein Ziel gesetzt, schließt sich
// die Quelle (Kasterl darunter rücken um Quellhöhe + Abstand nach oben) und der Zielabschnitt öffnet ab dem
// Einfügeindex eine Lücke (Lückenhöhe + Abstand). Ohne Ziel bleibt alles im Ruhe-Layout (Platzhalter an der Quelle).
// Ergebnis sind Versätze gegenüber dem Ruhe-Layout: translateY je Kasterl innerhalb seines Abschnitts, translateY je
// Abschnitt (Summe der Höhenänderungen darüber) und Höhenänderung je Abschnitt. Ein Kasterl sitzt damit bei
// Ruhe-y + reflowSectionShift(Abschnitt) + reflowCardShift(Kasterl).
// Die Einzelfunktionen sind O(1) und allokationsfrei (je Card-Reaction ein Aufruf); listReflow liefert alles auf einmal.
// Indizes sind Datenindizes: ein Loch im Höhen-Array (Kasterl noch nicht gemeldet) zählt mit, trägt aber keine Höhe bei –
// dieselbe Regel wie der Hit-Test (listHitTest.ts).
// r13-u9 (U9 requirement 5, U-E13: compartments on the phone as narrow rows): a section's list may have its own empty height (an
// empty compartment is a narrow row, its list MOBILE_SLOT.emptyH − 2 × inset; any other empty list the „+“ field) and a least
// height while it holds cards (a compartment as tall as its name on its side, R13-U9A-B5) – `emptyHeights`/`floors` per section
// in makeReflowSpec. The growth of a section is then the change of max(floor, content) (an empty list: its empty height); without
// them everything is as before.
// r13-k2 (K-E2, AS-32 (b) Robin N094: „Was der Zeiger anpeilt, bleibt, wo es war, bis der Zeiger es erreicht“): while the finger
// moves, a spec may carry holds – extra growth per section (ReflowSpec.holds) that keeps what lies above the target from shrinking
// under the finger (holdAboveTarget). Growth and shift count them. The ghost lands where the card stands without them
// (withoutHolds); a drop with a commit keeps them until the commit's rebase lets them go (ReflowSpec.released), any other end of
// the drag springs back without them.

export interface ReflowSpec {
  srcSection: number; // −1 = Quelle nicht auf dieser Seite (nach dem Blättern)
  srcIndex: number;
  srcCount: number; // Kasterl im Quellabschnitt inklusive Quelle
  srcHeight: number;
  dstSection: number; // −1 = kein Ziel → Ruhe-Layout
  dstIndex: number; // Einfügeindex ohne die Quelle gezählt
  dstCount: number; // Kasterl im Zielabschnitt ohne die Quelle
  gapHeight: number; // Höhe der Lücke (Ghost-Höhe)
  spacing: number; // Abstand zwischen zwei Kasterln
  emptyHeight: number; // Listenhöhe ohne Kasterl (z. B. „+“-Feld; 0, wenn nichts steht)
  /** r13-u9: empty list height and least list height (with cards) of the source and the target section. */
  srcEmpty: number;
  dstEmpty: number;
  srcFloor: number;
  dstFloor: number;
  /** r13-u9: the rest content height of the source list (with the source) and of the target list (another section). */
  srcList: number;
  dstList: number;
  /** r13-u9: 1 = closeSourceSpec – the source closes without a gap (its section's list as after the commit). */
  close: number;
  /**
   * r13-k2 (K-E2): extra growth (≥ 0) per section on top of what source and gap give it, index = section; absent or shorter = none.
   * Only holdAboveTarget sets it, for the target the finger hit; every other spec (lift, cancel, drop, flip, bar) has none.
   */
  holds?: readonly number[];
  /**
   * r13-k2: on the rest spec of a commit's rebase only – the holds of the spec before it (the drop keeps them until the commit). The
   * new layout carries the offsets without them; a view rebases by its old offset less its part of them (releasedShift,
   * releasedGrowth) and springs from where it stands, so the held room closes after the commit render instead of during it.
   */
  released?: readonly number[];
}

export const REST_REFLOW: ReflowSpec = {
  srcSection: -1,
  srcIndex: -1,
  srcCount: 0,
  srcHeight: 0,
  dstSection: -1,
  dstIndex: -1,
  dstCount: 0,
  gapHeight: 0,
  spacing: 0,
  emptyHeight: 0,
  srcEmpty: 0,
  dstEmpty: 0,
  srcFloor: 0,
  dstFloor: 0,
  srcList: 0,
  dstList: 0,
  close: 0,
};

/** Height of a list with `count` cards of `content` height together: at least `floor`; without cards its empty height. */
function listHeight(content: number, count: number, floor: number, empty: number): number {
  'worklet';
  return count > 0 ? (content > floor ? content : floor) : empty;
}

/**
 * translateY eines Kasterls (Abschnitt `section`, Index `index` im Ruhe-Layout) innerhalb seines Abschnitts.
 * Die Quelle selbst bekommt 0: mit Ziel blendet die UI sie aus (die Lücke übernimmt), ohne Ziel bleibt sie Platzhalter.
 */
export function reflowCardShift(section: number, index: number, s: ReflowSpec): number {
  'worklet';
  if (s.dstSection < 0) return 0;
  const inSrc = s.srcSection >= 0 && section === s.srcSection;
  if (inSrc && index === s.srcIndex) return 0;
  let shift = 0;
  let j = index; // Index ohne die Quelle
  if (inSrc && index > s.srcIndex) {
    shift -= s.srcHeight + s.spacing;
    j = index - 1;
  }
  if (section === s.dstSection && j >= s.dstIndex) shift += s.gapHeight + s.spacing;
  return shift;
}

/**
 * The growth of a section from source and gap alone (reflowSectionGrowth without the holds). Stands before every worklet that calls
 * it (L-56: the worklets plugin turns a worklet into a constant that captures its callees when the module loads).
 */
function baseGrowth(section: number, s: ReflowSpec): number {
  'worklet';
  if (s.dstSection < 0) return 0;
  const isSrc = s.srcSection >= 0 && section === s.srcSection;
  if (isSrc) {
    const before = listHeight(s.srcList, s.srcCount, s.srcFloor, s.srcEmpty);
    // the gap takes the source's place in its own section; closeSourceSpec: the source closes, no gap
    if (section === s.dstSection && s.close !== 1) return listHeight(s.srcList - s.srcHeight + s.gapHeight, s.srcCount, s.srcFloor, s.srcEmpty) - before;
    return listHeight(s.srcList - s.srcHeight - s.spacing, s.srcCount - 1, s.srcFloor, s.srcEmpty) - before;
  }
  if (section !== s.dstSection) return 0;
  const before = listHeight(s.dstList, s.dstCount, s.dstFloor, s.dstEmpty);
  const after = s.dstCount > 0 ? s.dstList + s.spacing + s.gapHeight : s.gapHeight;
  return listHeight(after, s.dstCount + 1, s.dstFloor, s.dstEmpty) - before;
}

/**
 * Höhenänderung eines Abschnitts (Liste ohne Quelle, mit Lücke) gegenüber dem Ruhe-Layout. r13-u9: the change of its list height
 * (listHeight: at least its floor while it holds cards, its own empty height without) – without floors and own empty heights the
 * same as before (gap − source, empty − source, −(source + spacing), gap − empty, gap + spacing).
 */
export function reflowSectionGrowth(section: number, s: ReflowSpec): number {
  'worklet';
  const held = s.holds;
  const hold = held !== undefined && section >= 0 && section < held.length ? held[section] : 0;
  return baseGrowth(section, s) + hold;
}

/** translateY eines Abschnitts = Summe der Höhenänderungen aller Abschnitte darüber (r13-k2: with their holds). */
export function reflowSectionShift(section: number, s: ReflowSpec): number {
  'worklet';
  if (s.dstSection < 0) return 0;
  let dy = 0;
  if (s.srcSection >= 0 && s.srcSection < section) dy += baseGrowth(s.srcSection, s);
  if (s.dstSection < section && s.dstSection !== s.srcSection) dy += baseGrowth(s.dstSection, s);
  const held = s.holds;
  if (held !== undefined) {
    const n = section < held.length ? section : held.length;
    for (let i = 0; i < n; i++) dy += held[i];
  }
  return dy;
}

/**
 * r13-k2 (K-E2, AS-32 (b)): `next` – the spec for the target the finger hit (makeReflowSpec, no holds) – with what lies above that
 * target held against `prev` (the spec shown so far, with its holds). The section under the finger only ever widens around it: its
 * top never moves down and its bottom never moves up. So the sections above the new target keep as much of the growth they showed
 * as the target grows less than they give back – first what a section held already (so a held room stays where it is), then the
 * section the gap leaves (nearest above first), each at most what it showed – and where that is not enough (the target's own gap
 * got smaller) the target keeps its own growth. Below its source a gap smaller than the card (it lands without its label line in
 * a foreign column) is the target's own room first, never held above (R13-U11-B1: the gap stands where the card lands, so nothing
 * beside it moves after the drop). Below the target everything stays where it was unless the new gap is taller than
 * what the old one gives back (then it moves down by the difference). A gap that
 * moves down from a filled compartment into an empty one thus slides: the empty one grows upwards into the place the gap leaves,
 * the compartment the finger aims at below stays (B3: „Freunde“ → „Mi“ under a filled „Di“). Moving up (the new target above the
 * old one) every room held above the new target stays as it is – the sections there keep their height while the finger is below
 * them, so what it aims at above does not move up either; the target grows downwards. Without a target: `next` itself.
 */
export function holdAboveTarget(prev: ReflowSpec, next: ReflowSpec): ReflowSpec {
  'worklet';
  const b = next.dstSection;
  if (b < 0) return next;
  // what the sections down to the target showed so far, and what the new spec gives them without holds
  let before = 0;
  for (let i = 0; i <= b; i++) before += reflowSectionGrowth(i, prev);
  let above = 0;
  for (let i = 0; i < b; i++) above += baseGrowth(i, next);
  let deficit = before - baseGrowth(b, next) - above;
  // moving up: what is held above the new target stays, whatever the target needs
  const up = prev.dstSection >= 0 && b < prev.dstSection;
  if (!(deficit > 0) && !up) return next;
  const holds: number[] = [];
  for (let i = 0; i <= b; i++) holds.push(0);
  const had = prev.holds;
  let any = false;
  // R13-U11-B1 after r13-k2: below its source the card lands smaller than it stands (it loses its label line in a column where
  // the label does not apply, its date line below the compartments). That part is the card's own, not a section closing: the
  // target keeps it as room below its cards (its bottom stays, its top may rise) and takes it along to the next target, so the gap
  // stands where the card lands and the ghost lands in it – nothing beside the landed card moves after the drop. Held above, the
  // target and the gap would slide up after the commit. Only what the sections give back is held above (below).
  if (deficit > 0 && next.srcSection >= 0 && next.srcSection < b && next.srcHeight > next.gapHeight) {
    const shrink = baseGrowth(b, { ...next, gapHeight: next.srcHeight }) - baseGrowth(b, next);
    if (shrink > 0) {
      holds[b] = shrink < deficit ? shrink : deficit;
      deficit -= holds[b];
      any = true;
    }
  }
  // first the holds that stand already (nothing else moves), then the nearest section above; each at most what it showed
  for (let pass = 0; pass < 2 && (deficit > 0 || (up && pass === 0)); pass++) {
    for (let i = b - 1; i >= 0 && (deficit > 0 || (up && pass === 0)); i--) {
      let room = reflowSectionGrowth(i, prev) - baseGrowth(i, next) - holds[i];
      if (pass === 0) {
        const kept = had !== undefined && i < had.length ? had[i] : 0;
        if (kept < room) room = kept;
      }
      if (!(room > 0)) continue;
      const take = up && pass === 0 ? room : room < deficit ? room : deficit;
      holds[i] += take;
      deficit -= take;
      any = true;
    }
  }
  if (deficit > 0) {
    const own = reflowSectionGrowth(b, prev) - baseGrowth(b, next) - holds[b];
    if (own > 0) {
      holds[b] += own < deficit ? own : deficit;
      any = true;
    }
  }
  return any ? { ...next, holds } : next;
}

/** r13-k2: a section's part of the released holds in its shift (the sum of those above it); 0 without. */
export function releasedShift(section: number, s: ReflowSpec): number {
  'worklet';
  const r = s.released;
  if (r === undefined) return 0;
  const n = section < r.length ? section : r.length;
  let dy = 0;
  for (let i = 0; i < n; i++) dy += r[i];
  return dy;
}

/** r13-k2: a section's part of the released holds in its growth (its own); 0 without. */
export function releasedGrowth(section: number, s: ReflowSpec): number {
  'worklet';
  const r = s.released;
  return r !== undefined && section >= 0 && section < r.length ? r[section] : 0;
}

/** r13-k2: the spec without its holds (the ghost's landing place: where the commit puts the card once the held room is closed). */
export function withoutHolds(s: ReflowSpec): ReflowSpec {
  'worklet';
  if (s.holds === undefined) return s;
  const out: ReflowSpec = { ...s };
  delete out.holds;
  return out;
}

/**
 * Oberkante der Lücke relativ zur Listenoberkante des Zielabschnitts (nach dem Reflow): Summe aus Höhe + Abstand der
 * Kasterl vor dem Einfügeindex, ohne `skip` (Quelle im selben Abschnitt, sonst −1). Landeposition des Ghosts.
 * Ein Loch (noch nicht gemeldetes Kasterl) zählt beim Index mit, trägt aber nichts bei (sonst wäre das Ergebnis NaN).
 */
export function reflowGapTop(heights: ArrayLike<number>, count: number, skip: number, index: number, spacing: number): number {
  'worklet';
  const n = Math.min(count, heights.length);
  let y = 0;
  let j = 0;
  for (let i = 0; i < n && j < index; i++) {
    if (i === skip) continue;
    const h = heights[i];
    if (h === h && h !== undefined) y += h + spacing;
    j++;
  }
  return y;
}

/** Zahl der gültigen Kasterl eines Abschnitts: `counts` begrenzt, das Höhen-Array darf nicht kürzer sein; Unsinn → 0. */
function validCount(heights: readonly ArrayLike<number>[], counts: ArrayLike<number>, section: number): number {
  'worklet';
  const c = Math.min(counts[section] || 0, heights[section] ? heights[section].length : 0);
  return c > 0 ? c : 0;
}

/** Rest content height of a section's list: its cards and the gaps between them (a hole counts with no height). */
function listContent(heights: readonly ArrayLike<number>[], counts: ArrayLike<number>, section: number, spacing: number): number {
  'worklet';
  const cnt = validCount(heights, counts, section);
  let y = 0;
  for (let i = 0; i < cnt; i++) {
    const h = heights[section][i];
    if (h === h && h !== undefined) y += h;
    if (i > 0) y += spacing;
  }
  return y;
}

/** A per-section value (r13-u9: empty heights, floors), else the fallback. */
function perSection(values: ArrayLike<number> | undefined, section: number, fallback: number): number {
  'worklet';
  if (values === undefined || section < 0 || section >= values.length) return fallback;
  const v = values[section];
  return v === v && v !== undefined ? v : fallback;
}

/**
 * Reflow-Beschreibung aus der Ruhe-Geometrie: Kasterl-Höhen je Abschnitt (`counts` begrenzt die gültigen Einträge),
 * Quelle und Ziel. Ungültige Quelle → −1 (nur die Ziel-Lücke), ungültiges Ziel → Ruhe-Layout; der Einfügeindex wird
 * auf [0, dstCount] geklemmt. Aufruf beim Zielwechsel, das Ergebnis als SharedValue an die Kasterl. r13-u9: `emptyHeights` (per
 * section, else `emptyHeight`) and `floors` (per section, least list height with cards; else 0) – see the header.
 */
export function makeReflowSpec(
  heights: readonly ArrayLike<number>[],
  counts: ArrayLike<number>,
  sectionCount: number,
  srcSection: number,
  srcIndex: number,
  dstSection: number,
  dstIndex: number,
  gapHeight: number,
  spacing: number,
  emptyHeight: number,
  emptyHeights?: ArrayLike<number>,
  floors?: ArrayLike<number>,
): ReflowSpec {
  'worklet';
  const n = Math.min(sectionCount, heights.length, counts.length);
  let srcS = -1;
  let srcI = -1;
  let srcCount = 0;
  let srcHeight = 0;
  let srcList = 0;
  if (srcSection >= 0 && srcSection < n) {
    const cnt = validCount(heights, counts, srcSection);
    if (srcIndex >= 0 && srcIndex < cnt) {
      srcS = srcSection;
      srcI = srcIndex;
      srcCount = cnt;
      const h = heights[srcSection][srcIndex];
      srcHeight = h === h && h !== undefined ? h : 0; // Loch: Quelle noch nicht gemeldet
      srcList = listContent(heights, counts, srcSection, spacing);
    }
  }
  const srcEmpty = perSection(emptyHeights, srcS, emptyHeight);
  const srcFloor = perSection(floors, srcS, 0);
  if (dstSection < 0 || dstSection >= n) {
    return { srcSection: srcS, srcIndex: srcI, srcCount, srcHeight, dstSection: -1, dstIndex: -1, dstCount: 0, gapHeight, spacing, emptyHeight, srcEmpty, dstEmpty: emptyHeight, srcFloor, dstFloor: 0, srcList, dstList: 0, close: 0 };
  }
  const dstCount = validCount(heights, counts, dstSection) - (dstSection === srcS ? 1 : 0);
  const idx = Math.max(0, Math.min(dstCount, dstIndex));
  const dstList = dstSection === srcS ? srcList : listContent(heights, counts, dstSection, spacing);
  return {
    srcSection: srcS,
    srcIndex: srcI,
    srcCount,
    srcHeight,
    dstSection,
    dstIndex: idx,
    dstCount,
    gapHeight,
    spacing,
    emptyHeight,
    srcEmpty,
    dstEmpty: perSection(emptyHeights, dstSection, emptyHeight),
    srcFloor,
    dstFloor: perSection(floors, dstSection, 0),
    srcList,
    dstList,
    close: 0,
  };
}

interface ListReflow {
  spec: ReflowSpec;
  cardDy: number[][]; // je Abschnitt, je Kasterl: translateY innerhalb des Abschnitts
  sectionDy: number[]; // je Abschnitt: translateY
  sectionDh: number[]; // je Abschnitt: Höhenänderung
  gapTop: number; // Oberkante der Lücke relativ zur Listenoberkante des Zielabschnitts; −1 ohne Ziel
}

/**
 * Alle Versätze auf einmal. Argumente wie makeReflowSpec.
 * Test oracle / reserve, not on the app path: the phone reads reflowCardShift, reflowSectionShift, reflowSectionGrowth and
 * reflowGapTop per view (MobileCard, MobilePage, useMobileDrag).
 */
export function listReflow(
  heights: readonly ArrayLike<number>[],
  counts: ArrayLike<number>,
  sectionCount: number,
  srcSection: number,
  srcIndex: number,
  dstSection: number,
  dstIndex: number,
  gapHeight: number,
  spacing: number,
  emptyHeight: number,
): ListReflow {
  'worklet';
  const spec = makeReflowSpec(heights, counts, sectionCount, srcSection, srcIndex, dstSection, dstIndex, gapHeight, spacing, emptyHeight);
  const n = Math.min(sectionCount, heights.length, counts.length);
  const cardDy: number[][] = [];
  const sectionDy: number[] = [];
  const sectionDh: number[] = [];
  for (let sec = 0; sec < n; sec++) {
    const cnt = validCount(heights, counts, sec);
    const row: number[] = [];
    for (let i = 0; i < cnt; i++) row.push(reflowCardShift(sec, i, spec));
    cardDy.push(row);
    sectionDy.push(reflowSectionShift(sec, spec));
    sectionDh.push(reflowSectionGrowth(sec, spec));
  }
  let gapTop = -1;
  if (spec.dstSection >= 0) {
    const d = spec.dstSection;
    gapTop = reflowGapTop(heights[d], validCount(heights, counts, d), d === spec.srcSection ? spec.srcIndex : -1, spec.dstIndex, spacing);
  }
  return { spec, cardDy, sectionDy, sectionDh, gapTop };
}
