// The short note in the card (r13-g32, Auftrag runde13-gestaltung Paket G32, G32-E1 to E3; Robin N098 V433 „vl sogar in felder
// einblenbar machen (könnte auch problematisch sein …“ – „vl“: a device's choice, off by default). What a board or phone card shows
// of its note: off, the quiet sign of G31 in the meta line; on, one line below the title – the start of the note in ink2, in the
// meta line's size and line height, cut with „…“ – and the sign goes at that card. The line is a fixed addition to the card's
// height through `extra` of core/layout/density cardHeight, like a routine's rows (core/layout/routineCard routineExtraHeight):
// one source for the board's layout, the card, its ghost and its landing height. Without the sign the meta line no longer stands
// for the note (core/layout/metaLine: `note` = the sign) – a card with a note and nothing else is as tall on as off.
// Calendar blocks (time geometry) and tray chips keep the sign; the pinboard shows neither (its own surface for notes).
// The choice (G32-E1, E4): a key of the repository's flag store (CARD_NOTES_FLAG, absent = off) – never exported, never synced,
// no field in Settings (src/ui/state/cardNotesPref.ts reads it once at the start); the same name in the board's menu „Ansicht“
// and in Einstellungen › Board (CARD_NOTES_LABEL).
// Pure TypeScript, deterministic.

import { DENSITY, type Density } from './density';

/** The name of the choice: the board's menu row and the row in Einstellungen › Board. */
export const CARD_NOTES_LABEL = 'Kurznotizen im Element';

/** The flag store's key of the device's choice (value '1' on, '0' off; absent = off, G32-E1). */
export const CARD_NOTES_FLAG = 'view.cardNotes';

/** The stored flag value → on ('1') or off (absent or anything else: the default). */
export function cardNotesFromFlag(raw: string | undefined): boolean {
  return raw === '1';
}

/** The value to store for on or off. */
export function cardNotesFlagValue(on: boolean): string {
  return on ? '1' : '0';
}

/** What a card shows of its short note. */
export interface CardNoteFace {
  /** G31's sign in the meta line (the line stands for it, metaLine `note`). */
  sign: boolean;
  /** G32's line below the title (its height goes into cardHeight's `extra`). */
  line: boolean;
}

const NONE: CardNoteFace = { sign: false, line: false };
const SIGN: CardNoteFace = { sign: true, line: false };
const LINE: CardNoteFace = { sign: false, line: true };

/** `hasNote` = the card shows a note (core/domain/shortNote hasShortNote); `linesOn` = the device's choice „Kurznotizen im Kasterl“. */
export function cardNoteFace(hasNote: boolean, linesOn: boolean): CardNoteFace {
  if (!hasNote) return NONE;
  return linesOn ? LINE : SIGN;
}

/** Height of the line with its gap to the title: the meta line's (G32-E2: its size and line height, its margin). */
export function cardNoteLineHeight(density: Density): number {
  'worklet';
  const m = DENSITY[density];
  return m.metaMarginTop + m.metaLineHeight;
}

/** What the line adds to cardHeight's `extra` (0 without it). */
export function cardNoteExtra(line: boolean, density: Density): number {
  'worklet';
  return line ? cardNoteLineHeight(density) : 0;
}

/** Characters of the note the line carries at most (the card cuts it with „…“ long before; a bound for the drawn string). */
export const CARD_NOTE_TEXT_MAX = 160;

/**
 * The text of the line: the note trimmed, every run of white space (line breaks too) one space – so the line shows the start of
 * the note as it reads, and „…“ wherever it does not fit – at most CARD_NOTE_TEXT_MAX code points (then „…“).
 */
export function cardNoteText(note: string, max: number = CARD_NOTE_TEXT_MAX): string {
  const flat = note.replace(/\s+/g, ' ').trim();
  const chars = Array.from(flat);
  if (chars.length <= max) return flat;
  return `${chars.slice(0, max).join('').trimEnd()}…`;
}
