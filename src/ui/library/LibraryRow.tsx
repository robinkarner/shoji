// One row of the library (r12c/p16a requirement 2; Apple Notes / Obsidian): the display title (a search hit highlighted), one
// preview line – the start of the text, or with a hit only in the content an excerpt around it (rowSnippet: short lead, so the
// hit stands within the one line, P16A-B1) –, the relative time, up to two task chips („+ n“) and the colour cap of a note.
// Height known without measuring (rowHeight): the list is virtualized with getItemLayout. A click or tap opens the document in
// reading, a double click or double tap in writing (beside the editor; on the page below 1024 px the first tap opens the route at
// once – no double tap there, like the board on the phone, P16A-B3); right click, the „⋯“ of the open row and a long press open
// the document's menu. Renders only when its own data change (memo; the list hands it the index row, which keeps its identity
// until the document changes). r12c/p17c (requirement 4): where the document lies on pinboards, the title line shows the pinboard
// symbol with the number of its cards (one per pinboard) before the time.

import { MoreHorizontal } from 'lucide-react-native';
import { memo, type ReactNode, useRef } from 'react';
import { type GestureResponderEvent, Platform, Pressable, type PressableStateCallbackType, StyleSheet, View } from 'react-native';

import type { HighlightParts } from '@/core/domain/documentSearch';
import type { DocumentMeta, Id } from '@/core/domain/types';
import { useRenderProbe } from '@/dev/renderProbe';
import { PinboardIcon } from '@/ui/app/ViewIcons';
import { MENU_HOLD_MS } from '@/core/physics/springs';
import { Text } from '@/ui/common/AppText';
import { controlSize } from '@/ui/common/IconButton';
import { DOUBLE_TAP_MS } from '@/ui/common/tapSequence';
import { FONT, RADIUS, TYPE } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

type HoverState = PressableStateCallbackType & { hovered?: boolean };

/** Rows: padding, title line, preview line, and the chip line where the document hangs on tasks. */
const PAD_Y = 10;
const TITLE_LINE = 20;
const PREVIEW_LINE = 18;
const CHIP_LINE = 24;
const LINE_GAP = 2;
/** The colour stroke at the row's start: 4 wide, round ends. */
const CAP_W = 4;

/** Height of a row (no measuring; the list's getItemLayout): two lines, a third with task chips; at touch at least 64 px. */
export function rowHeight(hasChips: boolean, touch: boolean): number {
  const h = 2 * PAD_Y + TITLE_LINE + LINE_GAP + PREVIEW_LINE + (hasChips ? LINE_GAP + CHIP_LINE : 0);
  return touch ? Math.max(h, 64) : h;
}

/** Chips shown per row; the rest is counted („+ 2“). */
export const ROW_CHIPS = 2;

export interface LibraryRowProps {
  meta: DocumentMeta;
  theme: Theme;
  selected: boolean;
  /** Relative time of the last change („vor 2 h“, „Di“, „3. Okt“). */
  when: string;
  /** Titles of the tasks the document hangs on (in their order). */
  tasks: readonly string[];
  /** Number of its pinboard cards (r12c/p17c; 0 = on no pinboard, no symbol). */
  cards: number;
  /** The title split around a search hit. */
  titleHit?: HighlightParts;
  /** The excerpt around a hit in the content (shown instead of the preview). */
  snippet?: HighlightParts;
  /** The preview line without a hit. */
  preview: string;
  touch: boolean;
  onOpen: (id: Id, write: boolean) => void;
  onMenu: (id: Id, at: { x: number; y: number }) => void;
}

/** A text with its highlighted part (search hit: ink on accentWash, underlined in the accent – visible in both themes). */
function Highlighted({ parts, theme, place }: { parts: HighlightParts; theme: Theme; place: 'title' | 'snippet' }): ReactNode {
  return (
    <>
      {parts.before}
      <Text
        style={{ backgroundColor: theme.c.accentWash, color: theme.c.ink, borderRadius: 2, textDecorationLine: 'underline', textDecorationColor: theme.c.accent }}
        {...(Platform.OS === 'web' ? { dataSet: { hit: place } } : {})}
      >
        {parts.match}
      </Text>
      {parts.after}
    </>
  );
}

function rowMark(id: Id, selected: boolean): object {
  return Platform.OS === 'web' ? { dataSet: { docrow: id, selected: selected ? '1' : '0' } } : {};
}

/** Web hook of the pinboard symbol (tests read the number). */
function pinnedMark(cards: number): object {
  return Platform.OS === 'web' ? { dataSet: { doccards: String(cards) } } : {};
}

export const LibraryRow = memo(function LibraryRow({ meta, theme, selected, when, tasks, cards, titleHit, snippet, preview, touch, onOpen, onMenu }: LibraryRowProps) {
  useRenderProbe('LibraryRow');
  const lastTap = useRef(0);
  const hostRef = useRef<View>(null);
  const isNote = meta.kind === 'note';
  const shownTasks = tasks.slice(0, ROW_CHIPS);
  const more = tasks.length - shownTasks.length;
  const menuButton = controlSize(28, touch);

  const onPress = (e: GestureResponderEvent) => {
    // web: the event time of the click (DOM timeStamp); native: the touch's timestamp
    const ne = e.nativeEvent as unknown as { timeStamp?: number; timestamp?: number };
    const at = ne.timeStamp ?? ne.timestamp ?? Date.now();
    const second = at - lastTap.current < DOUBLE_TAP_MS;
    lastTap.current = second ? 0 : at;
    onOpen(meta.id, second);
  };
  const openMenuAtButton = () => {
    const node = hostRef.current as unknown as { getBoundingClientRect?: () => DOMRect } | null;
    const r = node?.getBoundingClientRect?.();
    onMenu(meta.id, r ? { x: r.right - 8, y: r.bottom - 6 } : { x: 0, y: 0 });
  };
  const webContext =
    Platform.OS === 'web'
      ? {
          onContextMenu: (e: { defaultPrevented: boolean; preventDefault: () => void; nativeEvent: { clientX: number; clientY: number } }) => {
            if (e.defaultPrevented) return;
            e.preventDefault();
            onMenu(meta.id, { x: e.nativeEvent.clientX, y: e.nativeEvent.clientY });
          },
        }
      : {};

  const label = `${isNote ? 'Notiz' : 'Dokument'}: ${meta.title}, geändert ${when}${tasks.length ? `, hängt an ${tasks.length === 1 ? '1 Aufgabe' : `${tasks.length} Aufgaben`}` : ''}${cards ? `, liegt auf ${cards === 1 ? '1 Pinnwand' : `${cards} Pinnwänden`}` : ''}`;
  return (
    <View ref={hostRef} style={[styles.host, { height: rowHeight(tasks.length > 0, touch) }]} {...rowMark(meta.id, selected)} {...webContext}>
      <Pressable
        onPress={onPress}
        onLongPress={touch ? (e) => onMenu(meta.id, { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY }) : undefined}
        // r14-gf17 (GF17 requirement 8): the one time until a menu
        delayLongPress={MENU_HOLD_MS}
        accessibilityRole="button"
        accessibilityLabel={label}
        aria-current={selected ? 'true' : undefined}
        style={({ hovered, pressed }: HoverState) => [
          styles.row,
          // the open document: lifted like a card, its edge in the accent (≥ 3:1 on surface)
          { backgroundColor: selected ? theme.c.surface : pressed ? theme.c.hover2 : hovered ? theme.c.hover1 : 'transparent', borderColor: selected ? theme.c.accent : 'transparent' },
        ]}
      >
        {isNote ? <View style={[styles.cap, { backgroundColor: meta.colorKey ? theme.cat(meta.colorKey) : theme.c.borderStrong }]} /> : null}
        <View style={[styles.body, selected && { marginRight: menuButton }]}>
          <View style={styles.titleLine}>
            <Text numberOfLines={1} style={[styles.title, { color: theme.c.ink, fontFamily: FONT.uiSemibold }]}>
              {titleHit ? <Highlighted parts={titleHit} theme={theme} place="title" /> : meta.title}
            </Text>
            {cards > 0 ? (
              <View style={styles.pinned} {...pinnedMark(cards)}>
                {/* r14-ze (ME18): symbol B at 14 px (before 12) – its slanted sheet blurs at 12; the line stays TITLE_LINE high */}
                <PinboardIcon size={14} color={theme.c.muted} strokeWidth={2} />
                <Text style={[styles.when, { color: theme.c.muted, fontFamily: FONT.ui }]}>{cards}</Text>
              </View>
            ) : null}
            <Text numberOfLines={1} style={[styles.when, { color: theme.c.muted, fontFamily: FONT.ui }]}>
              {when}
            </Text>
          </View>
          <Text numberOfLines={1} style={[styles.preview, { color: theme.c.muted, fontFamily: FONT.ui }]}>
            {snippet ? <Highlighted parts={snippet} theme={theme} place="snippet" /> : preview || ' '}
          </Text>
          {tasks.length ? (
            <View style={styles.chips}>
              {shownTasks.map((t, i) => (
                <View key={`${i}-${t}`} style={[styles.taskChip, { borderColor: theme.c.border, backgroundColor: theme.c.bg }]}>
                  <Text numberOfLines={1} style={[styles.taskText, { color: theme.c.ink2, fontFamily: FONT.uiMedium }]}>
                    {t}
                  </Text>
                </View>
              ))}
              {more > 0 ? <Text style={[styles.more, { color: theme.c.muted, fontFamily: FONT.uiMedium }]}>{`+ ${more}`}</Text> : null}
            </View>
          ) : null}
        </View>
      </Pressable>
      {selected ? (
        <View style={styles.menuSlot}>
          <Pressable
            onPress={openMenuAtButton}
            accessibilityRole="button"
            accessibilityLabel={`Menü: ${meta.title}`}
            style={({ hovered, pressed }: HoverState) => [styles.menuBtn, { width: menuButton, height: menuButton, backgroundColor: pressed ? theme.c.hover2 : hovered ? theme.c.hover1 : 'transparent' }]}
          >
            <MoreHorizontal size={16} color={theme.c.ink2} />
          </Pressable>
        </View>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  host: { paddingHorizontal: 8, justifyContent: 'center' },
  row: { flex: 1, flexDirection: 'row', alignItems: 'stretch', gap: 10, paddingHorizontal: 12, paddingVertical: PAD_Y - 1, borderRadius: RADIUS.control, borderWidth: 1, overflow: 'hidden' },
  cap: { width: CAP_W, borderRadius: CAP_W / 2, marginVertical: 2 },
  body: { flex: 1, minWidth: 0, gap: LINE_GAP },
  titleLine: { flexDirection: 'row', alignItems: 'baseline', gap: 8, height: TITLE_LINE },
  title: { flex: 1, minWidth: 0, fontSize: TYPE.cardTitle, lineHeight: TITLE_LINE },
  when: { fontSize: TYPE.eyebrow, lineHeight: TITLE_LINE, fontVariant: ['tabular-nums'] },
  // the pinboard symbol and its number: on the title line, centred on its height (the time beside it sits on the baseline)
  pinned: { flexDirection: 'row', alignItems: 'center', gap: 3, alignSelf: 'center', height: TITLE_LINE },
  // r14-rb1: natively at least one line high – with the system's text size up to MAX_FONT_SCALE the line is 21.6 and a box of 18
  // could drop it; the row (rowHeight) still holds it (10 + 24 + 2 + 21.6 of 64). The web keeps the fixed box (a highlight's span
  // never lifts the line).
  preview: { fontSize: TYPE.chip, lineHeight: PREVIEW_LINE, ...(Platform.OS === 'web' ? { height: PREVIEW_LINE } : { minHeight: PREVIEW_LINE }) },
  chips: { flexDirection: 'row', alignItems: 'center', gap: 6, height: CHIP_LINE, minWidth: 0 },
  // at least 20 high (r14-rb1: with the system's text size up to MAX_FONT_SCALE its line is 19.2 + 2 border and grows inside the
  // 24-px chip line instead of cutting the name – 20 at the normal size)
  taskChip: { maxWidth: '45%', minHeight: 20, justifyContent: 'center', paddingHorizontal: 6, borderRadius: RADIUS.control, borderWidth: 1 },
  taskText: { fontSize: TYPE.eyebrow, lineHeight: 16 },
  more: { fontSize: TYPE.eyebrow, lineHeight: 16 },
  menuSlot: { position: 'absolute', right: 14, top: 0, bottom: 0, justifyContent: 'center', pointerEvents: 'box-none' },
  menuBtn: { alignItems: 'center', justifyContent: 'center', borderRadius: RADIUS.control },
});
