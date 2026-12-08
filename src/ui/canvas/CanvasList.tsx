// „Liste“ of the pinboard (r12c/p17b requirement 8, in every width): the cards as a list by place (top left first – the reading
// order of the keys), each row with its kind, title and the card menu's „⋯“, fully usable by keys: ↑/↓ choose, Enter edits or
// opens, Entf takes the card off the pinboard, the context-menu key and Umschalt+F10 open the card menu. A tap chooses the card
// and opens its details (below 768 px its route). r13-u3: unlike the surface (a tap chooses without the panel, U-E4) the list
// keeps the panel open – it has no card to write in; Enter writes a note or a document in the panel (writeFromList).

import { Calendar, Circle, Ellipsis, FileText, Image as ImageIcon, StickyNote } from 'lucide-react-native';
import { memo, type RefObject, useEffect, useMemo, useRef } from 'react';
import { FlatList, Platform, Pressable, type PressableStateCallbackType, StyleSheet, View } from 'react-native';
import { Text } from '@/ui/common/AppText';
import { SCROLL_AREA } from '@/ui/common/scrollArea';
import { useShallow } from 'zustand/react/shallow';

import { bottomIslandsReach } from '@/core/canvas/islands';
import { readingOrder } from '@/core/canvas/selection';
import { weekLabel } from '@/core/domain/isoWeek';
import { kindOf } from '@/core/domain/itemKind';
import type { CanvasCard, Id } from '@/core/domain/types';
import { useViewSceneActive } from '@/ui/app/viewScene';
import { elementAnchorOf } from '@/ui/common/ContextMenu';
import { controlSize, IconButton, isTouchPointer } from '@/ui/common/IconButton';
import { KEEP_OPEN_TOUCH } from '@/ui/inspector/keepOpen';
import { useSideCoverRight } from '@/ui/inspector/sideCover';
import { useSafeInsets } from '@/ui/common/usePhoneLayout';
import { useAppStore } from '@/ui/state/appStore';
import { FONT, LINE, RADIUS, TYPE } from '@/ui/theme/tokens';
import { type Theme, useTheme } from '@/ui/theme/useTheme';

import { imageTitle } from './CanvasCardFace';
import { removeFromCanvas, writeFromList } from './canvasActions';
import { primaryCard, useCanvasUi } from './canvasUi';

type HoverState = PressableStateCallbackType & { hovered?: boolean };
const WEB = Platform.OS === 'web';
const NO_CARDS: ReadonlyMap<Id, CanvasCard> = new Map();

export function CanvasList({ canvasId, select }: { canvasId: Id; select: (id?: Id) => void }) {
  const theme = useTheme();
  const active = useViewSceneActive();
  const cards = useAppStore((s) => s.canvasCards.get(canvasId)) ?? NO_CARDS;
  const order = useMemo(() => readingOrder([...cards.values()]), [cards]);
  const selected = useCanvasUi((s) => s.selected);
  const primary = primaryCard(selected);
  const touch = isTouchPointer();
  const listRef = useRef<FlatList<Id>>(null);
  // R14-MF-G1/-B1: the list's place under the head bar and the tools island over its bottom – the room of a row's card menu
  const areaRef = useRef<View>(null);
  const reach = bottomIslandsReach(touch, useSafeInsets().bottom);
  // r13-g10 (R13-G7-B1): the open panel on the right (from 768 px, G7) covered the rows' „⋯“ – the list lies in the free room left
  // of it; one render when the panel opens or closes (as the touch „+“ pair, G5-E5), never per frame
  const cover = useSideCoverRight();

  // keys of the list (web): ↑/↓, Enter, Entf, the context-menu key
  useEffect(() => {
    if (!WEB || !active || typeof document === 'undefined') return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      if (document.activeElement?.closest?.('[role="menu"],[role="dialog"],[role="alertdialog"]')) return;
      const cur = primaryCard(useCanvasUi.getState().selected);
      const i = cur ? order.indexOf(cur) : -1;
      const choose = (id: Id | undefined) => {
        if (!id) return;
        useCanvasUi.getState().select([id]);
        select(id);
        const index = order.indexOf(id);
        if (index >= 0) listRef.current?.scrollToIndex({ index, viewPosition: 0.5, animated: false });
        requestAnimationFrame(() => (document.querySelector(`[data-tabscene="active"] [data-canvasrow="${CSS.escape(id)}"]`) as HTMLElement | null)?.focus({ preventScroll: true }));
      };
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        choose(order[i < 0 ? 0 : Math.max(0, Math.min(order.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))]);
      } else if (e.key === 'Enter' && cur) {
        e.preventDefault();
        if (!e.repeat) writeFromList(cur);
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && cur) {
        e.preventDefault();
        if (!e.repeat) {
          const next = order[i + 1] ?? order[i - 1];
          void removeFromCanvas([cur]).then((ok) => (ok ? choose(next) : undefined));
        }
      } else if ((e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) && cur) {
        const row = document.querySelector(`[data-tabscene="active"] [data-canvasrow="${CSS.escape(cur)}"]`);
        const r = row?.getBoundingClientRect();
        if (!r) return;
        e.preventDefault();
        useCanvasUi.getState().showMenu({ cardIds: [cur], anchor: { point: { x: r.left + 24, y: r.top + r.height / 2 } }, from: 'card' });
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [active, order, select]);

  const rowH = controlSize(52, touch);
  return (
    <View ref={areaRef} style={[styles.wrap, { backgroundColor: theme.c.ground, paddingRight: cover }]} {...(WEB ? { dataSet: { canvaslist: '1' } } : {})}>
      <FlatList
        ref={listRef}
        {...SCROLL_AREA}
        // r14-gf5 (requirement 9): every scroll surface says it – a press on a row counts at once with the keyboard up
        keyboardShouldPersistTaps="handled"
        data={order}
        keyExtractor={(id) => id}
        getItemLayout={(_, index) => ({ length: rowH + 4, offset: (rowH + 4) * index, index })}
        contentContainerStyle={styles.content}
        renderItem={({ item: id }) => <Row cardId={id} canvasId={canvasId} theme={theme} chosen={selected.includes(id)} primary={id === primary} height={rowH} select={select} area={areaRef} reach={reach} />}
        ListEmptyComponent={<Text style={[styles.none, { color: theme.c.muted, fontFamily: FONT.ui }]}>Noch keine Karten auf dieser Pinnwand.</Text>}
        {...(WEB ? { role: 'list', 'aria-label': 'Karten der Pinnwand' } : {})}
      />
    </View>
  );
}

interface RowProps {
  cardId: Id;
  canvasId: Id;
  theme: Theme;
  chosen: boolean;
  primary: boolean;
  height: number;
  select: (id?: Id) => void;
  /** R14-MF-G1/-B1: the list's node (its top under the head bar) and how far the tools island reaches up from its bottom. */
  area: RefObject<View | null>;
  reach: number;
}

const Row = memo(function Row({ cardId, canvasId, theme, chosen, primary, height, select, area, reach }: RowProps) {
  const card = useAppStore((s) => s.canvasCards.get(canvasId)?.get(cardId));
  const [title, sub, event] = useAppStore(
    useShallow((s): [string, string, boolean] => {
      if (!card) return ['', '', false];
      if (card.kind === 'item') {
        const item = s.items[card.refId];
        return [item?.title ?? 'Ziel gelöscht', item ? `Element · ${weekLabel(item.week)}` : 'Element', !!item && kindOf(item) === 'event'];
      }
      // r13-s6: an image card by its description
      if (card.kind === 'image') return [s.assets.has(card.refId) ? imageTitle(s.assets.get(card.refId)) : 'Ziel gelöscht', 'Bild', false];
      const meta = s.docIndex.get(card.refId);
      return [meta?.title ?? 'Ziel gelöscht', card.kind === 'note' ? 'Notiz' : 'Dokument', false];
    }),
  );
  const menuRef = useRef<View>(null);
  const rowRef = useRef<View>(null);
  if (!card) return null;
  // r14-bf (P58): an item by the sign of its kind – the task's circle, the appointment's calendar (a box with a check read as done)
  const Icon = card.kind === 'note' ? StickyNote : card.kind === 'document' ? FileText : card.kind === 'image' ? ImageIcon : event ? Calendar : Circle;
  const open = () => {
    useCanvasUi.getState().select([cardId]);
    select(cardId);
  };
  // r14-mf (E24): the card's row is its element – the menu of its „⋯“ stands under, over or beside the row, never on it; in the
  // list's room under the head bar, where it fits above the tools island (Nachbesserung, R14-MF-G1/-B1)
  const menu = () => elementAnchorOf(menuRef.current, rowRef.current, (anchor) => useCanvasUi.getState().showMenu({ cardIds: [cardId], anchor, from: 'card' }), { area: { node: area.current, reach } });
  return (
    // r13-g10 (R13-G7-B1): `data-listrow` – a press on a row or its „⋯“ keeps the open details (keepOpen KEEP_OPEN); natively
    // the same through KEEP_OPEN_TOUCH (r14-gf13)
    <View ref={rowRef} style={styles.rowWrap} {...(WEB ? { dataSet: { listrow: cardId } } : KEEP_OPEN_TOUCH)}>
      <Pressable
        onPress={open}
        accessibilityRole="button"
        accessibilityLabel={`${sub}: ${title}`}
        aria-selected={chosen}
        style={({ hovered, pressed }: HoverState) => [styles.row, { minHeight: height, borderColor: primary ? theme.c.accent : chosen ? theme.c.accentLine : theme.c.border, backgroundColor: pressed ? theme.c.hover2 : hovered ? theme.c.hover1 : theme.c.surface }]}
        {...(WEB ? { dataSet: { canvasrow: cardId } } : {})}
      >
        <Icon size={16} color={theme.c.ink2} />
        <View style={styles.body}>
          <Text numberOfLines={1} style={[styles.title, { color: theme.c.ink, fontFamily: FONT.uiMedium }]}>
            {title}
          </Text>
          <Text numberOfLines={1} style={[styles.sub, { color: theme.c.muted, fontFamily: FONT.ui }]}>
            {sub}
          </Text>
        </View>
      </Pressable>
      <View style={styles.more}>
        <IconButton ref={menuRef} label="Kartenmenü" theme={theme} surface="surface" size={28} onPress={menu} popup={{ open: false }}>
          {(c) => <Ellipsis size={16} color={c} />}
        </IconButton>
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  wrap: { flex: 1 },
  // r13-gk2 (SPEZ §6.1): 78 px free at the top and the bottom – the pinboard's name and the tools stand over the list (an island's
  // 46 px and 16 px on both of its sides), no row lies under them at either end
  content: { padding: 16, paddingTop: 78, paddingBottom: 78, gap: 4, maxWidth: 720, width: '100%', alignSelf: 'center' },
  rowWrap: { flexDirection: 'row', alignItems: 'center' },
  row: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingRight: 48, borderWidth: 1, borderRadius: RADIUS.card },
  body: { flex: 1, minWidth: 0, gap: 1 },
  title: { fontSize: TYPE.cardTitle, lineHeight: LINE.cardTitle },
  sub: { fontSize: TYPE.eyebrow, lineHeight: LINE.eyebrow },
  more: { position: 'absolute', right: 8 },
  none: { padding: 16, fontSize: TYPE.chip },
});
