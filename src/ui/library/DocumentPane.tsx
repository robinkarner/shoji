// The editor of „Editor & Dateien“ (r12c/p16a requirements 1 and 4): one document in the full width beside the library (text
// column at most 760 px, centred; reading in serif, writing in Inter 15.5/1.62 – the editor's page variant), and the same pane on
// the route doc/[id] below 1024 px. Head: the title as a field (Enter or a click away saves, undo), the meta line (changed, words),
// the chips „Hängt an: <Aufgabe>“ – a click jumps to the task on the board (goToItem, the selection stays), „×“ unhangs it – and
// „+ An Aufgabe hängen“ (picker), the switch „Lesen | Schreiben“ (Strg/Cmd+E) and „⋯“ (the document's menu). A new empty document
// opens in writing, every other in reading (Konzept §12 Nr. 26). Without a document: the empty state with the keys.
// Requests from the library (libraryUi.takeIntent): „write“ opens the writing with the caret in the text, „title“ opens the title
// fully selected (a new document, „Umbenennen“). r13-u1: a click into the read text writes there (U-E1); the pane is the editor's
// scroll host, so the clicked line – and on a switch the place – stays on screen.

import { MoreHorizontal, Paperclip, X } from 'lucide-react-native';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Platform, Pressable, type PressableStateCallbackType, ScrollView, StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useShallow } from 'zustand/react/shallow';

import { linksOfDocument } from '@/core/domain/documents';
import { relativeTimeLabel, wordCount } from '@/core/domain/documentSearch';
import { nowMinutesLocal, todayLocal } from '@/core/domain/isoWeek';
import { plainTextOf } from '@/core/domain/markdownBlocks';
import type { Id } from '@/core/domain/types';
import { TITLE_MAX } from '@/core/domain/validate';
import { type ContentBand, scrollAboveKeyboard } from '@/core/layout/keyboardReveal';
import { useRenderProbe } from '@/dev/renderProbe';
import { goToItem } from '@/ui/app/viewScene';
import { Text } from '@/ui/common/AppText';
import { Chip } from '@/ui/common/Chip';
import { Eyebrow } from '@/ui/common/Eyebrow';
import { controlSize, IconButton, isTouchPointer } from '@/ui/common/IconButton';
import { useKeyboardCover } from '@/ui/common/keyboardInset';
import { Segmented } from '@/ui/common/Segmented';
import { PanelWidthToggle } from '@/ui/inspector/PanelWidthToggle';
import { TitleField } from '@/ui/inspector/TitleField';
import { type DocMode, type DocScrollHost, DocumentEditor } from '@/ui/markdown/DocumentEditor';
import { useAppStore } from '@/ui/state/appStore';
import { useLibraryUi } from '@/ui/state/libraryUi';
import { FONT, LINE, RADIUS, TYPE } from '@/ui/theme/tokens';
import { type Theme, useTheme } from '@/ui/theme/useTheme';

import { useDocumentDialogs } from './libraryActions';

type HoverState = PressableStateCallbackType & { hovered?: boolean };

/** Reading measure of the text column (≈ 75 characters of the page type), as on the route. */
export const PANE_MAX_WIDTH = 760;

/** The meta line: when the document changed and how many words it has – renders on its own per autosave, not the head. */
const MetaLine = memo(function MetaLine({ docId, theme }: { docId: Id; theme: Theme }) {
  useRenderProbe('DocumentMetaLine');
  const updatedAt = useAppStore((s) => s.docIndex.get(docId)?.updatedAt);
  const kind = useAppStore((s) => s.docIndex.get(docId)?.kind);
  // r14-gf9 (Systemanalyse Z-11): the day change of the store's day clock renders the line – „geändert vor 2 h“ turns to „gestern“
  // over midnight without a save (the value itself is read below with the clock)
  useAppStore((s) => s.today);
  // the word count follows each save: the text from the preload store (the editor holds it there – no read)
  const [words, setWords] = useState<{ rev: number; n: number } | undefined>(undefined);
  useEffect(() => {
    if (updatedAt === undefined) return;
    let alive = true;
    void useAppStore
      .getState()
      .preloadDocument(docId)
      .then(
        (d) => {
          if (alive && d) setWords({ rev: d.updatedAt, n: wordCount(plainTextOf(d.markdown)) });
        },
        () => undefined, // R14-WN3-B5: a failed read (the database closed by another tab's lift) keeps the count
      );
    return () => {
      alive = false;
    };
  }, [docId, updatedAt]);
  if (updatedAt === undefined) return null;
  // display only, as in the library list: the time follows each save (no ticking clock)
  // eslint-disable-next-line react-hooks/purity
  const now = Date.now();
  const at = (ms: number) => {
    const d = new Date(ms);
    return { date: todayLocal(d), minutes: nowMinutesLocal(d) };
  };
  const when = relativeTimeLabel(now - updatedAt, at(updatedAt), at(now));
  const parts = [kind === 'note' ? 'Notiz' : 'Dokument', `geändert ${when}`];
  if (words !== undefined) parts.push(words.n === 1 ? '1 Wort' : `${words.n.toLocaleString('de-AT')} Wörter`);
  return (
    <Text style={[styles.meta, { color: theme.c.muted, fontFamily: FONT.ui }]} accessibilityLabel={parts.join(', ')}>
      {parts.join(' · ')}
    </Text>
  );
});

/** A chip „Hängt an: <Aufgabe>“: the title jumps to the task (board, its details open), „×“ unhangs it (undo toast). */
function TaskChip({ docId, itemId, theme, touch }: { docId: Id; itemId: Id; theme: Theme; touch: boolean }) {
  const title = useAppStore((s) => s.items[itemId]?.title);
  if (title === undefined) return null;
  const x = controlSize(24, touch);
  return (
    <View style={[styles.taskChip, { borderColor: theme.c.border, backgroundColor: theme.c.surface }]} {...(Platform.OS === 'web' ? { dataSet: { taskchip: itemId } } : {})}>
      <Pressable
        onPress={() => goToItem(itemId)}
        accessibilityRole="link"
        accessibilityLabel={`Zur Aufgabe: ${title}`}
        style={({ hovered, pressed }: HoverState) => [styles.taskJump, { minHeight: controlSize(26, touch), backgroundColor: pressed ? theme.c.hover2 : hovered ? theme.c.hover1 : 'transparent' }]}
      >
        <Text numberOfLines={1} style={[styles.taskText, { color: theme.c.ink, fontFamily: FONT.uiMedium }]}>
          <Text style={{ color: theme.c.muted, fontFamily: FONT.ui }}>Hängt an: </Text>
          {title}
        </Text>
      </Pressable>
      <Pressable
        onPress={() => void useAppStore.getState().unlinkDocument(itemId, docId)}
        accessibilityRole="button"
        accessibilityLabel={`Von „${title}“ lösen`}
        style={({ hovered, pressed }: HoverState) => [styles.taskX, { width: x, height: x, backgroundColor: pressed ? theme.c.hover2 : hovered ? theme.c.hover1 : 'transparent' }]}
      >
        <X size={13} color={theme.c.ink2} />
      </Pressable>
    </View>
  );
}

export interface DocumentPaneProps {
  /** The open document; undefined: the empty state. */
  docId: Id | undefined;
  /**
   * Where the pane stands: beside the library (the view), as the route (its own back button is the route's) or in the details
   * panel of a pinboard card (r12c/p17b requirement 6: the editor's `panel` size, reading; a close button in the head).
   */
  place: 'view' | 'route' | 'panel';
  /** Instead of the document's menu: the pinboard's card menu (the details of a card, the route opened from a card). */
  onMenu?: (anchor: { x: number; y: number; width: number; height: number }) => void;
  /** The panel's „Schließen“ (X). */
  onClose?: () => void;
  /** Raised to open the writing (a double click on a document card: „Dokument → Schreiben in der Leiste“). */
  writeSignal?: number;
}

function EmptyPane({ theme }: { theme: Theme }) {
  const keys = [
    ['N', 'neues Dokument'],
    ['F', 'suchen'],
    ['↑ ↓', 'wählen'],
    ['Enter', 'schreiben'],
    ['Strg+E', 'Lesen | Schreiben'],
  ];
  return (
    <View style={styles.empty} {...(Platform.OS === 'web' ? { dataSet: { paneempty: '1' } } : {})}>
      <Text style={[styles.emptyTitle, { color: theme.c.ink2, fontFamily: FONT.uiSemibold }]}>Dokument wählen oder anlegen</Text>
      {isTouchPointer() ? null : (
        <View style={styles.keys}>
          {keys.map(([k, what]) => (
            <View key={k} style={styles.keyRow}>
              <Text style={[styles.key, { color: theme.c.ink, borderColor: theme.c.border, backgroundColor: theme.c.surface, fontFamily: FONT.mono }]}>{k}</Text>
              <Text style={[styles.keyWhat, { color: theme.c.muted, fontFamily: FONT.ui }]}>{what}</Text>
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

export const DocumentPane = memo(function DocumentPane({ docId, place, onMenu, onClose, writeSignal }: DocumentPaneProps) {
  useRenderProbe('DocumentPane');
  const theme = useTheme();
  const touch = isTouchPointer();
  const exists = useAppStore((s) => (docId ? s.docIndex.has(docId) : false));
  const ownTitle = useAppStore((s) => (docId ? s.docIndex.get(docId)?.ownTitle : undefined));
  const shownTitle = useAppStore((s) => (docId ? s.docIndex.get(docId)?.title : undefined));
  // r13-ms1: a note reads and writes in the UI face as on its pinboard card (R13-U14-B5), a document in serif
  const noteFace = useAppStore((s) => (docId ? s.docIndex.get(docId)?.kind === 'note' : false));
  const itemIds = useAppStore(useShallow((s) => (docId ? linksOfDocument(s.docLinks, docId).map((l) => l.itemId) : [])));
  const [mode, setMode] = useState<DocMode>('read');
  const [writeRequest, setWriteRequest] = useState(0);
  const [titleRequest, setTitleRequest] = useState(false);
  const [title, setTitle] = useState(ownTitle ?? '');
  const [titleFor, setTitleFor] = useState<string | undefined>(ownTitle);
  const menuRef = useRef<View>(null);
  const menuOpen = useDocumentDialogs((s) => !!docId && s.menu?.docId === docId);
  // r13-u1: the pane's scroll for the editor – switching read ↔ write keeps the place, a click on the read text keeps its line at
  // the clicked height (as in the details); refs only, no render per scroll event
  const scrollRef = useRef<ScrollView | null>(null);
  const scrollMetrics = useRef({ y: 0, viewport: 0, sectionTop: 0, sectionBottom: 0 });
  // r14-gf16 (Auftrag runde14-1.0.1 GF16 requirements 2 and 3, Systemanalyse Z-3): natively the keyboard over the pane – the
  // calendar's building block (keyboardInset.ts): a room as tall as it covers at the end of the content (the last lines can go above
  // the keys; laid out on the UI thread, no render) and the place being written, which the editor registers, kept above the keys
  // when the keyboard comes and when the field grows. The web hears nothing here (the browser keeps its caret in view).
  const { cover: writeCover, roomStyle: writeRoom } = useKeyboardCover(scrollRef);
  const writeGet = useRef<(() => ContentBand | undefined) | null>(null);
  const padBottom = place === 'panel' ? styles.contentPanel.paddingBottom : styles.content.paddingBottom;
  const revealWrite = useCallback(() => {
    if (!writeCover.shown()) return;
    const band = writeGet.current?.();
    if (!band) return;
    const m = scrollMetrics.current;
    const covered = writeCover.covered();
    const y = scrollAboveKeyboard(band, { scrollY: m.y, viewportH: m.viewport, covered, maxScrollY: m.sectionBottom + padBottom + covered - m.viewport });
    if (y !== undefined) scrollRef.current?.scrollTo({ y, animated: true });
  }, [writeCover, padBottom]);
  useEffect(
    () =>
      writeCover.listen((k) => {
        if (k.shown) {
          revealWrite();
          return;
        }
        // the keys went down: a scroll that stood in their room goes back to the end of the content (no blank band below the text)
        const m = scrollMetrics.current;
        const max = Math.max(0, m.sectionBottom + padBottom - m.viewport);
        if (k.before > 0 && m.sectionBottom > 0 && m.y > max + 0.5) scrollRef.current?.scrollTo({ y: max, animated: true });
      }),
    [writeCover, revealWrite, padBottom],
  );
  const docScroll = useMemo<DocScrollHost>(
    () => ({
      metrics: () => scrollMetrics.current,
      scrollTo: (y) => scrollRef.current?.scrollTo({ y: Math.max(0, y), animated: false }),
      writePlace: (get) => {
        writeGet.current = get;
      },
      followWrite: revealWrite,
    }),
    [revealWrite],
  );
  // the title follows a rename elsewhere (undo, sync) while it is not being typed
  if (ownTitle !== titleFor) {
    setTitleFor(ownTitle);
    setTitle(ownTitle ?? '');
  }
  // a request of the library for this document (writing, title)
  const intent = useLibraryUi((s) => (docId && s.intent?.docId === docId ? s.intent.kind : undefined));
  useEffect(() => {
    if (!docId || !intent) return;
    const kind = useLibraryUi.getState().takeIntent(docId);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- a one-shot request of the library, taken once
    if (kind === 'write') setWriteRequest((n) => n + 1);
    else if (kind === 'title') setTitleRequest(true);
  }, [docId, intent]);

  const commitTitle = () => {
    if (!docId || !exists || title.trim() === (ownTitle ?? '').trim()) return;
    void useAppStore.getState().renameDocument(docId, title);
  };
  /** Enter in the title of an empty document goes on into the text (writing); otherwise the focus stays on the title. */
  const lastTitleEnd = useRef<'commit' | 'cancel'>('commit');
  const onTitleKeyEnd = () => {
    if (lastTitleEnd.current !== 'commit' || !docId) return false;
    const empty = (useAppStore.getState().docIndex.get(docId)?.size ?? 0) === 0;
    if (!empty) return false;
    setWriteRequest((n) => n + 1);
    return true;
  };
  // a request of the pinboard (a double click on the document's card) opens the writing
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- a one-shot request raised by the host
    if (writeSignal) setWriteRequest((n) => n + 1);
  }, [writeSignal]);
  const openMenu = useCallback(() => {
    if (!docId) return;
    const node = menuRef.current as unknown as { getBoundingClientRect?: () => DOMRect; measureInWindow?: (cb: (x: number, y: number, w: number, h: number) => void) => void } | null;
    if (onMenu) {
      const rect = node?.getBoundingClientRect?.();
      if (rect) onMenu({ x: rect.left, y: rect.top, width: rect.width, height: rect.height });
      else node?.measureInWindow?.((x, y, width, height) => onMenu({ x, y, width, height }));
      return;
    }
    const r = node?.getBoundingClientRect?.();
    const anchor = r ? { button: { x: r.left, y: r.top, width: r.width, height: r.height } } : { point: { x: 0, y: 0 } };
    useDocumentDialogs.getState().showMenu(docId, anchor);
  }, [docId, onMenu]);

  if (!docId || !exists) return <EmptyPane theme={theme} />;
  return (
    <ScrollView
      ref={scrollRef}
      style={styles.scroll}
      contentContainerStyle={[styles.content, place === 'route' && styles.contentRoute, place === 'panel' && styles.contentPanel]}
      keyboardShouldPersistTaps="handled"
      scrollEventThrottle={16}
      onScroll={(e) => {
        scrollMetrics.current.y = e.nativeEvent.contentOffset.y;
      }}
      onLayout={(e) => {
        scrollMetrics.current.viewport = e.nativeEvent.layout.height;
      }}
      // r13-gk1: also a wanted scroll area (thin bar, src/ui/common/scrollArea.ts) – one dataSet, a second would replace this one
      {...(Platform.OS === 'web' ? { dataSet: { pane: docId, scrollarea: '1' } } : {})}
    >
      <View
        style={styles.column}
        onLayout={(e) => {
          scrollMetrics.current.sectionTop = e.nativeEvent.layout.y;
          scrollMetrics.current.sectionBottom = e.nativeEvent.layout.y + e.nativeEvent.layout.height;
        }}
      >
        <View style={styles.head}>
          <View style={styles.titleRow}>
            <TitleField
              key={docId}
              theme={theme}
              value={title}
              done={false}
              touch={touch}
              autoEdit={titleRequest ? 'all' : undefined}
              onEditingChange={(editing) => {
                if (!editing) setTitleRequest(false);
              }}
              onChange={(t) => setTitle(Array.from(t).slice(0, TITLE_MAX).join(''))}
              onCommit={() => {
                lastTitleEnd.current = 'commit';
                commitTitle();
              }}
              onCancel={() => {
                lastTitleEnd.current = 'cancel';
                setTitle(ownTitle ?? '');
              }}
              onKeyEnd={onTitleKeyEnd}
              placeholder={shownTitle ?? 'Titel'}
            />
            {/* r14-sl1 (requirement 3): in the pinboard's side panel „Leiste breiter / schmaler“ – nothing outside one */}
            <PanelWidthToggle theme={theme} surface="surface" />
            <IconButton ref={menuRef} onPress={openMenu} label={onMenu ? 'Kartenmenü' : 'Dokument-Menü'} theme={theme} surface="surface" popup={{ open: menuOpen }}>
              {(c) => <MoreHorizontal size={18} color={c} />}
            </IconButton>
            {onClose ? (
              <IconButton onPress={onClose} label="Schließen" theme={theme} surface="surface">
                {(c) => <X size={18} color={c} />}
              </IconButton>
            ) : null}
          </View>
          <MetaLine docId={docId} theme={theme} />
          <View style={styles.headRow}>
            <View style={styles.chips}>
              {itemIds.map((id) => (
                <TaskChip key={id} docId={docId} itemId={id} theme={theme} touch={touch} />
              ))}
              <Chip theme={theme} size="s" variant="ghost" icon={<Paperclip size={13} color={theme.c.ink2} />} label="An Aufgabe hängen" accessibilityLabel="An Aufgabe hängen" onPress={() => useDocumentDialogs.getState().openPicker(docId)} />
            </View>
            <Segmented
              theme={theme}
              size="s"
              value={mode}
              options={[
                { value: 'read', label: 'Lesen', accessibilityLabel: 'Lesen (Strg+E)' },
                { value: 'write', label: 'Schreiben', accessibilityLabel: 'Schreiben (Strg+E)' },
              ]}
              onChange={(m) => {
                if (m === 'write') setWriteRequest((n) => n + 1);
                else setMode(m);
              }}
            />
          </View>
        </View>
        <DocumentEditor key={docId} documentId={docId} variant={place === 'panel' ? 'panel' : 'page'} mode={mode} onModeChange={setMode} scrollHost={docScroll} writeRequest={writeRequest} primary={place !== 'panel'} family={noteFace ? 'ui' : undefined} fillTail />
      </View>
      {/* r14-gf16: natively the keyboard's room below the content (the web draws none) */}
      {writeRoom ? <Animated.View style={writeRoom} /> : null}
    </ScrollView>
  );
});

/** The pane's label in the eyebrow of the route (Dokument | Notiz). */
export function PaneEyebrow({ docId, theme }: { docId: Id; theme: Theme }) {
  const kind = useAppStore((s) => s.docIndex.get(docId)?.kind);
  return <Eyebrow theme={theme}>{kind === 'note' ? 'Notiz' : 'Dokument'}</Eyebrow>;
}

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  content: { paddingHorizontal: 24, paddingTop: 20, paddingBottom: 64, flexGrow: 1 },
  contentRoute: { paddingHorizontal: 16, paddingTop: 16 },
  contentPanel: { paddingHorizontal: 16, paddingTop: 14, paddingBottom: 32 },
  // r13-g10 (R13-K5-D12): the column and the content fill the pane, the editor's free area below the text takes the rest
  column: { width: '100%', maxWidth: PANE_MAX_WIDTH, alignSelf: 'center', gap: 14, flexGrow: 1 },
  head: { gap: 6 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  meta: { fontSize: TYPE.eyebrow, lineHeight: LINE.eyebrow, paddingHorizontal: 2 },
  headRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8, marginTop: 4 },
  chips: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6, flexShrink: 1, minWidth: 0 },
  taskChip: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: RADIUS.control, maxWidth: 320, overflow: 'hidden' },
  taskJump: { justifyContent: 'center', paddingLeft: 8, paddingRight: 4, flexShrink: 1, minWidth: 0 },
  taskText: { fontSize: TYPE.chip, lineHeight: LINE.chip },
  taskX: { alignItems: 'center', justifyContent: 'center' },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16, paddingHorizontal: 24 },
  emptyTitle: { fontSize: TYPE.body, lineHeight: LINE.body },
  keys: { gap: 6 },
  keyRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  key: { minWidth: 64, textAlign: 'center', fontSize: TYPE.eyebrow, lineHeight: 20, borderWidth: 1, borderRadius: RADIUS.part, paddingHorizontal: 6, overflow: 'hidden' },
  keyWhat: { fontSize: TYPE.chip, lineHeight: LINE.chip },
});
