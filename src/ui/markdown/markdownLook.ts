// The look of styled writing (r13-u14 requirement 2; U-E16, Robin N069 „Gestaltet, Zeichen leise“): writing looks almost like
// reading – the reader's face and sizes (READER_STEPS), headings H1–H3 in the reader's steps, bold bold, the marks (`#`, `**`,
// `-`, `[ ]`, backticks) quiet in `muted` and one step smaller, code blocks and tables monospace and nothing else. One table for
// both platforms: the web field turns it into CSS (CodeMirrorField.web.tsx), natively it styles the field's Text pieces
// (StyledMarkdownText.tsx). Colors only from the theme, sizes only from the reader's steps and the tokens.
// Every line keeps the body's line height (a heading's own is never larger): a line that becomes a heading while typing keeps its
// height, nothing below it moves (risk „Zeilenhöhe beim Tippen“).

import type { LineStyle, SpanStyle, StyledSegment } from '@/core/domain/markdownStyle';
import { FONT } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

import { TEXT_CODE_RADIUS } from './markdownCorners';
import { READER_STEPS, type ReaderSize } from './MarkdownReader';

/**
 * The read card's frame inside its 1-px border: `inset` at the sides, `pad` above and below (r12fs/fs9, V292a). r13-g10 (G10-E2):
 * the details write in the same frame (MarkdownField `frame="card"`) – the text keeps its place between reading and writing.
 */
export const READ_CARD_FRAME = { inset: 14, pad: 12 } as const;

/**
 * r13-g16 (G16-E5): how far the reader indents one list level (react-native-enriched-markdown's `list.marginLeft`, 24 on every
 * platform and reader step) – the writing field draws a sub-item's indentation as wide.
 */
export const LIST_LEVEL_WIDTH = 24;
/**
 * Width of a space as a share of the font size where it is not measured (natively): the reader's faces (Iowan Old Style,
 * Palatino, Georgia, Inter) are 0.24–0.28 em – an assumption of the build, 1 px off per level at most.
 */
export const SPACE_EM = 0.25;

/**
 * The letter spacing that draws `chars` spaces of a level-`level` indentation as wide as the reader indents it (`space`: the
 * width of one space in px); never narrower than the spaces are.
 */
export function indentSpacing(level: number, chars: number, space: number): number {
  if (!(chars > 0) || !(level > 0)) return 0;
  return Math.max(0, (LIST_LEVEL_WIDTH * level) / chars - space);
}

/** A text style both platforms understand (RN Text style; the web field writes the same values as CSS). */
export interface TextLook {
  fontFamily?: string;
  fontSize?: number;
  lineHeight?: number;
  color?: string;
  fontWeight?: '400' | '700';
  fontStyle?: 'normal' | 'italic';
  textDecorationLine?: 'none' | 'underline' | 'line-through';
  backgroundColor?: string;
  letterSpacing?: number;
}

export interface MarkdownLook {
  /** Body text: the reader's face and size, the reading line height. */
  base: TextLook & { fontFamily: string; fontSize: number; lineHeight: number; color: string };
  lines: Readonly<Record<LineStyle, TextLook>>;
  spans: Readonly<Record<Exclude<SpanStyle, 'mark' | 'indent'>, TextLook>>;
  /** A mark: quiet and one step smaller than the text of its line (`markSize`), never bold, italic or underlined. */
  mark: TextLook;
  /** Size of a mark on a line with these styles: one step below the line's text (H1 → H2 size, H2 → body, body → small). */
  markSize(line: readonly LineStyle[]): number;
  /** Web: the quote's bar on the left (natively the quote is only `ink2`). */
  quoteBar: { width: number; color: string; gap: number };
  /** Web: the radius of inline code. */
  codeRadius: number;
}

/** The look for the reader step `size` in `family` (the reader's face: serif for documents, `ui` where the reader uses it). */
export function markdownLook(theme: Theme, size: ReaderSize = 'panel', family: 'serif' | 'ui' = 'serif'): MarkdownLook {
  const t = READER_STEPS[size];
  const c = theme.c;
  const face = family === 'ui' ? FONT.ui : FONT.serif;
  const line = t.read;
  const heading = (fontSize: number, color: string): TextLook => ({ fontSize, lineHeight: line, fontWeight: '700', color });
  const mono: TextLook = { fontFamily: FONT.mono, fontSize: t.small, lineHeight: line };
  return {
    base: { fontFamily: face, fontSize: t.body, lineHeight: line, color: c.ink },
    lines: {
      h1: heading(t.h1, c.ink),
      h2: heading(t.h2, c.ink),
      // h3–h6: the reader's minor heading – body size in ink2
      h3: heading(t.body, c.ink2),
      quote: { color: c.ink2 },
      code: mono,
      table: mono,
    },
    spans: {
      strong: { fontWeight: '700' },
      em: { fontStyle: 'italic' },
      strike: { textDecorationLine: 'line-through' },
      code: { fontFamily: FONT.mono, fontSize: t.small, backgroundColor: c.bgDeep },
      link: { color: c.accentInk, textDecorationLine: 'underline' },
      done: { color: c.ink2, textDecorationLine: 'line-through' },
    },
    mark: { color: c.muted, fontWeight: '400', fontStyle: 'normal', textDecorationLine: 'none' },
    markSize(styles) {
      if (styles.includes('h1')) return t.h2;
      if (styles.includes('h2')) return t.body;
      return t.small;
    },
    quoteBar: { width: 3, color: c.borderStrong, gap: 9 },
    codeRadius: TEXT_CODE_RADIUS,
  };
}

/**
 * The whole style of one native piece: body, its line's styles, its stretches, a mark last (it wins). r13-g16: an indentation
 * piece (`indent`, its length `chars`) gets the letter spacing that draws it as wide as its level reads (the width of a space
 * taken as SPACE_EM – a TextInput's text can not be measured here; Handtest).
 */
export function segmentLook(look: MarkdownLook, seg: Pick<StyledSegment, 'line' | 'spans' | 'indent'>, chars = 0): TextLook {
  let out: TextLook = { ...look.base };
  for (const l of seg.line) out = { ...out, ...look.lines[l] };
  for (const s of seg.spans) if (s !== 'mark' && s !== 'indent') out = { ...out, ...look.spans[s] };
  if (seg.spans.includes('mark')) out = { ...out, ...look.mark, fontSize: look.markSize(seg.line) };
  if (seg.indent) out = { ...out, letterSpacing: indentSpacing(seg.indent, chars, SPACE_EM * (out.fontSize ?? look.base.fontSize)) };
  return out;
}
