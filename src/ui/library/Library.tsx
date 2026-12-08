// The library of „Editor & Dateien“ (r12c/p16a requirement 2; Konzept §15 „Aus Bibliothek“; Apple Notes: list left, Obsidian:
// search and file list): search field, filter chips („Alle · An Aufgaben · Notizen · Ohne Aufgabe · Lose“; the row scrolls
// sideways, no chip is cut – with the mouse wheel too, its hidden edges fade: useSidewaysScroll, P16A-B2), the list newest first
// – or in search rank (title > content) – and an empty state that explains.
// From 1024 px it is the persistent panel beside the editor (ViewShell, `persistent`, libraryWidthFor, C-E3), below the page of
// the view (a tap opens the route doc/[id]).
// Work per keystroke: none here – the search field keeps its own text; the list follows the debounced query (libraryUi). The
// search runs in the core over the index and the plain-text index (never a read of the documents table); excerpts and highlights
// come from the plain-text index too (documentSnippet) and are cached per document revision and query, so a row renders only when
// its own content changes. Virtualized (FlatList) with heights known in advance (rowHeight: no measuring per row).
// r12c/p17c (requirement 4): a row shows the pinboard symbol with the number of its cards (docCardCounts, computed once per change
// of the cards and shared by every row – a row renders only when its own number changes).
// r13-gk2 (Robin N187; docs/runde13/n187/SPEZ.md §7): „+ Neu ▾“ heads the list, right of „Dateien · 5“ – a framed button 28 px high
// (Inter 600 13, Plus 14, ▾ 14; ToolButton) with the menu Neues Dokument (N) · Neue Notiz, in every width; „Dokument“ and „Notiz“
// left the top bar („Importieren“ stays there until GK3).

import { Plus } from 'lucide-react-native';
import { memo, useCallback, useEffect, useMemo, useRef } from 'react';
import { FlatList, type LayoutChangeEvent, type NativeScrollEvent, type NativeSyntheticEvent, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { Text } from '@/ui/common/AppText';
import { SCROLL_AREA } from '@/ui/common/scrollArea';
import { useShallow } from 'zustand/react/shallow';

import { docCardCounts } from '@/core/canvas/cardRules';
import { effectiveQuery, type HighlightParts, highlightParts, LIBRARY_FILTER_LABEL, LIBRARY_FILTERS, libraryList, relativeTimeLabel, rowPreview } from '@/core/domain/documentSearch';
import { nowMinutesLocal, todayLocal } from '@/core/domain/isoWeek';
import type { DocumentMeta, Id } from '@/core/domain/types';
import { VIEW_MENU_TEXT, VIEW_MENU_WAY } from '@/core/layout/viewMenu';
import { useRenderProbe } from '@/dev/renderProbe';
import { anchorOf } from '@/ui/board/popupFocus';
import { Chip } from '@/ui/common/Chip';
import { Eyebrow } from '@/ui/common/Eyebrow';
import { isTouchPointer } from '@/ui/common/IconButton';
import { ToolButton } from '@/ui/common/ToolButton';
import { useSidewaysScroll } from '@/ui/common/useSidewaysScroll';
import { useAppStore } from '@/ui/state/appStore';
import type { CardsByCanvas } from '@/ui/state/canvasSlice';
import { useLibraryUi } from '@/ui/state/libraryUi';
import { FONT, LINE, TYPE } from '@/ui/theme/tokens';
import { type Theme, useTheme } from '@/ui/theme/useTheme';

import { setLibraryOrder, useDocumentDialogs } from './libraryActions';
import { LibraryRow, rowHeight } from './LibraryRow';
import { LibrarySearch } from './LibrarySearch';

export interface LibraryProps {
  /** Width of the panel (in flow beside the editor); undefined: the page – the full width. */
  width?: number;
  /** A row was opened: `write` for a double click / double tap or Enter. */
  onOpen: (id: Id, write: boolean) => void;
  /** ↑/↓ in the field or the list: the selection moves by one. */
  onStep: (dir: -1 | 1) => void;
}

/** Item ids per document (the reverse of docLinks), rebuilt only when the links change. */
function itemsPerDocument(links: ReadonlyMap<Id, readonly { documentId: Id }[]>): Map<Id, Id[]> {
  const out = new Map<Id, Id[]>();
  for (const [itemId, list] of links) {
    for (const l of list) {
      const ids = out.get(l.documentId);
      if (ids) ids.push(itemId);
      else out.set(l.documentId, [itemId]);
    }
  }
  return out;
}

const NO_ITEMS: readonly Id[] = [];
const NO_TITLES: readonly string[] = [];

/** r13-gk2 (SPEZ §7): „+ Neu ▾“ in the list's head – 28 px high (at the touch its button is a 44-px target), its name and web mark. */
const NEW_BUTTON_H = 28;
export const NEW_BUTTON_NAME = 'Neu: Dokument oder Notiz';
const NEW_BUTTON_DATA = { librarynew: '1' };

/** Cards per document, once per state of the cards (every row reads the same map). */
const countsByCards = new WeakMap<CardsByCanvas, Map<Id, number>>();
function cardCountOf(cards: CardsByCanvas, id: Id): number {
  let counts = countsByCards.get(cards);
  if (!counts) {
    counts = docCardCounts([...cards.values()].flatMap((m) => [...m.values()]));
    countsByCards.set(cards, counts);
  }
  return counts.get(id) ?? 0;
}

/**
 * A row with the titles of its tasks and the number of its pinboard cards (narrow subscriptions per visible row: an item's rename
 * renders only its rows, a card laid elsewhere only the rows whose number changes).
 */
function RowWithTasks(props: Omit<Parameters<typeof LibraryRow>[0], 'tasks' | 'cards'> & { itemIds: readonly Id[] }) {
  const { itemIds, ...rest } = props;
  const tasks = useAppStore(useShallow((s) => (itemIds.length ? itemIds.map((id) => s.items[id]?.title ?? '') : NO_TITLES)));
  const cards = useAppStore((s) => cardCountOf(s.canvasCards, rest.meta.id));
  return <LibraryRow {...rest} tasks={tasks} cards={cards} />;
}

/** Local date and minutes of a moment. */
function localMoment(ms: number) {
  const d = new Date(ms);
  return { date: todayLocal(d), minutes: nowMinutesLocal(d) };
}

function EmptyLibrary({ theme, text }: { theme: Theme; text: string }) {
  return (
    <View style={styles.empty} {...(Platform.OS === 'web' ? { dataSet: { libraryempty: '1' } } : {})}>
      <Text style={[styles.emptyText, { color: theme.c.ink2, fontFamily: FONT.ui }]}>{text}</Text>
    </View>
  );
}

export const Library = memo(function Library({ width, onOpen, onStep }: LibraryProps) {
  useRenderProbe('Library');
  const theme = useTheme();
  const touch = isTouchPointer();
  const rawQuery = useLibraryUi((s) => s.query);
  const filter = useLibraryUi((s) => s.filter);
  const selectedId = useLibraryUi((s) => s.selectedDocId);
  const docIndex = useAppStore((s) => s.docIndex);
  const docLinks = useAppStore((s) => s.docLinks);
  const textStatus = useAppStore((s) => s.docTextStatus);
  // r14-gf9 (Systemanalyse Z-11): the store's day – its change (the day clock: midnight, the return to the app) renders the list,
  // so „vor 2 h“ turns to „gestern“ without a reload (once a day, no ticking clock)
  const today = useAppStore((s) => s.today);
  const query = effectiveQuery(rawQuery);

  const perDoc = useMemo(() => itemsPerDocument(docLinks), [docLinks]);
  const linked = useMemo(() => new Set(perDoc.keys()), [perDoc]);
  // the search in the core (title hits first, then content); recomputed when the index or the plain-text index changes
  const search = useMemo(
    () => (query ? useAppStore.getState().searchDocuments(query) : undefined),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- docIndex and textStatus: the search reads both from the store
    [query, docIndex, textStatus],
  );
  const ids = useMemo(() => libraryList(docIndex, { filter, linked, searchIds: search?.ids }), [docIndex, filter, linked, search]);
  useEffect(() => setLibraryOrder(ids), [ids]);

  // the filter chips: the mouse wheel scrolls them sideways, hidden edges fade (web)
  const chipRow = useRef<ScrollView>(null);
  useSidewaysScroll(chipRow);

  // heights and offsets without measuring (getItemLayout)
  const layout = useMemo(() => {
    const heights = ids.map((id) => rowHeight((perDoc.get(id)?.length ?? 0) > 0, touch));
    const offsets: number[] = [];
    let y = 0;
    for (const h of heights) {
      offsets.push(y);
      y += h;
    }
    return { heights, offsets };
  }, [ids, perDoc, touch]);
  const getItemLayout = useCallback((_: unknown, index: number) => ({ length: layout.heights[index] ?? 0, offset: layout.offsets[index] ?? 0, index }), [layout]);

  // highlights and excerpts, cached per query, plain-text index state and document revision (stable objects: a row renders only
  // for its own change); the entries of earlier queries go after the render that left them
  const hits = useRef(new Map<string, { title?: HighlightParts; snippet?: HighlightParts }>());
  const hitPrefix = `${query ?? ''}|${textStatus}|`;
  useEffect(() => {
    for (const key of hits.current.keys()) if (!key.startsWith(hitPrefix)) hits.current.delete(key);
  }, [hitPrefix]);
  const hitsOf = (meta: DocumentMeta): { title?: HighlightParts; snippet?: HighlightParts } => {
    if (!query) return {};
    const key = `${hitPrefix}${meta.id}|${meta.updatedAt}`;
    let h = hits.current.get(key);
    if (!h) {
      const title = highlightParts(meta.title, query);
      h = title ? { title } : { snippet: useAppStore.getState().documentSnippet(meta.id, query) };
      hits.current.set(key, h);
    }
    return h;
  };

  const showMenu = useCallback((id: Id, at: { x: number; y: number }) => useDocumentDialogs.getState().showMenu(id, { point: at }), []);
  // r13-gk2: „+ Neu ▾“ shows its face while its menu is open
  const newOpen = useDocumentDialogs((s) => !!s.newMenu);
  // display only: the relative times follow each render of the list (no ticking clock – a tick would render the list in
  // between, requirement 5); the React Compiler is off (app.json), nothing memoizes over it
  // eslint-disable-next-line react-hooks/purity
  const now = Date.now();
  const nowLocal = localMoment(now);
  const renderItem = ({ item: id }: { item: Id }) => {
    const meta = docIndex.get(id);
    if (!meta) return null;
    const h = hitsOf(meta);
    return (
      <RowWithTasks
        meta={meta}
        theme={theme}
        selected={id === selectedId}
        when={relativeTimeLabel(now - meta.updatedAt, localMoment(meta.updatedAt), nowLocal)}
        itemIds={perDoc.get(id) ?? NO_ITEMS}
        titleHit={h.title}
        snippet={h.snippet}
        preview={rowPreview(meta)}
        touch={touch}
        onOpen={onOpen}
        onMenu={showMenu}
      />
    );
  };

  // the selection stays in view (↑/↓, a new document, an address with ?doc= on loading): scrolled only when it stands outside
  const listRef = useRef<FlatList<Id>>(null);
  const view = useRef({ y: 0, height: 0 });
  const shown = useRef({ ids, layout, selectedId });
  useEffect(() => {
    shown.current = { ids, layout, selectedId };
  });
  const keepInView = useCallback(() => {
    const { ids: list, layout: geo, selectedId: open } = shown.current;
    if (!open) return;
    const index = list.indexOf(open);
    if (index < 0) return;
    const top = geo.offsets[index];
    const bottom = top + geo.heights[index];
    const { y, height } = view.current;
    if (height <= 0 || (top >= y && bottom <= y + height)) return;
    listRef.current?.scrollToOffset({ offset: Math.max(0, top < y ? top - 8 : bottom - height + 8), animated: false });
  }, []);
  // only a new selection scrolls (not every change of the list)
  useEffect(() => keepInView(), [selectedId, keepInView]);
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    view.current.y = e.nativeEvent.contentOffset.y;
  };
  const onListLayout = (e: LayoutChangeEvent) => {
    const first = view.current.height <= 0;
    view.current.height = e.nativeEvent.layout.height;
    if (first) keepInView();
  };

  // Enter in the search field: the selected document of the list, else the first one, in writing (stable: the memoized field
  // does not render with the list)
  const latest = useRef({ ids, selectedId });
  useEffect(() => {
    latest.current = { ids, selectedId };
  });
  const onEnter = useCallback(() => {
    const { ids: shown, selectedId: open } = latest.current;
    const id = open && shown.includes(open) ? open : shown[0];
    if (id) onOpen(id, true);
  }, [onOpen]);

  const total = docIndex.size;
  const emptyText =
    total === 0
      ? // r13-gk3: „+ Neu“ heads the list (GK2), the import is a row of the menu „Ansicht“ (SPEZ §3.2); r14-gf17 (K15): its way
        `Noch keine Dokumente. Lege mit „+ Neu“ eines an, hol Markdown-Dateien über das ${VIEW_MENU_WAY} › „${VIEW_MENU_TEXT.import}“ herein – oder schreib in den Details einer Aufgabe: Jedes Dokument landet hier, auch wenn du es von der Aufgabe löst.`
      : query
        ? `Nichts gefunden für „${rawQuery.trim()}“${filter !== 'all' ? ` in „${LIBRARY_FILTER_LABEL[filter]}“` : ''}${search?.contentPending ? ' – der Inhalt wird noch durchsucht …' : '.'}`
        : filter === 'tasks'
          ? 'Kein Dokument hängt an einer Aufgabe.'
          : filter === 'notes'
            ? // r14-gf17 (K15): the button „+ Notiz“ went with r13-gk2 – „+ Neu“ › „Neue Notiz“
              'Noch keine Notizen. „+ Neu“ › „Neue Notiz“ legt eine an.'
            : 'Alle Dokumente hängen an Aufgaben oder liegen auf einer Pinnwand.';
  const status = query ? `${ids.length === 1 ? '1 Treffer' : `${ids.length} Treffer`}${search?.contentPending ? ' · Inhalt wird durchsucht …' : ''}` : undefined;

  return (
    <View style={[styles.panel, width !== undefined ? { width } : styles.page, { backgroundColor: theme.c.surface2, borderRightColor: theme.c.border, borderRightWidth: width !== undefined ? 1 : 0 }]} {...(Platform.OS === 'web' ? { dataSet: { library: '1' } } : {})}>
      <View style={styles.head}>
        <View style={styles.eyebrowRow}>
          <Eyebrow theme={theme}>{`Dateien · ${total}`}</Eyebrow>
          {/* r13-gk2 (N187, SPEZ §7): „+ Neu ▾“ heads the list – Neues Dokument, Neue Notiz (they left the top bar) */}
          <ToolButton
            theme={theme}
            variant="outline"
            height={NEW_BUTTON_H}
            small
            padLeft={8}
            padRight={8}
            gap={4}
            icon={(c) => <Plus size={14} color={c} strokeWidth={2.2} />}
            label="Neu"
            chevron={14}
            popup={{ open: newOpen }}
            accessibilityLabel={NEW_BUTTON_NAME}
            title={NEW_BUTTON_NAME}
            webData={NEW_BUTTON_DATA}
            onPress={(node) => anchorOf(node, (rect) => useDocumentDialogs.getState().showNewMenu({ button: rect }))}
          />
        </View>
        <LibrarySearch theme={theme} onStep={onStep} onEnter={onEnter} />
        <ScrollView ref={chipRow} {...SCROLL_AREA} keyboardShouldPersistTaps="handled" horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips} style={styles.chipScroll} accessibilityRole="toolbar" accessibilityLabel="Filter">
          {LIBRARY_FILTERS.map((f) => (
            <Chip key={f} theme={theme} size="s" label={LIBRARY_FILTER_LABEL[f]} active={filter === f} onPress={() => useLibraryUi.getState().setFilter(f)} />
          ))}
        </ScrollView>
        {status ? (
          <Text style={[styles.status, { color: theme.c.muted, fontFamily: FONT.ui }]} accessibilityLiveRegion="polite">
            {status}
          </Text>
        ) : null}
      </View>
      {ids.length === 0 ? (
        <EmptyLibrary theme={theme} text={emptyText} />
      ) : (
        <FlatList
          ref={listRef}
          {...SCROLL_AREA}
          data={ids}
          keyExtractor={(id) => id}
          renderItem={renderItem}
          getItemLayout={getItemLayout}
          extraData={`${selectedId ?? ''}|${today}`}
          initialNumToRender={20}
          maxToRenderPerBatch={20}
          windowSize={7}
          onScroll={onScroll}
          scrollEventThrottle={64}
          onLayout={onListLayout}
          contentContainerStyle={styles.listContent}
          keyboardShouldPersistTaps="handled"
          accessibilityRole="list"
          accessibilityLabel="Dokumente"
        />
      )}
    </View>
  );
});

const styles = StyleSheet.create({
  panel: { height: '100%' },
  page: { flex: 1, width: '100%', maxWidth: 720, alignSelf: 'center' },
  head: { paddingHorizontal: 12, paddingTop: 12, paddingBottom: 6, gap: 8 },
  // „Dateien · 5“ and „+ Neu ▾“ on one line: the button 12 px from the list's right edge (the head's padding), centred to the row –
  // the row is as high as the button, at the touch as high as its 44-px target
  eyebrowRow: { paddingLeft: 4, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: NEW_BUTTON_H },
  chipScroll: { flexGrow: 0, marginHorizontal: -12 },
  chips: { flexDirection: 'row', gap: 6, paddingHorizontal: 12 },
  status: { paddingHorizontal: 4, fontSize: TYPE.eyebrow, lineHeight: LINE.eyebrow },
  listContent: { paddingBottom: 24 },
  empty: { paddingHorizontal: 20, paddingTop: 24 },
  emptyText: { fontSize: TYPE.chip, lineHeight: LINE.chip + 2 },
});
