// The words of the menus (r14-gf17, Auftrag runde14-1.0.1 Paket GF17 requirements 1 and 7; Systemanalyse N222: Überläufe Fund 6
// „K…“, Konsistenz K16). Pure TypeScript, deterministic.
// - A row's `hint` names a key only (isKeyHint); the row's current value (a week, a day, a category …) is its `value`, which gives
//   way to the name – a value as `hint` cut the name to „K…“.
// - One table of action names (ACTION_NAMES) for the details and the menus: the same action has one name everywhere
//   (K16: „Kopie nächste Woche“ in the details was „In nächste Woche duplizieren“ in the menu, „Auf Pinnwand …“ was
//   „Auf Pinnwand legen …“).
// - The words of „Auf Pinnwand kopieren …“ and „Auf Pinnwand verschieben …“ (r14-pt, E61): rows, sheet, undo entry, toast.
// - The values of the pinboard card's field window (cardFieldValues): week, day, time range, column, documents.

import { dayLabel, weekdayLabel, weekLabel } from './isoWeek';
import { plural } from './plural';
import type { IsoDate, IsoWeek } from './types';

/**
 * The names of the actions on an item, one source for the details' chips and the menus (K16). The menu's „Auf Pinnwand legen …“
 * opens the pinboards; the details' chip lays the item on the one pinboard at once or offers the same choice.
 */
export const ACTION_NAMES = {
  duplicate: 'Duplizieren',
  duplicateNextWeek: 'Kopie nächste Woche',
  placeOnCanvas: 'Auf Pinnwand legen …',
  /** r14-ma1 (E53): the multiple choice starts with this element, or takes it in; a chosen one goes out of it again. */
  choose: 'Auswählen',
  unchoose: 'Abwählen',
  /** r14-pt (E61): the chosen cards of a pinboard onto another one; each opens the sheet with the pinboards (transferTitle). */
  copyToCanvas: 'Auf Pinnwand kopieren …',
  moveToCanvas: 'Auf Pinnwand verschieben …',
  /** r14-pt (E61): every card of the pinboard is chosen (Strg+A). */
  chooseAll: 'Alle auswählen',
} as const;

// ── Cards onto another pinboard (r14-pt, E61) ──

/** The sheet's heading: the row's name without its „…“. */
export function transferTitle(mode: 'copy' | 'move'): string {
  return (mode === 'copy' ? ACTION_NAMES.copyToCanvas : ACTION_NAMES.moveToCanvas).replace(/ …$/, '');
}

/** A pinboard's row for assistive technology: „Auf „Urlaub“ verschieben“. */
export function transferRowName(mode: 'copy' | 'move', pinboard: string): string {
  return `Auf „${pinboard}“ ${mode === 'copy' ? 'kopieren' : 'verschieben'}`;
}

/** The undo entry of a transfer: „Karte auf „Urlaub“ verschoben“, „3 Karten auf „Urlaub“ kopiert“. */
export function transferLabel(mode: 'copy' | 'move', n: number, pinboard: string): string {
  return `${n === 1 ? 'Karte' : plural(n, 'Karte', 'Karten')} auf „${pinboard}“ ${mode === 'copy' ? 'kopiert' : 'verschoben'}`;
}

/** Its toast: the entry's words, and how many of the chosen cards lie there already (they were not laid there again). */
export function transferToast(mode: 'copy' | 'move', n: number, already: number, pinboard: string): string {
  const label = transferLabel(mode, n, pinboard);
  return already > 0 ? `${label} · ${already === 1 ? `1 Karte ${LIES_THERE}` : `${already} Karten liegen schon dort`}` : label;
}

/** The toast where every chosen card lies on that pinboard already – nothing was written. */
export function transferAllThere(n: number, pinboard: string): string {
  return `${n === 1 ? 'Liegt' : 'Liegen'} schon auf „${pinboard}“`;
}

/**
 * A pinboard's row where what would be laid lies already (Sammelrunde Los 1.0.2-D, R14-PT-B5: one constant, one form – before „liegt
 * schon da“ beside the toast's „liegt schon dort“): the sheet of a transfer and the submenu „Auf Pinnwand legen …“.
 */
export const LIES_THERE = 'liegt schon dort';

/** The toast's second action: the other pinboard opens, the cards chosen. */
export const TRANSFER_OPEN = 'Öffnen';
/** The sheet's row of the pinboard the cards lie on now: not to be chosen. */
export const TRANSFER_HERE = 'hier';
/** The sheet where there is only one pinboard. */
export const TRANSFER_ONLY_ONE = 'Es gibt nur diese Pinnwand. Lege zuerst eine weitere an.';

/**
 * The name of the element menu's row for the multiple choice (r14-ma1, E53): „Auswählen“, at an element already chosen „Abwählen“;
 * null = the view has no multiple choice (`able`), so no row. The calendar's follows in r14-ma2.
 */
export function chooseRowName(able: boolean, chosen: boolean): string | null {
  if (!able) return null;
  return chosen ? ACTION_NAMES.unchoose : ACTION_NAMES.choose;
}

/** The value of a row that needs a day first (dimmed, never hidden). */
export const NEEDS_DAY_TEXT = 'braucht Tag';

/** Modifiers before a key, with or without „+“ („Strg+D“, „⇧D“, „Alt+1“). */
const MODIFIER = '(?:Strg|Ctrl|Cmd|⌘|Alt|⌥|⇧|Umschalt)\\+?';
/**
 * A key: a letter, a digit, a function key, a named key or an arrow. r14-bg (E31, R14-GF17-G6): no gesture – „Klick“ and
 * „Doppelklick“ were keys here until 1.0.2, the hints are set as keys (the shortcuts dialog names the mouse's ways).
 */
const KEY = '(?:[A-Z0-9]|F\\d{1,2}|Enter|Entf|Esc|Tab|Leertaste|[←→↑↓])';
const KEY_HINT = new RegExp(`^(?:${MODIFIER})*${KEY}$`);

/** Is `hint` a key (GF17 requirement 1: `hint` stands only for keys)? */
export function isKeyHint(hint: string): boolean {
  return KEY_HINT.test(hint);
}

/** What the field window of an item card shows as each row's value. */
export interface CardFieldsInput {
  week: IsoWeek;
  /** The item's day; absent = none. */
  date?: IsoDate;
  /** The item's time range's name; absent = none. */
  rangeName?: string;
  /** The item's column's name. */
  columnName?: string;
  /** The item's documents. */
  docs: number;
}

/** The rows' values of the field window: „KW 47“, „Mi 18. Nov“ (or „kein Tag“), the range (or „keiner“, or „braucht Tag“). */
export function cardFieldValues(input: CardFieldsInput): { week: string; day: string; range: string; column: string | undefined; docs: string } {
  return {
    week: weekLabel(input.week),
    day: input.date ? `${weekdayLabel(input.date)} ${dayLabel(input.date)}` : 'kein Tag',
    range: input.date ? (input.rangeName ?? 'keiner') : NEEDS_DAY_TEXT,
    column: input.columnName,
    docs: input.docs > 0 ? String(input.docs) : 'keine',
  };
}
