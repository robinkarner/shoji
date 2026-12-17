// The topbar's stages (r13-gk3; N187,
// N197
//). docs/runde13/n187/SPEZ.md
// §2.1–§2.6 with the combination K1 of docs/runde13/n197/NOTIZ.md: the bar is the brand on the left, the views (six since r14-ph) as the most
// present element in the middle – on a track in `surface` (K1) – and on the right only the history, the menu „Ansicht“,
// light/dark (mouse) and the account. Nothing of the bar reaches below its hairline (the „Übergang“ of r13-kz1 is gone).
// A pure function decides how much the views say – eight stages from to „symbols only“ (SPEZ §2.4):
// the first stage that fits wins. The stage depends only on the window's width, the pointer and a running mode („Fertig“), never
// on the view or a side panel – so opening the details changes no rectangle of the bar (A5), and the bar renders only when the
// stage changes. Widths come from Inter's measured widths (the views' names as Chrome sets them, VIEW_NAME_WIDTHS, else textWidth.ts;
// every label reserves its semibold width, rounded up to a whole pixel so the chosen tab's edges stand sharp), the widest case of
// is the longest name (since r14-ze „Wochenboard“). Every condition keeps FIT_RESERVE (native text
// widths differ by a few pixels); a better stage
// takes over only FIT_HYSTERESIS above its threshold when the window grows step by step, a worse one at once when it shrinks; a
// jump (turning a tablet, a split view) takes the stage a fresh start would (R13-GK3-B3). While „Fertig“ stands in the bar the
// stage shown so far stays as long as it fits without the reserve: entering the mode moves no tab (R13-GK3-B2).
// r14-ru (E29; N237 to VARIANTEN-2 question 1): at the
// touch below 1024 px ↷ stands where the bar has room for it without changing its stage. The stage is reckoned as before (without
// ↷ below 1024, with the exception in stageFits); ↷ comes on top only from the smallest width from which, in every width up to
// 1023, the stage of today (fresh, with and without „Fertig“) also fits with ↷ (tools 198 instead of 152, FIT_RESERVE) – more
// width never takes it away (touchRedoFrom). Überholt (the numbers of 2026-11-26, four views and the old stages; today's under
// r14-ph below): stage 5 needed 996 px with ↷, stage 6 863, stage 7 695, in the mode 791 – ↷ stood from 996 px. ↷ comes
// FIT_HYSTERESIS above that width while the window grows, goes at once below it (topbarRedo). Überholt (SPEZ §2.2, §2.7 „Unter
// 1024 entfällt ↷“), only that far.
// r14-ph (ME20, ADR 0025; N314): six views with „Fotos“
// at the end, and a tighter look of „all names“ (14 px, padding 10, gap 5 – `TAB_METRICS.tight`) in two new stages: centred with
// the full brand right after the dense centred one (new 3), and left with the mark alone right after the dense one with the mark
// (new 7). Ten stages now; the old 3–8 are 4, 5, 6, 8, 9, 10. Reckoned (Fotos measured 37.32 / 39.99 px): with a mouse 1 from
// 1298, 3 from 1204, 7 from 1020 (1024 keeps all names), 8 from 878; at the touch 3 from 1172 (1180 centred with all names), 7
// from 1004 (958 below 1024, without ↷), 8 from 794 (820 and 834: only the chosen name, full brand). ↷ at the touch below 1024
// from 1004 (E29's rule unchanged: stage 7 needs 1004 with ↷; before 1005 with stage 4). Nacharbeit Los 1.1-M: one threshold for
// both modes again – the Sammelrunde's threshold per mode (R14-ZE-B1, 790 with „Fertig“) let ↷ come with the columns edit mode at
// 790–1003 and pushed ↶ 46 px left (SPEZ N187 A5/A6: a mode moves no tool, only „Fertig“ comes and goes). Nachbesserung (R14-PH-B2): „Fertig“
// without its check (60 instead of 84 px) – the columns edit mode keeps stage 1 from 1434 px, so at 1440 no tab moves.
// r14-gl3 (G-E17 „Namen“; N377, mock-up of the branch varianten/n373-menue; N365 for the iPad upright): a new stage 8
// right after stage 7 – all six names in the tight look, the mark alone, after the brand, without the symbols (`icons: false`,
// every other stage keeps them). Eleven stages now; the old 8, 9, 10 are 9, 10, 11. Its tabs are padding + name (no symbol, no
// gap): the group 550 px. Thresholds (FIT_RESERVE included): at the touch 820 – the iPad upright 820 fits exactly, 834 with 14 px
// to spare, 810 not (stage 9 with the chosen name) –, with ↷ 866, with „Fertig“ 892, with both 938; with a mouse 882 (882–1019;
// 878–881 stage 9, below stage 10). 1180 at the touch (stage 3), 1024 (stage 7) and a mouse from 1440 (stage 1) stay as they were.
// The columns edit mode takes the best stage with „Fertig“ as before (at 1440 no tab moves, R13-GK3-B2) – that is stage 8 at the
// touch from 892 to 1075 and with a mouse from 954 to 1091 (before: only the chosen name there). ↷ at the touch below 1024
// follows E29 unchanged: touchRedoFrom stays 1004 (stage 7 needs it with ↷; reckoned before and after, Nachweis r14-gl3).
// Überholt durch N187 (r13-gk3): die Stufen der Kopfzeile aus den Reitern aller vier Ansichten (`sharedStep`, `fitWithChrome`,
// fs6), der Reiter der Seite mit Insets und Überhang (`tabInset`, `segmentTabInsets`, `topbarGeometry`, r13-kz1/r13-u13), die
// Breiten der Reiter-Aktionen (`tabWidths`, `choiceWidth`) und ihre Beschreibungen (`TabActionSpec`, core/layout/topbarTabs).

import { VIEW_KEYS, type ViewKey } from '../domain/types';
import { VIEW_NAMES } from '../domain/viewNames';
import { BREAKPOINT_DESKTOP, BREAKPOINT_TABLET, isPhoneLayout } from './breakpoints';
import { textWidth } from './textWidth';

// ── Measures (SPEZ §2.2) ──

/** The bar's inner height (A1): 56 with a mouse and on the phone, 60 at the touch from 768 px; the hairline comes on top. */
export const BAR_INNER_H = { mouse: 56, touch: 60 } as const;
export const BAR_HAIRLINE = 1;

/** The bar's height with its hairline (A1): 57 with a mouse and on the phone, 61 at the touch from 768 px (no safe area). */
export function topbarHeight(touch: boolean, phone: boolean): number {
  return (touch && !phone ? BAR_INNER_H.touch : BAR_INNER_H.mouse) + BAR_HAIRLINE;
}
/** Side padding of the bar (the safe-area insets come on top): 16, on the phone 8. */
export const BAR_PAD = 16;
export const BAR_PAD_PHONE = 8;
/**
 * Brand: mark 22 + gap 9 + the wordmark „Shoji“ – measured 77.375 px (Space Grotesk) and 77.25 (the drawn wordmark of N193),
 * reserved as 78; with only the mark 22.
 */
export const BRAND_TEXT_W = 78;
export const BRAND_MARK_W = 22;

/** Height of a tab and of a symbol button: 36 with a mouse, 44 at the touch (A2). */
export const TAB_H = { mouse: 36, touch: 44 } as const;
/** A tab's symbol (stroke 2) and the gap between two tabs. */
export const TAB_ICON = 18;
export const TAB_GAP = 4;
/** The track behind the views (K1): `viewWell`, 3 px inside, radius RADIUS.view (r14-gl3; before RADIUS.control, r14-kz). */
export const NAV_TRACK_PAD = 3;
/**
 * A written-out tab: padding, gap to the symbol, Inter 500 (chosen 600) – „full“ 15/20, „dense“ 14/20, „tight“ 14/20 with padding
 * 10 and gap 5 (r14-ph, ME20: six names at 1024 px).
 */
export const TAB_METRICS = {
  full: { padX: 14, iconGap: 8, font: 15, line: 20 },
  dense: { padX: 12, iconGap: 7, font: 14, line: 20 },
  tight: { padX: 10, iconGap: 5, font: 14, line: 20 },
} as const;
export type TabSize = keyof typeof TAB_METRICS;

/** The account: a 32-px circle in the button's field (36 / 44). */
export const ACCOUNT_SIZE = 32;

/**
 * „Fertig“ while the columns edit mode runs (SPEZ §2.2, §3.3): the word alone, padding 10 | 10, Inter 600 14/20, 12 before ↶.
 * Nachbesserung r14-ph (R14-PH-B2): without its check (before: padding 10 | 12, check 16, gap 6 – 84 px) the chip is 60 px, so
 * entering the mode at 1440 px keeps stage 1 with six views (it holds from 1434; with the check from 1482) – no tab moves
 * (R13-GK3-B2). The word says what it does, as „Fertig“ does in an iPhone's bar.
 */
export const DONE_CHIP = { padLeft: 10, padRight: 10, font: 14, line: 20, before: 12 } as const;
export const DONE_TEXT = 'Fertig';

/** Least room beside the views: 24 to the brand and to the tools (centred), 24 after the brand and 32 before the tools (left). */
export const NAV_SIDE_GAP = 24;
export const NAV_TOOLS_GAP = 32;
/** Every condition keeps this much room (native text widths differ by a few pixels, SPEZ §2.4). */
export const FIT_RESERVE = 8;
/** A better stage takes over only this far above its threshold while the window grows (no flutter while resizing). */
export const FIT_HYSTERESIS = 16;

// ── Tabs and the views' group ──

/**
 * The views' names in Inter 600 as Chrome sets them – with kerning, which the per-character table (textWidth) leaves out: measured
 * with canvas measureText and the app's loaded fonts (2026-11-15, dev server; the same widths the mock-up of N187/N197 drew, its
 * group 732.36 px). The table is up to 1.1 px wider per name („Tagesplan“), and five names rounded up from it made the group 5 px
 * wider than the mock-up. A name not listed (a renamed view) falls back to the table. Native sets the same font with kerning too;
 * a tab's label clips instead of ending in „…“ should a platform set it a fraction wider (ViewTabs).
 */
export const VIEW_NAME_WIDTHS: Readonly<Record<string, Readonly<Record<number, number>>>> = {
  Tagesplan: { 14: 69.99, 15: 74.99, 17: 84.98 },
  Kalender: { 14: 60.96, 15: 65.32, 17: 74.03 },
  Wochenboard: { 14: 95.09, 15: 101.89, 17: 115.47 },
  Pinnwand: { 14: 66.89, 15: 71.67, 17: 81.22 },
  // r14-ze (ME19, N315): „Markdown“, measured the same way (.werkstatt/n314/ergebnis.json, sym requirement 5); before
  // „Markdown-Editor“ 118.03 · 126.46 · 143.32
  Markdown: { 14: 71.75, 15: 76.88, 17: 87.13 },
  // r14-ph (ME20): „Fotos“, measured the same way at the test build (2026-12-04)
  Fotos: { 14: 37.32, 15: 39.99, 17: 45.32 },
};

/** Semibold width of a view's name at `size`: measured where known, else from the table. */
export function viewNameWidth(name: string, size: number): number {
  return VIEW_NAME_WIDTHS[name]?.[size] ?? textWidth(name, 'semibold', size);
}

/** Width a label reserves: its semibold width (the chosen tab is semibold), rounded up to a whole pixel. */
export function tabLabelWidth(label: string, size: TabSize): number {
  return Math.ceil(viewNameWidth(label, TAB_METRICS[size].font));
}

/**
 * Width of one tab: written out (padding, symbol, gap, label; without the symbol – `icons` false, r14-gl3 – padding and label) or
 * a square symbol button.
 */
export function tabWidth(label: string | undefined, size: TabSize, touch: boolean, icons = true): number {
  if (label === undefined) return TAB_H[touch ? 'touch' : 'mouse'];
  const m = TAB_METRICS[size];
  return 2 * m.padX + (icons ? TAB_ICON + m.iconGap : 0) + tabLabelWidth(label, size);
}

/** One of the eleven stages (SPEZ §2.4; r14-ph: 3 and 7 new; r14-gl3: 8 new). */
export type TopbarStage = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11;

export interface StageLook {
  /** Which tabs show their name: all, only the chosen one, none. */
  labels: 'all' | 'chosen' | 'none';
  /** The written-out tab's look (TAB_METRICS): 15 px, 14 px with less padding, or 14 px tighter still. */
  size: TabSize;
  /** Mark and wordmark, or only the mark. */
  brand: 'full' | 'mark';
  /** Where the views stand: centred in the bar, 24 px after the brand, or centred where it fits and else after the brand. */
  anchor: 'center' | 'left' | 'either';
  /** The tabs draw their symbol (r14-gl3: every stage but 8, which says all six names without them). */
  icons: boolean;
}

/** The stages from the richest to the plainest; the first that fits wins (SPEZ §2.4). */
export const TOPBAR_STAGES: Readonly<Record<TopbarStage, StageLook>> = {
  1: { labels: 'all', size: 'full', brand: 'full', anchor: 'center', icons: true },
  2: { labels: 'all', size: 'dense', brand: 'full', anchor: 'center', icons: true },
  // r14-ph (ME20): after the dense centred stage – 1180 at the touch keeps all six names in the middle
  3: { labels: 'all', size: 'tight', brand: 'full', anchor: 'center', icons: true },
  4: { labels: 'all', size: 'full', brand: 'full', anchor: 'left', icons: true },
  5: { labels: 'all', size: 'dense', brand: 'full', anchor: 'left', icons: true },
  6: { labels: 'all', size: 'dense', brand: 'mark', anchor: 'left', icons: true },
  // r14-ph (ME20): after the dense one with the mark – 1024 px keeps all six names (mouse 1020, touch 1004)
  7: { labels: 'all', size: 'tight', brand: 'mark', anchor: 'left', icons: true },
  // r14-gl3 (G-E17, N377; N365): all six names without their symbols – the iPad upright (820, 834) says every view's name
  8: { labels: 'all', size: 'tight', brand: 'mark', anchor: 'left', icons: false },
  9: { labels: 'chosen', size: 'full', brand: 'full', anchor: 'center', icons: true },
  10: { labels: 'chosen', size: 'full', brand: 'mark', anchor: 'left', icons: true },
  11: { labels: 'none', size: 'full', brand: 'mark', anchor: 'either', icons: true },
};

export const STAGE_ORDER: readonly TopbarStage[] = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];

/** The plainest stage (symbols only): it always fits. */
export const LAST_STAGE: TopbarStage = 11;

/** Does the tab of `view` show its name in this stage (`chosen` = the view shown)? */
export function tabShowsName(look: StageLook, view: ViewKey, chosen: ViewKey): boolean {
  return look.labels === 'all' || (look.labels === 'chosen' && view === chosen);
}

/**
 * Width of the views' group with its track: the tabs of every view, the gaps, the track's padding. „Only the chosen one“ without a
 * chosen view is the widest case (the longest name chosen) – the width every condition reckons with.
 */
export function navWidth(look: StageLook, touch: boolean, chosen?: ViewKey): number {
  const frame = TAB_GAP * (VIEW_KEYS.length - 1) + 2 * NAV_TRACK_PAD;
  const named = (k: ViewKey) => tabWidth(VIEW_NAMES[k], look.size, touch, look.icons);
  const bare = tabWidth(undefined, look.size, touch);
  if (look.labels === 'all') return frame + VIEW_KEYS.reduce((s, k) => s + named(k), 0);
  if (look.labels === 'none') return frame + VIEW_KEYS.length * bare;
  const label = chosen === undefined ? Math.max(...VIEW_KEYS.map(named)) : named(chosen);
  return frame + label + (VIEW_KEYS.length - 1) * bare;
}

// ── Tools on the right ──

export interface TopbarTools {
  /** ↷ as a button (with a mouse, and at the touch from 1024 px – below where topbarRedo has it); holding ↶ offers it anyway. */
  redo: boolean;
  /** Light/dark as a button (mouse); at the touch it lives in the account menu (R5-E7). */
  theme: boolean;
  /** Edge of a symbol button and of the account's field. */
  btn: number;
  /** Gaps before ↷, the menu, light/dark and the account. */
  gap: { redo: number; menu: number; theme: number; account: number };
  /** „Fertig“ (a running mode): its width, 0 without. */
  done: number;
  /** Width of the whole group (with „Fertig“ and the 12 px before ↶). */
  width: number;
}

/** Width of „Fertig“. */
export function doneChipWidth(): number {
  return DONE_CHIP.padLeft + Math.ceil(textWidth(DONE_TEXT, 'semibold', DONE_CHIP.font)) + DONE_CHIP.padRight;
}

/**
 * The tools (SPEZ §2.1, §2.2): mouse ↶ 2 ↷ 12 Menü 12 ◐ 8 Konto = 214; touch ↶ 2 ↷ 12 Menü 8 Konto = 198, below 1024 px ↶ 12 Menü 8
 * Konto = 152; phone ↶ 4 Menü 4 Konto = 140. „Fertig“ stands 12 before ↶ (phone: in the menu's place). r14-ru (E29): `redoBelow`
 * puts ↷ in at the touch below 1024 too (where topbarRedo has it – the same 198 as from 1024); the stages reckon without it.
 */
export function topbarTools(touch: boolean, phone: boolean, width: number, done = false, redoBelow = false): TopbarTools {
  const btn = TAB_H[touch || phone ? 'touch' : 'mouse'];
  const doneW = done ? doneChipWidth() : 0;
  if (phone) {
    const gap = { redo: 0, menu: 4, theme: 0, account: 4 };
    return { redo: false, theme: false, btn, gap, done: doneW, width: (done ? doneW : btn) + 2 * btn + gap.menu + gap.account };
  }
  const redo = !touch || width >= BREAKPOINT_DESKTOP || redoBelow;
  const theme = !touch;
  const gap = { redo: redo ? 2 : 0, menu: 12, theme: theme ? 12 : 0, account: 8 };
  const buttons = (redo ? 2 : 1) + 1 + (theme ? 1 : 0) + 1;
  const width0 = buttons * btn + gap.redo + gap.menu + gap.theme + gap.account;
  return { redo, theme, btn, gap, done: doneW, width: width0 + (done ? DONE_CHIP.before + doneW : 0) };
}

// ── Stages ──

/** The phone's bar (the phone's operation, isPhoneLayout: below 768 px wide or 500 px high, r14-fo E11): its own layout, no stage (SPEZ §2.6). */
export function isPhoneBar(windowWidth: number, windowHeight: number): boolean {
  return isPhoneLayout(windowWidth, windowHeight);
}

function brandWidth(look: StageLook): number {
  return look.brand === 'full' ? BRAND_TEXT_W : BRAND_MARK_W;
}

/** Does the group stand centred with `margin` to spare (at least NAV_SIDE_GAP beside the brand and the tools)? */
function fitsCentred(width: number, nav: number, left: number, right: number, margin: number): boolean {
  return width - nav >= 2 * (Math.max(left, right) + NAV_SIDE_GAP) + margin;
}

/** Does the group stand after the brand (NAV_SIDE_GAP) with NAV_TOOLS_GAP before the tools and `margin` to spare? */
function fitsLeft(width: number, nav: number, left: number, right: number, margin: number): boolean {
  return left + NAV_SIDE_GAP + nav + NAV_TOOLS_GAP + right + margin <= width;
}

export interface TopbarFitInput {
  /** The bar's width without the safe-area insets at the sides, px (the window from 768 px on). */
  width: number;
  /** Touch pointer (44-px buttons, light/dark in the account menu). */
  touch: boolean;
  /** A mode runs and „Fertig“ stands in the bar. */
  done?: boolean;
  /** The stage shown so far: a better one needs FIT_HYSTERESIS more room (growing), a worse one comes at once (shrinking). */
  prev?: TopbarStage;
  /**
   * The width the stage so far was reckoned for: the hysteresis holds only while the window grows by at most FIT_HYSTERESIS from
   * there (dragging its edge); a bigger jump (turning a tablet, a split view) takes the stage a fresh start would (R13-GK3-B3).
   * Absent: the hysteresis always holds against `prev`.
   */
  prevWidth?: number;
  /**
   * „Fertig“ stood in the bar when `prev` was reckoned: when the mode ends the stage is the one a fresh start would take – the
   * hysteresis is for a moving window edge, not for „Fertig“ leaving (else the bar could stay poorer after the mode).
   */
  prevDone?: boolean;
}

/** Does `look` fit at `width` with `margin` to spare – the tools of that width, or with ↷ below 1024 too (`redoBelow`, r14-ru)? */
function fitsAt(look: StageLook, width: number, touch: boolean, done: boolean, margin: number, redoBelow = false): boolean {
  const tools = topbarTools(touch, false, width, done, redoBelow);
  const left = BAR_PAD + brandWidth(look);
  const right = BAR_PAD + tools.width;
  const nav = navWidth(look, touch);
  return look.anchor === 'center' ? fitsCentred(width, nav, left, right, margin) : fitsLeft(width, nav, left, right, margin);
}

/**
 * Does `stage` fit with `margin` to spare (the last stage always does)? At the touch ↷ appears at 1024 px and takes room: below 1024 a stage
 * counts only if it also fits at 1024 – more width never makes the bar poorer (without it the bar would show the full brand at
 * 1006–1023 px, only the mark at 1024 and flutter between the two while a split view moves across 1024).
 */
export function stageFits(stage: TopbarStage, width: number, touch: boolean, done: boolean, margin: number): boolean {
  const look = TOPBAR_STAGES[stage];
  if (look.anchor === 'either') return true;
  if (touch && width < BREAKPOINT_DESKTOP && !fitsAt(look, BREAKPOINT_DESKTOP, touch, done, FIT_RESERVE)) return false;
  return fitsAt(look, width, touch, done, margin);
}

/**
 * The bar's stage at a width (SPEZ §2.4): the first that fits with FIT_RESERVE, a better one than `prev` with the hysteresis too
 * (unless the window jumped, `prevWidth`). While „Fertig“ stands in the bar (`done`) the stage shown so far stays as long as it fits
 * without the reserve – the least gaps of 24 px stay; the reserve against native text widths is what „Fertig“ may use – so entering
 * the columns edit mode moves no tab (R13-GK3-B2: at 1440 px „Fertig“ lacked 2 px of the reserve).
 */
export function topbarStage({ width, touch, done = false, prev, prevWidth, prevDone = false }: TopbarFitInput): TopbarStage {
  const jumped = (prevWidth !== undefined && width - prevWidth > FIT_HYSTERESIS) || (prevDone && !done);
  for (const s of STAGE_ORDER) {
    const better = prev !== undefined && s < prev;
    const margin = done && s === prev ? 0 : FIT_RESERVE + (better && !jumped ? FIT_HYSTERESIS : 0);
    if (stageFits(s, width, touch, done, margin)) return s;
  }
  return LAST_STAGE;
}

/**
 * The smallest width at which `stage` fits from scratch (no hysteresis) – the thresholds of SPEZ §2.4 plus FIT_RESERVE (tests,
 * the Nachweis). Searches whole pixels from 768 up; Infinity for none below 4000.
 */
export function stageThreshold(stage: TopbarStage, touch: boolean, done = false): number {
  for (let w = BREAKPOINT_TABLET; w < 4000; w++) if (stageFits(stage, w, touch, done, FIT_RESERVE)) return w;
  return Infinity;
}

// ── ↷ at the touch below 1024 px (r14-ru, E29) ──

/**
 * Does `stage` also fit at `width` with ↷ beside ↶ (touch tools 198 instead of 152, „Fertig“ on top in the mode) and FIT_RESERVE?
 * The last stage always does (it stands after the brand where it is not centred). Only for the touch below 1024 px – from there on ↷ is in
 * every stage's reckoning anyway.
 */
export function stageFitsWithRedo(stage: TopbarStage, width: number, done = false): boolean {
  const look = TOPBAR_STAGES[stage];
  if (look.anchor === 'either') return true;
  return fitsAt(look, width, true, done, FIT_RESERVE, true);
}

let redoFromMemo: number | undefined;

/**
 * The smallest touch width from which ↷ stands in the bar below 1024 px (E29): from there up to 1023 the stage of a fresh start –
 * without and with „Fertig“ – fits with ↷ in every whole pixel. One threshold for both modes, so that entering or leaving a mode
 * never makes ↷ come or go (SPEZ N187 A5/A6: only „Fertig“ comes and goes, no tool moves). Below it ↷ stays away even where it would
 * fit on its own (768–793 in stage 10; since r14-gl3 866–957 in stage 8): more width never takes it. Reckoned once from the measures
 * (no number written in); 1024 = nowhere below 1024 (then holding ↶ offers it, as on the phone). Today 1004 (stage 7 needs it).
 * Nacharbeit Los 1.1-M: überholt the threshold per mode of the Sammelrunde (R14-ZE-B1) – ↷ came with „Fertig“ at the iPad upright
 * and ↶ jumped 46 px left (r12-fs-kopfzeile.spec.ts at 820).
 */
export function touchRedoFrom(): number {
  if (redoFromMemo !== undefined) return redoFromMemo;
  // from 768 up (a search start like stageThreshold's, no decision): the first width after the last one where ↷ does not fit
  let from: number | undefined;
  for (let w = BREAKPOINT_TABLET; w < BREAKPOINT_DESKTOP; w++) {
    const fits = [false, true].every((done) => stageFitsWithRedo(topbarStage({ width: w, touch: true, done }), w, done));
    if (!fits) from = undefined;
    else from ??= w;
  }
  redoFromMemo = from ?? BREAKPOINT_DESKTOP;
  return redoFromMemo;
}

export interface TopbarRedoInput {
  /** The bar's width without the safe-area insets at the sides, px. */
  width: number;
  touch: boolean;
  /** The phone's bar (no ↷, holding ↶ offers it). */
  phone?: boolean;
  /** A mode runs and „Fertig“ stands in the bar. */
  done?: boolean;
  /** The stage shown (topbarStage, with its hysteresis): ↷ never breaks it. */
  stage: TopbarStage;
  /** ↷ shown so far: while the window grows it comes only FIT_HYSTERESIS above touchRedoFrom (no flutter), it goes at once below. */
  prev?: boolean;
  /** The width `prev` was reckoned for: a bigger step than FIT_HYSTERESIS (turning, a split view) takes the fresh answer. */
  prevWidth?: number;
}

/**
 * ↷ as a button (SPEZ §2.2, §2.7; r14-ru, E29): always with a mouse and at the touch from 1024 px; below 1024 at the touch from
 * touchRedoFrom on, as long as the stage shown fits with it too; never on the phone. The stage is the same with and without ↷.
 */
export function topbarRedo({ width, touch, phone = false, done = false, stage, prev, prevWidth }: TopbarRedoInput): boolean {
  if (phone) return false;
  if (!touch || width >= BREAKPOINT_DESKTOP) return true;
  const from = touchRedoFrom();
  if (width < from || !stageFitsWithRedo(stage, width, done)) return false;
  const jumped = prevWidth !== undefined && width - prevWidth > FIT_HYSTERESIS;
  return !(prev === false && !jumped && width < from + FIT_HYSTERESIS);
}

// ── Where the views stand ──

export interface NavPlacement {
  /** Left edge of the group (its track) from the bar's inner left edge (after the safe-area inset), whole pixels. */
  left: number;
  /** Width of the group for the chosen view. */
  width: number;
  /** Centred in the bar or after the brand. */
  anchor: 'center' | 'left';
}

/**
 * The group's place (SPEZ §2.4, A4): centred (|middle − width/2| ≤ 1 after rounding to a whole pixel) or 24 px after the brand.
 * Stage 9 (only the chosen one with its name; before r14-ph stage 6, before r14-gl3 stage 8) stands centred for the view shown, like the mock-up
 * k-820-ipad.png (R13-GK3-B1, R13-GK3-G1; decision of the lead after N197) – the stage fits centred
 * with the widest case, so every view's own group fits there too. Überholt: that stage placed like the widest case and anchored at
 * that left edge (A6, SPEZ §2.4 text) – it stood up to 30 px left of the middle. The last stage
 * stands centred where it fits, else after the brand. `redoBelow`: ↷ stands at the touch below 1024 px (topbarRedo) – only the
 * last stage reckons with the tools.
 */
export function navPlacement(stage: TopbarStage, width: number, touch: boolean, chosen: ViewKey, done = false, redoBelow = false): NavPlacement {
  const look = TOPBAR_STAGES[stage];
  const own = navWidth(look, touch, chosen);
  const left = BAR_PAD + brandWidth(look);
  const afterBrand: NavPlacement = { left: left + NAV_SIDE_GAP, width: own, anchor: 'left' };
  if (look.anchor === 'left') return afterBrand;
  if (look.anchor === 'either') {
    const right = BAR_PAD + topbarTools(touch, false, width, done, redoBelow).width;
    if (!fitsCentred(width, own, left, right, FIT_RESERVE)) return afterBrand;
  }
  return { left: Math.round((width - own) / 2), width: own, anchor: 'center' };
}

// ── Menus of the bar ──

/** A menu of the bar opens this far under the bar's hairline (SPEZ §2.6, §3.1). */
export const MENU_BELOW_BAR = 6;

/**
 * Gap between a button of the bar and the menu it opens, so that the menu stands MENU_BELOW_BAR under the hairline: the button
 * stands centred in the bar's inner height (56; at the touch from 768 px 60).
 */
export function menuGapBelowBar(buttonHeight: number, touch: boolean, phone: boolean): number {
  const inner = touch && !phone ? BAR_INNER_H.touch : BAR_INNER_H.mouse;
  return (inner - buttonHeight) / 2 + BAR_HAIRLINE + MENU_BELOW_BAR;
}

// ── The phone (SPEZ §2.6) ──

/** The view switcher on the phone: 44 high, padding 8 | 10, symbol 20, gap 8, Inter 600 17/22 (TYPE.switcher), ▾ 16. */
export const PHONE_SWITCHER = { h: 44, padLeft: 8, padRight: 10, icon: 20, gap: 8, font: 17, line: 22, chevron: 16 } as const;
/**
 * Gap between the switcher and the tools on the phone where the row has room for it. r14-ze (ME19): the switcher always shows
 * the full name (the short name „Editor“ below 375 px is gone, überholt R5-E5); at 320 px „Markdown“ leaves 6 px instead – the
 * bar's space-between takes what is left, nothing is cut (phoneSwitcherSlack).
 */
export const PHONE_SWITCHER_GAP = 8;

/** Width of the phone's switcher with `name`. */
export function phoneSwitcherWidth(name: string): number {
  const s = PHONE_SWITCHER;
  return s.padLeft + s.icon + s.gap + Math.ceil(viewNameWidth(name, s.font)) + s.gap + s.chevron + s.padRight;
}

/**
 * r14-ze (requirement 8): the room left between the phone's switcher with the view's full name and the tools – the bar's
 * space-between gap (negative: the switcher would have to shrink and cut its name). `width`: the window without its safe sides.
 */
export function phoneSwitcherSlack(view: ViewKey, width: number, done = false): number {
  return width - 2 * BAR_PAD_PHONE - phoneSwitcherWidth(VIEW_NAMES[view]) - topbarTools(true, true, width, done).width;
}

/**
 * Nachbesserung r14-ka2 (R14-KA2-G3; N222): does a view's lead of `lead` px (its gap included) leave the
 * switcher its full name beside the tools? Where not, the lead gives way first (the calendar's handle without its count, 360 px) –
 * the view's name is never cut for it.
 */
export function phoneLeadFits(view: ViewKey, windowWidth: number, lead: number, done = false): boolean {
  return 2 * BAR_PAD_PHONE + lead + phoneSwitcherWidth(VIEW_NAMES[view]) + PHONE_SWITCHER_GAP + topbarTools(true, true, windowWidth, done).width <= windowWidth;
}

/**
 * r14-ka1 (requirement 7, N224, Attrappe A 844 × 390): does a view's
 * own part (`inline` px, the calendar's head: calendarHead phoneInlineNeed) fit into the phone's bar between the switcher with
 * `name` and the tools – one row instead of bar and head? `width`: the window without its safe sides. Only the calendar asks, and
 * only in the phone's operation lower than 500 px (the iPhone across); where it does not fit, bar and head stay two rows.
 */
export function phoneBarInlineFits(width: number, name: string, inline: number, done = false): boolean {
  const need = 2 * BAR_PAD_PHONE + phoneSwitcherWidth(name) + 2 * PHONE_SWITCHER_GAP + inline + topbarTools(true, true, width, done).width;
  return need + FIT_RESERVE <= width;
}
