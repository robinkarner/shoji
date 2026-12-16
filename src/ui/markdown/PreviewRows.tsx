// Preview rows of a document or a note (r12fs/fs10 requirement 3; analysis vorschau-pinnwand.md (a) §3): the stored rows of the
// index (markdownPreview.ts) as lines with their marks – „•“ and numbers `muted`, a 12-px box with a 1.5-px `controlEdge` border,
// done = `good` with the tick of checkTickSize (W21) and the text `ink2` struck through, headings semibold, table cells by „ · “
// with the dot `muted`, 12 px of indent per level. The reader's measures of the card step (READER_STEPS.card 13/20, W18), so the
// card does not jump in size from the preview to the full level; the family of the card (note UI, document Serif). Shows only:
// nothing in it takes a tap (a tap chooses the card as before), the marks are hidden from assistive technology.

import { Check } from 'lucide-react-native';
import { memo, useMemo } from 'react';
import { Platform, StyleSheet, View } from 'react-native';

import { ESTIMATE } from '@/core/canvas/autoSize';
import { fitPreviewRows, type PreviewRow } from '@/core/domain/markdownPreview';
import { checkTickSize } from '@/core/layout/cardCheckbox';
import { Text } from '@/ui/common/AppText';
import { FONT } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

import { READER_STEPS } from './MarkdownReader';

/** Width of the mark field before a list row's text. */
export const PREVIEW_MARK_WIDTH = 16;
/** Side of the checkbox of an open or done row. */
export const PREVIEW_BOX = 12;
/** Indent per list level. */
export const PREVIEW_INDENT = 12;
/** The card step of the reader: 13 px on 20-px lines. */
const STEP = READER_STEPS.card;
/** Line height of a preview row (the estimate's line height, ESTIMATE.lineHeight, is the same 20). */
export const PREVIEW_LINE = STEP.read;

export interface PreviewRowsProps {
  rows: readonly PreviewRow[];
  /** Lines the rows may take (previewLineBudget). */
  maxLines: number;
  /** Inner width of the card in px: the characters per line of a paragraph (ESTIMATE.charWidth). */
  width: number;
  /** 'ui' for a note (Inter), 'serif' for a document. */
  family: 'ui' | 'serif';
  theme: Theme;
}

const WEB = Platform.OS === 'web';
const rowMark = (mark: PreviewRow['mark']) => (WEB ? { dataSet: { previewrow: mark } } : {}) as object;
const HIDDEN = { 'aria-hidden': true, importantForAccessibility: 'no-hide-descendants' as const, accessibilityElementsHidden: true };

function PreviewRowsImpl({ rows, maxLines, width, family, theme }: PreviewRowsProps) {
  // a paragraph wraps at the card's inner width (list rows take one line each)
  const fitted = useMemo(() => fitPreviewRows(rows, maxLines, width / ESTIMATE.charWidth), [rows, maxLines, width]);
  const face = family === 'ui' ? FONT.ui : FONT.serif;
  const base = { fontSize: STEP.body, lineHeight: STEP.read, fontFamily: face, color: theme.c.ink };
  const heading = family === 'ui' ? { fontFamily: FONT.uiSemibold } : { fontWeight: '600' as const };
  const muted = { color: theme.c.muted };
  return (
    <View>
      {fitted.map(({ row, lines }, i) => {
        const key = `${i}-${row.mark}`;
        if (row.mark === 'text' || row.mark === 'heading') {
          return (
            <View key={key} {...rowMark(row.mark)}>
              <Text numberOfLines={lines} style={[base, row.mark === 'heading' ? heading : null]}>
                {row.text}
              </Text>
            </View>
          );
        }
        if (row.mark === 'table') {
          const cells = row.cells ?? [row.text];
          return (
            <View key={key} {...rowMark('table')}>
              <Text numberOfLines={1} style={base}>
                {cells.map((c, j) =>
                  j === 0 ? (
                    c
                  ) : (
                    <Text key={j}>
                      <Text style={muted}>{' · '}</Text>
                      {c}
                    </Text>
                  ),
                )}
              </Text>
            </View>
          );
        }
        const done = row.mark === 'done';
        return (
          <View key={key} style={[styles.listRow, { paddingLeft: row.depth * PREVIEW_INDENT }]} {...rowMark(row.mark)}>
            <View style={row.mark === 'number' ? styles.numberField : styles.markField} {...HIDDEN}>
              {row.mark === 'bullet' ? (
                <Text style={[base, muted]}>•</Text>
              ) : row.mark === 'number' ? (
                <Text style={[base, muted]}>{row.label}</Text>
              ) : (
                <View style={[styles.box, done ? { backgroundColor: theme.c.good, borderColor: theme.c.good } : { borderColor: theme.c.controlEdge }]}>
                  {done ? <Check size={checkTickSize(PREVIEW_BOX)} color={theme.c.goodContrast} strokeWidth={3} /> : null}
                </View>
              )}
            </View>
            <Text numberOfLines={1} style={[base, styles.listText, done ? { color: theme.c.ink2, textDecorationLine: 'line-through' } : null]}>
              {row.text}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

export const PreviewRows = memo(PreviewRowsImpl);

const styles = StyleSheet.create({
  listRow: { flexDirection: 'row', alignItems: 'flex-start' },
  markField: { width: PREVIEW_MARK_WIDTH, height: PREVIEW_LINE, justifyContent: 'center' },
  numberField: { minWidth: PREVIEW_MARK_WIDTH, paddingRight: 3, height: PREVIEW_LINE },
  box: { width: PREVIEW_BOX, height: PREVIEW_BOX, borderRadius: 3, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  listText: { flex: 1, minWidth: 0 },
});
