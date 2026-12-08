// Lesemodus (Plan §6.6): react-native-enriched-markdown im Dev Build und im Web, in Expo Go ein lesbarer Platzhalter (§1.3).
// „Lesen ist Literatur“ (Plan §7.1): Serif für Fließtext und Überschriften, Mono für Code.
// Size steps (r12c/p15b requirement 4): 'panel' (details, the size it always had), 'page' (full-width page: one step larger, the
// measure of a book page) and 'card' (pinboard card, 17b: UI size, headings barely above the text).
// r12fs/fs9: the measures of the steps and the heading margins are exported (one source, W18); h4–h6 look like h3 (NB-H4);
// readerLeadingGap gives the top margin a leading heading brings along, which the read card subtracts (V292a).
// r13-kb2 (KB2-E1): a code block with a language takes its syntax colours from the theme (codeSyntaxColors, tokens.ts) – the
// library colours natively only, where its highlighting is compiled in (iOS and Android by default).

import { isRunningInExpoGo } from 'expo';
import { Check } from 'lucide-react-native';
import { useEffect, useMemo } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';

import { fallbackBlocks, leadingHeadingLevel, plainInline } from '@/core/domain/markdownBlocks';
import { Text } from '@/ui/common/AppText';
import { codeSyntaxColors, FONT, LINE, TYPE } from '@/ui/theme/tokens';
import { type Theme, useTheme } from '@/ui/theme/useTheme';

import { TEXT_BLOCK_RADIUS, TEXT_TASK_BOX_RADIUS } from './markdownCorners';
import { canUseNativeMarkdown } from './nativeMarkdown';
import { useAssetMarkdown } from './useAssetMarkdown';

/** Size step of the reader: details panel, full page, card. */
export type ReaderSize = 'panel' | 'page' | 'card';

export interface MarkdownReaderProps {
  markdown: string;
  onTaskToggle: (index: number, checked: boolean) => void;
  /** Default 'panel'. */
  size?: ReaderSize;
  /**
   * Typeface of the text: 'serif' reads like literature (Plan §7.1, the default); 'ui' for a pinboard note (r12c/p17b requirement 3:
   * „Notiz … Text in Inter“) – headings, lists and quotes in the UI font, code stays mono.
   */
  family?: 'serif' | 'ui';
  /**
   * The checkboxes are shown, not ticked (r12fs/fs10 Anf. 5, Z13: a note card on the phone – a tap on it opens its route, there
   * the reader ticks); a press goes through to what lies below. Default false.
   */
  readOnlyTasks?: boolean;
}

/** A heading level, 1–6 (h3–h6 share one look: `ink2`, the reading face at body size). */
export type HeadingLevel = 1 | 2 | 3 | 4 | 5 | 6;

/**
 * Space above a heading per level (r12fs/fs9, V292a): the one source for the reader, its fallback, the leading gap of the read
 * card (readerLeadingGap) and the pinboard's preview rows (W18).
 */
export const HEADING_MARGIN_TOP: Readonly<Record<HeadingLevel, number>> = { 1: 12, 2: 12, 3: 10, 4: 10, 5: 10, 6: 10 };
/** Space below a heading per level. */
export const HEADING_MARGIN_BOTTOM: Readonly<Record<HeadingLevel, number>> = { 1: 6, 2: 4, 3: 4, 4: 4, 5: 4, 6: 4 };
/** Space below a paragraph, a list, a quote, a table and a code block (the reader cuts it off at the last block). */
export const READER_BLOCK_GAP = 10;
/** Space between two items of a list (the pinboard estimates a note's height with it, FS10-PINNWAND-B4). */
export const READER_LIST_GAP = 4;

/** Measures of one size step: body text and its line height, the two heading steps (h1, h2), small text, heading margins. */
export interface ReaderStep {
  body: number;
  read: number;
  h1: number;
  h1Line: number;
  h2: number;
  h2Line: number;
  small: number;
  smallLine: number;
  headingTop: Readonly<Record<HeadingLevel, number>>;
}

/** Type sizes per step (exported for the pinboard's preview rows, W18: one source of the reader's measures). */
export const READER_STEPS: Readonly<Record<ReaderSize, ReaderStep>> = {
  panel: { body: TYPE.body, read: LINE.read, h1: TYPE.h3, h1Line: LINE.h3, h2: TYPE.body + 1, h2Line: LINE.body, small: TYPE.chip, smallLine: LINE.chip, headingTop: HEADING_MARGIN_TOP },
  page: { body: TYPE.body + 2, read: LINE.read + 3, h1: TYPE.h2, h1Line: LINE.h2, h2: TYPE.h3, h2Line: LINE.h3, small: TYPE.chip + 1, smallLine: LINE.chip + 2, headingTop: HEADING_MARGIN_TOP },
  card: { body: TYPE.chip, read: LINE.chip + 2, h1: TYPE.cardTitle + 1, h1Line: LINE.cardTitle + 2, h2: TYPE.cardTitle, h2Line: LINE.cardTitle, small: TYPE.eyebrow, smallLine: LINE.eyebrow, headingTop: HEADING_MARGIN_TOP },
};

/**
 * Images in the text (r13-s6): the web shows them at their own size, never larger, at most as wide as the text (`height`
 * left out: the renderer's default fixed height of 200 would stretch them); natively a box as wide as the text, at most this
 * high, the image contained in it. One look in every view.
 */
const IMAGE_MAX_HEIGHT: Readonly<Record<ReaderSize, number>> = { panel: 360, page: 560, card: 240 };

/** The app renders no formulas (KaTeX is not installed): „5 $ … 10 $“ stays text, and no KaTeX lookup per parse (r12fs/fs9). */
const MD4C_FLAGS = { latexMath: false } as const;

type EnrichedModule = typeof import('react-native-enriched-markdown');
type MarkdownStyle = NonNullable<React.ComponentProps<EnrichedModule['EnrichedMarkdownText']>['markdownStyle']>;

/**
 * Modul-Check (Plan §1.3): Expo Go hat die native Komponente nicht. Ein try/catch um require reicht dafür NICHT (Grund in
 * nativeMarkdown.ts) – zuerst die Laufzeit prüfen: in Expo Go wird das Paket gar nicht erst geladen.
 */
const NATIVE_MARKDOWN = canUseNativeMarkdown(Platform.OS, isRunningInExpoGo());

let enriched: EnrichedModule | null | undefined;
function loadEnriched(): EnrichedModule | null {
  if (enriched !== undefined) return enriched;
  if (!NATIVE_MARKDOWN) {
    enriched = null;
    return enriched;
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    enriched = require('react-native-enriched-markdown') as EnrichedModule;
  } catch {
    enriched = null;
  }
  return enriched;
}

const SELECTABLE = (Platform.OS === 'web' ? { userSelect: 'text' } : {}) as object;

/** Web: `data-reader` on the reader's box – the CSS for its images hangs on it (ensureReaderImageCss). */
const READER_MARK = (Platform.OS === 'web' ? { dataSet: { reader: '' } } : {}) as object;

let readerCssAdded = false;

/**
 * r13-s6: the renderer lays the blocks out in a flex column, which stretches an image to the full width – a small image would be
 * enlarged and blurred. Images stay at their own size (at most as wide as the text): one CSS rule, no render.
 * r14-gf8 (Überläufe Fund 5, R14-GF12-B3): a word or a link longer than the line breaks inside it instead of running over the
 * details' edge (+159 to +410 px with the profile's 78-character word); natively the text view breaks it by itself.
 */
function ensureReaderImageCss(): void {
  if (readerCssAdded || Platform.OS !== 'web' || typeof document === 'undefined') return;
  readerCssAdded = true;
  const style = document.createElement('style');
  style.textContent = '[data-reader] img { align-self: flex-start; } [data-reader] { overflow-wrap: anywhere; }';
  document.head.appendChild(style);
}

/**
 * Top margin the reader's first block brings along (r12fs/fs9, V292a): a heading in front keeps its margin above it (the
 * renderer cuts only the last block's bottom margin; web lays the blocks out in a flex column, iOS puts a spacer of that height
 * in front), so the read card subtracts it from its top padding – top = bottom. 0 for any other first block and for the
 * fallback reader (it draws its first block without a margin).
 */
export function readerLeadingGap(markdown: string, size: ReaderSize): number {
  if (!loadEnriched()) return 0;
  const level = leadingHeadingLevel(markdown);
  return level >= 1 && level <= 6 ? READER_STEPS[size].headingTop[level as HeadingLevel] : 0;
}

export function MarkdownReader({ markdown, onTaskToggle, size = 'panel', family = 'serif', readOnlyTasks = false }: MarkdownReaderProps) {
  const theme = useTheme();
  const mod = useMemo(() => loadEnriched(), []);
  const t = READER_STEPS[size];
  const face = family === 'ui' ? FONT.ui : FONT.serif;
  const markdownStyle = useMemo<MarkdownStyle>(() => {
    const top = t.headingTop;
    // h3–h6 one look (NB-H4: without their own style h4–h6 took the renderer's defaults – near-black in the system face,
    // near invisible in dark)
    const minor = (level: HeadingLevel) => ({ color: theme.c.ink2, fontFamily: face, fontSize: t.body, lineHeight: t.h2Line, marginTop: top[level], marginBottom: HEADING_MARGIN_BOTTOM[level] });
    return {
      // Lesen (Plan §7.2): 15/27 Serif im Panel; Überschriften bleiben unter dem 18-px-Titel des Inspectors (h1 = h2-Stufe, h2 = h3, h3 = Fließtext)
      paragraph: { color: theme.c.ink, fontFamily: face, fontSize: t.body, lineHeight: t.read, marginBottom: READER_BLOCK_GAP },
      h1: { color: theme.c.ink, fontFamily: face, fontSize: t.h1, lineHeight: t.h1Line, marginTop: top[1], marginBottom: HEADING_MARGIN_BOTTOM[1] },
      h2: { color: theme.c.ink, fontFamily: face, fontSize: t.h2, lineHeight: t.h2Line, marginTop: top[2], marginBottom: HEADING_MARGIN_BOTTOM[2] },
      h3: minor(3),
      h4: minor(4),
      h5: minor(5),
      h6: minor(6),
      list: { color: theme.c.ink, fontFamily: face, fontSize: t.body, lineHeight: t.read, bulletColor: theme.c.muted, markerColor: theme.c.muted, itemSpacing: READER_LIST_GAP, marginBottom: READER_BLOCK_GAP },
      // Rand der offenen Checkbox = Steuerelement-Grenze (≥ 3:1, WCAG 1.4.11) – borderStrong lag auf surface2 bei 1,43:1
      taskList: { checkedColor: theme.c.good, borderColor: theme.c.controlEdge, checkmarkColor: theme.c.goodContrast, checkedTextColor: theme.c.ink2, checkedStrikethrough: true },
      blockquote: { color: theme.c.ink2, fontFamily: face, fontSize: t.body, lineHeight: t.read, borderColor: theme.c.borderStrong, borderWidth: 3, gapWidth: 12, backgroundColor: theme.c.bgDeep, borderRadius: TEXT_BLOCK_RADIUS, padding: 8, marginBottom: READER_BLOCK_GAP },
      // the body rows on the card's own ground with a quiet zebra step (FS10-PINNWAND-B6: unset, the renderer's white and
      // near-white defaults carried the light ink of dark – white on white)
      table: { color: theme.c.ink, fontFamily: FONT.ui, fontSize: t.small, lineHeight: t.smallLine, headerFontFamily: FONT.uiSemibold, headerBackgroundColor: theme.c.bgDeep, headerTextColor: theme.c.ink, rowEvenBackgroundColor: theme.c.surface, rowOddBackgroundColor: theme.c.surface2, borderColor: theme.c.border, borderWidth: 1, borderRadius: TEXT_BLOCK_RADIUS, cellPaddingHorizontal: 8, cellPaddingVertical: 6, marginBottom: READER_BLOCK_GAP },
      // r13-kb2 (KB2-E1, FS10-PINNWAND-N1): the syntax colours of a fenced block with a language from the theme – unset, the
      // library drew its dark-theme colours (light blue strings) on bgDeep; natively only (the web draws code without them)
      codeBlock: { color: theme.c.ink, fontFamily: FONT.mono, fontSize: t.small, lineHeight: t.smallLine, backgroundColor: theme.c.bgDeep, borderColor: theme.c.border, borderWidth: 1, borderRadius: TEXT_BLOCK_RADIUS, padding: 10, marginBottom: READER_BLOCK_GAP, syntaxColors: codeSyntaxColors(theme.c) },
      code: { color: theme.c.ink, fontFamily: FONT.mono, fontSize: t.small, backgroundColor: theme.c.bgDeep, borderColor: theme.c.border },
      thematicBreak: { color: theme.c.border, height: 1, marginTop: 12, marginBottom: 12 },
      link: { color: theme.c.accentInk, underline: true },
      image:
        Platform.OS === 'web'
          ? { height: undefined, borderRadius: TEXT_BLOCK_RADIUS, marginTop: 0, marginBottom: READER_BLOCK_GAP }
          : { maxHeight: IMAGE_MAX_HEIGHT[size], resizeMode: 'contain', borderRadius: TEXT_BLOCK_RADIUS, marginTop: 0, marginBottom: READER_BLOCK_GAP },
      strong: { color: theme.c.ink },
      em: { color: theme.c.ink },
    };
  }, [theme, t, face, size]);
  // links to media resolved to the addresses of their bytes (r13-s6); the same string when the text has none. A card (the
  // pinboard) shows the 512-px previews, the details and the page the stored images (R13-S6-B3)
  const shown = useAssetMarkdown(markdown, theme, size === 'card' ? 'preview' : 'full');
  useEffect(ensureReaderImageCss, []);

  if (mod?.EnrichedMarkdownText) {
    const Comp = mod.EnrichedMarkdownText;
    return (
      // Lesen gibt Text zum Markieren/Kopieren frei (die App-Oberfläche ist im Web nicht markierbar)
      <View style={SELECTABLE} {...READER_MARK}>
        <Comp
          markdown={shown}
          flavor="github"
          enableTaskListItemToggle={!readOnlyTasks}
          // `checked` ist laut Typdoku bereits der NEUE Zustand nach dem Umschalten – nicht invertieren.
          onTaskListItemPress={(e: { index: number; checked: boolean }) => onTaskToggle(e.index, e.checked)}
          markdownStyle={markdownStyle}
          md4cFlags={MD4C_FLAGS}
        />
      </View>
    );
  }

  return (
    <FallbackReader
      theme={theme}
      markdown={markdown}
      onTaskToggle={onTaskToggle}
      readOnlyTasks={readOnlyTasks}
      size={size}
      note={NATIVE_MARKDOWN ? 'Markdown-Ansicht nicht geladen – vereinfachte Darstellung.' : 'Vereinfachte Ansicht in Expo Go – die volle Darstellung gibt es im Dev-Build.'}
    />
  );
}

// ——— Platzhalter (Expo Go): Text lesbar, Checklisten als abhakbare Liste ———

function FallbackReader({ theme, markdown, onTaskToggle, note, size = 'panel', readOnlyTasks = false }: MarkdownReaderProps & { theme: Theme; note: string }) {
  const blocks = useMemo(() => fallbackBlocks(markdown), [markdown]);
  const t = READER_STEPS[size];
  const read = { fontSize: t.body, lineHeight: t.read };
  return (
    <View style={styles.fallback}>
      <Text style={[styles.note, { color: theme.c.ink2, fontFamily: FONT.ui }]}>{note}</Text>
      <View style={SELECTABLE}>
        {blocks.map((b, i) => {
          // the last block without its bottom margin, as the real reader cuts it (FS9-LESER-B2: the card's padding is the space
          // below it – top = bottom)
          const tail = i === blocks.length - 1 ? styles.last : null;
          if (b.kind === 'task') {
            const { task } = b;
            return (
              <Pressable
                key={`t${task.index}`}
                onPress={readOnlyTasks ? undefined : () => onTaskToggle(task.index, !task.checked)}
                disabled={readOnlyTasks}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: task.checked, disabled: readOnlyTasks }}
                accessibilityLabel={task.text || 'Aufgabe'}
                hitSlop={4}
                style={[styles.taskRow, { marginLeft: Math.min(task.indent.length, 8) * 6 }, readOnlyTasks ? styles.passThrough : null]}
              >
                <View style={[styles.taskBox, { marginTop: (t.read - 18) / 2 }, { borderColor: task.checked ? theme.c.good : theme.c.controlEdge, backgroundColor: task.checked ? theme.c.good : 'transparent' }]}>
                  {task.checked ? <Check size={11} color={theme.c.goodContrast} strokeWidth={3} /> : null}
                </View>
                <Text style={[read, { flex: 1, fontFamily: FONT.serif, color: task.checked ? theme.c.ink2 : theme.c.ink, textDecorationLine: task.checked ? 'line-through' : 'none' }]}>{plainInline(task.text)}</Text>
              </Pressable>
            );
          }
          if (b.kind === 'heading') {
            const level = Math.min(6, Math.max(1, b.level)) as HeadingLevel;
            const size = level === 1 ? { fontSize: t.h1, lineHeight: t.h1Line } : level === 2 ? { fontSize: t.h2, lineHeight: t.h2Line } : { fontSize: t.body, lineHeight: t.h2Line };
            // the first block without a top margin (V292a: the card's padding is the space above it)
            const space = { marginTop: i === 0 ? 0 : t.headingTop[level], marginBottom: HEADING_MARGIN_BOTTOM[level] };
            return (
              <Text key={i} style={[size, space, tail, { fontFamily: FONT.serif, color: level >= 3 ? theme.c.ink2 : theme.c.ink }]}>
                {b.text}
              </Text>
            );
          }
          if (b.kind === 'code') {
            return (
              <View key={i} style={[styles.code, tail, { backgroundColor: theme.c.bgDeep, borderColor: theme.c.border }]}>
                <Text style={[styles.codeText, { fontSize: t.small, lineHeight: t.smallLine, fontFamily: FONT.mono, color: theme.c.ink }]}>{b.text}</Text>
              </View>
            );
          }
          return (
            <Text key={i} style={[read, styles.para, tail, { fontFamily: FONT.serif, color: theme.c.ink }]}>
              {b.text}
            </Text>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fallback: { gap: 8 },
  note: { fontSize: TYPE.chip, lineHeight: LINE.chip },
  para: { marginBottom: READER_BLOCK_GAP },
  last: { marginBottom: 0 },
  // the corners come from markdownCorners.ts (R14-FM1-B5: no circle with markdownLook any more, so they stand in the sheet again)
  code: { borderWidth: 1, borderRadius: TEXT_BLOCK_RADIUS, padding: 10, marginBottom: READER_BLOCK_GAP },
  codeText: { fontSize: TYPE.chip, lineHeight: LINE.chip },
  taskRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, minHeight: 36, paddingVertical: 4 },
  taskBox: { width: 18, height: 18, borderWidth: 1.5, borderRadius: TEXT_TASK_BOX_RADIUS, alignItems: 'center', justifyContent: 'center' },
  passThrough: { pointerEvents: 'none' },
});
