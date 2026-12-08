// The chip row of the details' section „Dokumente“ (r12c/p16b1, Auftrag runde12-los-c Paket 16b Anf. 1 and 4; Robin N001 „mehrere
// files sogar pro aufgabe attachted … zwischen den aufgaben verteilt oder ausgewählt“, Konzept §15): one chip per document of the
// item in its order (the display title; the tooltip names the last change), the active one marked – its text stands below in the
// details' DocumentEditor (its tab panel). A press makes a chip active (the mouse at the press itself, touch at the finger's
// release, useChipTap); right click or the active chip's „⋯“ opens its menu (DocumentDialogs:
// Umbenennen, In Dateien öffnen, An weitere Aufgabe hängen …, Nach links/rechts, Lösen, Löschen); at touch a long press (250 ms)
// opens „An Aufgabe hängen …“ – no chip drag at touch (Konzept §15); with the mouse a chip is dragged onto a card (r12c/p16b2,
// docChipDrag.ts: from 4 px, its own ghost layer DocChipDragLayer). r12fs/fs8 (Anf. 8, CHIPS): a single document takes the row's
// width, from two on each title at most 128 px; the scroll box mounts with the first document (ChipScroller), so the wheel and the
// fading edge work also when the panel was opened without one (the row stays one line in a 320-px panel; useSidewaysScroll).
// r13-g10 (G10-E1, Robin V411: „Neu“ und „Aus Dateien“ als kleine Symbole neben der Überschrift): „Neues Dokument“ and „Aus
// Dateien …“ (Konzept §15 „Aus Bibliothek“; the area's name and symbol since FS8-DETAILS-LEISTE-B2: Robin N018 „Editor&Datein“,
// G8) left the row – two small symbols beside the heading „Dokumente“ (DocumentSectionActions, the Section's trailing); the row
// stands only while the item has documents.
// Mounting (GEMEINSAM „Details-Latenz“): the chips mount once the panel stands open (`ready`); before, an empty row of the same
// height holds their place, so nothing below moves – only for an item with documents, whose number the first frame knows (the
// host renders no row without one). Its height is the chip row's: as many lines as the chips will wrap into (R14-GF8-B6).
// Subscriptions: the ids of this item's documents (a shallow list) and per chip its title – an autosave of a document changes
// neither, so typing never renders the row (L-04).
// r14-gf8 Nachbesserung (R14-GF8-G3; Robin N222 „diese Overflows … brutale Schlitzer … nicht robust in jedem Format“): the chips
// wrap into lines like the categories – every chip at most the row's width, a long title ends in „…“, nothing is cut at the
// panel's edge and nothing scrolls sideways (überholt durch N222: the one-line row with a sideways scroll and fading edges of
// r12fs/fs8 Anf. 8, a proposal of the Leitung – in the 320-px panel the second chip always stood cut, after a sideways swipe the
// active one too). The placeholder before `ready` holds as many lines as the chips take (Sammelrunde Los 1.0.1, R14-GF8-B6: it
// held one, and with the documents in view everything below jumped by a line when the chips came; chipLines.ts).
// At touch a finger on a chip scrolls the details up and down (touch-action pan-y).

import { Ellipsis, FilePlus, FileText, Files, StickyNote } from 'lucide-react-native';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { type GestureResponderEvent, type LayoutChangeEvent, Platform, Pressable, type PressableStateCallbackType, StyleSheet, View } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import { useShallow } from 'zustand/react/shallow';

import { relativeTimeLabel } from '@/core/domain/documentSearch';
import { chipLineCount, docChipWidth } from '@/core/layout/chipLines';
import { nowMinutesLocal, todayLocal } from '@/core/domain/isoWeek';
import type { Id } from '@/core/domain/types';
import { EXISTING_DOCUMENT } from '@/core/domain/viewNames';
import { TITLE_MAX } from '@/core/domain/validate';
import { useRenderProbe } from '@/dev/renderProbe';
import { Text } from '@/ui/common/AppText';
import { Field } from '@/ui/common/Field';
import { controlSize, IconButton } from '@/ui/common/IconButton';
import { useDocChipGesture } from '@/ui/library/docChipDrag';
import { useDocumentDialogs } from '@/ui/library/libraryActions';
import { useAppStore } from '@/ui/state/appStore';
import { FONT, LINE, RADIUS, TYPE } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

type HoverState = PressableStateCallbackType & { hovered?: boolean };

/** Visible height of the row with the mouse (as the details' field rows); at touch 44 px (controlSize). */
export const DOC_CHIP_ROW_H = 32;
/** Face of a chip inside the row. */
const FACE_H = 28;
/** Width of the field that renames a chip in place. */
const RENAME_W = 160;
/** Gap between the chips (G2). */
const ROW_GAP = 6;
/** Web: RN-Web delays a press-in by 50 ms unless told otherwise (delayPressIn, not a prop RN knows); native presses in at once. */
const PRESS_IN_AT_ONCE = (Platform.OS === 'web' ? { delayPressIn: 0 } : {}) as object;
/** Long press at touch: the picker „An Aufgabe hängen …“ (Anf. 4: 250 ms, as the board lifts a card). */
export const DOC_CHIP_HOLD_MS = 250;

/** Web: the id of a chip (a tab) of the panel `panelId` – the editor below is named by the active one (P16B1-B5). */
export function docTabId(panelId: string, docId: Id): string {
  return `${panelId}-tab-${docId}`;
}

/** The height of one line of the chip row for the pointer (the placeholder before `ready` holds as many lines as the chips take). */
export function docChipRowHeight(touch: boolean): number {
  return controlSize(DOC_CHIP_ROW_H, touch);
}

/** „geändert vor 2 h“ for the tooltip (display only, as in the library). */
function changedLabel(updatedAt: number): string {
  const now = Date.now();
  const at = (ms: number) => {
    const d = new Date(ms);
    return { date: todayLocal(d), minutes: nowMinutesLocal(d) };
  };
  return `geändert ${relativeTimeLabel(now - updatedAt, at(updatedAt), at(now))}`;
}

/** Anchor of a menu under a node (web: its rectangle; native: the press point). */
function anchorBelow(node: View | null, fallback?: { x: number; y: number }) {
  const r = (node as unknown as { getBoundingClientRect?: () => DOMRect } | null)?.getBoundingClientRect?.();
  return r ? { button: { x: r.left, y: r.top, width: r.width, height: r.height } } : { point: fallback ?? { x: 0, y: 0 } };
}

/** Web: how far a finger may move between its press and its release and still be a tap (as RN-Web's long-press slop). */
const TAP_SLOP = 10;

type PressPoint = { type?: string; pageX: number; pageY: number };

/**
 * Web: a chip's activation (P16B1-B2) – the mouse and the keyboard at the press itself, a finger at its own release (touchend):
 * the browser's tap moves the focus only after it (the editor saves, the active chip widens and pushes this one aside), so the
 * click that follows would land beside it. A release after a scroll of the row (the responder ends with the scroll), after a
 * long press or more than TAP_SLOP away from the press activates nothing.
 */
function useChipTap(docId: Id, onActivate: (docId: Id) => void) {
  const start = useRef<{ x: number; y: number } | null>(null);
  return useMemo(
    () => ({
      pressIn: (e: GestureResponderEvent) => {
        const n = e.nativeEvent as unknown as PressPoint;
        if (n.type === 'touchstart') {
          start.current = { x: n.pageX, y: n.pageY };
          return;
        }
        start.current = null;
        onActivate(docId);
      },
      pressOut: (e: GestureResponderEvent) => {
        const s = start.current;
        start.current = null;
        const n = e.nativeEvent as unknown as PressPoint;
        if (!s || n.type !== 'touchend') return;
        if (Math.hypot(n.pageX - s.x, n.pageY - s.y) > TAP_SLOP) return;
        onActivate(docId);
      },
      longPressed: () => {
        start.current = null;
      },
    }),
    [docId, onActivate],
  );
}

interface DocChipProps {
  docId: Id;
  itemId: Id;
  theme: Theme;
  touch: boolean;
  active: boolean;
  hitH: number;
  onActivate: (docId: Id) => void;
  /** Web: id of the editor below, the panel these chips are the tabs of (P16B1-B5). */
  panelId: string | undefined;
  /** Widest the whole chip may be: the row's width (R14-GF8-G3); undefined = 100 % until the row is measured. */
  chipMax: number | undefined;
}

const DocChip = memo(function DocChip({ docId, itemId, theme, touch, active, hitH, onActivate, panelId, chipMax }: DocChipProps) {
  const title = useAppStore((s) => s.docIndex.get(docId)?.title);
  const kind = useAppStore((s) => s.docIndex.get(docId)?.kind);
  const hostRef = useRef<View>(null);
  const moreRef = useRef<View>(null);
  const menuOpen = useDocumentDialogs((s) => s.menu?.docId === docId && s.menu.itemId === itemId);
  // r12c/p16b2 (Anf. 3): with the mouse the chip is dragged onto a card (docChipDrag; never at touch, Konzept §15)
  const drag = useDocChipGesture(docId, itemId, !touch, hostRef);
  const tap = useChipTap(docId, onActivate);
  // web: the tooltip (title and last change) is read when the pointer enters – no subscription to the revision (an autosave
  // never renders the chip)
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const el = hostRef.current as unknown as HTMLElement | null;
    if (!el) return;
    const enter = () => {
      const meta = useAppStore.getState().docIndex.get(docId);
      if (meta) el.title = `${meta.title}\n${changedLabel(meta.updatedAt)}`;
    };
    el.addEventListener('pointerenter', enter);
    return () => el.removeEventListener('pointerenter', enter);
  }, [docId]);
  if (title === undefined) return null;
  const Icon = kind === 'note' ? StickyNote : FileText;
  const showMenu = (anchor: Parameters<ReturnType<typeof useDocumentDialogs.getState>['showMenu']>[1]) => useDocumentDialogs.getState().showMenu(docId, anchor, itemId);
  const webContext =
    Platform.OS === 'web'
      ? {
          onContextMenu: (e: { defaultPrevented: boolean; preventDefault: () => void; nativeEvent: { clientX: number; clientY: number } }) => {
            if (e.defaultPrevented) return;
            e.preventDefault();
            showMenu({ point: { x: e.nativeEvent.clientX, y: e.nativeEvent.clientY } });
          },
        }
      : {};
  const moreSize = controlSize(24, touch);
  // web: the tab names the panel it controls; the panel names the active tab back (aria-labelledby, Inspector)
  const tabLink = (Platform.OS === 'web' && panelId ? { id: docTabId(panelId, docId), 'aria-controls': panelId } : {}) as object;
  return (
    // a finger on the chip still scrolls the details up and down (the pan takes the mouse only); text is never selected by dragging
    <GestureDetector gesture={drag} touchAction="pan-y" userSelect="none">
    <View
      ref={hostRef}
      style={[styles.chipHost, { height: hitH, maxWidth: chipMax ?? '100%' }]}
      {...webContext}
      {...(Platform.OS === 'web' ? { dataSet: { docchip: docId, active: active ? '1' : '0' } } : {})}
    >
      {/* the face: border and fill in one layer behind both buttons; the buttons are as tall as the row (44 px at touch) */}
      <View style={[styles.face, { top: (hitH - FACE_H) / 2, height: FACE_H, borderColor: active ? theme.c.accent : theme.c.controlBorder, backgroundColor: active ? theme.c.accentSoft : theme.c.controlBg }]} />
      <Pressable
        // with the mouse (and the keyboard) a chip activates on the press itself, as browser tabs do (P16B1-B2): the press takes
        // the focus from the editor, which saves – a new first line widens the active chip and pushes this one aside before the
        // release, so a click would miss it. At touch the release activates (a swipe through the row only scrolls): in the web
        // at the finger's own release (touchend, before the browser's tap moves the focus), never at the click that follows it.
        onPressIn={Platform.OS === 'web' ? tap.pressIn : touch ? undefined : () => onActivate(docId)}
        onPressOut={Platform.OS === 'web' ? tap.pressOut : undefined}
        {...PRESS_IN_AT_ONCE}
        onPress={touch && Platform.OS !== 'web' ? () => onActivate(docId) : undefined}
        // Anf. 4: at touch a long press hangs it on further tasks – the touch's way instead of dragging the chip
        onLongPress={
          touch
            ? () => {
                tap.longPressed();
                useDocumentDialogs.getState().openPicker(docId);
              }
            : undefined
        }
        delayLongPress={DOC_CHIP_HOLD_MS}
        accessibilityRole="tab"
        aria-selected={active}
        {...tabLink}
        accessibilityLabel={`${kind === 'note' ? 'Notiz' : 'Dokument'}: ${title}`}
        accessibilityHint={touch ? 'Halten, um es an eine weitere Aufgabe zu hängen' : undefined}
        style={[styles.chipPress, { height: hitH }]}
      >
        {({ hovered, pressed }: HoverState) => (
          <View style={[styles.chipInner, { height: FACE_H, backgroundColor: pressed ? theme.c.hover2 : hovered && !active ? theme.c.hover1 : 'transparent' }]}>
            <Icon size={13} color={active ? theme.c.ink : theme.c.ink2} style={styles.chipIcon} />
            <Text numberOfLines={1} style={[styles.chipText, { color: theme.c.ink, fontFamily: active ? FONT.uiSemibold : FONT.uiMedium }]}>
              {title}
            </Text>
          </View>
        )}
      </Pressable>
      {active ? (
        <Pressable
          ref={moreRef}
          onPress={() => showMenu(anchorBelow(moreRef.current))}
          accessibilityRole="button"
          accessibilityLabel={`Menü: ${title}`}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          style={[styles.more, { width: moreSize, height: hitH }]}
        >
          {({ hovered, pressed }: HoverState) => (
            <View style={[styles.moreFace, { height: FACE_H - 4, backgroundColor: pressed ? theme.c.hover2 : hovered ? theme.c.hover1 : 'transparent' }]}>
              <Ellipsis size={15} color={theme.c.ink2} />
            </View>
          )}
        </Pressable>
      ) : null}
    </View>
    </GestureDetector>
  );
});

/** „Umbenennen“ from the chip's menu: the chip becomes a field with the title selected; Enter or a click away saves, Esc keeps. */
function RenameField({ docId, theme, onDone }: { docId: Id; theme: Theme; onDone: () => void }) {
  const ownTitle = useAppStore((s) => s.docIndex.get(docId)?.ownTitle ?? '');
  const shown = useAppStore((s) => s.docIndex.get(docId)?.title ?? '');
  const [text, setText] = useState(ownTitle || shown);
  const done = useRef(false);
  const commit = () => {
    if (done.current) return;
    done.current = true;
    const t = text.trim();
    if (t && t !== (ownTitle || shown)) void useAppStore.getState().renameDocument(docId, t);
    onDone();
  };
  return (
    <Field
      theme={theme}
      value={text}
      onChangeText={(t) => setText(Array.from(t).slice(0, TITLE_MAX).join(''))}
      onSubmitEditing={commit}
      onBlur={commit}
      onCancel={() => {
        done.current = true;
        onDone();
      }}
      autoFocus
      selectTextOnFocus
      accessibilityLabel="Dokument umbenennen"
      style={[styles.rename, { height: FACE_H }]}
    />
  );
}

export interface DocumentChipsProps {
  itemId: Id;
  theme: Theme;
  touch: boolean;
  /** The panel stands open: the chips mount (before, a placeholder of the row's height). */
  ready: boolean;
  /** The document shown below (undefined: none yet). */
  activeId: Id | undefined;
  onActivate: (docId: Id) => void;
  /** Web: id of the editor below – the chips are its tabs (role tab, aria-controls; P16B1-B5). */
  panelId?: string;
  /** The row's width as the panel lays it out (its content width) – the first frame's free width before the row measures itself. */
  widthHint?: number;
}

/** The row of an item with documents (r13-g10: the host renders it only then – without documents there is no row). */
export function DocumentChips({ itemId, theme, touch, ready, activeId, onActivate, panelId, widthHint }: DocumentChipsProps) {
  const rowH = docChipRowHeight(touch);
  if (!ready) return <ChipRowPlaceholder itemId={itemId} touch={touch} rowH={rowH} activeId={activeId} widthHint={widthHint} />;
  return <ChipRow itemId={itemId} theme={theme} touch={touch} rowH={rowH} activeId={activeId} onActivate={onActivate} panelId={panelId} widthHint={widthHint} />;
}

/** Between two lines of chips: with a mouse ROW_GAP, at the touch none (their 44-px targets touch). */
const lineGap = (touch: boolean) => (touch ? 0 : ROW_GAP);

/**
 * Sammelrunde Los 1.0.1 (R14-GF8-B6, G4 Ruhe): the place of the row before `ready` – as many lines as the chips will take (their
 * titles and the row's width are known in the first frame; core/layout/chipLines, the row's own packing), so nothing below moves
 * when they mount. Before, it held one line and a second came about 300 ms later: the document's text jumped by 38 or 44 px.
 */
function ChipRowPlaceholder({ itemId, touch, rowH, activeId, widthHint }: { itemId: Id; touch: boolean; rowH: number; activeId: Id | undefined; widthHint: number | undefined }) {
  const docs = useAppStore(useShallow((s) => (s.docLinks.get(itemId) ?? []).map((l) => `${l.documentId === activeId ? '1' : '0'}${s.docIndex.get(l.documentId)?.title ?? ''}`)));
  const more = controlSize(24, touch) - 6;
  const lines = widthHint ? chipLineCount(docs.map((d) => docChipWidth({ title: d.slice(1), active: d[0] === '1', more, size: TYPE.chip })), widthHint, ROW_GAP) : 1;
  return <View style={{ height: lines * rowH + (lines - 1) * lineGap(touch) }} {...(Platform.OS === 'web' ? { dataSet: { docchips: 'pending' } } : {})} />;
}

/**
 * The free width a single chip may take (r12fs/fs8 Anf. 8): since r13-g10 the whole row – the two symbols stand beside the heading
 * (DocumentSectionActions). Pure, for the row and its test.
 */
export function singleChipMax(rowWidth: number): number {
  return Math.max(0, rowWidth);
}

/** r13-g10 (G10-E1): the symbols' face with the mouse (at touch the button is 44 px, controlSize) and the symbol in it. */
export const DOC_ACTION_SIZE = 28;
const DOC_ACTION_ICON = 16;

/**
 * r13-g10 (G10-E1, G10-E5): „Neues Dokument“ and „Aus Dateien …“ as two small symbols beside the heading „Dokumente“, each with its
 * tooltip – the first makes a document, hangs it on the item and writes it (the host's `onNew`), the second opens the picker of
 * „Editor & Dateien“. From the first frame on (two buttons, nothing to load).
 */
export function DocumentSectionActions({ itemId, theme, onNew }: { itemId: Id; theme: Theme; onNew: () => void }) {
  return (
    <View style={styles.actions}>
      <IconButton label="Neues Dokument" title="Neues Dokument" theme={theme} surface="surface" rest="ink2" size={DOC_ACTION_SIZE} onPress={onNew}>
        {(c) => <FilePlus size={DOC_ACTION_ICON} color={c} />}
      </IconButton>
      <IconButton label={EXISTING_DOCUMENT} title={EXISTING_DOCUMENT} theme={theme} surface="surface" rest="ink2" size={DOC_ACTION_SIZE} onPress={() => useDocumentDialogs.getState().openDocPicker(itemId)}>
        {(c) => <Files size={DOC_ACTION_ICON} color={c} />}
      </IconButton>
    </View>
  );
}

function ChipRow({ itemId, theme, touch, rowH, activeId, onActivate, panelId, widthHint }: Omit<DocumentChipsProps, 'ready'> & { rowH: number }) {
  useRenderProbe('DocumentChips');
  const ids = useAppStore(useShallow((s) => (s.docLinks.get(itemId) ?? []).map((l) => l.documentId)));
  const renaming = useDocumentDialogs((s) => (s.renameChip?.itemId === itemId ? s.renameChip.docId : undefined));
  // the row's width: a state that changes only with the panel's width (never per press or drag)
  const [rowW, setRowW] = useState(widthHint ?? 0);
  const endRename = () => useDocumentDialogs.getState().setRenameChip(undefined);
  const mark = Platform.OS === 'web' ? { dataSet: { docchips: 'ready' } } : {};
  const measure = (e: LayoutChangeEvent) => {
    const w = Math.round(e.nativeEvent.layout.width);
    if (w > 0 && w !== rowW) setRowW(w);
  };
  // r13-g10: without documents no row (the host renders none; a list that just emptied shows nothing until the host follows)
  if (ids.length === 0) return null;
  // every chip at most the row's width (R14-GF8-G3: in lines a title is cut only where its chip fills a line – überholt: from two
  // documents on each title at most 128 px, r12fs/fs8 Anf. 8, which in lines cut titles with room beside them)
  const chipMax = rowW > 0 ? singleChipMax(rowW) : undefined;
  return (
    // the tab list holds the chips only (P16B1-B5); its lines are the chips' rows, wrapped (R14-GF8-G3)
    <View
      // at touch the 44-px targets of two lines touch (their faces 16 apart); with a mouse ROW_GAP between the 32-px lines
      style={[styles.row, { minHeight: rowH, rowGap: lineGap(touch) }]}
      onLayout={measure}
      role="tablist"
      aria-label="Dokumente"
      {...mark}
    >
      {ids.map((id) =>
        id === renaming ? (
          <View key={id} style={[styles.renameHost, { height: rowH }]}>
            <RenameField docId={id} theme={theme} onDone={endRename} />
          </View>
        ) : (
          <DocChip key={id} docId={id} itemId={itemId} theme={theme} touch={touch} active={id === activeId} hitH={rowH} onActivate={onActivate} panelId={panelId} chipMax={chipMax} />
        ),
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  // R14-GF8-G3: the chips wrap into lines
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: ROW_GAP },
  // r13-g10: the two symbols beside the heading, 2 px apart (their hover faces do not touch)
  actions: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  renameHost: { justifyContent: 'center', maxWidth: '100%' },
  chipHost: { flexDirection: 'row', alignItems: 'center', minWidth: 0 },
  // pointerEvents as a style (RNW deprecation, Plan §6.7 Nr. 9)
  // the chip's frame and fill share one corner; its ghost while dragged (DocChipDragLayer) is the same chip
  face: { position: 'absolute', left: 0, right: 0, borderWidth: 1, borderRadius: RADIUS.control, pointerEvents: 'none' },
  chipPress: { justifyContent: 'center', flexShrink: 1, minWidth: 0 },
  chipInner: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 9, minWidth: 0, borderRadius: RADIUS.control },
  // the symbol keeps its 13 px beside a long title (FS3-ZIEHEN-KALENDER-B4)
  chipIcon: { flexShrink: 0 },
  chipText: { flexShrink: 1, minWidth: 0, fontSize: TYPE.chip, lineHeight: LINE.chip },
  more: { alignItems: 'center', justifyContent: 'center', marginLeft: -6 },
  moreFace: { width: 22, alignItems: 'center', justifyContent: 'center', borderRadius: RADIUS.part },
  rename: { width: RENAME_W, fontSize: TYPE.chip, paddingHorizontal: 9 },
});
