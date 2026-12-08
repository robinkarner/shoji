// The pinboard's islands and how they stand beside each other (r13-gk2, Robin N187 „was ist, wenn das Seitenmenü offen ist“;
// docs/runde13/n187/SPEZ.md §6.1; rework R13-GK2-B1). The tools stand in the middle of the free room – the surface beside an open
// details overlay –, the zoom at the room's right end. Where the room is too narrow for both that way (the iPad upright beside
// the details: 448 to 514 px; a 768-px window with the mouse), the tools step left just as far as it takes to keep `apart` from
// the zoom – nothing is lost, and the step grows evenly with the room (no jump while a window is resized). Where even that does
// not fit, the zoom steps back while the room is that narrow: pinch, the keys + and − and „Alles zeigen“ stay.
// Reckoned before the paint from the islands' own measures (the numbers CanvasToolbar draws with, the words from textWidth),
// never measured in the DOM. Before the rework the tools and the zoom overlapped by 52 px at 768 px (touch), by 26 at 820.

import { BREAKPOINT_DESKTOP } from '../layout/breakpoints';
import { boldReserve, textWidth } from '../layout/textWidth';

/** The islands' measures, px (SPEZ §6.1). */
export const ISLAND = {
  /** From the surface's edges, and between the tools and the bar above them. */
  edge: 16,
  /** Least room between two islands of one row. */
  apart: 12,
  /** Padding around the buttons (inside the 1-px edge) and the gap between two buttons. */
  pad: 4,
  gap: 2,
  border: 1,
  /** A button: 36 with the mouse, 44 at the touch. */
  button: 36,
  buttonTouch: 44,
  /** Content 10 from a button's edge, symbol 18, 7 to the text. */
  buttonPad: 10,
  buttonGap: 7,
  icon: 18,
  /** A divider between two groups of tools: 1 px wide, 4 px on both sides. */
  divider: 1,
  dividerMargin: 4,
  /** The pinboard's name ends in „…“ beyond this width. */
  nameMax: 200,
  /** The zoom's value keeps its place from „50 %“ to „400 %“. */
  zoomMin: 56,
  /** With the mouse the tools show their words from this free width on. */
  wordsFrom: BREAKPOINT_DESKTOP,
  /**
   * r13-gk4 (SPEZ §6.1): the key beside a tool's word („Pfeil P“) – JetBrains Mono 11 in a 1-px edge, 4 px padding: one character
   * 17 px wide, 7 px after the word (the gap of symbol and word).
   */
  keyChip: 17,
} as const;

/** A button's height (and a bare symbol's width): 36 with the mouse, 44 at the touch. */
export function islandButton(touch: boolean): number {
  return touch ? ISLAND.buttonTouch : ISLAND.button;
}

/** An island's height: its buttons, the padding and the 1-px edge on both sides (46 with the mouse, 54 at the touch). */
export function islandHeight(touch: boolean): number {
  return islandButton(touch) + 2 * ISLAND.pad + 2 * ISLAND.border;
}

/**
 * r14-mf Nachbesserung (R14-MF-B1): how far the islands at the bottom (the tools, the zoom) reach up from the pinboard's bottom
 * edge – their distance `ISLAND.edge` above the safe area (`safeBottom`) and their height; a menu at a card that fits above them
 * stays above them (core/layout/menuPlacement menuRoomOf).
 */
export function bottomIslandsReach(touch: boolean, safeBottom = 0): number {
  return ISLAND.edge + Math.max(0, safeBottom) + islandHeight(touch);
}

/**
 * A tool of the toolbar: a bare symbol, or symbol and word; one that can be chosen keeps its word's semibold width; r13-gk4: a key
 * shown after the word (`key`, only with the word: „Pfeil P“).
 */
export interface IslandTool {
  label?: string;
  choosable?: boolean;
  key?: string;
}

/** A tool's width: the square of a bare symbol, or padding, symbol, gap and word (Inter 14: medium, or the semibold reserve), its key. */
export function islandToolWidth(tool: IslandTool, touch: boolean): number {
  if (tool.label === undefined) return islandButton(touch);
  const word = tool.choosable ? boldReserve(tool.label, 14) : textWidth(tool.label, 'medium', 14);
  const key = tool.key ? ISLAND.buttonGap + ISLAND.keyChip : 0;
  return Math.max(islandButton(touch), 2 * ISLAND.buttonPad + ISLAND.icon + ISLAND.buttonGap + word + key);
}

/** An island's width around its children: the edge, the padding, the children and the gaps between them. */
function islandWidth(children: readonly number[]): number {
  return 2 * (ISLAND.border + ISLAND.pad) + children.reduce((sum, w) => sum + w, 0) + Math.max(0, children.length - 1) * ISLAND.gap;
}

/** The island around its one button, in the button's coordinates (r14-kw, P63: the pinboards' list stands at the island's edge). */
export function islandAround(button: { x: number; y: number; width: number; height: number }): { x: number; y: number; width: number; height: number } {
  const frame = ISLAND.border + ISLAND.pad;
  return { x: button.x - frame, y: button.y - frame, width: button.width + 2 * frame, height: button.height + 2 * frame };
}

/** The toolbar's width: `groups` of tools with a divider between two groups ([Auswählen] │ [Notiz] [Dokument] [Bild]). */
export function toolsIslandWidth(groups: readonly (readonly IslandTool[])[], touch: boolean): number {
  const divider = ISLAND.divider + 2 * ISLAND.dividerMargin;
  const children: number[] = [];
  groups
    .filter((g) => g.length > 0)
    .forEach((group, i) => {
      if (i > 0) children.push(divider);
      for (const tool of group) children.push(islandToolWidth(tool, touch));
    });
  return islandWidth(children);
}

/** The zoom's width: [−] value [+] – the value at least `zoomMin` wide (158 at the touch, 142 with the mouse). */
export function zoomIslandWidth(touch: boolean): number {
  const b = islandButton(touch);
  return islandWidth([b, Math.max(b, ISLAND.zoomMin), b]);
}

export interface IslandsInput {
  /** The surface's free width: the window minus what an open details overlay covers, px. */
  free: number;
  toolsWidth: number;
  /** The zoom's width; null where the pinboard has none (the phone, „Liste“). */
  zoomWidth: number | null;
}

export interface IslandsLayout {
  /** The tools stand this far left of the free room's middle, px (0: in the middle). */
  toolsShift: number;
  /** The zoom stands at the room's right end. */
  zoom: boolean;
}

/**
 * Where the tools and the zoom stand in the free room: the tools in its middle while that leaves `apart` to the zoom, else
 * stepped left by what is missing; the zoom steps back when the stepped tools would leave the room's edge (`edge`).
 */
export function islandsLayout({ free, toolsWidth, zoomWidth }: IslandsInput): IslandsLayout {
  if (zoomWidth === null) return { toolsShift: 0, zoom: false };
  const zoomLeft = free - ISLAND.edge - zoomWidth;
  const toolsRight = free / 2 + toolsWidth / 2;
  const shift = Math.max(0, Math.ceil(toolsRight + ISLAND.apart - zoomLeft));
  if (free / 2 - toolsWidth / 2 - shift < ISLAND.edge) return { toolsShift: 0, zoom: false };
  return { toolsShift: shift, zoom: true };
}
