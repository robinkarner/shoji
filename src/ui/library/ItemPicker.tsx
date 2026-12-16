// Picker „An Aufgabe hängen“ (r12c/p16a requirement 4; Konzept §15 „Verteilen und Auswählen“): search over the tasks, the next
// four weeks first, then all; several at once – each row hangs the document on its task or unhangs it at once (one undo entry
// each, the toast offers „Rückgängig“), the picker stays open until „Fertig“, Esc or a click beside it. 16b reuses it for the
// chip in the details. A dialog in the middle of the window (RN-Web modal: Tab stays inside), the search field has the focus.

import { Check } from 'lucide-react-native';
import { useMemo, useRef, useState } from 'react';
import { FlatList, Modal, Platform, Pressable, type PressableStateCallbackType, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Text } from '@/ui/common/AppText';
import { SCROLL_AREA } from '@/ui/common/scrollArea';

import { linksOfDocument } from '@/core/domain/documents';
import { pickerItems } from '@/core/domain/documentSearch';
import { shownDone } from '@/core/domain/doneFilter';
import { weekParts } from '@/core/domain/isoWeek';
import type { Id } from '@/core/domain/types';
import { Chip } from '@/ui/common/Chip';
import { Field } from '@/ui/common/Field';
import { isTouchPointer } from '@/ui/common/IconButton';
import { ALL_ORIENTATIONS } from '@/ui/common/platformProps';
import { Scrim } from '@/ui/common/Scrim';
import { useScrimGuard } from '@/ui/common/scrimGuard';
import { useEscapeLayer } from '@/ui/common/useKeyboardShortcuts';
import { useAppStore } from '@/ui/state/appStore';
import { FONT, LINE, MENU_ROW, RADIUS, TYPE } from '@/ui/theme/tokens';
import { type Theme, useTheme } from '@/ui/theme/useTheme';

import { linkWithinLimit, useDocumentDialogs } from './libraryActions';

type HoverState = PressableStateCallbackType & { hovered?: boolean };
type Entry = { kind: 'head'; key: string; text: string } | { kind: 'item'; key: string; id: Id };

const WIDTH = 460;
const HEAD_H = 30;

function PickerRow({ id, docId, linked, theme, height }: { id: Id; docId: Id; linked: boolean; theme: Theme; height: number }) {
  const item = useAppStore((s) => s.items[id]);
  const column = useAppStore((s) => (item ? s.columns.find((c) => c.id === item.columnId) : undefined));
  if (!item) return null;
  // a new link within the free limit of the task (r12c/p16b1: canAddDocument)
  const toggle = () => void (linked ? useAppStore.getState().unlinkDocument(id, docId) : linkWithinLimit(id, docId));
  const where = `KW ${weekParts(item.week).week}${column ? ` · ${column.name}` : ''}${shownDone(item) ? ' · erledigt' : ''}`;
  return (
    <Pressable
      onPress={toggle}
      accessibilityRole="checkbox"
      aria-checked={linked}
      accessibilityLabel={`${item.title}, ${where}`}
      style={({ hovered, pressed }: HoverState) => [styles.row, { height, backgroundColor: pressed ? theme.c.hover2 : hovered ? theme.c.hover1 : 'transparent' }]}
      {...(Platform.OS === 'web' ? { dataSet: { pickitem: id } } : {})}
    >
      <View style={[styles.box, { borderColor: linked ? theme.c.accentFill : theme.c.controlEdge, backgroundColor: linked ? theme.c.accentFill : theme.c.surface }]}>
        {linked ? <Check size={12} color={theme.c.accentContrast} strokeWidth={3} /> : null}
      </View>
      <Text numberOfLines={1} style={[styles.rowTitle, { color: theme.c.ink, fontFamily: FONT.ui }]}>
        {item.title}
      </Text>
      <Text numberOfLines={1} style={[styles.rowWhere, { color: theme.c.muted, fontFamily: FONT.ui }]}>
        {where}
      </Text>
    </Pressable>
  );
}

function PickerDialog({ docId }: { docId: Id }) {
  const theme = useTheme();
  const { width: vw, height: vh } = useWindowDimensions();
  const close = useDocumentDialogs((s) => s.closePicker);
  const items = useAppStore((s) => s.items);
  const currentWeek = useAppStore((s) => s.currentWeek);
  const docLinks = useAppStore((s) => s.docLinks);
  const docTitle = useAppStore((s) => s.docIndex.get(docId)?.title ?? '');
  const [query, setQuery] = useState('');
  const touch = isTouchPointer();
  const rowH = touch ? MENU_ROW.touch : 40;
  useEscapeLayer(true, close);
  const closeFromScrim = useScrimGuard(true, close);
  const linked = useMemo(() => new Set(linksOfDocument(docLinks, docId).map((l) => l.itemId)), [docLinks, docId]);
  const entries = useMemo<Entry[]>(() => {
    const { near, rest } = pickerItems(Object.values(items), currentWeek, query);
    const out: Entry[] = [];
    if (near.length) out.push({ kind: 'head', key: 'h-near', text: 'Nächste 4 Wochen' }, ...near.map((id) => ({ kind: 'item' as const, key: id, id })));
    if (rest.length) out.push({ kind: 'head', key: 'h-rest', text: 'Alle Aufgaben' }, ...rest.map((id) => ({ kind: 'item' as const, key: id, id })));
    return out;
  }, [items, currentWeek, query]);
  const offsets = useMemo(() => {
    let y = 0;
    return entries.map((e) => {
      const at = y;
      y += e.kind === 'head' ? HEAD_H : rowH;
      return at;
    });
  }, [entries, rowH]);
  const listRef = useRef<FlatList<Entry>>(null);
  const width = Math.min(WIDTH, vw - 24);
  const height = Math.min(560, vh - 48);
  const left = (vw - width) / 2;
  const top = Math.max(24, (vh - height) / 3);
  return (
    <Modal visible transparent animationType="none" supportedOrientations={ALL_ORIENTATIONS} onRequestClose={Platform.OS === 'web' ? undefined : close}>
      <Scrim onPress={closeFromScrim} label="Auswahl schließen" />
      <View role="dialog" aria-modal aria-label="An Aufgabe hängen" style={[styles.panel, { left, top, width, height, backgroundColor: theme.c.surface, borderColor: theme.c.border, boxShadow: theme.c.shadow2 }]} {...(Platform.OS === 'web' ? { dataSet: { picker: docId } } : {})}>
        <View style={styles.head}>
          <Text style={[styles.title, { color: theme.c.ink, fontFamily: FONT.uiSemibold }]}>An Aufgabe hängen</Text>
          <Text numberOfLines={1} style={[styles.sub, { color: theme.c.muted, fontFamily: FONT.ui }]}>
            {docTitle}
          </Text>
        </View>
        <Field theme={theme} value={query} onChangeText={setQuery} placeholder="Aufgabe suchen" accessibilityLabel="Aufgabe suchen" autoFocus autoCorrect={false} />
        <FlatList
          ref={listRef}
          {...SCROLL_AREA}
          style={styles.list}
          data={entries}
          keyExtractor={(e) => e.key}
          getItemLayout={(_, index) => ({ length: entries[index]?.kind === 'head' ? HEAD_H : rowH, offset: offsets[index] ?? 0, index })}
          initialNumToRender={16}
          windowSize={5}
          keyboardShouldPersistTaps="handled"
          renderItem={({ item: e }) =>
            e.kind === 'head' ? (
              <Text style={[styles.section, { height: HEAD_H, color: theme.c.muted, fontFamily: FONT.uiSemibold }]}>{e.text.toUpperCase()}</Text>
            ) : (
              <PickerRow id={e.id} docId={docId} linked={linked.has(e.id)} theme={theme} height={rowH} />
            )
          }
          ListEmptyComponent={<Text style={[styles.none, { color: theme.c.muted, fontFamily: FONT.ui }]}>Keine Aufgabe gefunden.</Text>}
        />
        <View style={styles.foot}>
          <Text style={[styles.sub, { color: theme.c.muted, fontFamily: FONT.ui }]}>{linked.size === 1 ? 'Hängt an 1 Aufgabe' : `Hängt an ${linked.size} Aufgaben`}</Text>
          <Chip theme={theme} label="Fertig" onPress={close} />
        </View>
      </View>
    </Modal>
  );
}

/** The picker of the document asked for (useDocumentDialogs.openPicker); mounted once at the app root. */
export function ItemPickerHost() {
  const docId = useDocumentDialogs((s) => s.picker?.docId);
  const exists = useAppStore((s) => (docId ? s.docIndex.has(docId) : false));
  return docId && exists ? <PickerDialog docId={docId} /> : null;
}

const styles = StyleSheet.create({
  panel: { position: 'absolute', padding: 14, gap: 10, borderWidth: 1, borderRadius: RADIUS.surface },
  head: { gap: 2 },
  title: { fontSize: TYPE.control, lineHeight: LINE.control },
  sub: { fontSize: TYPE.chip, lineHeight: LINE.chip, flexShrink: 1 },
  list: { flex: 1, marginHorizontal: -6 },
  section: { fontSize: TYPE.eyebrow, lineHeight: HEAD_H, paddingHorizontal: 8, letterSpacing: 0.6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 8, borderRadius: RADIUS.part },
  box: { width: 18, height: 18, borderRadius: 4, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  rowTitle: { flex: 1, minWidth: 0, fontSize: TYPE.chip, lineHeight: LINE.chip },
  rowWhere: { maxWidth: '45%', fontSize: TYPE.eyebrow, lineHeight: LINE.eyebrow },
  none: { padding: 8, fontSize: TYPE.chip },
  foot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
});
