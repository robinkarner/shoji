// Wanted scroll areas (r13-gk1, N187 R9; docs/runde13/n187/SPEZ.md §8.3): every surface that is meant to scroll – the board, the
// calendar's grid and hours, the details, the settings, lists, the editor, long menus, chip rows – carries `data-scrollarea` on
// its scrolling element (SCROLL_AREA), and on the web draws a thin bar in the tone of the border token instead of Windows' 15-px
// bar with arrows (one style rule, scrollAreaRule via useScrollAreaStyle, set once at the root). Anything else that scrolls is a finding of the design
// guard (tests/web/gestaltung.ts expectNoStrayScroll): fields never scroll, they grow (a writing field with a max height scrolls
// there: GROW_FIELD). The rule is set only where the browser gives bars room of their own (Windows, Linux, a Mac set to always show
// them); where bars float over the content (touch, the Mac's default) the device's own bar stays (R13-GK1-G2: a styled bar would
// take 10 px there and shift every page off its middle).

import { useInsertionEffect } from 'react';
import { Platform } from 'react-native';

/** The one style element of the rule (no product name: tests/unit/appName.test.ts). */
const STYLE_ID = 'scrollarea-style';

/** Spread onto a ScrollView, FlatList or View that scrolls on purpose (web: data-scrollarea on its scrolling element). */
export const SCROLL_AREA = (Platform.OS === 'web' ? { dataSet: { scrollarea: '1' } } : {}) as object;

/**
 * R13-GK5-B1 (Robin N195 „macht das auf jeden Fall einheitlich“): a scroll area that keeps its bar's lane while nothing scrolls
 * (`scrollbar-gutter: stable`) – the calendar's day body: „Stunden“ scrolls and „Zeitbereiche“ often does not, and the columns of
 * the one were the bar's width narrower than the other's. Part of the rule below, so only where bars take room (Chrome with
 * hidden or floating bars would keep an empty 15-px lane). One dataSet: two spread ones overwrite each other.
 */
export const SCROLL_AREA_STABLE = (Platform.OS === 'web' ? { dataSet: { scrollarea: '1', scrollgutter: '1' } } : {}) as object;

/**
 * R13-GK1-G3: the board's scroll area – its ground only inside its padding box (`background-clip`), so its bar's lane shows what
 * lies behind it (Board BarLane: the rows' tones and joints) while the area stays opaque where it scrolls. Part of the rule below,
 * so only where bars take room. One dataSet: two spread ones overwrite each other.
 */
export const SCROLL_AREA_LANE = (Platform.OS === 'web' ? { dataSet: { scrollarea: '1', laneclip: '1' } } : {}) as object;

/**
 * R13-GK1-B6: spread onto a writing field that grows with its text and scrolls only once it reaches its max height (the note in
 * the details: NOTE_WRITE_LINES). Web: data-growfield – the thin bar as for a scroll area, but the design guard keeps checking the
 * field (SPEZ §8.2: fields are always checked) and admits its scrolling only at its max height; a field without one never scrolls.
 */
export const GROW_FIELD = (Platform.OS === 'web' ? { dataSet: { growfield: '1' } } : {}) as object;

/** Width of the bar and of its thumb (px): a 6-px thumb in a 10-px lane, round ends. */
const BAR_PX = 10;
/** The bar's lane (R13-GK1-G3: the board draws its rows' tones behind it, Board BarLane). */
export const SCROLL_BAR_PX = BAR_PX;
const THUMB_INSET_PX = 2;
/** R13-GK1-G3: the thumb keeps this distance to the ends of its area – it never sticks to a head's line above it. */
const TRACK_END_PX = 6;

/**
 * The style rule (pure, for the hook and its test): Chrome and Safari draw the bar through ::-webkit-scrollbar – a thumb in `color`
 * on a transparent track, no arrow buttons (Windows' `scrollbar-width: thin` still drew two small arrows), TRACK_END_PX from both
 * ends; other browsers take the standard `scrollbar-width: thin; scrollbar-color` (SPEZ §8.3). `:where()` keeps it at specificity 0,
 * and a ScrollView that hides its bar (scrollbar-width none, RN-Web's showsHorizontalScrollIndicator false) keeps hiding it: Chrome
 * ignores ::-webkit-scrollbar where scrollbar-width is set.
 */
export function scrollAreaRule(color: string): string {
  const area = ':where([data-scrollarea], [data-growfield])';
  return [
    `${area}::-webkit-scrollbar { width: ${BAR_PX}px; height: ${BAR_PX}px; }`,
    `${area}::-webkit-scrollbar-track { background: transparent; margin: ${TRACK_END_PX}px; }`,
    `${area}::-webkit-scrollbar-corner { background: transparent; }`,
    `${area}::-webkit-scrollbar-thumb { background-color: ${color}; border: ${THUMB_INSET_PX}px solid transparent; border-radius: ${BAR_PX / 2}px; background-clip: padding-box; }`,
    `${area}::-webkit-scrollbar-button { display: none; width: 0; height: 0; }`,
    `@supports not selector(::-webkit-scrollbar) { ${area} { scrollbar-width: thin; scrollbar-color: ${color} transparent; } }`,
    // R13-GK5-B1: the lane of SCROLL_AREA_STABLE stays while nothing scrolls
    ':where([data-scrollgutter]) { scrollbar-gutter: stable; }',
    // R13-GK1-G3: SCROLL_AREA_LANE paints its ground inside the padding box only – the bar's lane shows what lies behind it
    '[data-laneclip] { background-clip: padding-box; }',
  ].join('\n');
}

/**
 * R13-GK1-G2: does this browser give a scroll bar room of its own? A probe box that always scrolls: its bar's width. 0 = the bars
 * float over the content (touch, the Mac's default) – there a styled bar would become a lane that takes room.
 */
function barsTakeRoom(): boolean {
  const probe = document.createElement('div');
  probe.style.cssText = 'position:absolute;top:-200px;left:-200px;width:100px;height:100px;overflow:scroll;visibility:hidden';
  document.body.appendChild(probe);
  const width = probe.offsetWidth - probe.clientWidth;
  probe.remove();
  return width > 0;
}

let laneSeen: number | undefined;

/**
 * Width of the bar's lane at a scroll area's right edge (px): SCROLL_BAR_PX where bars take room (web on Windows, Linux …), 0 where
 * they float (touch, the Mac's default) and natively – read once. For what stands beside a bar whose own area it cannot measure
 * (the phone board's „+“ over its pages: Nachbesserung r14-gf7, R14-GF7-G2).
 */
export function scrollBarLane(): number {
  if (Platform.OS !== 'web' || typeof document === 'undefined' || !document.body) return 0;
  laneSeen ??= barsTakeRoom() ? BAR_PX : 0;
  return laneSeen;
}

/**
 * Web: thin bars for the wanted scroll areas in `color` (theme.c.borderStrong), set once at the root (src/app/_layout.tsx) – only
 * where bars take room (R13-GK1-G2); elsewhere the device's floating bar stays.
 */
export function useScrollAreaStyle(color: string): void {
  // Nachbesserung r14-gf7 (R14-GF7-G2): an insertion effect – the rule is in the page before any layout effect of the same commit
  // reads a bar (the board measured Windows' 15-px bar on its first commit, never read again, and its „+“ stood 31 px from the
  // edge beside the 10-px bar; the calendar's 26)
  useInsertionEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined' || !document.body) return;
    let el = document.getElementById(STYLE_ID) as HTMLStyleElement | null;
    if (!el) {
      el = document.createElement('style');
      el.id = STYLE_ID;
      document.head.appendChild(el);
    }
    el.textContent = barsTakeRoom() ? scrollAreaRule(color) : '';
  }, [color]);
}
