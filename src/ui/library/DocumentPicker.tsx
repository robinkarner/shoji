// Picker „Aus Dateien“ (Konzept §15 named it „Aus Bibliothek“; it carries the area's name since the gathered round after fs8:
// N018, G8 never „Bibliothek“ on screen, FS8-DETAILS-LEISTE-B2).
// r12c/p16b1, Auftrag runde12-los-c Paket 16b Anf. 1; Konzept §15 „Verteilen und Auswählen“,
// N001): the documents of the library for one
// task – search over title and text (the core search of 15b, ab 2 Zeichen; without a query newest first), several at once: each row
// hangs its document on the task or unhangs it at once (one undo entry each, n:m – no copies), the picker stays open until
// „Fertig“, Esc or a click beside it. From 1024 px a preview on the right shows the document under the pointer or the focus
// (read into the preload store on demand, rendered as on a card). The free limit counts per task (linkWithinLimit). A dialog in
// the middle of the window like the picker „An Aufgabe hängen“ (RN-Web modal: Tab stays inside), the search field has the focus.

import { Check, FileText, StickyNote } from 'lucide-react-native';
import { memo, useEffect, useMemo, useState } from 'react';
import { FlatList, Modal, Platform, Pressable, type PressableStateCallbackType, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Text } from '@/ui/common/AppText';
import { SCROLL_AREA } from '@/ui/common/scrollArea';
import { useShallow } from 'zustand/react/shallow';

import { effectiveQuery, libraryList, rowPreview } from '@/core/domain/documentSearch';
import type { Id } from '@/core/domain/types';
import { INSERT_DOCUMENT } from '@/core/domain/viewNames';
import { BREAKPOINT_DESKTOP } from '@/core/layout/breakpoints';
import { Chip } from '@/ui/common/Chip';
import { Field } from '@/ui/common/Field';
import { isTouchPointer } from '@/ui/common/IconButton';
import { ALL_ORIENTATIONS } from '@/ui/common/platformProps';
import { Scrim } from '@/ui/common/Scrim';
import { useScrimGuard } from '@/ui/common/scrimGuard';
import { useEscapeLayer } from '@/ui/common/useKeyboardShortcuts';
import { MarkdownReader } from '@/ui/markdown/MarkdownReader';
import { useAppStore } from '@/ui/state/appStore';
import { FONT, LINE, RADIUS, TYPE } from '@/ui/theme/tokens';
import { type Theme, useTheme } from '@/ui/theme/useTheme';

import { linkWithinLimit, useDocumentDialogs } from './libraryActions';

type HoverState = PressableStateCallbackType & { hovered?: boolean };

/** Width of the list column (and of the whole dialog without preview). */
const LIST_W = 420;
/** Width of the preview column from BREAKPOINT_DESKTOP on. */
const PREVIEW_W = 360;
const ROW_H = 52;
const ROW_H_TOUCH = 60;
const NOOP = () => undefined;

function PickerDocRow({ docId, linked, theme, height, onFocusDoc, onToggle }: { docId: Id; linked: boolean; theme: Theme; height: number; onFocusDoc: (id: Id) => void; onToggle: (id: Id, linked: boolean) => void }) {
  const meta = useAppStore((s) => s.docIndex.get(docId));
  if (!meta) return null;
  const toggle = () => {
    onFocusDoc(docId);
    onToggle(docId, linked);
  };
  const Icon = meta.kind === 'note' ? StickyNote : FileText;
  const preview = rowPreview(meta);
  return (
    <Pressable
      onPress={toggle}
      onHoverIn={() => onFocusDoc(docId)}
      onFocus={() => onFocusDoc(docId)}
      accessibilityRole="checkbox"
      aria-checked={linked}
      accessibilityLabel={`${meta.kind === 'note' ? 'Notiz' : 'Dokument'}: ${meta.title}`}
      style={({ hovered, pressed }: HoverState) => [styles.row, { height, backgroundColor: pressed ? theme.c.hover2 : hovered ? theme.c.hover1 : 'transparent' }]}
      {...(Platform.OS === 'web' ? { dataSet: { pickdoc: docId } } : {})}
    >
      <View style={[styles.box, { borderColor: linked ? theme.c.accentFill : theme.c.controlEdge, backgroundColor: linked ? theme.c.accentFill : theme.c.surface }]}>
        {linked ? <Check size={12} color={theme.c.accentContrast} strokeWidth={3} /> : null}
      </View>
      <View style={styles.rowBody}>
        <View style={styles.rowTitleLine}>
          <Icon size={13} color={theme.c.ink2} />
          <Text numberOfLines={1} style={[styles.rowTitle, { color: theme.c.ink, fontFamily: FONT.uiMedium }]}>
            {meta.title}
          </Text>
        </View>
        <Text numberOfLines={1} style={[styles.rowPreview, { color: theme.c.muted, fontFamily: FONT.ui }]}>
          {preview || ' '}
        </Text>
      </View>
    </Pressable>
  );
}

const Row = memo(PickerDocRow);

/** The preview column: title and the text read into the preload store, rendered like on a card. */
function Preview({ docId, theme }: { docId: Id | undefined; theme: Theme }) {
  const title = useAppStore((s) => (docId ? s.docIndex.get(docId)?.title : undefined));
  const revision = useAppStore((s) => (docId ? s.docIndex.get(docId)?.updatedAt : undefined));
  const [shown, setShown] = useState<{ id: Id; markdown: string } | undefined>(undefined);
  useEffect(() => {
    if (!docId) return;
    let alive = true;
    const s = useAppStore.getState();
    const peek = s.peekDocument(docId);
    if (peek) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the preload store already holds the text: shown in this commit
      setShown({ id: docId, markdown: peek.markdown });
      return;
    }
    // R14-WN3-B5: a failed read (the database closed by another tab's lift) keeps the preview as it is
    void s.preloadDocument(docId).then(
      (d) => {
        if (alive && d) setShown({ id: docId, markdown: d.markdown });
      },
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, [docId, revision]);
  const text = shown && shown.id === docId ? shown.markdown : undefined;
  return (
    <View style={[styles.preview, { borderLeftColor: theme.c.border }]} {...(Platform.OS === 'web' ? { dataSet: { pickpreview: docId ?? '' } } : {})}>
      {docId && title !== undefined ? (
        <>
          <Text numberOfLines={2} style={[styles.previewTitle, { color: theme.c.ink, fontFamily: FONT.uiSemibold }]}>
            {title}
          </Text>
          <ScrollView style={styles.previewScroll} {...SCROLL_AREA} keyboardShouldPersistTaps="handled">
            {text === undefined ? null : text.trim() ? <MarkdownReader markdown={text} onTaskToggle={NOOP} size="card" /> : <Text style={[styles.rowPreview, { color: theme.c.muted, fontFamily: FONT.ui }]}>Leeres Dokument</Text>}
          </ScrollView>
        </>
      ) : (
        <Text style={[styles.rowPreview, { color: theme.c.muted, fontFamily: FONT.ui }]}>Zeige auf ein Dokument für die Vorschau.</Text>
      )}
    </View>
  );
}

/** Where the picker puts documents: on an item (hang on) or on a pinboard (lay on, r12c/p17b). */
type PickerTarget = { itemId: Id } | { canvasId: Id; at: { x: number; y: number } };

/** Placed from the picker on a pinboard: each next one 24 px right and down of the one before (no stack exactly on top). */
const PICK_CASCADE = 24;

function DocumentPickerDialog({ target }: { target: PickerTarget }) {
  const theme = useTheme();
  const { width: vw, height: vh } = useWindowDimensions();
  const close = useDocumentDialogs((s) => s.closeDocPicker);
  const itemId = 'itemId' in target ? target.itemId : undefined;
  const canvasId = 'canvasId' in target ? target.canvasId : undefined;
  const itemTitle = useAppStore((s) => (itemId ? (s.items[itemId]?.title ?? '') : (s.canvases.find((c) => c.id === canvasId)?.title ?? '')));
  const docIndex = useAppStore((s) => s.docIndex);
  // a new set only when this task's links (or this pinboard's documents) change – another's never render the picker
  const linkedIds = useAppStore(
    useShallow((s) =>
      itemId
        ? (s.docLinks.get(itemId) ?? []).map((l) => l.documentId)
        : [...(s.canvasCards.get(canvasId ?? '')?.values() ?? [])].filter((c) => c.kind !== 'item').map((c) => c.refId),
    ),
  );
  const [placed, setPlaced] = useState(0);
  const onToggle = (docId: Id, linked: boolean) => {
    const s = useAppStore.getState();
    if (itemId) {
      void (linked ? s.unlinkDocument(itemId, docId) : linkWithinLimit(itemId, docId));
      return;
    }
    if (!canvasId || !('at' in target)) return;
    if (linked) {
      const card = [...(s.canvasCards.get(canvasId)?.values() ?? [])].find((c) => c.kind !== 'item' && c.refId === docId);
      if (card) void s.removeCards([card.id]);
      return;
    }
    const at = { x: Math.round(target.at.x + placed * PICK_CASCADE), y: Math.round(target.at.y + placed * PICK_CASCADE) };
    setPlaced((n) => n + 1);
    void s.placeDocumentOnCanvas(canvasId, docId, at.x, at.y);
  };
  const textReady = useAppStore((s) => s.docTextStatus === 'ready');
  const [query, setQuery] = useState('');
  const [focusDoc, setFocusDoc] = useState<Id | undefined>(undefined);
  const touch = isTouchPointer();
  const rowH = touch ? ROW_H_TOUCH : ROW_H;
  const withPreview = vw >= BREAKPOINT_DESKTOP;
  useEscapeLayer(true, close);
  const closeFromScrim = useScrimGuard(true, close);
  const linked = useMemo(() => new Set(linkedIds), [linkedIds]);
  // the content hits arrive once the plain-text index stands (textReady): until then the title hits and a hint
  const { ids, pending } = useMemo(() => {
    const q = effectiveQuery(query);
    const found = q ? useAppStore.getState().searchDocuments(q) : undefined;
    return { ids: libraryList(docIndex, { filter: 'all', linked: new Set(), searchIds: found?.ids }), pending: !!found && !textReady };
  }, [docIndex, query, textReady]);
  const previewId = focusDoc && docIndex.has(focusDoc) ? focusDoc : ids[0];
  const width = Math.min(withPreview ? LIST_W + PREVIEW_W : LIST_W, vw - 24);
  const height = Math.min(560, vh - 48);
  const left = (vw - width) / 2;
  const top = Math.max(24, (vh - height) / 3);
  const count = linkedIds.length;
  return (
    <Modal visible transparent animationType="none" supportedOrientations={ALL_ORIENTATIONS} onRequestClose={Platform.OS === 'web' ? undefined : close}>
      <Scrim onPress={closeFromScrim} label="Auswahl schließen" />
      <View role="dialog" aria-modal aria-label={INSERT_DOCUMENT} style={[styles.panel, { left, top, width, height, backgroundColor: theme.c.surface, borderColor: theme.c.border, boxShadow: theme.c.shadow2 }]} {...(Platform.OS === 'web' ? { dataSet: { docpicker: itemId ?? canvasId ?? '' } } : {})}>
        <View style={styles.listCol}>
          <View style={styles.head}>
            <Text style={[styles.title, { color: theme.c.ink, fontFamily: FONT.uiSemibold }]}>Aus Dateien</Text>
            <Text numberOfLines={1} style={[styles.sub, { color: theme.c.muted, fontFamily: FONT.ui }]}>
              {itemId ? `An „${itemTitle}“ hängen` : `Auf „${itemTitle}“ legen`}
            </Text>
          </View>
          <Field theme={theme} value={query} onChangeText={setQuery} placeholder="Dokument suchen" accessibilityLabel="Dokument suchen" autoFocus autoCorrect={false} />
          {pending ? <Text style={[styles.rowPreview, { color: theme.c.muted, fontFamily: FONT.ui }]}>Inhalt wird durchsucht …</Text> : null}
          <FlatList
            {...SCROLL_AREA}
            style={styles.list}
            data={ids}
            keyExtractor={(id) => id}
            getItemLayout={(_, index) => ({ length: rowH, offset: rowH * index, index })}
            initialNumToRender={12}
            windowSize={5}
            keyboardShouldPersistTaps="handled"
            renderItem={({ item: id }) => <Row docId={id} linked={linked.has(id)} theme={theme} height={rowH} onFocusDoc={setFocusDoc} onToggle={onToggle} />}
            ListEmptyComponent={<Text style={[styles.none, { color: theme.c.muted, fontFamily: FONT.ui }]}>{query.trim() ? 'Kein Dokument gefunden.' : 'Noch keine Dokumente – lege eines mit „+ Neu“ an.'}</Text>}
          />
          <View style={styles.foot}>
            <Text style={[styles.sub, { color: theme.c.muted, fontFamily: FONT.ui }]}>{itemId ? (count === 1 ? '1 Dokument an der Aufgabe' : `${count} Dokumente an der Aufgabe`) : count === 1 ? '1 Dokument auf der Pinnwand' : `${count} Dokumente auf der Pinnwand`}</Text>
            <Chip theme={theme} label="Fertig" onPress={close} />
          </View>
        </View>
        {withPreview ? <Preview docId={previewId} theme={theme} /> : null}
      </View>
    </Modal>
  );
}

/** The picker „Aus Dateien“ of the item or pinboard asked for (useDocumentDialogs.openDocPicker / openCanvasDocPicker); mounted once at the app root. */
export function DocumentPickerHost() {
  const target = useDocumentDialogs((s) => s.docPicker);
  const exists = useAppStore((s) => (!target ? false : 'itemId' in target ? !!s.items[target.itemId] : s.canvases.some((c) => c.id === target.canvasId)));
  return target && exists ? <DocumentPickerDialog target={target} /> : null;
}

const styles = StyleSheet.create({
  panel: { position: 'absolute', flexDirection: 'row', borderWidth: 1, borderRadius: RADIUS.surface, overflow: 'hidden' },
  listCol: { flex: 1, minWidth: 0, padding: 14, gap: 10 },
  head: { gap: 2 },
  title: { fontSize: TYPE.control, lineHeight: LINE.control },
  sub: { fontSize: TYPE.chip, lineHeight: LINE.chip, flexShrink: 1 },
  list: { flex: 1, marginHorizontal: -6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 8, borderRadius: RADIUS.part },
  box: { width: 18, height: 18, borderRadius: 4, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  rowBody: { flex: 1, minWidth: 0, gap: 2 },
  rowTitleLine: { flexDirection: 'row', alignItems: 'center', gap: 6, minWidth: 0 },
  rowTitle: { flex: 1, minWidth: 0, fontSize: TYPE.chip, lineHeight: LINE.chip },
  rowPreview: { fontSize: TYPE.eyebrow, lineHeight: LINE.eyebrow },
  none: { padding: 8, fontSize: TYPE.chip },
  foot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  preview: { width: PREVIEW_W, borderLeftWidth: 1, padding: 14, gap: 8 },
  previewTitle: { fontSize: TYPE.cardTitle, lineHeight: LINE.cardTitle },
  previewScroll: { flex: 1 },
});
