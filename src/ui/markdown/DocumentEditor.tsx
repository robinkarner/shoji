// Document editor (r12c/p15b requirement 4; formerly MarkdownDoc, Plan §6.6): read | write/paste one document, in three variants –
// 'panel' (details; the host shows the read/write switch in its section row), 'page' (full-width route `doc/[id]`) and 'card'
// (pinboard card, 17b). Reading over react-native-enriched-markdown (MarkdownReader), ticking a task saves at once.
//
// One document, one id: the instance works on `documentId`; a switch to another id saves the pending text of the old one first.
// Without a document (an item that has none yet) the first save creates one, hangs it on `createFor` and keeps writing into it
// (one undo entry „Dokument angelegt“ for the editing session, textSession.ts); an undo of that entry empties the field again.
//
// C-E14 for every variant:
// (a) live: the instance follows the revision of its document in the store's index (narrow selector); a revision it did not
//     write brings its text along (from the preload store, else read). A pending draft goes out first – the store decides:
//     the same app session writes over it, a foreign version (sync) keeps its text and gets the draft as a conflict copy;
// (b) one writer: going into writing (the switch, a focus in the field) makes this instance the document's writer; the others
//     turn to reading, show „Wird an anderer Stelle bearbeitet“, read along and take over with the next switch to writing;
// (c) Esc never discards text: it saves at once and ends the writing (back to reading in place); the next Esc closes the layer
//     above (the field stops it, the shortcut hook ignores keys from text fields);
// (d) size: from 80 % of DOCUMENT_SIZE the head shows „160 / 200 kB“ (muted, from 95 % in bad); typing or pasting over the limit
//     is refused (toast, the text stays as it was); a failed save keeps the draft here and in the store (`unsavedDrafts`) and
//     shows „Nicht gespeichert“ with „Erneut versuchen“ – a switch or unmount tries again, a new instance offers the draft;
// (e) no waiting: a selection reads the document into the preload store (appStore.select); mounting after the opening glide
//     finds the text there and shows it in the first commit.
// r12fs/fs9 (V292): the read card has 12 px above and below; a heading in front brings its own top margin, so the card's top
// padding gives way by as much (readerLeadingGap); web: the card stays invisible until its reader has content (ReadCard).
//
// Autosave 500 ms; pending text goes out at once on a switch, unmount, app pause (AppState, web visibilitychange), blur and Esc.
// Web: the textarea does not grow with its content by itself – a hidden mirror text of the same width and font measures along
// (RNW's onContentSizeChange reports scrollHeight, which never shrinks below the field). Switching read ↔ write keeps the place:
// the caret line (write → read) or the top of the visible part (read → write) stays at the same screen height (lineAtOffset /
// paragraphStartOffset, an approximation over lines: the renderer reports no paragraph positions).
//
// r12c/p16a requirement 4b (Konzept §15, Robin's document
// ) – in every variant: Strg/Cmd+B/I/K, Enter continues and
// ends lists, Tab/Umschalt+Tab indent list lines (elsewhere Tab stays the focus change), Strg/Cmd+E (fallback Strg/Cmd+Umschalt+E)
// switches Lesen | Schreiben, pasted HTML becomes Markdown (rules in core/domain/markdownEdit.ts; web edits go in as one native
// edit, textEdit.web.ts, so the browser's text undo keeps working). Native: Enter continues lists from the reported text; the
// toolbar stays at touch (Konzept §15). `writeRequest` (the library: double click, Enter, a new document) opens the writing with
// the caret in the text.
//
// r13-u1 (U-E1, one pattern in the details, „Editor & Dateien“ and the pinboard note): a click or tap without movement on the read
// text writes at that place (web: caretPositionFromPoint and the rendered context, natively the line/paragraph mapping –
// markdownCaret.ts, tapToWrite), the clicked line stays at its screen height; the empty reading („Noch kein Dokument“) is a click
// area for writing too (V330); a click away (the focus leaves the field and its toolbar, not the window) saves and reads – an empty
// document stays the empty field; a drag still selects text, checkboxes and links keep their press, the switch stays for all who
// look for it. The writing field itself is MarkdownField (requirement 5: U14 replaces it at that one place).
// Collected round r13-u3: the switch's „Schreiben“ while writing keeps the writing and gives the field its focus back (R13-U1-B1);
// a press on the view switch is no click away – the view keeps its writing for the return (BM-11, R13-U2-B6); on the web the place
// is kept before the first paint of the new mode, from the DOM (R13-U1-B2).
//
// r13-g10 (G10-E1 to E4, V411): `oneField` – the details write in one field without a switch. At
// rest it reads (a document without text: the empty area, which writes on a click), a click writes where it hit, Esc or a click away
// reads again – an empty document too; reading and writing share the read card's frame (the field `frame="card"`, its border
// `accent` while writing), the toolbar appears above it only while writing, and the anchor keeps the clicked line (on the way back
// the caret's line, renderedLineY) at its screen height – the host lets its scroll make room for it (DocScrollHost.scrollTo). Until
// the content is there the frame stands without toolbar at the empty area's height (G10-E4), then at most one change to the card.
// The field is at least that high and grows with its text. „Editor & Dateien“ and `doc/[id]` keep their switch (G10-E6).
// r13-ms1 (MS1-E2): on the way back to reading every variant keeps the caret's line (web, renderedLineY; natively the share of the
// text) – at the top of a pane, where the toolbar pushed the text down, with room above the read text (anchorLift).

import { AlertTriangle } from 'lucide-react-native';
import { type ReactNode, useCallback, useEffect, useEffectEvent, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { type LayoutChangeEvent, Platform, Pressable, type PressableStateCallbackType, type StyleProp, StyleSheet, View, type ViewStyle } from 'react-native';

import { DOCUMENT_SIZE } from '@/core/domain/documents';
import { utf8Size } from '@/core/domain/markdownBlocks';
import { caretFromFraction, caretFromRendered } from '@/core/domain/markdownCaret';
import { lineAtOffset, lineCount, paragraphStartOffset, toggleTaskItem } from '@/core/domain/markdownTasks';
import type { Document, Id } from '@/core/domain/types';
import { caretBand, caretShare, charsPerLineAt, type ContentBand } from '@/core/layout/keyboardReveal';
import { anchorLift, liftScrolledPast } from '@/core/layout/readAnchor';
import { wordRangeAt } from '@/core/layout/titleEdit';
import { useRenderProbe } from '@/dev/renderProbe';
import { newId } from '@/platform/ids';
import { onPause } from '@/platform/lifecycle';
import { Text } from '@/ui/common/AppText';
import { controlSize, isTouchPointer } from '@/ui/common/IconButton';
import { Segmented } from '@/ui/common/Segmented';
import { useAppStore } from '@/ui/state/appStore';
import { canProcessImages } from '@/ui/state/mediaActions';
import { registerOpenDraft } from '@/ui/state/openDrafts';
import { FONT, LINE, RADIUS, TYPE } from '@/ui/theme/tokens';
import { type Theme, useTheme } from '@/ui/theme/useTheme';

import { type FieldBlur, MarkdownField, type MarkdownFieldHandle, MarkdownFieldSkeleton } from './MarkdownField';
import { MarkdownReader, READER_STEPS, type ReaderSize, readerLeadingGap } from './MarkdownReader';
import { READ_CARD_FRAME } from './markdownLook';
import { afterPress, renderedLineY, type WriteTap, useTapToWrite, writeWithinPress } from './tapToWrite';
import { useModeKey } from './textEdit';
import { useRevealOnContent } from './useRevealOnContent';

export type DocMode = 'read' | 'write';
export type DocumentVariant = ReaderSize;

/** Scroll container around the document (details): only for switching read ↔ write without losing the place. */
export interface DocScrollHost {
  /** Scroll offset, height of the visible part and top of the document section in the scroll content. */
  metrics(): { y: number; viewport: number; sectionTop: number };
  /** Scrolls to `y`; r13-g10: the details make room below their content when it is too short to scroll that far. */
  scrollTo(y: number): void;
  /** r13-g10 (web): the top of `node` in the scroll content from the DOM (layout reports only follow size changes). */
  contentTop?(node: unknown): number | undefined;
  /**
   * r14-gf16 (natively; the files' pane): while the editor writes it registers where – the caret's band in the scroll content
   * (null: no longer) – and the host keeps that band above the on-screen keyboard when the keyboard comes.
   */
  writePlace?(get: (() => ContentBand | undefined) | null): void;
  /** r14-gf16: the writing place moved (the field grew, the field took the focus) – the host checks it against the keyboard. */
  followWrite?(): void;
}

export interface DocumentEditorProps {
  /** The document; undefined = none yet: the first save creates one and hangs it on `createFor`. */
  documentId: Id | undefined;
  /** Item a new document is created for (the details of an item without a document). */
  createFor?: Id;
  variant: DocumentVariant;
  /** Controlled mode (the details show the switch in their section row); without it the editor shows its own switch. */
  mode?: DocMode;
  onModeChange?: (mode: DocMode) => void;
  /** Without a host the scroll position stays untouched when switching. */
  scrollHost?: DocScrollHost;
  /**
   * false: do not show the content yet (r12s/p08, the details panel is still gliding open) – a skeleton of the write state
   * (toolbar row and field at their final size) stands meanwhile, so nothing below moves when the content arrives (P08-B11).
   */
  ready?: boolean;
  /**
   * Raised to open the writing with the caret in the text (r12c/p16a: double click or Enter on a library row, a new document) –
   * also when the document is still loading. The value at mount asks nothing.
   */
  writeRequest?: number;
  /**
   * r13-g10 (R13-K5-D12, V411): the editor fills its host's rest (`flexGrow`), and a tap on the free area below the read
   * text writes at its end, as in Apple Notes (the library's pane and the route doc/[id]); while writing the area does nothing.
   */
  fillTail?: boolean;
  /**
   * Open in writing with the caret in the text right from the mount, whatever the text (r12c/p17b: a note written in place on
   * its pinboard card – a document with text would otherwise open in reading).
   */
  startWriting?: boolean;
  /**
   * With `startWriting`: the caret's place in the text (r13-u1: where the note was double-clicked); default the end. r13-u3: read
   * again with every new `writeRequest` (a second click or a double click on the card that writes already).
   */
  startCaret?: number;
  /** r13-u3 (U-E8 „Doppelklick (Wort)“): with `startCaret` the word around it is marked. */
  startWord?: boolean;
  /**
   * The face its text reads and writes in (R13-U14-B5: a pinboard note in the UI face like on its card; default serif). r13-ms1:
   * the reader and the field alike – a note on the route doc/[id] read in serif and wrote in serif, on its card in the UI face.
   */
  family?: 'serif' | 'ui';
  /**
   * r13-u3: the field without a frame of its own and at least one line high (a text written in its pinboard card – its text where
   * the reader stood); its toolbar drawn by the host (`fieldHandle` runs it).
   */
  bareField?: boolean;
  /** r13-u3: the field's handle (null when it goes) for a host that draws the toolbar elsewhere (bareField). */
  onFieldHandle?: (handle: MarkdownFieldHandle | null) => void;
  /**
   * r13-u3 requirement 2 (a document written in its pinboard card): the field grows with its text up to this height, then scrolls
   * inside; without it the field grows with its text (the host scrolls).
   */
  fieldMaxHeight?: number;
  /**
   * r13-g1 (G1-E1; a text written in its pinboard card): the field is at least this high – it fills a card of fixed height, or the
   * card's height when its writing began (writeFieldBounds); without it one line (bareField) or the variant's least height.
   */
  fieldMinHeight?: number;
  /** Strg/Cmd+E with the focus on the page itself switches this editor (the page variant of the visible view). Default: variant 'page'. */
  primary?: boolean;
  /**
   * Web: the editor is the panel of a row of document tabs (the details' chips, P16B1-B5) – its id (the chips' aria-controls) and
   * the id of the active chip that names it (aria-labelledby).
   */
  tabPanel?: { id: string; labelledBy: string | undefined };
  /**
   * r13-g10 (G10-E1 to E4): one field without a switch (the details) – reading at rest, a click writes, Esc or a click away reads
   * (an empty document too), the read card's frame in both states, the toolbar only while writing; uncontrolled (no `mode`).
   */
  oneField?: boolean;
}

/** Web: `data-docpending="1"` on the skeleton while the document is not loaded yet (tests). */
const PENDING_MARK = (Platform.OS === 'web' ? { dataSet: { docpending: '1' } } : {}) as object;
/** Web: `data-docstate` on the editor – 'read' | 'write' (tests). */
const stateMark = (mode: DocMode) => (Platform.OS === 'web' ? { dataSet: { docstate: mode } } : {}) as object;
/** Web: role, id and name of the editor as the panel of the details' document tabs (P16B1-B5); RN knows no aria-controls/ids there. */
const tabPanelMark = (p: DocumentEditorProps['tabPanel']) => (Platform.OS === 'web' && p ? { role: 'tabpanel', id: p.id, 'aria-labelledby': p.labelledBy } : {}) as object;
/** The toast when typing or pasting would pass DOCUMENT_SIZE (requirement 4 (d)). */
export const TOO_LARGE_TOAST = 'Dokument zu groß (höchstens 200 kB)';
/** The head shows the size from this share of DOCUMENT_SIZE on, and in `bad` from the second. */
const SIZE_SHOW = 0.8;
const SIZE_WARN = 0.95;

/** „160 / 200 kB“ (kB = 1000 bytes, as DOCUMENT_SIZE counts them). */
export function sizeLabel(bytes: number): string {
  return `${Math.floor(bytes / 1000)} / ${Math.round(DOCUMENT_SIZE / 1000)} kB`;
}

/**
 * r13-s6: images in the text where they can be made smaller (web over a canvas, natively with expo-image-manipulator) – in the
 * details and on the page. r13-g15 (G15-E3): on the web also in a pinboard card written in place – a picture pasted or dropped
 * into its field goes into its text only, never also as an image card (the surface leaves what the field took); natively that
 * card keeps no image button (unchanged).
 */
const imagesIn = (variant: DocumentVariant) => canProcessImages && (variant !== 'card' || Platform.OS === 'web');

const AUTOSAVE_MS = 500;
/** Minimum height of the field per variant: the details as before, the page a screen's worth, the card a few lines. */
const FIELD_MIN_HEIGHT: Record<DocumentVariant, number> = { panel: 200, page: 360, card: 120 };
/** Height of the empty reading's click area (V330): two touch rows. */
const EMPTY_AREA_HEIGHT = 88;
/** This long after switching the scroll still follows further measurements (the renderer measures in steps). */
const ANCHOR_SETTLE_MS = 400;
/** r13-ms1: a place taken while the field still stood counts for a switch to reading this soon after it (a press's blur and click). */
const PRE_ANCHOR_FRESH_MS = 1500;
/** r13-ms1 (MS1-E2): room above the read text where the scroll cannot keep the caret's paragraph (web; natively the share stays). */
const ROOM_ABOVE = Platform.OS === 'web';
/** Web: the nearest ancestor of `el` that scrolls vertically (the pane's ScrollView). */
function scrollerOf(el: HTMLElement): HTMLElement | null {
  for (let n = el.parentElement; n; n = n.parentElement) {
    const o = getComputedStyle(n).overflowY;
    if ((o === 'auto' || o === 'scroll') && n.scrollHeight > n.clientHeight) return n;
  }
  return null;
}
/** Web: the read text shows the text cursor – a click writes there (U-E1). */
const READ_CURSOR = (Platform.OS === 'web' ? { cursor: 'text' } : {}) as object;
/** Web: `data-doctail="1"` on the free area below the text (R13-K5-D12; tests tap it). */
const TAIL_MARK = (Platform.OS === 'web' ? { dataSet: { doctail: '1' } } : {}) as object;
/** Web: `data-emptyread` on the empty reading's click area (tests). */
const EMPTY_MARK = (Platform.OS === 'web' ? { dataSet: { emptyread: '' } } : {}) as object;

type HoverState = PressableStateCallbackType & { hovered?: boolean };

/** Where a click on the read text asked for the caret, and the clicked point's distance from the read area's top (px). */
interface WriteAt {
  caret: number;
  offsetY: number | undefined;
  /** r13-u3 (U-E8): the word around the caret marked (a double click on a pinboard card's text). */
  word?: boolean;
  /** R13-U1-B1: the field's own selection again (its end) and the page stays (the switch's „Schreiben“ while writing). */
  end?: number;
  keepScroll?: boolean;
  /**
   * The scroll offset at the click on the read text, read before the switch's commit: near the end of the scroll range a field
   * shorter than the read card for its first frame pulls the offset back, and the clicked line was kept that much too low.
   */
  scrollY?: number;
}

/** Web: the press began on the view switch (R13-U2-B6, BM-11: leaving the view keeps its place, also the writing). */
const onViewSwitch = (el: Element | null) => !!el?.closest?.('[data-viewswitch]');
/** Web: the element lies in a view that is no longer shown (src/app/(tabs)/_layout.tsx: data-tabscene). */
const inHiddenView = (node: unknown) => !!(node as Element | null)?.closest?.('[data-tabscene="hidden"]');

/** Remembered place when switching: share of the document and the screen height it shall appear at again. */
interface Anchor {
  fraction: number;
  screenY: number;
  line: number;
  until: number;
  /** r13-u14: the offset whose line shall stand at `screenY` – the styled field says exactly where it draws it. */
  caret?: number;
}

/** What this instance knows of its document: the revision it shows and the text it last saved or loaded. */
interface Known {
  id: Id | undefined;
  revision: number | undefined;
  saved: string;
}

/**
 * The empty reading (no text yet, V330): a quiet area in the field's frame that writes on a click or tap – the whole area, not
 * only a switch to look for.
 */
function EmptyRead({ theme, label, onPress, field = false, lineHeight }: { theme: Theme; label: string; onPress: () => void; field?: boolean; lineHeight: number }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel="Dokument schreiben"
      style={({ hovered, pressed }: HoverState) => [
        // r13-g10 (G10-E2/E3): in one field the read card's frame, the label on the line where the text will start
        field ? styles.emptyField : styles.emptyArea,
        { borderColor: field ? theme.c.border : theme.c.controlEdge, backgroundColor: pressed ? theme.c.hover2 : hovered ? theme.c.hover1 : theme.c.surface },
        READ_CURSOR,
      ]}
      {...EMPTY_MARK}
    >
      {/* R13-G10-B2: the label's own line height (a narrow panel wraps it); in one field its first line centred on the field's
          first line (the text's line height) – a margin above, not a taller line */}
      <Text style={{ color: theme.c.muted, fontFamily: FONT.ui, fontSize: TYPE.chip, lineHeight: LINE.chip, marginTop: field ? Math.max(0, (lineHeight - LINE.chip) / 2) : 0 }}>{label}</Text>
    </Pressable>
  );
}

/**
 * R13-G10-B3 (web, one field): the read card as a tab stop – a named group (its text stays readable for assistive technology,
 * unlike a button's), Enter on the card itself (not on a checkbox or link in it) writes.
 */
function readStopProps(write: () => void): object {
  return {
    tabIndex: 0,
    role: 'group',
    'aria-label': READ_STOP_LABEL,
    onKeyDown: (e: { key: string; target: unknown; currentTarget: unknown; repeat?: boolean; ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean; shiftKey?: boolean; preventDefault: () => void }) => {
      if (e.key !== 'Enter' || e.target !== e.currentTarget || e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      e.preventDefault();
      write();
    },
  };
}
/** The read card's name as a tab stop (R13-G10-B3). */
export const READ_STOP_LABEL = 'Dokument – Enter schreibt';

/** Web: `data-readcard` on the read card – 'hidden' until its reader has content, then 'shown' (tests). */
const readCardMark = (hidden: boolean) => (Platform.OS === 'web' ? { dataSet: { readcard: hidden ? 'hidden' : 'shown' } } : {}) as object;

/**
 * The read card (r12fs/fs9, V292b): web renders the reader only once its parser has answered (md4c as WASM, a promise; until
 * then the renderer draws nothing) – so the card stays invisible (opacity 0, out of assistive tech and hit testing) until the
 * reader reports a height, and no frame shows an empty card. One state change per mount, none per frame; a reader that never
 * reports a height shows its card after READ_PREPARE_MAX_MS. Natively the reader lays out in its first commit: shown at once.
 * `onContent` gets every layout of the reader with a height (the write frame's hand-over, preparingRead).
 */
function ReadCard({ style, onContent, onShown, children }: { style: StyleProp<ViewStyle>; onContent: (e: LayoutChangeEvent) => void; onShown?: () => void; children: ReactNode }) {
  const [hidden, setHidden] = useState(READ_RENDERS_LATE);
  const inner = useRef<View>(null);
  const reveal = useCallback(() => setHidden(false), []);
  // web: in the frame the content arrives (onLayout below comes a frame later and stays the fallback)
  useRevealOnContent(inner, hidden, reveal);
  // R13-U1-B2: the card shown – still before that frame's paint (the reveal is flushed in the observer): the host keeps its place
  const shown = useRef(onShown);
  useLayoutEffect(() => {
    shown.current = onShown;
  });
  useLayoutEffect(() => {
    if (!hidden) shown.current?.();
  }, [hidden]);
  useEffect(() => {
    if (!hidden) return;
    const t = setTimeout(() => setHidden(false), READ_PREPARE_MAX_MS);
    return () => clearTimeout(t);
  }, [hidden]);
  // always a handler: react-native-web observes a view only when it has one at mount
  const onLayout = (e: LayoutChangeEvent) => {
    if (e.nativeEvent.layout.height <= 0) return;
    if (hidden) setHidden(false);
    onContent(e);
  };
  return (
    <View style={[style, hidden && READ_CARD_HIDDEN]} {...(hidden ? { 'aria-hidden': true } : {})} {...readCardMark(hidden)}>
      <View ref={inner} onLayout={onLayout}>
        {children}
      </View>
    </View>
  );
}

/** A small text button of the head (retry, discard): 44 px hit area at touch. */
function HeadButton({ theme, label, onPress }: { theme: Theme; label: string; onPress: () => void }) {
  const min = controlSize(28, isTouchPointer());
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} hitSlop={4} style={({ pressed }) => [styles.headBtn, { minHeight: min, borderColor: theme.c.controlBorder, backgroundColor: pressed ? theme.c.hover2 : theme.c.controlBg }]}>
      <Text style={{ fontFamily: FONT.uiSemibold, fontSize: TYPE.chip, lineHeight: LINE.chip, color: theme.c.ink }}>{label}</Text>
    </Pressable>
  );
}

export function DocumentEditor({ documentId, createFor, variant, mode: controlledMode, onModeChange, scrollHost, ready = true, writeRequest, fillTail = false, startWriting = false, startCaret, startWord = false, family, bareField = false, onFieldHandle, fieldMinHeight, fieldMaxHeight, primary = variant === 'page', tabPanel, oneField = false }: DocumentEditorProps) {
  useRenderProbe('DocumentEditor');
  const theme = useTheme();
  const instanceKey = useId();
  // r13-u3: a field without a frame (a pinboard card) is one line high at least – the card keeps its size when the writing starts
  // r13-g10: one field is at least the empty area's height and grows with its text (G10 requirement 1)
  const minHeight = Math.max(bareField ? READER_STEPS[variant].read : oneField ? EMPTY_AREA_HEIGHT : FIELD_MIN_HEIGHT[variant], fieldMinHeight ?? 0);
  // a document this instance created (until the host passes its id)
  const [createdId, setCreatedId] = useState<Id | undefined>(undefined);
  const docId = documentId ?? createdId;
  // starts in writing: the frame stands until the content is there; a document with text turns to reading once the read card
  // has its content (P08-B11 rest: one change, frame → card)
  // r13-g10: one field starts in reading (G10-E3); its frame stands until the content is there (G10-E4)
  const [innerMode, setInnerMode] = useState<DocMode>(oneField ? 'read' : 'write');
  const mode = controlledMode ?? innerMode;
  // r13-u3: a writer without a frame that starts at once (a pinboard card) takes the preloaded text in its first render – no
  // skeleton (toolbar and field) for a frame, the card keeps its size and the text its place (R13-U3-B1); an unsaved draft and a
  // text not preloaded go the usual way
  const [first] = useState(() => {
    if (!startWriting || !bareField || !documentId || !ready) return undefined;
    const s = useAppStore.getState();
    return s.unsavedDrafts.has(documentId) ? undefined : s.peekDocument(documentId);
  });
  const [text, setText] = useState(first?.markdown ?? '');
  // width of the editor (R13-S6-B1: the toolbar's rows are balanced at it)
  const [wrapWidth, setWrapWidth] = useState(0);
  /** r14-gl7 Nachbesserung (R14-GL7-B4): the width last laid out – one field takes it only once ready (onWrapLayout). */
  const seenWrapWidth = useRef(0);
  // which document the text belongs to ('' = none): until it is the current id, the skeleton stands
  const [loadedFor, setLoadedFor] = useState<string | null>(first && documentId ? documentId : null);
  const loaded = loadedFor === (docId ?? '');
  // P08-B11 rest: from the write frame to the read card once the card has its content (web renders it asynchronously)
  const [preparingRead, setPreparingRead] = useState(false);
  // r13-g10 (one field, web): leaving the writing – the field stands until the read card has its content (prepared off-stage), then
  // both change in one commit: no frame without text, no content height that falls away under the scroll (G10-E2)
  const [leaving, setLeaving] = useState(false);
  /** R13-G10-B3: Esc ended the writing – the read card (or the empty area) takes the focus once it shows. */
  const focusReadAfter = useRef(false);
  /** r13-g10: the place to keep, taken while the field still stood (its ref is gone in the commit that reads). */
  const preAnchor = useRef<Anchor | null | undefined>(undefined);
  /** r13-ms1: when it was taken – a place taken at a blur counts only for a switch right after it (the host's „Lesen“). */
  const preAnchorAt = useRef(0);
  const takeAnchorNow = () => {
    // R13-MS1-B1: only while the field stands – Strg+E removes the still focused field in the commit that reads, its blur comes
    // after the field's handle went and would put the fallback (the top of the visible part) over the caret's place taken before
    if (!fieldRef.current) return;
    preAnchor.current = captureAnchor('write');
    preAnchorAt.current = Date.now();
  };
  const fieldRef = useRef<MarkdownFieldHandle>(null);
  /** The field's handle, also to the host that draws its toolbar (r13-u3 `fieldHandle`). */
  const setFieldRef = useCallback(
    (h: MarkdownFieldHandle | null) => {
      fieldRef.current = h;
      onFieldHandle?.(h);
    },
    [onFieldHandle],
  );
  /** The read area (the tap on the read text). */
  const readRef = useRef<View>(null);
  const known = useRef<Known>(first ? { id: first.id, revision: first.updatedAt, saved: first.markdown } : { id: undefined, revision: undefined, saved: '' });
  /** Pending autosave: the document it belongs to (undefined = to be created) and its text. */
  const pending = useRef<{ id: Id | undefined; markdown: string } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const geo = useRef({ wrapY: 0, bodyTop: 0, bodyH: 0 });
  /** r14-gf16: the writing field has the focus (its own focus and blur reports) – only then is there a place being written. */
  const fieldFocused = useRef(false);
  const anchor = useRef<Anchor | null>(null);
  const prevMode = useRef(mode);
  const createPending = useRef<Id | undefined>(undefined);
  const wrapRef = useRef<View>(null);
  /** A writing request waits for the document (show) or the field (focus effect). */
  const wantsWrite = useRef(startWriting);
  const lastWriteRequest = useRef(writeRequest);
  /** Where a click on the read text (or the start of a note written in place) put the caret; undefined = the end of the text. */
  const writeAt = useRef<WriteAt | undefined>(startWriting && startCaret !== undefined ? { caret: startCaret, offsetY: undefined, word: startWord } : undefined);
  /** Natively: when a task was last ticked in the reader (its tap must not write as well). */
  const lastTaskAt = useRef(0);
  /** The text, mode and mode setter of the last render (a click away turns to reading after its click, afterPress). */
  const latest = useRef<{ text: string; mode: DocMode; toRead: () => void }>({ text: '', mode: 'write', toRead: () => {} });
  /** R13-U1-B1: counts the writing requests – one during a press that took the focus is no click away (the switch's „Schreiben“). */
  const writeAsks = useRef(0);

  const exists = useAppStore((s) => (docId ? s.docIndex.has(docId) : false));
  const elsewhere = useAppStore((s) => !!docId && s.documentWriter?.docId === docId && s.documentWriter.instanceKey !== instanceKey);
  const unsaved = useAppStore((s) => (docId ? s.unsavedDrafts.get(docId) : undefined));

  const setMode = useCallback(
    (m: DocMode) => {
      setInnerMode(m);
      onModeChange?.(m);
    },
    [onModeChange],
  );

  /** Writes a pending text: into its document, or creates the document (first save without one). */
  const write = useCallback(
    (p: { id: Id | undefined; markdown: string }) => {
      const s = useAppStore.getState();
      if (p.id === undefined) {
        if (!createFor || p.markdown === '') return;
        const id = createPending.current ?? newId();
        createPending.current = id;
        known.current = { id, revision: undefined, saved: p.markdown };
        // the same instance keeps writing into it: shown as loaded at once (no skeleton in between)
        setCreatedId(id);
        setLoadedFor(id);
        void s.createDocument({ id, kind: 'document', markdown: p.markdown, linkTo: createFor, quiet: true }).then((created) => {
          if (created === undefined) s.showToast('Dokument nicht angelegt');
        });
        return;
      }
      if (known.current.id === p.id) known.current = { ...known.current, saved: p.markdown };
      void s.saveDocumentText(p.id, p.markdown, known.current.id === p.id ? known.current.revision : undefined).then((result) => {
        if (!result.ok && result.reason === 'missing') useAppStore.getState().showToast('Dokument wurde inzwischen gelöscht – der Text ist nicht gespeichert');
      });
    },
    [createFor],
  );

  /** Pending autosave out at once, timer cleared. */
  const flush = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const p = pending.current;
    pending.current = null;
    if (p) write(p);
  }, [write]);

  const claimWriter = useCallback(() => {
    if (docId) useAppStore.getState().claimDocumentWriter(docId, instanceKey, flush);
  }, [docId, instanceKey, flush]);

  // the instance that typed a new document writes it (other instances of the item's details read along)
  const claimCreated = useEffectEvent(() => {
    if (createdId && docId === createdId && mode === 'write') claimWriter();
  });
  useEffect(() => {
    if (createdId) claimCreated();
  }, [createdId]);

  // P15B-B3: the document this instance created is taken back (undo of „Dokument angelegt“, a deletion): the instance lets go of
  // it – an item without a document again, the field empty (the load effect shows it), the next input creates a NEW document; redo
  // brings the old one back over the host's id. Only once it stood in the index: before that its creation may still wait in the
  // write chain. A draft still pending goes out first (P15B-B8): the document is gone, the store answers 'missing' and the toast
  // says the text is not saved – as for every other document, never dropped without a word.
  const dropCreated = useEffectEvent((id: Id) => {
    if (createdId !== id) return;
    createPending.current = undefined;
    if (pending.current?.id === id) flush();
    if (known.current.id === id) known.current = { id: undefined, revision: undefined, saved: '' };
    setCreatedId(undefined);
  });
  useEffect(() => {
    if (!createdId) return;
    let seen = false;
    const check = (index: ReadonlyMap<Id, unknown>) => {
      if (index.has(createdId)) seen = true;
      else if (seen) dropCreated(createdId);
    };
    check(useAppStore.getState().docIndex);
    // one comparison per store change, no render (L-04)
    return useAppStore.subscribe((s, prev) => {
      if (s.docIndex !== prev.docIndex) check(s.docIndex);
    });
  }, [createdId]);

  const show = useEffectEvent((id: Id | undefined, doc: Document | undefined) => {
    const draft = id ? useAppStore.getState().unsavedDrafts.get(id) : undefined;
    known.current = { id, revision: doc?.updatedAt, saved: doc?.markdown ?? '' };
    // a draft that could not be saved is offered again (requirement 4 (d)): it stands in the field, „Erneut versuchen“ above
    const shown = draft ?? doc?.markdown ?? '';
    if (draft !== undefined) pending.current = null;
    setLeaving(false);
    setText(shown);
    setLoadedFor(id ?? '');
    fieldRef.current?.setSelection(null);
    // a document with text reads, an empty one (or an offered draft) writes; web: the read card comes once it has its content.
    // Every other way ends a read card still being prepared for the previous content (P15B-B9: an undo right after a redo would
    // otherwise finish that card with the empty text and end in reading „Noch kein Dokument“ instead of the empty field).
    // a writing request (library) goes straight into writing, whatever the text
    if (wantsWrite.current) {
      setPreparingRead(false);
      setMode('write');
      return;
    }
    // r13-g10: one field reads from the start – its first card is prepared behind the frame too (G10-E4: one change, frame →
    // card); a later document (a chip) reads as the switch's reading always did
    if (doc?.markdown && draft === undefined && (mode !== 'read' || (oneField && loadedFor === null)) && READ_RENDERS_LATE) {
      setPreparingRead(true);
      return;
    }
    setPreparingRead(false);
    // r13-g10 (G10-E3): one field reads without text too (the empty area); an offered draft stands in the field
    setMode((doc?.markdown || oneField) && draft === undefined ? 'read' : 'write');
  });

  // r14-gl7 Nachbesserung (R14-GL7-B4): the width laid out before `ready` (onWrapLayout held it back), in the same render as the
  // load's state below (one flush of effects, one render)
  useEffect(() => {
    if (ready && seenWrapWidth.current > 0) setWrapWidth(seenWrapWidth.current);
  }, [ready]);

  // load the document (from the preload store in the same commit when it is there), keep it in the store while shown
  useEffect(() => {
    if (!ready) return;
    const s = useAppStore.getState();
    if (!docId) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- no document (yet): the field shows empty at once; the host's id may change to undefined (its document deleted)
      show(undefined, undefined);
      // unmount before the first autosave: the text still creates its document
      return () => flush();
    }
    const release = s.retainDocument(docId);
    let alive = true;
    // continuing a document this instance just created: nothing to load
    if (known.current.id !== docId) {
      const peek = s.peekDocument(docId);
      if (peek) show(docId, peek);
      else
        void s.preloadDocument(docId).then(
          (d) => {
            if (alive) show(docId, d);
          },
          // R14-WN3-B5: a read that fails (the database closed by another tab's lift) shows nothing – never an empty field
          () => undefined,
        );
    }
    return () => {
      alive = false;
      // switch or unmount: the pending text belongs to this document – out now, never into the next one; an unsaved draft
      // is tried once more (requirement 4 (d))
      const st = useAppStore.getState();
      const draft = st.unsavedDrafts.get(docId);
      if (!pending.current && draft !== undefined) pending.current = { id: docId, markdown: draft };
      flush();
      st.endTextSession(docId, 'switch');
      st.releaseDocumentWriter(docId, instanceKey);
      release();
    };
  }, [docId, ready, flush, instanceKey]);

  // App pause or hidden tab: pending text out at once, not after the paused timer
  useEffect(() => onPause(flush), [flush]);
  // r14-wn3 Nachbesserung (R14-WN3-B1): the field is an open draft like a title (ui/state/openDrafts.ts) – another tab lifting the
  // database (saveBeforeLift), the last sync run and a version switch write the pending text at once; the field stays open. Before,
  // text typed in the last 500 ms before a lift in a visible tab was lost without a word (only onPause and unmount flushed it).
  useEffect(() => registerOpenDraft(flush), [flush]);

  // (a) live: a revision this instance did not write brings its text along
  const follow = useEffectEvent((rev: number) => {
    if (!docId || known.current.id !== docId || known.current.revision === rev) return;
    const adopt = (d: Document | undefined) => {
      if (!d || known.current.id !== docId) return;
      const st = useAppStore.getState();
      if (d.updatedAt !== st.docIndex.get(docId)?.updatedAt) return; // superseded meanwhile
      // a save of ours failed (the index went back to the stored row): the draft stays in the field, never the older text
      if (st.unsavedDrafts.has(docId)) return;
      if (d.markdown === known.current.saved) {
        known.current = { ...known.current, revision: d.updatedAt }; // our own save
        return;
      }
      // a draft still pending goes out first – the store keeps it (same session) or sets it below as a conflict copy (sync)
      if (pending.current) {
        flush();
        return;
      }
      known.current = { id: docId, revision: d.updatedAt, saved: d.markdown };
      setText(d.markdown);
    };
    const s = useAppStore.getState();
    const peek = s.peekDocument(docId);
    if (peek) adopt(peek);
    // R14-WN3-B5: a failed save after another tab's lift sets the index back and leads here – the read fails on the closed
    // database; the field keeps its text (the draft stands under „Nicht gespeichert“), no unhandled rejection
    else void s.preloadDocument(docId).then(adopt, () => undefined);
  });

  // (b) another instance writes this document: save, then read along
  const yieldWriting = useEffectEvent(() => {
    flush();
    if (mode === 'write') toRead();
  });

  // one listener on the store, comparing two fields of this document (L-04: a save of another document costs a comparison, no
  // render; the instance's own saves do not render it either)
  useEffect(() => {
    if (!docId || !loaded) return;
    // a revision written between the load and this subscription; a writer elsewhere already at work
    void Promise.resolve().then(() => {
      const st = useAppStore.getState();
      const rev = st.docIndex.get(docId)?.updatedAt;
      if (rev !== undefined) follow(rev);
      if (st.documentWriter?.docId === docId && st.documentWriter.instanceKey !== instanceKey) yieldWriting();
    });
    return useAppStore.subscribe((s, prev) => {
      const rev = s.docIndex.get(docId)?.updatedAt;
      if (rev !== undefined && rev !== prev.docIndex.get(docId)?.updatedAt) follow(rev);
      const w = s.documentWriter;
      if (w !== prev.documentWriter && w?.docId === docId && w.instanceKey !== instanceKey) yieldWriting();
    });
  }, [docId, loaded, instanceKey]);

  // the read card off-stage has its content: show it and switch the segment in the same commit – only while it still belongs to a
  // document: a layout report of a card whose document went meanwhile (an undo right after a redo, P15B-B9) can arrive after
  // show() has turned to the empty field; it must not finish that card into reading „Noch kein Dokument“ (r12fs/fs8: the busier
  // details made that late report likely under load)
  const finishRead = () => {
    // r13-g10: leaving the writing – the caret's place while the field still stands, then field → card in one commit
    if (leaving) {
      takeAnchorNow();
      setLeaving(false);
      setMode('read');
      return;
    }
    if (known.current.id === undefined) return;
    setPreparingRead(false);
    setMode('read');
  };
  const onReaderLayout = (e: LayoutChangeEvent) => {
    if ((preparingRead || leaving) && e.nativeEvent.layout.height > 0) finishRead();
  };
  const finishReadLate = useEffectEvent(() => finishRead());
  useEffect(() => {
    if (!preparingRead && !leaving) return;
    const t = setTimeout(() => finishReadLate(), READ_PREPARE_MAX_MS);
    return () => clearTimeout(t);
  }, [preparingRead, leaving]);

  /**
   * Web: the read area's place in the editor from the DOM. Its layout report is not to be relied on there: the read card is
   * prepared off-stage and RN-Web only reports layouts of views that had a handler at their mount and changed their size.
   */
  const readGeometryNow = useCallback(() => {
    if (Platform.OS !== 'web') return;
    const read = readRef.current as unknown as HTMLElement | null;
    const wrap = wrapRef.current as unknown as HTMLElement | null;
    if (!read?.getBoundingClientRect || !wrap?.getBoundingClientRect) return;
    const r = read.getBoundingClientRect();
    geo.current.bodyTop = r.top - wrap.getBoundingClientRect().top;
    geo.current.bodyH = r.height;
  }, []);

  /**
   * The editor's top in the scroll content: r13-g10 (web) from the DOM, else the section's top and the editor's place in it (their
   * layout reports; RN-Web reports only size changes, so a section above that changed its height left them behind).
   */
  const editorTop = (m: { sectionTop: number }) => scrollHost?.contentTop?.(wrapRef.current) ?? m.sectionTop + geo.current.wrapY;

  // r14-gf16 (Auftrag runde14-1.0.1 GF16 requirement 2, Systemanalyse Z-3): natively the host (the files' pane) keeps the place being
  // written above the on-screen keyboard down to the last line – the caret's band in its scroll content: the field's place and
  // height from their layout reports, the caret's line as a share of the text (core/layout/keyboardReveal caretShare; exact at the
  // end of the text, where one writes on). Registered while writing (the web: the browser keeps its caret in view itself).
  const writePlaceNow = useRef<() => ContentBand | undefined>(() => undefined);
  useLayoutEffect(() => {
    writePlaceNow.current = () => {
      if (!scrollHost || !fieldFocused.current || mode !== 'write') return undefined;
      const g = geo.current;
      if (g.bodyH <= 0) return undefined;
      const sel = fieldRef.current?.selection();
      // R14-GF16-B1: each logical line weighted by the rows it wraps into at the field's text width (its frame's inset each side)
      const perLine = wrapWidth > 0 ? charsPerLineAt(wrapWidth - 2 * (oneField ? FIELD_TEXT_INSET_CARD : FIELD_TEXT_INSET), TYPE.input) : undefined;
      const share = caretShare(text, sel ? sel.end : text.length, perLine);
      return caretBand(editorTop(scrollHost.metrics()) + g.bodyTop, g.bodyH, oneField ? EMPTY_LINE_TOP : FIELD_TEXT_PAD, share, LINE.input);
    };
  });
  useEffect(() => {
    if (Platform.OS === 'web' || !scrollHost?.writePlace || mode !== 'write') return;
    scrollHost.writePlace(() => writePlaceNow.current());
    return () => scrollHost.writePlace?.(null);
  }, [scrollHost, mode]);
  /** r14-gf16: natively, the place being written moved – the host checks it against the keyboard (the web keeps its caret itself). */
  const followWrite = () => {
    if (Platform.OS !== 'web' && mode === 'write' && fieldFocused.current) scrollHost?.followWrite?.();
  };

  /** Place to keep on screen after switching (with the geometry of the OLD mode). */
  const captureAnchor = (from: DocMode): Anchor | null => {
    if (!scrollHost) return null;
    const g = geo.current;
    if (g.bodyH <= 0) return null;
    const m = scrollHost.metrics();
    const top = editorTop(m) + g.bodyTop;
    const lines = lineCount(text);
    const sel = fieldRef.current?.selection();
    if (from === 'write' && sel) {
      const line = lineAtOffset(text, sel.start);
      const fraction = line / lines;
      // the styled field knows where it draws the caret's line (r13-u14); else a share of the height
      const screenY = top + (fieldRef.current?.lineY?.(sel.start) ?? fraction * g.bodyH) - m.y;
      // r13-g10: with the caret – the read text names its line on the way back (web, renderedLineY); r13-ms1 (MS1-E2): in every
      // variant, not only in one field (the files' pane kept the share of the text: up to 72 px off)
      if (screenY >= 0 && screenY < m.viewport) return { fraction, screenY, line, until: 0, caret: sel.start };
    }
    // a click on the read text (U-E1): its line stays at the clicked height
    const tap = writeAt.current;
    if (from === 'read' && tap?.offsetY !== undefined) {
      const line = lineAtOffset(text, tap.caret);
      // the offset of the click's moment (WriteAt.scrollY): this commit may have pulled it back already
      const screenY = top + tap.offsetY - (tap.scrollY ?? m.y);
      if (screenY >= 0 && screenY < m.viewport) return { fraction: line / lines, screenY, line, until: 0, caret: tap.caret };
    }
    const rel = m.y - top;
    if (rel <= 0 || rel >= g.bodyH) return null;
    const fraction = rel / g.bodyH;
    return { fraction, screenY: 0, line: Math.floor(fraction * lines), until: 0 };
  };

  const onModeSwitch = useEffectEvent((from: DocMode, to: DocMode) => {
    // r13-g10: into reading, one field took its place while the field still stood (toRead, finishRead)
    const fresh = Date.now() - preAnchorAt.current <= PRE_ANCHOR_FRESH_MS;
    const taken = from === 'write' && preAnchor.current !== undefined && fresh ? preAnchor.current : undefined;
    preAnchor.current = undefined;
    const a = taken !== undefined ? taken : captureAnchor(from);
    anchor.current = a;
    if (to === 'write') {
      // the place for the toolbar's next insert: where the click asked, else the paragraph kept on screen
      const tap = writeAt.current;
      const offset = tap ? tap.caret : a ? paragraphStartOffset(text, a.line) : undefined;
      if (offset !== undefined) fieldRef.current?.setSelection({ start: offset, end: offset });
    }
    // going into writing makes this instance the writer (the others of the document turn to reading); leaving it saves, ends the
    // editing session (one undo entry for it) and hands the role back
    if (to === 'write') claimWriter();
    if (from === 'write' && to === 'read') {
      flush();
      if (docId) {
        useAppStore.getState().endTextSession(docId, 'blur');
        useAppStore.getState().releaseDocumentWriter(docId, instanceKey);
      }
    }
  });


  // a writing request (r12c/p16a): into writing at once when the document stands, else when it arrives (show)
  const [focusTick, setFocusTick] = useState(0);
  const requestWrite = useEffectEvent(() => {
    writeAsks.current += 1;
    // r13-u3: a writing that asks again (a pinboard card clicked a second time or double-clicked) brings its own caret or word
    if (startWriting && startCaret !== undefined) writeAt.current = { caret: startCaret, offsetY: undefined, word: startWord };
    // R13-U1-B1: „Schreiben“ again while writing (the switch's active segment): the field gets the focus back with its own
    // selection, the page stays – no jump to the end of the text
    else if (mode === 'write' && loaded && ready && !preparingRead) {
      const sel = fieldRef.current?.selection();
      if (sel) writeAt.current = { caret: sel.start, end: sel.end, offsetY: undefined, keepScroll: true };
    }
    wantsWrite.current = true;
    // r13-g10: a document from the preload store was shown earlier in this very commit (the load effect runs first – a new
    // document of „Neues Dokument“) – its render has not come yet, but it stands; one field read it, so the request must switch
    const shownNow = docId !== undefined && known.current.id === docId;
    if (!(loaded || shownNow) || !ready) return;
    setPreparingRead(false);
    setLeaving(false);
    setMode('write');
    // already writing: the focus effect runs once more for the field
    setFocusTick((n) => n + 1);
  });
  useEffect(() => {
    if (writeRequest === undefined || writeRequest === lastWriteRequest.current) return;
    lastWriteRequest.current = writeRequest;
    requestWrite();
  }, [writeRequest]);

  // the field of a writing request takes the focus once it stands, the caret where the click asked or at the end of the text; after
  // a click on the read text the page stays (the anchor keeps the clicked line at its height)
  const framedNow = !ready || !loaded || preparingRead;
  useEffect(() => {
    if (!wantsWrite.current || mode !== 'write' || framedNow) return;
    wantsWrite.current = false;
    const at = writeAt.current;
    writeAt.current = undefined;
    // r13-u3 (U-E8): a double click marks the word around its caret
    const word = at?.word ? wordRangeAt(text, at.caret) : undefined;
    fieldRef.current?.focusAt(word?.start ?? at?.caret ?? text.length, word?.end ?? at?.end, (at?.offsetY !== undefined && !!scrollHost) || !!at?.keepScroll);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the text at the moment the field stands; typing later moves nothing
  }, [mode, framedNow, focusTick]);

  /**
   * r13-g10 (one field, web): the editor keeps its place on screen while it writes, when the host inserts or removes something
   * above it – the first save of an item without documents makes its document, and the details put the chip row above the field
   * (requirement 3: the row only with documents). Without this the field slid 40 px down under the pointer half a second after
   * the first key (a press on the toolbar lost its click). The editor's top in the scroll content is compared when the document
   * changes (scroll anchoring: a scroll by the user leaves it unchanged); only these commits, never per key.
   */
  const placeTop = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (!oneField || !scrollHost?.contentTop || mode !== 'write' || framedNow) {
      placeTop.current = null;
      return;
    }
    const top = scrollHost.contentTop(wrapRef.current);
    if (top === undefined) return;
    const was = placeTop.current;
    placeTop.current = top;
    if (was === null || Math.abs(top - was) < 0.5) return;
    scrollHost.scrollTo(scrollHost.metrics().y + (top - was));
  }, [oneField, scrollHost, mode, framedNow, docId, documentId]);

  // R13-G10-B3: after Esc the read card (or the empty area) takes the focus once it stands
  useEffect(() => {
    if (!focusReadAfter.current || Platform.OS !== 'web' || mode !== 'read' || preparingRead || leaving) return;
    focusReadAfter.current = false;
    const el = readRef.current as unknown as HTMLElement | null;
    const target = text.trim() ? el : el?.querySelector?.<HTMLElement>('[role="button"]');
    target?.focus?.({ preventScroll: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per end of the writing; the text at that moment
  }, [mode, preparingRead, leaving]);

  // Strg/Cmd+E while reading (web): into writing with the caret in the text
  useModeKey(wrapRef, loaded && ready && !preparingRead && mode === 'read', primary, () => {
    wantsWrite.current = true;
    setMode('write');
  });

  /**
   * U-E1: into writing with the caret at `caret` (a click on the read text, the empty reading); `offsetY` keeps its line in place.
   * Like the switch it takes the writing over from another place that writes the document (one writer, C-E14 (b)).
   */
  const writeHere = (caret: number, offsetY: number | undefined) => {
    if (!loaded || !ready || preparingRead || mode !== 'read') return;
    readGeometryNow();
    writeAt.current = { caret: Math.max(0, Math.min(text.length, caret)), offsetY, scrollY: scrollHost?.metrics().y };
    wantsWrite.current = true;
    setMode('write');
    setFocusTick((n) => n + 1);
  };
  const onReadTap = (tap: WriteTap) => {
    const caret = (tap.point ? caretFromRendered(text, tap.point) : undefined) ?? caretFromFraction(text, tap.fraction);
    writeHere(caret, oneField ? (tap.lineY ?? tap.offsetY) : tap.offsetY);
  };
  const readTapProps = useTapToWrite(readRef, loaded && ready && !preparingRead && mode === 'read' && !!text.trim(), onReadTap, (since) => lastTaskAt.current >= since - 50);

  const onWrapLayout = (e: LayoutChangeEvent) => {
    geo.current.wrapY = e.nativeEvent.layout.y;
    // R13-S6-B1: the toolbar's rows are balanced at this width (a render only when the width changes)
    const width = Math.round(e.nativeEvent.layout.width);
    seenWrapWidth.current = width;
    // r14-gl7 Nachbesserung (R14-GL7-B4): one field before `ready` shows only its frame, nothing at this width – the width comes with
    // the render that makes it ready (the effect at `ready`), not in a render of its own while the panel glides open
    if ((ready || !oneField) && width !== wrapWidth) setWrapWidth(width);
  };

  /**
   * R13-U1-B2 (web): the body's place in the editor straight from the DOM – the read area (once its card shows content) or the
   * writing field (CodeMirror's host, the textarea) – measured from the editor's top like every other part of the anchor (the
   * field's layout report counts from the field's own box). false: nothing to measure yet (natively the layout reports it).
   */
  const bodyGeometryNow = (): boolean => {
    if (Platform.OS !== 'web') return false;
    const wrap = wrapRef.current as unknown as HTMLElement | null;
    if (!wrap?.querySelector) return false;
    const read = readRef.current as unknown as HTMLElement | null;
    const body = mode === 'read' ? (read?.querySelector('[data-readcard="hidden"]') ? null : read) : wrap.querySelector<HTMLElement>('[data-markdownfield] [data-markdowninput], [data-markdownfield] textarea');
    if (!body?.getBoundingClientRect) return false;
    const r = body.getBoundingClientRect();
    if (r.height <= 0) return false;
    geo.current.bodyTop = r.top - wrap.getBoundingClientRect().top;
    geo.current.bodyH = r.height;
    return true;
  };

  /** R13-U1-B2: the read card shows its content (before that frame's paint): the remembered place at once. */
  const onReadShown = () => {
    // r13-g10: one field swaps frame or field for the card in the frame its content arrives (the layout report comes a frame later)
    if (oneField && (preparingRead || leaving)) {
      finishRead();
      return;
    }
    if (!preparingRead && !leaving && bodyGeometryNow()) keepAnchor();
  };

  const onBodyLayout = (e: LayoutChangeEvent) => {
    if (!bodyGeometryNow()) {
      const { y, height } = e.nativeEvent.layout;
      geo.current.bodyTop = y;
      geo.current.bodyH = height;
    }
    keepAnchor();
    // r14-gf16: the field grew (a new line) – its last line stays above the keyboard
    followWrite();
  };

  /**
   * After switching, the remembered place stays at its screen height while the new body lays out (its layout, and the styled
   * field's own measuring, r13-u14): the clicked line exactly where the styled field draws it, else a share of the height.
   */
  const keepAnchor = () => {
    const a = anchor.current;
    const g = geo.current;
    if (!a || !scrollHost || g.bodyH <= 0) return;
    const now = Date.now();
    if (a.until === 0) a.until = now + ANCHOR_SETTLE_MS;
    else if (now > a.until) {
      anchor.current = null;
      return;
    }
    // r13-g10: back in reading the caret's line where the read text draws it (web), else a share of the height
    const lineY = a.caret === undefined ? undefined : mode === 'write' ? fieldRef.current?.lineY?.(a.caret) : renderedLineY(readRef.current, text, a.caret);
    // R13-U1-B2: the styled field has not drawn the clicked line yet – no scroll on an estimate (it jumped by hundreds of px); its
    // measuring follows before the frame is drawn and calls again (onGeometry)
    if (lineY === null) return;
    const m = scrollHost.metrics();
    const target = editorTop(m) + g.bodyTop + (lineY ?? a.fraction * g.bodyH) - a.screenY;
    // r13-ms1 (MS1-E2): reading at the top of the pane – what the scroll cannot do becomes room above the read text
    if (ROOM_ABOVE && !oneField && mode === 'read') {
      const next = anchorLift(target, lift.current);
      if (Math.abs(next.lift - lift.current) >= 0.5) setLift(next.lift);
      scrollHost.scrollTo(next.scrollY);
      return;
    }
    scrollHost.scrollTo(target);
  };

  /**
   * r13-ms1 (MS1-E2, web, outside one field): room above the read text. At the top of the files' pane (and the route doc/[id]) the
   * writing's toolbar pushed the text down, and no scroll takes that back on the way to reading: the read area keeps the push as
   * its top margin – the caret's paragraph stands where its writing line stood. Set on the DOM in the switch's commit (before the
   * paint, no render); it goes once the reader scrolled past it (the scroll takes it back in the same step, nothing moves) and with
   * the next writing (the toolbar stands there again).
   */
  const lift = useRef(0);
  const liftOff = useRef<(() => void) | null>(null);
  const dropLiftListener = () => {
    liftOff.current?.();
    liftOff.current = null;
  };
  const setLift = (px: number) => {
    const el = readRef.current as unknown as HTMLElement | null;
    if (!el?.style) return;
    lift.current = px;
    el.style.marginTop = px > 0 ? `${px}px` : '';
    if (px <= 0) {
      dropLiftListener();
      return;
    }
    if (liftOff.current) return;
    const scroller = scrollerOf(el);
    if (!scroller) return;
    const onScroll = () => {
      const back = liftScrolledPast(scroller.scrollTop, lift.current);
      if (back === undefined) return;
      setLift(0);
      scroller.scrollTop = back;
    };
    scroller.addEventListener('scroll', onScroll, { passive: true });
    liftOff.current = () => scroller.removeEventListener('scroll', onScroll);
  };
  useEffect(
    () => () => {
      liftOff.current?.();
      liftOff.current = null;
    },
    [],
  );
  /**
   * R13-U1-B2: right after a switch the new body stands in that commit (the field; the read card once it has content, ReadCard's
   * onShown) – the place is kept before the first paint, not a frame later from RN-Web's layout report.
   */
  const keepAnchorNow = useEffectEvent(() => {
    if (bodyGeometryNow()) keepAnchor();
  });

  // the switch read ↔ write (its anchor, the writer's role) – declared here, after what it keeps (no hook between them runs a layout
  // effect: the order of the layout effects is as before)
  useLayoutEffect(() => {
    const from = prevMode.current;
    if (from === mode) return;
    prevMode.current = mode;
    // r13-ms1: the room above the read text goes with it (the read area is gone; the toolbar stands there now)
    if (mode === 'write') {
      lift.current = 0;
      dropLiftListener();
    }
    onModeSwitch(from, mode);
    keepAnchorNow();
  }, [mode]);

  /** (d) over the limit (r13-u14: the styled field refuses before the change lands and calls this). */
  const tooLarge = () => useAppStore.getState().showToast(TOO_LARGE_TOAST);
  const onChange = (value: string) => {
    // (d) over the limit: refused, the text stays as it was (the controlled field shows the old value again)
    if (utf8Size(value) > DOCUMENT_SIZE) {
      tooLarge();
      setText((t) => t);
      return;
    }
    // R13-G16-B1: the switch's anchor holds the place only while the new body lays out – once the user writes, the field keeps its
    // caret in view itself (a line turned heading moved the field 1 px: the caret's glyph box in the heading is not where it was)
    anchor.current = null;
    setText(value);
    pending.current = { id: docId, markdown: value };
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(flush, AUTOSAVE_MS);
  };

  const images = imagesIn(variant);

  const onTask = (index: number, checked: boolean) => {
    lastTaskAt.current = Date.now();
    const next = toggleTaskItem(text, index, checked);
    setText(next);
    if (!docId) return;
    // a pending draft of this instance first; then the tick on the newest text (a writer elsewhere saves before)
    flush();
    known.current = { ...known.current, saved: next };
    void useAppStore.getState().toggleDocumentTask(docId, index, checked, text);
  };

  /**
   * Leaving the field: saved at once; a click away (U-E1 „Wegklicken = speichern und lesen“) reads – once that click has landed
   * (afterPress) – an empty document stays the field.
   */
  useLayoutEffect(() => {
    latest.current = { text, mode, toRead };
  });
  const onFieldBlur = (to: FieldBlur) => {
    fieldFocused.current = false;
    // r13-ms1 (MS1-E2): the caret's place while the field still stands – a press on the host's „Lesen“ (the files' pane, the
    // route) blurs it first and switches in the same press (PRE_ANCHOR_FRESH_MS)
    if (mode === 'write') takeAnchorNow();
    flush();
    if (docId) useAppStore.getState().endTextSession(docId, 'blur');
    if (to !== 'away') return;
    const asks = writeAsks.current;
    const writingDoc = docId;
    afterPress((pressedOn) => {
      // r13-u3: after the commit in which it happened – a field that has the focus again was not clicked away from (React gives
      // the focus back when a commit moved the field in the page: a pinboard card dragged while written in comes to the front)
      void Promise.resolve().then(() => {
        if (fieldRef.current?.hasFocus?.()) return;
        // R13-U1-B1: the press asked for writing (the switch's „Schreiben“ while writing) – the writing goes on
        if (writeAsks.current !== asks) return;
        // R13-U2-B6 (BM-11 „Dokument, Lesen/Schreiben bleiben“): leaving the view is no click away – the view keeps its place,
        // the writing included, for the return (the text is saved already). It hands the writer's role back meanwhile: no other
        // view shows „Wird an anderer Stelle bearbeitet“ for a view out of sight (one writer, C-E14 (b)); the field's next focus
        // claims it again, and another view that writes meanwhile turns this one to reading as ever
        if (onViewSwitch(pressedOn) || inHiddenView(wrapRef.current)) {
          if (writingDoc) useAppStore.getState().releaseDocumentWriter(writingDoc, instanceKey);
          return;
        }
        const now = latest.current;
        // r13-g10 (G10-E3): one field reads an empty document too (the empty area); elsewhere an empty document stays the field
        if ((now.text.trim() || oneField) && now.mode === 'write') now.toRead();
      });
    });
  };

  /** (c) Esc: save at once and end the writing – reading in place; the next Esc belongs to the layer above. */
  const onEscape = () => {
    // R13-G10-B3 (one field, web): the focus goes on to the read card – a tab stop where Enter writes again (not to <body>)
    if (oneField) focusReadAfter.current = true;
    flush();
    if (docId) {
      useAppStore.getState().endTextSession(docId, 'escape');
      useAppStore.getState().releaseDocumentWriter(docId, instanceKey);
    }
    toRead();
  };

  /**
   * Writing → reading. r13-g10, one field: the caret's place is taken while the field still stands (its ref goes in the commit that
   * reads); on the web the field stays until the read card has its content (leaving, finishRead) – the text does not blink or jump.
   */
  function toRead() {
    if (!oneField || mode !== 'write' || framedNow) {
      // r13-ms1 (MS1-E2): the caret's place while the field still stands, in every variant (in the commit that reads the field's
      // ref is gone – the files' pane fell back to the top of the visible part)
      if (mode === 'write' && !framedNow) takeAnchorNow();
      setMode('read');
      return;
    }
    if (READ_RENDERS_LATE && text.trim()) {
      setLeaving(true);
      return;
    }
    takeAnchorNow();
    setMode('read');
  }
  /** The field takes the focus: it writes (one writer); a leaving still under way stops (r13-g10). */
  const onFieldFocus = () => {
    fieldFocused.current = true;
    if (leaving) setLeaving(false);
    claimWriter();
    // r14-gf16: the keyboard may be up already (the title's Enter went on into the text)
    followWrite();
  };

  const retry = () => {
    if (!docId) return;
    pending.current = { id: docId, markdown: text };
    flush();
  };
  const discard = () => {
    if (!docId) return;
    const s = useAppStore.getState();
    s.discardUnsavedDraft(docId);
    pending.current = null;
    void s.preloadDocument(docId).then(
      (d) => {
        known.current = { id: docId, revision: d?.updatedAt, saved: d?.markdown ?? '' };
        setText(d?.markdown ?? '');
      },
      () => undefined, // R14-WN3-B5: the database is closed – the field keeps its text
    );
  };

  const size = useMemo(() => utf8Size(text), [text]);
  const sizeShown = size >= DOCUMENT_SIZE * SIZE_SHOW;
  const sizeWarn = size >= DOCUMENT_SIZE * SIZE_WARN;

  const reader = variant;
  const framed = !ready || !loaded || preparingRead;
  // the read area off-stage: prepared behind the frame (P08-B11) or behind the field (r13-g10, leaving)
  const offstage = preparingRead || leaving;
  const reading = offstage || (loaded && ready && mode === 'read');
  // R13-G10-B3 (one field, web): the read card with text is a tab stop – Enter writes at the end, Strg+E writes (useModeKey: the
  // focus is inside the editor); the empty area is a button of its own
  const readStop = Platform.OS === 'web' && oneField && !offstage && !!text.trim();
  const gone = !!docId && loaded && !exists && docId !== createdId;
  // V292a: top = bottom – a heading in front brings its own top margin, the card's padding gives way by as much (never below 0:
  // a misread can only bring the text closer to the frame, never cut it). Only while reading: typing never scans the text.
  const leadGap = useMemo(() => (reading && variant !== 'card' ? readerLeadingGap(text, reader) : 0), [reading, variant, text, reader]);
  // web: the read area's place once it stands on stage – for the switch's anchor (once per change, never per frame)
  const onStage = reading && !offstage;
  useEffect(() => {
    if (!onStage) return;
    const raf = requestAnimationFrame(readGeometryNow);
    return () => cancelAnimationFrame(raf);
  }, [onStage, text, readGeometryNow]);

  // r13-g10: one field without text – no document yet, or an empty one
  const emptyLabel = oneField ? emptyReadLabel(!docId) : emptyReadLabel(controlledMode !== undefined);

  // read mode before the load (a switch while the panel is open, a few ms): the short placeholder
  if ((!ready || !loaded) && mode !== 'write' && controlledMode !== undefined) return <Text style={{ color: theme.c.muted, fontFamily: FONT.ui }}>…</Text>;

  const status =
    elsewhere || unsaved !== undefined || sizeShown || gone ? (
      <View style={styles.status} accessibilityLiveRegion="polite">
        {gone ? <Text style={[styles.statusText, { color: theme.c.muted, fontFamily: FONT.ui }]}>Dokument gelöscht</Text> : null}
        {elsewhere ? <Text style={[styles.statusText, { color: theme.c.muted, fontFamily: FONT.ui }]}>Wird an anderer Stelle bearbeitet</Text> : null}
        {unsaved !== undefined ? (
          <View style={styles.statusRow}>
            <Text style={[styles.statusText, { color: theme.c.bad, fontFamily: FONT.uiSemibold }]}>Nicht gespeichert</Text>
            <HeadButton theme={theme} label="Erneut versuchen" onPress={retry} />
            <HeadButton theme={theme} label="Verwerfen" onPress={discard} />
          </View>
        ) : null}
        {sizeShown ? (
          <View style={styles.statusRow}>
            {sizeWarn ? <AlertTriangle size={14} color={theme.c.bad} /> : null}
            <Text style={[styles.statusText, { color: sizeWarn ? theme.c.bad : theme.c.muted, fontFamily: FONT.mono, fontVariant: ['tabular-nums'] }]} accessibilityLabel={`Größe ${sizeLabel(size)}`}>
              {sizeLabel(size)}
            </Text>
          </View>
        ) : null}
      </View>
    ) : null;

  return (
    <View ref={wrapRef} style={[styles.wrap, fillTail && styles.wrapFill]} onLayout={onWrapLayout} {...stateMark(mode)} {...tabPanelMark(tabPanel)}>
      {controlledMode === undefined && !framed && !oneField ? (
        <Segmented
          theme={theme}
          size="s"
          start
          value={mode}
          options={[
            { value: 'read', label: 'Lesen' },
            { value: 'write', label: variant === 'card' ? 'Schreiben' : 'Schreiben/Einfügen' },
          ]}
          // r13-ms1: „Lesen“ keeps the caret's paragraph like Esc (toRead takes the place while the field stands)
          onChange={(m) => (m === 'read' ? toRead() : setMode(m))}
        />
      ) : null}
      {framed ? null : status}
      {!framed ? null : oneField ? (
        // r13-g10 (G10-E4): the read frame without toolbar at the empty area's height until the content is there
        <View style={[styles.cardFrame, { backgroundColor: theme.c.surface, borderColor: theme.c.border }]} {...PENDING_MARK} />
      ) : (
        <MarkdownFieldSkeleton theme={theme} minHeight={minHeight} images={images} width={wrapWidth} mark={PENDING_MARK} bare={bareField} />
      )}
      {reading ? (
        <View ref={readRef} style={offstage ? [styles.offstage, OFFSTAGE_WEB] : undefined} onLayout={offstage ? undefined : onBodyLayout} {...(offstage ? { 'aria-hidden': true } : readTapProps)} {...(readStop ? readStopProps(() => writeHere(text.length, undefined)) : null)}>
          {text.trim() ? (
            <ReadCard style={[variant === 'card' ? styles.cardBare : [styles.card, { paddingTop: Math.max(0, READ_CARD_PAD - leadGap) }], { backgroundColor: theme.c.surface, borderColor: theme.c.border }, READ_CURSOR]} onContent={onReaderLayout} onShown={onReadShown}>
              <MarkdownReader markdown={text} onTaskToggle={onTask} size={reader} family={family} />
            </ReadCard>
          ) : preparingRead ? (
            <Text onLayout={onReaderLayout} style={{ color: theme.c.muted, fontFamily: FONT.ui, fontSize: TYPE.chip, lineHeight: LINE.chip }}>
              {emptyLabel}
            </Text>
          ) : (
            // r13-g10: in one field the click keeps the first line where the label stood (the field's first line)
            <EmptyRead theme={theme} label={emptyLabel} field={oneField} lineHeight={READER_STEPS[variant].read} onPress={() => writeHere(0, oneField ? EMPTY_LINE_TOP + READER_STEPS[variant].read / 2 : undefined)} />
          )}
        </View>
      ) : null}
      {framed || mode === 'read' ? null : (
        <MarkdownField ref={setFieldRef} value={text} onChangeText={onChange} minHeight={minHeight} maxHeight={fieldMaxHeight} width={wrapWidth} images={images} onModeKey={() => (mode === 'write' ? toRead() : setMode('write'))} onFocus={onFieldFocus} onBlur={onFieldBlur} onEscape={onEscape} onLayout={onBodyLayout} onGeometry={keepAnchor} reader={reader} family={family} bare={bareField} toolbar={bareField ? 'none' : 'inline'} frame={oneField ? 'card' : 'field'} maxBytes={DOCUMENT_SIZE} onTooLarge={tooLarge} />
      )}
      {fillTail ? (
        // R13-K5-D12: the free area below the text – a tap writes at the end (within the press: a touch keyboard opens)
        <Pressable
          onPress={mode === 'read' ? () => writeWithinPress(() => writeHere(text.length, undefined)) : undefined}
          accessible={false}
          tabIndex={-1}
          style={[styles.tail, mode === 'read' ? READ_CURSOR : null]}
          {...TAIL_MARK}
        />
      ) : null}
    </View>
  );
}

/** The read card off-stage (P08-B11 rest): laid out at the final width, invisible – web also out of search and assistive tech. */
const OFFSTAGE_WEB = (Platform.OS === 'web' ? { visibility: 'hidden' } : {}) as object;
/** At most this long the write frame waits for the read card's content (a reader without layout events). */
const READ_PREPARE_MAX_MS = 3000;
/** Web: react-native-enriched-markdown parses asynchronously (md4c as WASM) and renders nothing until then (P08-B11 rest). */
const READ_RENDERS_LATE = Platform.OS === 'web';
/** Inner padding of the read card, top = bottom (r12fs/fs9, V292a; G2) – shared with the field's card frame (r13-g10). */
const READ_CARD_PAD = READ_CARD_FRAME.pad;
/** r13-g10: where the empty area's first line starts in one field (border and the card's padding) – the field's first line too. */
const EMPTY_LINE_TOP = 1 + READ_CARD_PAD;
/** r14-gf16: where the plain writing field's text starts below its top (its border and the multiline field's 10 px padding). */
const FIELD_TEXT_PAD = 11;
/** R14-GF16-B1: the plain field's text inset from each side (its 1-px border and 12 px padding, MarkdownField `field`). */
const FIELD_TEXT_INSET = 13;
/** R14-GF16-B1: the card frame's text inset from each side (its border and READ_CARD_FRAME.inset, MarkdownField `fieldCard`). */
const FIELD_TEXT_INSET_CARD = 1 + READ_CARD_FRAME.inset;
/** The empty reading's text (V330: the area itself writes). */
const emptyReadLabel = (doc: boolean) => `${doc ? 'Noch kein Dokument' : 'Noch leer'} – ${isTouchPointer() ? 'tippen' : 'klicken'} zum Schreiben`;
/** The read card before its reader has content (V292b): laid out, invisible, out of hit testing – web also out of search. */
const READ_CARD_HIDDEN = { opacity: 0, pointerEvents: 'none', ...(Platform.OS === 'web' ? { visibility: 'hidden' } : {}) } as object;

const styles = StyleSheet.create({
  wrap: { gap: 8 },
  wrapFill: { flexGrow: 1 },
  // the free area below the text (R13-K5-D12): at least a finger high, else the rest of the host
  tail: { flexGrow: 1, minHeight: 48 },
  offstage: { position: 'absolute', left: 0, right: 0, top: 0, opacity: 0, pointerEvents: 'none' },
  // r14-fm1 (N309): reading, writing, empty and loading share one corner – a control's (CodeMirrorField, MarkdownField too)
  card: { borderWidth: 1, borderRadius: RADIUS.control, paddingHorizontal: READ_CARD_FRAME.inset, paddingTop: READ_CARD_PAD, paddingBottom: READ_CARD_PAD },
  // r13-g10 (G10-E4): one field's frame before its content – the read card's frame at the empty area's height
  cardFrame: { minHeight: EMPTY_AREA_HEIGHT, borderWidth: 1, borderRadius: RADIUS.control },
  // r13-g10 (G10-E2/E3): the empty area of one field – the read card's frame, the label where the text starts
  emptyField: { minHeight: EMPTY_AREA_HEIGHT, paddingHorizontal: READ_CARD_FRAME.inset, paddingTop: READ_CARD_PAD, borderWidth: 1, borderRadius: RADIUS.control },
  // on a pinboard card the card itself is the frame: no second border
  cardBare: { borderWidth: 0, paddingHorizontal: 0, paddingTop: 0 },
  status: { gap: 6 },
  statusRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  statusText: { fontSize: TYPE.chip, lineHeight: LINE.chip },
  headBtn: { justifyContent: 'center', paddingHorizontal: 10, borderWidth: 1, borderRadius: RADIUS.control },
  emptyArea: { minHeight: EMPTY_AREA_HEIGHT, justifyContent: 'center', paddingHorizontal: 14, borderWidth: 1, borderStyle: 'dashed', borderRadius: RADIUS.control },
});
