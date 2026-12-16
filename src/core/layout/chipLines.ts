// How many lines a wrapping row of chips takes, without measuring (Sammelrunde Los 1.0.1, R14-GF8-B6; GEMEINSAM „Details-Latenz“:
// the placeholder before `ready` holds the place, so that nothing below moves). Since R14-GF8-G3 the details' document chips wrap
// into lines; the placeholder held one, and a second line came about 300 ms after the panel opened – everything below, the
// document's text too, jumped down by a line. The chips' widths come from the text width table (core/layout/textWidth, Inter's
// advances), their frame from the row's own measures; the packing is the row's (flex-wrap: a chip goes to the next line when it
// does not fit beside the previous one, every chip at most the row's width). Pure, deterministic.

import { textWidth } from './textWidth';

/** The frame of a document chip around its title (DocumentChips: padding 9 each side, a 13-px symbol, 6 px gap). */
export const DOC_CHIP_FRAME = 9 + 13 + 6 + 9;

export interface DocChipWidthInput {
  title: string;
  /** The active chip: semibold and its „⋯“ beside the title. */
  active: boolean;
  /** The width the active chip's „⋯“ adds (its target less the 6 px it overlaps). */
  more: number;
  /** The chips' type size (px). */
  size: number;
}

/** The width a document chip takes (its title in its weight, the frame, the „⋯“ of the active one), px. */
export function docChipWidth({ title, active, more, size }: DocChipWidthInput): number {
  return DOC_CHIP_FRAME + textWidth(title, active ? 'semibold' : 'medium', size) + (active ? more : 0);
}

/**
 * Lines of a row `rowWidth` wide holding chips of `widths`, `gap` apart (flex-wrap, each chip at most the row's width); at least
 * one. Half a pixel of slack: the browser's subpixel layout puts a chip that fits by a hair on the same line.
 */
export function chipLineCount(widths: readonly number[], rowWidth: number, gap: number): number {
  if (!(rowWidth > 0)) return 1;
  let lines = 1;
  let used = 0;
  for (const raw of widths) {
    const w = Math.min(rowWidth, Math.max(0, raw));
    if (used === 0) used = w;
    else if (used + gap + w <= rowWidth + 0.5) used += gap + w;
    else {
      lines += 1;
      used = w;
    }
  }
  return lines;
}
