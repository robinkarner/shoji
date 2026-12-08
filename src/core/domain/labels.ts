// Labels per column (r13-u11, Auftrag runde13-oberflaeche Paket U11; Robin N061 V340, N072 question 12 „Etiketten je Spalte
// (Empfehlung)“; U-E11): a label is stored app-wide (its own kind, data stage v6) and bound to a column; the surface shows it per
// column. One label per item (`Item.labelId`), a symbol of LABEL_ICONS and a name – no colour of its own (N072: „Zeichen und
// Name“, no „hervorheben“, the card's style stays after N025).
// The rule of one source: whether an item shows a label is said here alone (shownLabelOf) – the board's layout (the meta line in
// the card's height), the card, the phone card, the calendar's blocks and chips, the pinboard's item card, the details and the
// detail card read it. A label of another column stays stored on the item and shows nowhere; back in its column it shows again
// (requirement 4). Pure TypeScript, deterministic.
// r13-g3 (Robin N091 V398, N096 question 1 V412): the surface calls a label „Kategorie“ (die Kategorie, sie); the code keeps
// `label`, the stored keys stay. Code `CATEGORY`, `categorySoft`, `theme.cat` mean the column colours.

// r13-g19 (Robin N091 V399 „standarmäßg einfach eine standard abstufung pro etikette … im nachhinein änderbar pro etikette“, N096
// V413 „Regler Stufe 1–10“; G19-E3): a label's shade (1–10) – stored, or the default by the order of its sequence's creation
// (shadeOf); the labels of a column form one sequence, the labels without a column another. A card's tone is the shade of the label
// it shows in its column's colour (shownShadeOf; 0 = none). Changing a shade or removing a label writes the defaults of the later
// labels without a shade (frozenShadePatches), so no label changes its tone without an action on it.

import { LABEL_NAME_MAX_CHARS, LABEL_SHADE } from './limits';
import { byOrderThenId } from './order';
import { type Id, type Item, LABEL_ICONS, type Label, type LabelIcon, type Millis, type Patch, type SectionEdit } from './types';

/** Labels per column at most (requirement 1: „höchstens 12 je Spalte“). */
export const LABELS_PER_COLUMN_MAX = 12;
/** Name of a new label (focused and selected: typing replaces it). */
export const NEW_LABEL_NAME = 'Neue Kategorie';

/** Does `label` apply in column `columnId`? Its own column – or none (a label for every column; no surface creates one today). */
export function labelAppliesIn(label: Pick<Label, 'columnId'>, columnId: Id): boolean {
  return label.columnId === undefined || label.columnId === columnId;
}

/**
 * The label an item shows (requirement 3 and 4): its stored label when that exists and applies in the item's column; undefined
 * otherwise (none, an unknown one, one of another column – it stays stored). THE one rule of display, height and hit.
 */
export function shownLabelOf(labels: ReadonlyMap<Id, Label>, item: Pick<Item, 'labelId' | 'columnId'>): Label | undefined {
  if (item.labelId === undefined) return undefined;
  const label = labels.get(item.labelId);
  return label && labelAppliesIn(label, item.columnId) ? label : undefined;
}

/**
 * The item's stored label when it is bound to a column (R13-U11-B1): then the column decides whether it shows – shownLabelOf at
 * rest, the board's drag for its landing place in another column. Undefined: none, an unknown one, one for every column (it shows
 * alike everywhere).
 */
export function boundLabelOf(labels: ReadonlyMap<Id, Label>, item: Pick<Item, 'labelId'>): Label | undefined {
  if (item.labelId === undefined) return undefined;
  const label = labels.get(item.labelId);
  return label && label.columnId !== undefined ? label : undefined;
}

/**
 * What shownLabelOf reads of the labels, as a key (r13-g20): every label's id and column. Equal keys = every item shows a label
 * exactly where it did – a new shade, name or symbol keeps the key, so a layout that only asks whether a card has a label (the
 * board's meta line) need not run again.
 */
export function labelPlacesKey(labels: Iterable<Pick<Label, 'id' | 'columnId'>>): string {
  const parts: string[] = [];
  for (const l of labels) parts.push(`${l.id}\u0001${l.columnId ?? ''}`);
  return parts.sort().join('\u0002');
}

/** The labels of a column (its own, in their order: `order`, then id) – the choice in details, menus and the detail card. */
export function columnLabels(labels: Iterable<Label>, columnId: Id): Label[] {
  const out: Label[] = [];
  for (const l of labels) if (labelAppliesIn(l, columnId)) out.push(l);
  return out.sort(byOrderThenId);
}

/** The labels a column owns (bound to it; the editor of the column's window lists, moves and removes these). */
export function ownLabels(labels: Iterable<Label>, columnId: Id): Label[] {
  const out: Label[] = [];
  for (const l of labels) if (l.columnId === columnId) out.push(l);
  return out.sort(byOrderThenId);
}

/**
 * The symbols of a column's own labels in their order as one key („flag|star“; '' = none) – r13-fk1: the categories' half of the row
 * under the heads shows them; a key string, so a new shade or name of a label renders nothing there.
 */
export function ownLabelIconsKey(labels: Iterable<Label>, columnId: Id): string {
  return ownLabels(labels, columnId)
    .map((l) => l.icon)
    .join('|');
}

/** A typed name as stored: whitespace folded, trimmed, at most LABEL_NAME_MAX_CHARS characters; '' = no name (keep the old one). */
export function labelName(raw: string): string {
  return Array.from(raw.replace(/\s+/g, ' ').trim()).slice(0, LABEL_NAME_MAX_CHARS).join('').trim();
}

/** Do two names mean the same label? Compared as stored (labelName), case aside (r14-kf, E32: „ohne Groß- und Kleinschreibung“). */
export function sameLabelName(a: string, b: string): boolean {
  return labelName(a).toLocaleLowerCase('de') === labelName(b).toLocaleLowerCase('de');
}

/**
 * r14-kf (Auftrag runde14-1.0.2-teil-c Paket KF, E32; Robin N257: „Kategorien … wenn man einen Termin erstellt hat, auch erstellen
 * können dort“): the label a name typed at an item stands for in the item's column `columnId` – the one of the column's choice
 * (columnLabels) with the same name (sameLabelName: no second „Sport“), else a new one at the end of the column's list (newLabel:
 * name cut to LABEL_NAME_MAX_CHARS, the first free symbol, the shade of its turn). 'full': no such name and the column has
 * LABELS_PER_COLUMN_MAX of its own already. undefined: the name is empty (nothing to do).
 */
export function labelForName(labels: Iterable<Label>, columnId: Id, raw: string, id: Id, now: Millis): { label: Label; made: boolean } | 'full' | undefined {
  const name = labelName(raw);
  if (!name) return undefined;
  const all = [...labels];
  const same = columnLabels(all, columnId).find((l) => sameLabelName(l.name, name));
  if (same) return { label: same, made: false };
  const own = ownLabels(all, columnId);
  if (own.length >= LABELS_PER_COLUMN_MAX) return 'full';
  const label = newLabel({ id, columnId, name }, own, now);
  return label ? { label, made: true } : undefined;
}

/** The toast and undo label of making a label at an item and choosing it there (r14-kf: one entry for both). */
export function labelMadeToast(name: string): string {
  return `Kategorie „${name}“ angelegt`;
}

/**
 * r14-kg2 (ME16; ergebnis.json ent.ablage „Nach dem Anlegen sieht man in der Ablage nichts Neues. Darum sagt die Meldung Name und
 * Spalte“): the toast and undo label of a label made in the calendar's tray.
 */
export function labelInColumnToast(name: string, column: string): string {
  return `Kategorie „${name}“ in „${column}“ angelegt`;
}

/** r14-kg2 (ME16): the column has a label of that name already (sameLabelName) – nothing is made, the toast says so. */
export function labelExistsText(name: string): string {
  return `Kategorie „${name}“ gibt es schon`;
}

/** The first symbol the column's labels do not use yet (a new label is told apart at once); all used: the next in turn. */
export function nextLabelIcon(own: readonly Pick<Label, 'icon'>[]): LabelIcon {
  const used = new Set(own.map((l) => l.icon));
  return LABEL_ICONS.find((i) => !used.has(i)) ?? LABEL_ICONS[own.length % LABEL_ICONS.length];
}

/**
 * A new label at the end of the column's list, with the shade of its turn stored (G19-E3: newLabelShade) or the given one (a whole
 * number of LABEL_SHADE; r13-fk1: the suggestion „Prioritäten“); undefined when the column has LABELS_PER_COLUMN_MAX already or the
 * name is empty.
 */
export function newLabel(fields: { id: Id; columnId: Id; name: string; icon?: LabelIcon; shade?: number }, own: readonly Label[], now: Millis): Label | undefined {
  const name = labelName(fields.name);
  if (!name || own.length >= LABELS_PER_COLUMN_MAX) return undefined;
  const order = own.reduce((max, l) => Math.max(max, l.order + 1), 0);
  const shade = fields.shade !== undefined && storedShade(fields) !== undefined ? fields.shade : newLabelShade(own);
  return { id: fields.id, name, icon: fields.icon ?? nextLabelIcon(own), columnId: fields.columnId, order, shade, createdAt: now, updatedAt: now };
}

/**
 * Several new labels at the end of the column's list in this order (r13-fk1, FK1-E3: one action, one undo entry), each after the
 * ones before it; undefined when they do not all fit (LABELS_PER_COLUMN_MAX) or a name is empty – then none is made.
 */
export function newLabels(fields: readonly { id: Id; name: string; icon?: LabelIcon; shade?: number }[], columnId: Id, own: readonly Label[], now: Millis): Label[] | undefined {
  if (fields.length === 0 || own.length + fields.length > LABELS_PER_COLUMN_MAX) return undefined;
  const made: Label[] = [];
  for (const f of fields) {
    const label = newLabel({ ...f, columnId }, [...own, ...made], now);
    if (!label) return undefined;
    made.push(label);
  }
  return made;
}

// r13-fk1 (FK1-E3, FK1-E4; Robin N159 V520: „als automatisierte kategorie vorschlag, prioritäten standardmäßig 3 level.“): the
// suggestion „Prioritäten“ – 2 to 5 levels, 3 by default; one symbol for all (the level shows in the shade), the shades evenly from 9
// (top) to 2 (bottom), rounded. Once taken they are ordinary labels.

/** The levels the suggestion offers (FK1-E4: „Standard drei; … 2 bis 5“). */
export const PRIORITY_LEVELS = { min: 2, max: 5, standard: 3 } as const;
/** The names per number of levels, top first (FK1-E4). */
const PRIORITY_NAMES: Readonly<Record<number, readonly string[]>> = {
  2: ['Hoch', 'Niedrig'],
  3: ['Hoch', 'Mittel', 'Niedrig'],
  4: ['Dringend', 'Hoch', 'Mittel', 'Niedrig'],
  5: ['Dringend', 'Hoch', 'Mittel', 'Niedrig', 'Irgendwann'],
};
/** Every name the suggestion can make (a column that has one of them gets no suggestion). */
const PRIORITY_ALL_NAMES: readonly string[] = PRIORITY_NAMES[PRIORITY_LEVELS.max];
/** The symbol of every level (FK1-E4: „`flag` für alle“ – the editor allows the same symbol twice). */
export const PRIORITY_ICON: LabelIcon = 'flag';
/** The shades of the top and the bottom level (FK1-E4). */
const PRIORITY_SHADE_TOP = 9;
const PRIORITY_SHADE_BOTTOM = 2;
/** The suggestion's name (its title in the window). */
export const PRIORITY_TITLE = 'Prioritäten';

/** A number of levels the suggestion offers: whole, PRIORITY_LEVELS.min to max (anything else: the nearest; not a number: standard). */
export function priorityLevels(n: number): number {
  if (!Number.isFinite(n)) return PRIORITY_LEVELS.standard;
  return Math.min(PRIORITY_LEVELS.max, Math.max(PRIORITY_LEVELS.min, Math.round(n)));
}

/** The labels of the suggestion for `levels` levels, top first: name, symbol and shade (9 down to 2, evenly, rounded). */
export function priorityPreset(levels: number): { name: string; icon: LabelIcon; shade: number }[] {
  const n = priorityLevels(levels);
  const names = PRIORITY_NAMES[n];
  return names.map((name, i) => ({ name, icon: PRIORITY_ICON, shade: Math.round(PRIORITY_SHADE_TOP + ((PRIORITY_SHADE_BOTTOM - PRIORITY_SHADE_TOP) * i) / (n - 1)) }));
}

/** The names of the suggestion as one line („Hoch, Mittel, Niedrig“). */
export function priorityNamesText(levels: number): string {
  return PRIORITY_NAMES[priorityLevels(levels)].join(', ');
}

/**
 * FK1-E3: the suggestion shows unless a label of the column bears one of its names (any number of levels, case and spaces aside) –
 * and while the fewest levels still fit (11 or 12 labels: no number of levels could be taken, a shut suggestion would only stand in
 * the way; from 10 on „Übernehmen“ says what fits, priorityBlocked).
 */
export function prioritySuggested(own: readonly Pick<Label, 'name'>[]): boolean {
  if (own.length + PRIORITY_LEVELS.min > LABELS_PER_COLUMN_MAX) return false;
  const taken = new Set(own.map((l) => labelName(l.name).toLocaleLowerCase('de')));
  return !PRIORITY_ALL_NAMES.some((name) => taken.has(name.toLocaleLowerCase('de')));
}

/**
 * Why „Übernehmen“ is shut for `levels` levels in a column with `count` labels (FK1-E3: the free places do not reach); null = it
 * may. The words of the limit are those of „+ Kategorie“ at the limit („Höchstens 12 Kategorien je Spalte“).
 */
export function priorityBlocked(count: number, levels: number): string | null {
  const free = Math.max(0, LABELS_PER_COLUMN_MAX - count);
  if (priorityLevels(levels) <= free) return null;
  return free === 0 ? labelsFullText() : `Nur noch ${free} frei · ${labelsFullText()}`;
}

/** The limit in words (the toast of „+ Kategorie“, its hint when shut, the suggestion's reason). */
export function labelsFullText(): string {
  return `Höchstens ${LABELS_PER_COLUMN_MAX} Kategorien je Spalte`;
}

/** The toast and undo label of taking the suggestion („3 Kategorien angelegt“). */
export function labelsCreatedToast(n: number): string {
  return n === 1 ? 'Kategorie angelegt' : `${n} Kategorien angelegt`;
}

/** The shades a label can have (G19-E2: 1 the quietest above the tone without a category, 10 the strongest). */
export const LABEL_SHADES: readonly number[] = Array.from({ length: LABEL_SHADE.max - LABEL_SHADE.min + 1 }, (_, i) => LABEL_SHADE.min + i);
/** The shade of a card without a shown label (its column's tone without a category, `categorySoft`). */
export const NO_SHADE = 0;
/** The first default shade (G19-E3: „zuerst 5“). */
const FIRST_SHADE = 5;

/**
 * The order of the default shades (G19-E3): `first`; then, among the inner shades, each time the one farthest from the taken ones and
 * from NO_SHADE (a tie: the stronger); the two ends last by the same rule. For 1–10 from 5: [5, 9, 7, 3, 8, 6, 4, 2, 10, 1].
 */
export function shadeOrderOf(shades: readonly number[], first: number): number[] {
  const lo = Math.min(...shades);
  const hi = Math.max(...shades);
  const order = [first];
  const take = (pool: number[]) => {
    const left = pool.filter((s) => !order.includes(s));
    while (left.length > 0) {
      const gap = (s: number) => Math.min(...[NO_SHADE, ...order].map((t) => Math.abs(s - t)));
      let best = left[0];
      for (const s of left) if (gap(s) > gap(best) || (gap(s) === gap(best) && s > best)) best = s;
      order.push(best);
      left.splice(left.indexOf(best), 1);
    }
  };
  take(shades.filter((s) => s !== lo && s !== hi));
  take([hi, lo]);
  return order;
}

/** The default shades in the order labels get them (G19-E3). */
export const SHADE_ORDER: readonly number[] = shadeOrderOf(LABEL_SHADES, FIRST_SHADE);

/** A stored shade the rule takes (a whole number of LABEL_SHADE; anything else counts as absent). */
function storedShade(label: Pick<Label, 'shade'>): number | undefined {
  const s = label.shade;
  return s !== undefined && Number.isInteger(s) && s >= LABEL_SHADE.min && s <= LABEL_SHADE.max ? s : undefined;
}

/** The order of creation (G19-E3): `createdAt`, then id. */
function byCreation(a: Pick<Label, 'id' | 'createdAt'>, b: Pick<Label, 'id' | 'createdAt'>): number {
  return a.createdAt - b.createdAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

/** The labels of one sequence (G19-E3): those bound to `columnId`, or – undefined – those for every column; in creation order. */
export function shadePeers(labels: Iterable<Label>, columnId: Id | undefined): Label[] {
  const out: Label[] = [];
  for (const l of labels) if (l.columnId === columnId) out.push(l);
  return out.sort(byCreation);
}

/** The first default shade the fewest earlier labels bear (none yet: the first not borne; all borne once: from the front again). */
function nextDefault(borne: ReadonlyMap<number, number>): number {
  let best = SHADE_ORDER[0];
  let fewest = Infinity;
  for (const s of SHADE_ORDER) {
    const n = borne.get(s) ?? 0;
    if (n < fewest) {
      best = s;
      fewest = n;
    }
  }
  return best;
}

/** The shade of each label of one sequence (its stored one, else the default of its turn), in creation order. */
function sequenceShades(peers: readonly Label[]): Map<Id, number> {
  const borne = new Map<number, number>();
  const out = new Map<Id, number>();
  for (const l of [...peers].sort(byCreation)) {
    const s = storedShade(l) ?? nextDefault(borne);
    out.set(l.id, s);
    borne.set(s, (borne.get(s) ?? 0) + 1);
  }
  return out;
}

/**
 * The shade a label shows (G19-E3): its stored one; else the first default shade no earlier-created label of its sequence bears.
 * `columnLabels` may hold more than the sequence (the column's choice with the labels for every column): only its own count.
 */
export function shadeOf(label: Label, columnLabels: Iterable<Label>): number {
  const peers = shadePeers(columnLabels, label.columnId);
  if (!peers.some((l) => l.id === label.id)) peers.push(label);
  return sequenceShades(peers).get(label.id) ?? SHADE_ORDER[0];
}

/** The shade a new label of the sequence `own` stores (G19-E3): the default of the turn after all of them. */
export function newLabelShade(own: readonly Label[]): number {
  const borne = new Map<number, number>();
  for (const s of sequenceShades(own).values()) borne.set(s, (borne.get(s) ?? 0) + 1);
  return nextDefault(borne);
}

/**
 * Changing the shade of `changedId` or removing it (G19-E3): every later-created label of the sequence `own` without a stored shade
 * keeps the default it shows now – the edits that store it, for the same undo entry. Empty: none such, or `changedId` unknown.
 */
export function frozenShadePatches(own: readonly Label[], changedId: Id, now: Millis): SectionEdit<Label>[] {
  const ordered = [...own].sort(byCreation);
  const at = ordered.findIndex((l) => l.id === changedId);
  if (at < 0) return [];
  const shades = sequenceShades(ordered);
  return ordered.slice(at + 1).flatMap((l) => (storedShade(l) === undefined ? [{ id: l.id, before: l, after: { ...l, shade: shades.get(l.id) ?? SHADE_ORDER[0], updatedAt: now } }] : []));
}

/** The shade of every label (each in its sequence) – the cards' selectors read it once per labels map. */
export function labelShades(labels: Iterable<Label>): Map<Id, number> {
  const bySequence = new Map<Id | undefined, Label[]>();
  for (const l of labels) {
    const list = bySequence.get(l.columnId);
    if (list) list.push(l);
    else bySequence.set(l.columnId, [l]);
  }
  const out = new Map<Id, number>();
  for (const peers of bySequence.values()) for (const [id, s] of sequenceShades(peers)) out.set(id, s);
  return out;
}

/**
 * The shade of an item's tone (G19-E1, requirement 4): the shade of the label it shows in its column (shownLabelOf); NO_SHADE for
 * none – also for a label of another column, which shows nowhere. `shades` = labelShades(labels).
 */
export function shownShadeOf(labels: ReadonlyMap<Id, Label>, item: Pick<Item, 'labelId' | 'columnId'>, shades: ReadonlyMap<Id, number>): number {
  const label = shownLabelOf(labels, item);
  return label ? (shades.get(label.id) ?? SHADE_ORDER[0]) : NO_SHADE;
}

/** The toast and undo label of changing a label's shade (requirement 5). */
export function labelShadeToast(name: string, shade: number): string {
  return `Kategorie „${name}“: Stufe ${shade}`;
}

/**
 * The labels whose `order` changes when `id` moves one place up (-1) or down (+1) in the column's list: the list numbered 0..n-1
 * in its new order, only the changed ones returned (empty = nothing to do: at the edge, or unknown).
 */
export function movedLabels(own: readonly Label[], id: Id, dir: -1 | 1, now: Millis): Label[] {
  const list = [...own].sort(byOrderThenId);
  const i = list.findIndex((l) => l.id === id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= list.length) return [];
  [list[i], list[j]] = [list[j], list[i]];
  return list.flatMap((l, k) => (l.order === k ? [] : [{ ...l, order: k, updatedAt: now }]));
}

/** The items that carry the label (stored, whatever column they stand in now): removing it takes it from each of them. */
export function labelHolders(items: Iterable<Item>, labelId: Id): Item[] {
  const out: Item[] = [];
  for (const it of items) if (it.labelId === labelId) out.push(it);
  return out.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** The item patches of removing a label (requirement 1: „löschen … Rückgängig“): every holder loses it, in the same undo entry. */
export function labelRemovalPatches(holders: readonly Item[], labelId: Id): Patch[] {
  return holders.flatMap((it) => (it.labelId === labelId ? [{ itemId: it.id, before: { labelId }, after: { labelId: undefined } }] : []));
}

/** The patch that gives an item a label (or none: null); undefined = it has that one already. */
export function labelChoicePatch(item: Pick<Item, 'id' | 'labelId'>, labelId: Id | null): Patch | undefined {
  const next = labelId ?? undefined;
  if (item.labelId === next) return undefined;
  return { itemId: item.id, before: { labelId: item.labelId }, after: { labelId: next } };
}

/** The items with their number, „1 Element“ or „n Elemente“ (the question and the toast of removing; r14-bg, E31). */
export function cardsLabel(n: number): string {
  return n === 1 ? '1 Element' : `${n} Elemente`;
}

/** The question before removing a label that items carry (requirement 1: „Rückfrage mit der Zahl der Kasterl“). */
export function labelRemoveQuestion(name: string, holders: number): string {
  return `Kategorie „${name}“ löschen? ${cardsLabel(holders)} ${holders === 1 ? 'verliert' : 'verlieren'} sie.`;
}

/** The toast and undo label of removing a label. */
export function labelRemovedToast(name: string, holders: number): string {
  return holders > 0 ? `Kategorie „${name}“ gelöscht · ${cardsLabel(holders)} ohne Kategorie` : `Kategorie „${name}“ gelöscht`;
}

/** The toast and undo label of choosing a label for an item (none: „Kategorie entfernt“). */
export function labelChoiceToast(label: Pick<Label, 'name'> | undefined): string {
  return label ? `Kategorie: ${label.name}` : 'Kategorie entfernt';
}
