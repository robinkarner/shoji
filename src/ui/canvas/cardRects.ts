// How high a pinboard card is drawn (r12c/p17b requirement 3, r12fs/fs10; moved here from CanvasSurface in r14-pt): what its height
// depends on (contentVersion), the estimate from its text until its face is measured (estimateOf) – read by the surface for its own
// pinboard – and the rectangles of any pinboard's cards (cardRectsOf): „Auf Pinnwand kopieren …“ and „… verschieben …“ look for free
// ground on a pinboard that is not shown (E61).

import { cardHeight, estimateContentHeight, estimateRowsHeight, imageAspect, imageCardHeight, type RowMetrics } from '@/core/canvas/autoSize';
import type { Rect } from '@/core/canvas/geometry';
import { decodePreview, previewBody, previewPlainText } from '@/core/domain/markdownPreview';
import type { CanvasCard, Id } from '@/core/domain/types';
import { uiTextLines } from '@/ui/common/measureText';
import { READER_BLOCK_GAP, READER_LIST_GAP, READER_STEPS } from '@/ui/markdown/MarkdownReader';
import { PREVIEW_INDENT, PREVIEW_MARK_WIDTH } from '@/ui/markdown/PreviewRows';
import { useAppStore } from '@/ui/state/appStore';
import { densityNow } from '@/ui/state/density';

import { estimatedHeight, heightKey, measuredHeight } from './cardHeights';
import { useCanvasUi } from './canvasUi';

type AppState = ReturnType<typeof useAppStore.getState>;

/** What a card's height depends on besides itself: the title of its item, the revision and colour of its document. */
export function contentVersion(card: CanvasCard, s: AppState): string {
  if (card.kind === 'item') return s.items[card.refId]?.title ?? '∅';
  // r13-s6: an image card's height follows its picture's size (the record may arrive after the card)
  if (card.kind === 'image') {
    const a = s.assets.get(card.refId);
    return a ? `${a.width}x${a.height}` : '∅';
  }
  const meta = s.docIndex.get(card.refId);
  return meta ? `${meta.updatedAt}` : '∅';
}

/** Gap between a document card's title and its text (CanvasCardFace `styles.reader`). */
const DOC_ROWS_GAP = 4;

/**
 * How the reader's card step lays out a note (FS10-PINNWAND-B4): its text counted with the UI font at 13 px (the web on a canvas
 * with the loaded face, natively an average glyph width), the preview rows' mark field and indent, the reader's gaps.
 */
const NOTE_ROWS: RowMetrics = {
  lines: (text, width, heading) => uiTextLines(text, width, READER_STEPS.card.body, heading),
  markWidth: PREVIEW_MARK_WIDTH,
  indent: PREVIEW_INDENT,
  listGap: READER_LIST_GAP,
  blockGap: READER_BLOCK_GAP,
};

/**
 * The estimate of a card's content height before it is measured (its text wrapped at its width, r12fs/fs10): a note from its
 * preview rows as the reader lays them out (exact for one paragraph or a plain list – the measurement at the full level then
 * changes nothing, FS10-PINNWAND-B4), a document its eyebrow, its title once and the rows after it as plain lines.
 */
export function estimateOf(card: CanvasCard, s: AppState): number {
  if (card.kind === 'item') return estimateContentHeight(s.items[card.refId]?.title ?? '', card.width - 4);
  // r13-s6: an image card is never measured – its height is its picture's aspect at its width, exact
  if (card.kind === 'image') return imageCardHeight(card.width, imageAspect(s.assets.get(card.refId)));
  const meta = s.docIndex.get(card.refId);
  if (card.kind === 'note') {
    const rows = meta?.preview ? decodePreview(meta.preview) : [];
    // no text: the face shows the title, else „Leere Notiz“ – one line
    return estimateRowsHeight(rows.length || !meta?.title ? rows : [{ mark: 'text', text: meta.title, depth: 0 }], card.width, NOTE_ROWS);
  }
  const body = meta ? previewPlainText(previewBody(meta)) : '';
  // the eyebrow line, the title, the rows – and the 4-px gap above the rows (CanvasCardFace `reader`), so the preview level's line
  // budget finds every estimated row in the frame
  return estimateContentHeight(`D\n${meta?.title ?? ''}${body ? `\n${body}` : ''}`, card.width) + (body ? DOC_ROWS_GAP : 0);
}

/** The rectangles of cards as their pinboard draws them (world units), also one that is not shown: measured, else estimated. */
export function cardRectsOf(cards: Iterable<CanvasCard>): (Rect & { id: Id })[] {
  const s = useAppStore.getState();
  const density = densityNow();
  const whole = useCanvasUi.getState().shownWhole;
  return [...cards].map((c) => {
    const key = heightKey(c.id, contentVersion(c, s), c.width, density);
    const content = measuredHeight(key) ?? estimatedHeight(key, () => estimateOf(c, s));
    return { id: c.id, x: c.x, y: c.y, width: c.width, height: cardHeight(c, content, { density, full: whole.has(c.id) }) };
  });
}
