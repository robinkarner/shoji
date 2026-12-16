// The calendar head and what yields when it gets tight (r13-gk5, N195
// and N198
// docs/runde13/n195/
// SPEZ-N195.md §5.1, Auftrag runde13-release-1.0 Paket GK5 Anf. 1 and 3). From 768 px one row:
//   [▯ 4] 8 KW 46 November 2026 ▾ 8 [‹ │ ▣ Aktuelle KW │ ›] ⟷ [Tag | 3 Tage | Woche] 12 [Zeitbereiche | Stunden] 24 [+ Aufgabe] 8 [Termin]
// side padding 16, the free room ⟷ at least 16, everything right of it anchored to the right edge. The tray's handle [▯ 4] stands
// only where the tray bar is shut into the head (place `head`). The title has ONE place per level for its widest case – the
// widest of the twelve months and KW 53 (R7-E6 a): paging never moves the week control under the pointer; a short month leaves a
// gap (accepted).
// The level depends only on the head's width (`areaWidth`: the window minus the fixed side panels and the open tray bar) and on
// whether the handle stands – never on the view, never on the shown month; reckoned before the paint from measured text widths
// (textWidth), never measured in the DOM. In this order, until it fits with 8 px in reserve (R7-E6 b):
//   mouse: 1 the month short („Nov“, MONTHS_SHORT – never gone, K7) · 2 both create buttons as symbols · 3 „Aktuelle KW“ as its
//          symbol · 4 the mode switch as a pair of symbols · 5 the title's open-arrow;
//   touch: 1 the create buttons go (the floating pair creates there, K9) · 2 the month short · 3 „Aktuelle KW“ as its symbol ·
//          4 the mode switch as a pair of symbols · 5 the open-arrow. r14-al2 (E51, SA-K4; N214
// N283): at the touch
//          the head starts at level 1 – one way to create per operation, the one „+“ in the corner and a tap on the free area; the
//          head's buttons stay with the mouse (headFirstLevel). Überholt durch E51
// (level 0 at the touch from about 1183 px).
// Never a button with text beside an equal one without. A richer level comes back only 16 px above its threshold (hysteresis while
// the window is dragged; Calendar's useHeadLevel asks without `prev` once the width stands, R13-GK2-G2).
// Beside a details overlay (768 to 1327 px: the panel lies OVER the calendar, `cover` px of the head; R7-E6 c, the reverse of GK2):
// the handle, the title and the week control keep their level and their place; the create buttons step back (the floating pair
// and the keys N, Umschalt+N stay), the two switches move to the overlay's edge – as words, else the mode switch as a pair of
// symbols, else they step back too (`headBeside`).
// Nachbesserung r14-ka2 (R14-KA2-B2, G1, B7; N222, N222-2
//): the open tray bar stands beside the grid in narrow wide windows now (E15: 820 and 780 in „Tag“ and „3 Tage“) –
// the head's width goes down to about 520 px. Two more levels, in the phone's order (phoneHeadModes, phoneHeadNav): at the touch
// 6 the week control without its arrows ([▣]; the swipe and the title's jump page, as on the phone) · 7 the mode switch steps
// into the menu „Ansicht“; with a mouse 6 the mode switch · 7 the arrows. Beside an overlay, before a switch steps back, the week
// control shows its middle as the symbol (it stands after the title: nothing left of it moves), then only „Tag | 3 Tage | Woche“
// stays; the mode switch stands in the menu „Ansicht“ meanwhile.
// r14-bf (P05): beside an overlay the title's open-arrow goes before „Tag | 3 Tage | Woche“ does, and what would not stand whole beside
// a very wide overlay is not shown (the week's arrows, the week control, the month, the title).
// The phone (below 768 px; SPEZ N187 §4.4 with N198): KW 46 ▾ 6 [▣] … [Tag | 3 Tage] 6 [▤ | ◷]; with a mouse (K11) the week
// control ‹ │ ▣ │ › instead of [▣] where it fits; the title's open-arrow from 390 px. r14-ka1 (E14, requirement 5): [Tag | 3 Tage
// | Woche]; the pair [▤ | ◷] yields first where the row is full (phoneHeadModes; 390 and 360) and stands in the menu „Ansicht“ in
// the phone's operation always; lower than 500 px the head joins the bar in one row (phoneInlineNeed, Topbar).
// Überholt durch N195/N198 (r13-gk2): [Ablage · 4 offen] [Tag | 3 Tage | Woche] [Zeitbereiche | Stunden] KW … [+ Aufgabe] [Termin]
// [‹ │ Aktuelle KW │ ›], the order, the input `tray` and `nav`.

import { MONTHS_LONG, MONTHS_SHORT } from '../domain/isoWeek';
import { quietFaceWidth, quietIconFace, quietPadX, quietTrackWidth } from './segmented';
import { textWidth } from './textWidth';

/** The head's measures, px (SPEZ-N195 §4, §5.1): one source for the rule and for what Calendar.tsx draws. */
export const CALENDAR_HEAD = {
  /** Row without its hairline: mouse and phone 56, touch 60. */
  rowH: 56,
  rowHTouch: 60,
  /** Every surface of the row: 34 with a mouse, 44 at the touch and on the phone. */
  controlH: 34,
  controlHTouch: 44,
  sidePad: 16,
  gap: 8,
  /** Between the two switches (the gap and 4 more). */
  switchGap: 12,
  /** Between the view group (the switches) and the create group. */
  groupGap: 24,
  /** The least free room between the place group (handle, title, week control) and the view group. */
  freeMin: 16,
  /** The title's own padding on both sides (its hover face). */
  titlePad: 8,
  titleGap: 10,
  titleChevron: 16,
  /** A text button: content 12 from its edge, symbol 16, 6 to the text. */
  buttonPad: 12,
  buttonIcon: 16,
  buttonGap: 6,
  /** The tray's handle: 8 before its symbol, 6 to the count, 8 after it – as wide as two digits need (R7-E6 h). */
  handlePad: 8,
  handleGap: 6,
  /** The week control's middle: content 10 from its dividers. */
  navPad: 10,
  navDivider: 1,
  phoneSidePad: 8,
  phoneGap: 6,
  /** The phone's title shows its open-arrow from this window width on. */
  phoneChevronFrom: 390,
} as const;

/**
 * The head's texts (the accessible names stay with the buttons). r14-ka1 (E14, N235 Frage 1 „Woche“): the phone offers the
 * week too (überholt: `phoneViews` nur Tag und 3 Tage).
 */
export const HEAD_TEXT = {
  views: ['Tag', '3 Tage', 'Woche'],
  phoneViews: ['Tag', '3 Tage', 'Woche'],
  modes: ['Zeitbereiche', 'Stunden'],
  task: 'Aufgabe',
  event: 'Termin',
  currentWeek: 'Aktuelle KW',
  /** r14-gf17 (GF17 requirement 7, K16): the same jump in „Tag“ and „3 Tage“ goes to today and says so. */
  today: 'Heute',
} as const;

/**
 * r14-gf17 (GF17 requirement 7; Konsistenz K16: „Aktuelle KW“ jumped to today in „Tag“ and „3 Tage“ too): the middle of the week
 * control – the word and the accessible name by the view. The middle keeps the width of the wider „Aktuelle KW“ (navMiddleWidth),
 * so a switch of the view changes neither the level nor any place in the head.
 */
export function navJumpText(view: 'day' | '3day' | 'week'): { text: string; name: string } {
  return view === 'week' ? { text: HEAD_TEXT.currentWeek, name: 'Zur aktuellen KW' } : { text: HEAD_TEXT.today, name: 'Zu heute' };
}

/** 8 px in every condition; a richer level 16 px later. */
export const HEAD_RESERVE = 8;
export const HEAD_HYSTERESIS = 16;

export type HeadLevel = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;
export const HEAD_LEVELS: readonly HeadLevel[] = [0, 1, 2, 3, 4, 5, 6, 7];
/** The last level: what does not fit there, nothing fits (r14-ka2 Nachbesserung: two levels after the open-arrow). */
export const HEAD_LAST_LEVEL: HeadLevel = 7;

/**
 * r14-al2 (E51, SA-K4): the richest level the head takes – at the touch 1, the level without the create buttons (the one „+“ in the
 * corner creates there), with the mouse 0.
 */
export function headFirstLevel(touch: boolean): HeadLevel {
  return touch ? 1 : 0;
}

export interface CalendarHeadInput {
  /** The head's width: the window minus the fixed side panels and the open tray bar, px. */
  areaWidth: number;
  touch: boolean;
  /** The tray's handle stands in the head (the tray bar is shut): its open items (the handle is as wide as two digits). */
  handle?: number;
  /** What an open details overlay covers of the head's width, px (absent or 0: nothing lies over the head). */
  cover?: number;
}

/** How the title shows its month: the whole name with the year, or the short name without it (K7: never gone). */
export type HeadMonth = 'long' | 'short';

/** What a level shows. */
export interface CalendarHeadParts {
  month: HeadMonth;
  /** The create buttons stand (at the touch they go first: the floating pair creates there). */
  create: boolean;
  createText: boolean;
  navText: boolean;
  modeText: boolean;
  chevron: boolean;
  /** r14-ka2 Nachbesserung: the week control's arrows ‹ › stand (else its middle [▣] alone, as on the phone at the touch). */
  navArrows: boolean;
  /** r14-ka2 Nachbesserung: the mode switch stands in the head (else in the menu „Ansicht“, as on the phone). */
  modes: boolean;
}

/** What a level shows with a mouse or at the touch. */
export function headParts(level: HeadLevel, touch: boolean): CalendarHeadParts {
  if (touch) return { create: level < 1, createText: true, month: level < 2 ? 'long' : 'short', navText: level < 3, modeText: level < 4, chevron: level < 5, navArrows: level < 6, modes: level < 7 };
  return { month: level < 1 ? 'long' : 'short', create: true, createText: level < 2, navText: level < 3, modeText: level < 4, chevron: level < 5, modes: level < 6, navArrows: level < 7 };
}

/** Height of a surface in the head. */
export function headControl(touch: boolean): number {
  return touch ? CALENDAR_HEAD.controlHTouch : CALENDAR_HEAD.controlH;
}

/** Width of a text in JetBrains Mono (every character 0.6 em). */
export function monoWidth(text: string, size: number): number {
  return [...text].length * size * 0.6;
}

const H = CALENDAR_HEAD;

/** The widest KW the title shows („KW 53“, mono: every two-digit week is as wide). */
export const HEAD_WIDEST_KW = 'KW 53';

/** Widest year the title can show: four of the widest digit (Inter's digits are not tabular). */
function widestYear(size: number): number {
  return 4 * Math.max(...'0123456789'.split('').map((d) => textWidth(d, 'medium', size)));
}

/**
 * r14-gl5 (requirement 8, GPV6): the short form's year of a week outside the current ISO year – „’25“ in the month's place (the long
 * form names month and year anyway). Two digits: as wide as a short month (the widest „’44“ 36.5 px, „Nov“ 34.8 px); the full year
 * would take 12 px more and every level of the head would move (the narrowest, 520 px beside the bar, would no longer fit).
 */
export function headShortYear(year: number): string {
  return `’${String(year).slice(-2)}`;
}

/** The widest short year (headShortYear) of the years 2000 to 2099. */
function widestShortYear(size: number): number {
  let widest = 0;
  for (let y = 0; y < 100; y++) widest = Math.max(widest, textWidth(headShortYear(2000 + y), 'medium', size));
  return widest;
}

/**
 * The widest month the title can show in a form, Inter 500 18 px: every long name with its year, every short name alone – r14-gl5
 * (requirement 8, GPV6): or the short year of a week outside the current ISO year (headShortYear). The place is held for the widest
 * of both always, so paging over the year's edge never moves the week control (R7-E6 a).
 */
export function headMonthWidth(month: HeadMonth): number {
  if (month === 'short') return Math.max(widestShortYear(18), ...MONTHS_SHORT.map((m) => textWidth(m, 'medium', 18)));
  return Math.max(...MONTHS_LONG.map((m) => textWidth(`${m} `, 'medium', 18))) + widestYear(18);
}

/** The title's fixed place at a level: „KW 53“ in mono 18, the widest month, the open-arrow; its own padding on both sides. */
export function headTitleWidth(month: HeadMonth | undefined, chevron: boolean): number {
  return H.titlePad + monoWidth(HEAD_WIDEST_KW, 18) + (month ? H.titleGap + headMonthWidth(month) : 0) + (chevron ? H.titleGap + H.titleChevron : 0) + H.titlePad;
}

/** A text button of the head (symbol, semibold text) or, without text, its square. */
export function headButtonWidth(text: string | undefined, touch: boolean): number {
  if (text === undefined) return headControl(touch);
  return H.buttonPad + H.buttonIcon + H.buttonGap + textWidth(text, 'semibold', 14) + H.buttonPad;
}

/** The pair of create buttons with their gap. */
export function createPairWidth(text: boolean, touch: boolean): number {
  return headButtonWidth(text ? HEAD_TEXT.task : undefined, touch) + H.gap + headButtonWidth(text ? HEAD_TEXT.event : undefined, touch);
}

/** The tray's handle: symbol and count (Inter 600 14), as wide as two digits need – the same width for 0 to 99 (R7-E6 h). */
export function handleWidth(touch: boolean): number {
  return Math.max(headControl(touch), H.handlePad + H.buttonIcon + H.handleGap + Math.ceil(textWidth('00', 'semibold', 14)) + H.handlePad);
}

/**
 * Nachbesserung r14-ka2 (R14-KA2-G3): the handle's drawn face with two digits – its symbol at handleIconInset (R13-GK5-G3), so at
 * the touch 6 px wider than `handleWidth` reckons; the phone's bar reserves this before its switcher (the switcher never runs
 * under the handle).
 */
export function handleFaceWidth(touch: boolean): number {
  return Math.max(handleWidth(touch), handleIconInset(touch) + H.buttonIcon + H.handleGap + Math.ceil(textWidth('00', 'semibold', 14)) + H.handlePad);
}

/**
 * R13-GK5-G3 (K5 „open and shut at the same spot“): where the handle's symbol starts, px from its edge – where the square „Ablage
 * einklappen“ of the open bar's head draws its own (centred in its 34 / 44). The content stands from the left; the room for a
 * second digit lies on the right, so the symbol never moves under the pointer when the bar opens or shuts.
 */
export function handleIconInset(touch: boolean): number {
  return (headControl(touch) - H.buttonIcon) / 2;
}

/** Room the middle keeps beyond its estimated widest word: the font's kerning changes a label by under 1 px (textWidth.ts). */
const NAV_WORD_SLACK = 1;

/**
 * r14-gf17 (GF17 requirement 7): the middle of the week control with its word – as wide as the widest word („Aktuelle KW“) in
 * every view, its content centred; so a switch to „Heute“ (Tag, 3 Tage) moves nothing in the head (Lage Δ 0, N198).
 */
export function navMiddleWidth(): number {
  return H.navPad + H.buttonIcon + H.buttonGap + textWidth(HEAD_TEXT.currentWeek, 'semibold', 14) + H.navPad + NAV_WORD_SLACK;
}

/**
 * The week control as one group: two square arrows around the middle (symbol and „Aktuelle KW“, or its square); r14-ka2
 * Nachbesserung: without `arrows` the middle's square alone (the phone's [▣] at the touch).
 */
export function navGroupWidth(text: boolean, touch: boolean, arrows = true): number {
  const c = headControl(touch);
  const middle = text ? navMiddleWidth() : c;
  return arrows ? c + H.navDivider + middle + H.navDivider + c : middle;
}

/** A head switch: its labels as text faces or as a pair of symbols. */
export function headSwitchWidth(labels: readonly string[], text: boolean, touch: boolean, phone = false): number {
  const c = headControl(touch || phone);
  const padX = quietPadX('m', touch, phone);
  return quietTrackWidth(labels.map((l) => (text ? quietFaceWidth(l, 'm', padX) : quietIconFace(c, touch || phone))));
}

/**
 * Both switches with their gap: „Tag | 3 Tage | Woche“ always in words, „Zeitbereiche | Stunden“ in words or as symbols; r14-ka2
 * Nachbesserung: without `modes` the view switch alone (the mode switch stands in the menu „Ansicht“).
 */
export function headSwitchesWidth(modeText: boolean, touch: boolean, modes = true): number {
  const views = headSwitchWidth(HEAD_TEXT.views, true, touch);
  return modes ? views + H.switchGap + headSwitchWidth(HEAD_TEXT.modes, modeText, touch) : views;
}

/**
 * The place group at a level – handle, title, week control – from the head's left edge (its side padding included); `navText` and
 * `chevron` as the head shows them beside an overlay (headBeside), else the level's; r14-bf: `less` – what of the title and the week
 * control a very wide overlay leaves (HeadBesideForm `nav`, `title`).
 */
export function placeGroupWidth(
  input: Pick<CalendarHeadInput, 'touch' | 'handle'>,
  level: HeadLevel,
  navText?: boolean,
  chevron?: boolean,
  less: Pick<HeadBesideForm, 'nav' | 'title'> = {},
): number {
  const p = headParts(level, input.touch);
  const parts: number[] = [];
  if (input.handle !== undefined) parts.push(handleWidth(input.touch));
  if (less.title !== 'none') parts.push(headTitleWidth(less.title === 'kw' ? undefined : p.month, chevron ?? p.chevron));
  if (less.nav !== 'none') parts.push(navGroupWidth(navText ?? p.navText, input.touch, p.navArrows && less.nav !== 'middle'));
  return H.sidePad + parts.reduce((w, part) => w + part, 0) + Math.max(0, parts.length - 1) * H.gap;
}

/** What the wide head needs at `level`, px: both side paddings, every surface, the gaps and the least free room. */
export function calendarHeadNeed(input: Omit<CalendarHeadInput, 'areaWidth' | 'cover'>, level: HeadLevel): number {
  const p = headParts(level, input.touch);
  const create = p.create ? H.groupGap + createPairWidth(p.createText, input.touch) : 0;
  return placeGroupWidth(input, level) + H.freeMin + headSwitchesWidth(p.modeText, input.touch, p.modes) + create + H.sidePad;
}

/**
 * The level of the wide head: the first whose need and the reserve fit the head's width; a level richer than `prev` (the level
 * shown so far) must fit with the hysteresis on top. Nothing fits: the last level. A details overlay does not change it (the place
 * group keeps its level and place; `headBeside` says what stands beside the overlay). Without `prev`: the level of a fresh head.
 */
export function calendarHeadLevel(input: CalendarHeadInput, prev?: HeadLevel): HeadLevel {
  for (const level of HEAD_LEVELS) {
    if (level < headFirstLevel(input.touch)) continue;
    const extra = prev !== undefined && level < prev ? HEAD_HYSTERESIS : 0;
    if (calendarHeadNeed(input, level) + HEAD_RESERVE + extra <= input.areaWidth) return level;
  }
  return HEAD_LAST_LEVEL;
}

/**
 * What stands right of the place group beside a details overlay: both switches in words, the mode switch as symbols, the view
 * switch alone (r14-ka2 Nachbesserung; the mode switch stands in the menu „Ansicht“ then), or none.
 */
export type HeadBeside = 'switches' | 'pair' | 'views' | 'none';

/** The head beside an overlay: what stands right of the place group, and whether the week control keeps its word. */
export interface HeadBesideForm {
  show: HeadBeside;
  /** The week control's middle in words (the level's) – false: its symbol, so a switch keeps its place beside the overlay. */
  navText: boolean;
  /**
   * The title's open-arrow (the level's) – false only where nothing stands beside the place group and it would not stand whole
   * between its paddings with it (Nachbesserung r14-sl1, R14-SL1-B1); r14-bf (P05): and where „Tag | 3 Tage | Woche“ stays by it.
   */
  chevron: boolean;
  /**
   * r14-bf (P05 „Ein Knopf, der nicht ganz passt, wird nicht gezeigt“): the week control beside a very wide overlay – 'middle' its
   * [▣] without the arrows, 'none' nothing; absent: the level's.
   */
  nav?: 'middle' | 'none';
  /** r14-bf: the title beside an overlay that leaves less than its month needs – 'kw' the week alone, 'none' nothing; absent: whole. */
  title?: 'kw' | 'none';
}

/**
 * Beside a details overlay (`cover` > 0): the create buttons step back and the switches end at the overlay's edge (its side
 * padding before it) – in words if the level shows them so and they fit, else with the mode switch as a pair of symbols.
 * r14-ka2 Nachbesserung (R14-KA2-G1, B7; G5 „Kontextfest“; N222-2): before a switch steps back, the week control shows its middle
 * as the symbol (title and handle stay on their pixels); then the view switch alone; only then none – with the level's week
 * control (nothing changes where nothing would stand).
 * Nachbesserung r14-sl1 (R14-SL1-B1; R7-E6 c): with none beside it, the place group itself stands whole between its paddings – at
 * 768 px beside the 384-px overlay (E17) it was 0.8 px too wide for the 384 px left. It then takes the next forms of its own (the
 * week control's symbol, then the title without its open-arrow – the title still opens the month); handle, title and the week's
 * arrows keep their places and their level; the same on both sides.
 * r14-bf (Auftrag runde14-1.1-marke-1 Paket BF requirement 2, P05): before „Tag | 3 Tage | Woche“ goes, the title's open-arrow does
 * (at 1180 × 820 beside the 384-px overlay 13 px were missing, E17; the handed list of KA2, point 13, had promised it stays) – it
 * also goes before a longer week control. And with none beside: what does not stand whole is not shown – the week's arrows (its [▣]
 * stays), the week control, the title's month, the title (at 1024 px beside the widest overlay „‹“ was cut in half).
 */
export function headBeside(input: CalendarHeadInput, level: HeadLevel): HeadBesideForm {
  const visible = input.areaWidth - Math.max(0, input.cover ?? 0);
  const p = headParts(level, input.touch);
  const chevron = p.chevron;
  const fits = (navText: boolean, modeText: boolean, modes: boolean, withChevron = chevron) =>
    placeGroupWidth(input, level, navText, withChevron) + H.freeMin + headSwitchesWidth(modeText, input.touch, modes) + H.sidePad + HEAD_RESERVE <= visible;
  const navForms = p.navText ? [true, false] : [false];
  for (const navText of navForms) {
    if (p.modes && p.modeText && fits(navText, true, true)) return { show: 'switches', navText, chevron };
    if (p.modes && fits(navText, false, true)) return { show: 'pair', navText, chevron };
  }
  for (const navText of navForms) if (fits(navText, false, false)) return { show: 'views', navText, chevron };
  if (chevron && fits(false, false, false, false)) return { show: 'views', navText: false, chevron: false };
  const alone: HeadBesideForm[] = [
    { show: 'none', navText: p.navText, chevron },
    { show: 'none', navText: false, chevron },
    { show: 'none', navText: false, chevron: false },
    { show: 'none', navText: false, chevron: false, nav: 'middle' },
    { show: 'none', navText: false, chevron: false, nav: 'none' },
    { show: 'none', navText: false, chevron: false, nav: 'none', title: 'kw' },
  ];
  // the title alone keeps the side padding, not the reserve: its place is the widest month's, its text ends before it
  const room = (f: HeadBesideForm) => placeGroupWidth(input, level, f.navText, f.chevron, f) + H.sidePad + (f.nav === 'none' ? 0 : HEAD_RESERVE);
  return alone.find((f) => room(f) <= visible) ?? { show: 'none', navText: false, chevron: false, nav: 'none', title: 'none' };
}

/** An overlay covers a part of the head. */
export function headCovered(input: Pick<CalendarHeadInput, 'cover'>): boolean {
  return (input.cover ?? 0) > 0;
}

/** The phone's title: „KW 53“ (its fixed place) and the open-arrow. */
export function phoneTitleWidth(chevron: boolean): number {
  return monoWidth(HEAD_WIDEST_KW, 18) + (chevron ? H.titleGap + H.titleChevron : 0);
}

/**
 * What the phone's head needs: KW 46 (▾) 6 [▣] … [Tag | 3 Tage | Woche] 6 [symbol pair]; `nav` (a mouse, K11): the week control
 * ‹ │ ▣ │ › instead of [▣]; `modes` false: without the pair Zeitbereiche | Stunden (it stands in the menu „Ansicht“, r14-ka1).
 */
export function phoneHeadNeed(chevron: boolean, nav = false, modes = true): number {
  const c = H.controlHTouch;
  const cue = nav ? navGroupWidth(false, true) : c;
  const views = headSwitchWidth(HEAD_TEXT.phoneViews, true, true, true);
  const pair = modes ? quietTrackWidth([quietIconFace(c, true), quietIconFace(c, true)]) + H.phoneGap : 0;
  // three or four surfaces: their gaps (the free room lies in the gap before the view switch; the title's hover face lies over its gaps)
  return 2 * H.phoneSidePad + phoneTitleWidth(chevron) + cue + views + pair + 2 * H.phoneGap;
}

/** The phone's title shows its open-arrow from 390 px on (below, its row is full). */
export function phoneHeadChevron(windowWidth: number): boolean {
  return windowWidth >= H.phoneChevronFrom;
}

/**
 * r14-ka1 (requirement 5, E14): the phone's head shows the pair Zeitbereiche | Stunden only where it fits beside the three views
 * (590 yes, 390 and 360 no) – it is the first to yield; in the phone's operation it always stands in the menu „Ansicht“ as well
 * (calendarMenuRows `modes`). With a mouse it counts with the week control where that fits.
 */
export function phoneHeadModes(windowWidth: number, mouse: boolean): boolean {
  const chevron = phoneHeadChevron(windowWidth);
  const nav = mouse && phoneHeadNeed(chevron, true, false) + HEAD_RESERVE <= windowWidth;
  return phoneHeadNeed(chevron, nav, true) + HEAD_RESERVE <= windowWidth;
}

/**
 * With a mouse below 768 px the week control ‹ │ ▣ │ › stands where it fits (K11); at the touch [▣] alone (R5-E6). r14-ka1: the
 * pair Zeitbereiche | Stunden yields first (phoneHeadModes), so the control is reckoned without it.
 */
export function phoneHeadNav(windowWidth: number, mouse: boolean): boolean {
  return mouse && phoneHeadNeed(phoneHeadChevron(windowWidth), true, false) + HEAD_RESERVE <= windowWidth;
}

/**
 * r14-ka1 (requirement 7, Attrappe A 844 × 390): the calendar's part of the phone's ONE row across (the phone's operation lower
 * than 500 px) – KW 47 ▾ 6 [▣] … [Tag | 3 Tage | Woche], the free room and its gaps; the bar adds its own parts (topbarFit
 * phoneBarInlineFits). Zeitbereiche | Stunden stands in the menu „Ansicht“ there.
 */
export function phoneInlineNeed(): number {
  return phoneTitleWidth(true) + H.phoneGap + H.controlHTouch + H.freeMin + headSwitchWidth(HEAD_TEXT.phoneViews, true, true, true);
}
