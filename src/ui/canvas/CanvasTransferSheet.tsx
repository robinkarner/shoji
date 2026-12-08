// The sheet with the pinboards (r14-pt, Auftrag runde14-1.0.2-teil-d Paket PT, E61; Robin N222 „im Großen und Ganzen von den
// Funktionen bleibt das ident“): „Auf Pinnwand kopieren …“ and „Auf Pinnwand verschieben …“ of the card menu open it in the menu's
// place. One level: a row per pinboard; the one the cards lie on is dimmed („hier“). A press acts at once – one action, one undo
// entry, the toast offers „Öffnen“ – and closes the sheet. Esc, X and a press beside close it without doing anything.
// Build of the sheet „Verschieben nach“ (MoveSheet): head with name, what goes and X, scrim, its place at the card (E24,
// placeMoveSheet), in the phone's operation from below over the whole width; the rows are the menus' rows (36 / 44 px).

import { X } from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef } from 'react';
import { Modal, Platform, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useShallow } from 'zustand/react/shallow';

import { type TransferMode, transferSplit } from '@/core/canvas/transfer';
import { LIES_THERE, TRANSFER_HERE, TRANSFER_ONLY_ONE, transferRowName, transferTitle } from '@/core/domain/menuText';
import { plural } from '@/core/domain/plural';
import type { CanvasCard, Id } from '@/core/domain/types';
import { bottomSheetHeight, MOVE_SHEET_FRAME, MOVE_SHEET_PAD, moveSheetWidth, placeMoveSheet } from '@/core/layout/moveSheet';
import { topbarHeight } from '@/core/layout/topbarFit';
import { PinboardIcon } from '@/ui/app/ViewIcons';
import { Text } from '@/ui/common/AppText';
import { type ContextMenuItem, ContextMenuRow } from '@/ui/common/ContextMenu';
import { IconButton, isTouchPointer } from '@/ui/common/IconButton';
import { ALL_ORIENTATIONS } from '@/ui/common/platformProps';
import { Scrim } from '@/ui/common/Scrim';
import { useScrimGuard } from '@/ui/common/scrimGuard';
import { SCROLL_AREA } from '@/ui/common/scrollArea';
import { useEscapeLayer, useMenuKeyboard } from '@/ui/common/useKeyboardShortcuts';
import { usePhoneLayout, useSafeInsets } from '@/ui/common/usePhoneLayout';
import { useAppStore } from '@/ui/state/appStore';
import { FONT, LINE, MENU_ROW, RADIUS, TYPE } from '@/ui/theme/tokens';
import { useTheme } from '@/ui/theme/useTheme';

import { cardTitleOf } from './canvasActions';
import { type TransferRequest, useCanvasUi } from './canvasUi';
import { findCanvasCard, targetThere } from './cardRoute';
import { transferToCanvas } from './placeOnCanvas';

/** The head: 44 px with a mouse, 52 at the touch (the X's 44-px target with room) – as „Verschieben nach“. */
const HEAD_H = { mouse: 44, touch: 52 } as const;
/** The bottom sheet's grip over its head (the phone's sheets). */
const GRIP = { width: 36, height: 4, top: 8 } as const;
/** Around the rows: with a row's own padding (10) its symbol stands under the head's name (MOVE_SHEET_PAD 16). */
const ROWS_PAD = 6;
/** The note under the one row: two lines of text and the room below them. */
const NOTE_PAD = 12;
const NOTE_H = 2 * LINE.chip + NOTE_PAD;
const NO_CARDS: CanvasCard[] = [];

const close = () => useCanvasUi.getState().showTransfer(undefined);

/** The sheet's host, mounted with the card menu: open while a request names a card that is there. */
export function CanvasTransferHost() {
  const request = useCanvasUi((s) => s.transfer);
  const cards = useAppStore(useShallow((s) => (request ? request.cardIds.map((id) => findCanvasCard(s.canvasCards, id)).filter((c): c is CanvasCard => !!c) : NO_CARDS)));
  const { width } = useWindowDimensions();
  // the cards went while the sheet was open (a sync), or the window got wider or narrower (the card stands elsewhere): it closes
  const gone = !!request && cards.length === 0;
  useEffect(() => {
    if (gone) close();
  }, [gone]);
  const lastWidth = useRef(width);
  useEffect(() => {
    if (lastWidth.current === width) return;
    lastWidth.current = width;
    close();
  }, [width]);
  if (!request || cards.length === 0) return null;
  return <TransferSheet request={request} cards={cards} />;
}

/** Where every chosen card lies already nothing would be laid: the row says so (a press still says it in the toast, with „Öffnen“). */
function allLieOn(cards: readonly CanvasCard[], canvasId: Id, mode: TransferMode): boolean {
  const { go, existing } = transferSplit(cards, [...(useAppStore.getState().canvasCards.get(canvasId)?.values() ?? [])], mode, targetThere);
  return go.length === 0 && existing.length > 0;
}

function TransferSheet({ request, cards }: { request: TransferRequest; cards: readonly CanvasCard[] }) {
  const theme = useTheme();
  const touch = isTouchPointer();
  const bottom = usePhoneLayout();
  const safe = useSafeInsets();
  const viewport = useWindowDimensions();
  const canvases = useAppStore((s) => s.canvases);
  const rowsRef = useRef<View>(null);
  const { mode, returnTo } = request;
  const here = cards[0].canvasId;
  const title = transferTitle(mode);
  const what = cards.length === 1 ? cardTitleOf(useAppStore.getState(), cards[0].id) : plural(cards.length, 'Karte', 'Karten');
  useEscapeLayer(true, close);
  const closeFromScrim = useScrimGuard(true, close);
  const returnRef = useMemo(() => ({ current: returnTo ?? null }), [returnTo]);
  useMenuKeyboard(true, rowsRef, { returnTo: returnRef });

  const choose = useCallback(
    (canvasId: Id) => {
      close();
      void transferToCanvas(request.cardIds, canvasId, mode);
    },
    [request, mode],
  );
  const rows = canvases.map((c): ContextMenuItem => {
    if (c.id === here) return { key: c.id, Icon: PinboardIcon, label: c.title, value: TRANSFER_HERE, accessibilityLabel: `${c.title} – ${TRANSFER_HERE}` };
    const there = allLieOn(cards, c.id, mode);
    return { key: c.id, Icon: PinboardIcon, label: c.title, value: there ? LIES_THERE : undefined, valueSmall: there, accessibilityLabel: there ? `${c.title} – ${LIES_THERE}` : transferRowName(mode, c.title), onPress: () => choose(c.id) };
  });
  const onlyOne = canvases.length < 2;

  // every row and line has its fixed height: the sheet stands in its place from its first frame
  const rowH = touch ? MENU_ROW.touch : MENU_ROW.item;
  const headH = (touch ? HEAD_H.touch : HEAD_H.mouse) + (bottom ? GRIP.top + GRIP.height : 0);
  const contentH = 2 * ROWS_PAD + rows.length * rowH + (onlyOne ? NOTE_H : 0);
  const natural = headH + contentH + 2 * MOVE_SHEET_FRAME + (bottom ? safe.bottom : 0);
  const width = moveSheetWidth('one');
  const spot = bottom ? undefined : placeMoveSheet(request.anchor, { width, height: natural }, viewport, safe);
  const frame = spot
    ? { left: spot.left, top: spot.top, width, height: spot.height }
    : { left: safe.left, right: safe.right, bottom: 0, height: bottomSheetHeight(natural, viewport.height, safe.top + topbarHeight(touch, bottom)) };
  const dialog = (Platform.OS === 'web' ? { role: 'dialog', 'aria-modal': true, 'aria-label': title, dataSet: { transfersheet: bottom ? 'bottom' : 'one' } } : { accessibilityViewIsModal: true, accessibilityLabel: title, testID: 'transfersheet' }) as object;

  return (
    // web: no onRequestClose – RN-Web's modal closes on every Esc keyup, past the escape layers (P13-B7); natively Android's back
    <Modal visible transparent animationType="none" supportedOrientations={ALL_ORIENTATIONS} onRequestClose={Platform.OS === 'web' ? undefined : close}>
      {bottom ? <View style={[StyleSheet.absoluteFill, { backgroundColor: theme.c.scrim, pointerEvents: 'none' }]} /> : null}
      <Scrim onPress={closeFromScrim} label={`${title} schließen`} />
      <View {...dialog} style={[styles.sheet, bottom ? styles.bottomSheet : styles.popover, frame, { backgroundColor: theme.c.surface, borderColor: theme.c.border, boxShadow: theme.c.shadow2 }]}>
        {bottom ? <View style={[styles.grip, { backgroundColor: theme.c.borderStrong }]} /> : null}
        <View style={[styles.head, { height: touch ? HEAD_H.touch : HEAD_H.mouse, borderBottomColor: theme.c.border }]}>
          <Text numberOfLines={1} style={[styles.heading, { color: theme.c.ink, fontFamily: FONT.uiSemibold }]}>
            {title}
          </Text>
          <Text numberOfLines={1} style={[styles.what, { color: theme.c.muted, fontFamily: FONT.uiMedium }]}>
            {what}
          </Text>
          <IconButton onPress={close} label="Schließen" theme={theme} surface="surface" size={32}>
            {(c) => <X size={18} color={c} />}
          </IconButton>
        </View>
        <ScrollView {...SCROLL_AREA} style={styles.body} keyboardShouldPersistTaps="handled">
          <View ref={rowsRef} accessibilityRole="menu" accessibilityLabel="Pinnwände" style={[styles.rows, { paddingBottom: ROWS_PAD + (bottom && !onlyOne ? safe.bottom : 0) }]}>
            {rows.map((row) => (
              <ContextMenuRow key={row.key} theme={theme} look="item" height={rowH} item={row} onPress={() => row.onPress?.()} />
            ))}
          </View>
          {onlyOne ? (
            <Text style={[styles.note, { color: theme.c.muted, fontFamily: FONT.ui }]}>{TRANSFER_ONLY_ONE}</Text>
          ) : null}
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  sheet: { position: 'absolute', borderWidth: MOVE_SHEET_FRAME, overflow: 'hidden', flexDirection: 'column' },
  popover: { borderRadius: RADIUS.surface },
  // the phone: from the bottom edge over the whole width, rounded at the top, no frame below
  bottomSheet: { borderTopLeftRadius: RADIUS.surface, borderTopRightRadius: RADIUS.surface, borderBottomWidth: 0 },
  grip: { alignSelf: 'center', width: GRIP.width, height: GRIP.height, borderRadius: GRIP.height / 2, marginTop: GRIP.top },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: MOVE_SHEET_PAD, paddingRight: 6, borderBottomWidth: 1, flexShrink: 0 },
  heading: { flexShrink: 0, fontSize: TYPE.control, lineHeight: LINE.control },
  what: { flex: 1, minWidth: 0, fontSize: TYPE.chip, lineHeight: LINE.chip },
  body: { flexGrow: 0, flexShrink: 1, minHeight: 0 },
  rows: { padding: ROWS_PAD },
  note: { fontSize: TYPE.chip, lineHeight: LINE.chip, paddingHorizontal: MOVE_SHEET_PAD, paddingBottom: NOTE_PAD },
});
