// What a pinboard card shows (r12c/p17b requirement 3; KONZEPT-LEINWAND §3, §5): a note is `surface` with a 3-px cap in its
// colour (neutral without), radius 8, shadow1, its text in Inter; a document is a page with the eyebrow „Dokument“, its title
// and its text in Serif, a preview up to 480 px with a fade (its „Ganz zeigen“ lies beside the card's gesture area,
// CanvasCardControls – P17C-F1: inside the face a finger's tap was the card's tap); an item is the board's card (CardView) with its
// category strip and the checkbox (drawn by CanvasCardControls beside the card's gesture area), its title live from the store.
// The semantic zoom (autoSize cardDetail): below 40 % title and colour, 40–90 % title and the preview rows of the index with their
// marks (PreviewRows, r12fs/fs10: as many lines as the frame holds, 3–8), from 90 % everything (MarkdownReader `card`; until the
// text is there the preview rows). A collapsed card shows its title row only; a card whose target is gone shows the muted placeholder
// „Ziel gelöscht · Entfernen“ in its size (never removed silently, requirement 1b).
// Height after content: at the full level once its text shows (and while a note is written in place) the face lays its content
// out unconstrained and reports the natural height with its border (cardHeights.ts, keyed by card, revision, width, density); the
// card's frame takes the height the surface computes from it. The face's own subscriptions (title, text, colour) render this face only.
// Editing in place (requirement 6): a note is written in the card (DocumentEditor `card`, Schreiben; Esc saves and returns to
// reading), an item card's title is a field in the card (CanvasItemTitle) mirrored live into the details. r13-u3 (U-E4): a
// document is written in its card the same way – eyebrow, its own title if it is not the text's first line, and the field, which
// grows up to DOCUMENT_WRITE_FIELD_MAX and then scrolls inside (requirement 2); afterwards the preview by its content again.
// r13-g1 (G1-E1, N098 V421): no card gets lower when its writing begins – the field's least and largest height come from
// writeFieldBounds (a fixed height: the field fills the card and scrolls inside; by content: at least the height before, a
// document shown whole without the 560 cap).
// R13-U3-B1 (calm, no jumps): the field has no frame of its own and stands where the reader stood, in the reader's face (a note
// in the UI face, R13-U14-B5); its toolbar floats above the card at screen size (CanvasWriteToolbar, with the card's controls since
// the Nachbesserung of r14-gl6), so the text never moves down when the writing starts; the second press of a double click that
// follows a tap into writing marks the word at the first press (U-E8) – whatever the writer shows under the pointer by then.
// R13-U3-B2: the card written in lies above the others (CanvasCardView). Requirement 5: the face tells the card its drag band
// (head and edges, onWriteZone).

import { createContext, memo, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Image, type LayoutChangeEvent, Platform, type StyleProp, StyleSheet, View, type ViewStyle } from 'react-native';
import type { SharedValue } from 'react-native-reanimated';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import { CARD_SIZES, type CardDetail, ESTIMATE, writeFieldBounds } from '@/core/canvas/autoSize';
import { isDocCard } from '@/core/canvas/cardRules';
import { cardPressOwner, type CardWriteZone } from '@/core/canvas/cardTap';
import { type LineBox, textLines, wholeSlot } from '@/core/canvas/wholeSlot';
import { decodePreview, PREVIEW_ROWS, previewBody, previewLineBudget, withoutTitleLine } from '@/core/domain/markdownPreview';
import type { Asset, CanvasCard, DocumentMeta, Id } from '@/core/domain/types';
import { CARD_BORDER, CARD_PAD_LEFT, cardTextWidth } from '@/core/layout/cardCheckbox';
import { DENSITY, type Density } from '@/core/layout/density';
import type { TitleZone } from '@/core/layout/titlePress';
import { useRenderProbe } from '@/dev/renderProbe';
import { CardView } from '@/ui/board/CardView';
import { Text } from '@/ui/common/AppText';
import { Eyebrow } from '@/ui/common/Eyebrow';
import { DOUBLE_TAP_DIST, DOUBLE_TAP_MS } from '@/ui/common/tapSequence';
import { usePhoneLayout } from '@/ui/common/usePhoneLayout';
import { DocumentEditor, type DocMode } from '@/ui/markdown/DocumentEditor';
import type { MarkdownFieldHandle } from '@/ui/markdown/MarkdownField';
import { MarkdownReader, READER_STEPS } from '@/ui/markdown/MarkdownReader';
import { PREVIEW_LINE, PreviewRows } from '@/ui/markdown/PreviewRows';
import { ASSET_PLACEHOLDER_TEXT, useAssetUrl } from '@/ui/markdown/useAssetMarkdown';
import { useAppStore } from '@/ui/state/appStore';
import { useTitleSession } from '@/ui/state/titleSession';
import { FONT, LINE, RADIUS, TYPE } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

import { reportHeight } from './cardHeights';
import { noteCanvasCommit } from './canvasProbe';
import { pressByMouse } from './canvasPointer';
import { type CardEditKind, useCanvasUi, writesText } from './canvasUi';
import { CanvasItemTitle } from './CanvasItemTitle';
import { cardFaceMounted } from './imagePlaceholders';
import { noteReaderBox } from './noteCaret';
import { useWholeSlots } from './wholeSlots';

/**
 * The text written in place (a note; r13-u3 a document too): in writing from the mount (startWriting – a text would otherwise open
 * in reading and end the edit at once); a further double click raises the request and puts the caret back into the text. r13-u1:
 * the caret starts where the card was clicked (noteCaretAt), else at the end; r13-u3 the word around it with `word` (a double
 * click). `fieldMax`: the field grows up to it, then scrolls inside (requirement 2); `fieldMin` (r13-g1): it is at least this
 * high (writeFieldBounds). The field has no frame and draws no toolbar of its own (R13-U3-B1): the face's WriteToolbar runs it
 * through the handle the face keeps (useFieldHandle).
 */
function TextWriter({ documentId, request, caret, word, onMode, fieldMin, fieldMax, family, onFieldHandle }: { documentId: Id; request: number; caret: number | undefined; word: boolean; onMode: (mode: DocMode) => void; fieldMin: number; fieldMax: number | undefined; family: 'serif' | 'ui'; onFieldHandle: ((h: MarkdownFieldHandle | null) => void) | undefined }) {
  return <DocumentEditor documentId={documentId} variant="card" mode="write" onModeChange={onMode} writeRequest={request} startWriting startCaret={caret} startWord={word} family={family} bareField onFieldHandle={onFieldHandle} fieldMinHeight={fieldMin} fieldMaxHeight={fieldMax} />;
}

/** One line of the field of a text written in its card (the reader's card step: the field writes in its sizes). */
const WRITE_LINE = READER_STEPS.card.read;

/** r13-g1: the card's height before its text's writing began (CardEditing.from) – read by the face of the card written in. */
function useWriteFrom(cardId: Id): number | undefined {
  return useCanvasUi((s) => (s.editing?.id === cardId && writesText(s.editing.kind) ? s.editing.from : undefined));
}

/** Border of a note's and a document's face (`styles.face`): the measured content lies inside it, the card's frame around it. */
const FACE_BORDER = 1;
/** Padding of a face (ESTIMATE.padding less the border). */
const FACE_PAD = ESTIMATE.padding - FACE_BORDER;
/** A document's head above its preview rows: the eyebrow line and the reader's gap below the title (the title lines are added). */
const DOC_HEAD = ESTIMATE.lineHeight + 4;
/** Title lines of a document card at the preview level. */
const DOC_TITLE_LINES = 3;
/** Gap below a written document's own title (the reader's gap below its title, `styles.reader`). */
const HEAD_TITLE_GAP = 4;

/**
 * Lines of a face's preview rows (r12fs/fs10 requirement 3): what its frame holds below the head, 3–8 – the frame keeps its world
 * height over the zoom steps (measured at the full level, else estimated), so the rows fill it.
 */
function previewLines(frameHeight: number, head: number): number {
  return previewLineBudget(frameHeight, 2 * FACE_PAD + head, PREVIEW_LINE);
}

/** Title lines of a document card at the preview level, estimated like its height (ESTIMATE). */
function titleLines(title: string, width: number): number {
  const perLine = Math.max(1, Math.floor((width - 2 * ESTIMATE.padding) / ESTIMATE.charWidth));
  return Math.min(DOC_TITLE_LINES, Math.max(1, Math.ceil(Array.from(title).length / perLine)));
}

/**
 * The text of a document while `enabled` (a card at the full level): from the preload store at once, else read; kept there while
 * the card shows it (retainDocument); a new revision brings the new text. undefined until it is there.
 */
export function useCardText(docId: Id | undefined, enabled: boolean): string | undefined {
  const revision = useAppStore((s) => (docId ? s.docIndex.get(docId)?.updatedAt : undefined));
  const [shown, setShown] = useState<{ id: Id; md: string } | undefined>(undefined);
  useEffect(() => {
    if (!enabled || !docId) return;
    const s = useAppStore.getState();
    const release = s.retainDocument(docId);
    let alive = true;
    const peek = s.peekDocument(docId);
    if (peek && (revision === undefined || peek.updatedAt >= revision)) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the preload store holds the text: shown in this commit
      setShown({ id: docId, md: peek.markdown });
    } else {
      // R14-WN3-B5: a failed read (the database closed by another tab's lift) keeps the face as it is
      void s.preloadDocument(docId).then(
        (d) => {
          if (alive && d) setShown({ id: docId, md: d.markdown });
        },
        () => undefined,
      );
    }
    return () => {
      alive = false;
      release();
    };
  }, [docId, enabled, revision]);
  return shown && shown.id === docId ? shown.md : undefined;
}

export interface CanvasCardFaceProps {
  card: CanvasCard;
  /** The level the face shows (the staged switch hands it over, faceQueue). */
  detail: CardDetail;
  theme: Theme;
  density: Density;
  /** The document is shown whole (no 480-px preview). */
  whole: boolean;
  /** The preview cuts the document's text off (the surface's measurement, at the full level): the fade at its bottom. */
  cut: boolean;
  /** Key of the height measurement (cardHeights.heightKey). */
  measureKey: string;
  /**
   * Height of the card's frame in world units at the preview level (its rows fill it, r12fs/fs10), else 0 – so a measurement at the
   * full level renders no face; changes with a measurement or a resize, never per frame.
   */
  frameHeight: number;
  /** Edited in place: 'note' / 'doc' (the text) or 'title' (an item's title); the request raises a new writing. */
  editing: CardEditKind | undefined;
  editRequest: number;
  editCaret: number | undefined;
  /** r13-u3: the word around the caret is marked (a double click). */
  editWord?: boolean;
  /**
   * r14-gl6 Nachbesserung (R14-GL6-G2): takes the handle of the field written in the card for the card view – its floating
   * toolbar (CanvasWriteToolbar) lies with the card's controls above the ring and runs the field's tools through it.
   */
  onFieldHandle?: (h: MarkdownFieldHandle | null) => void;
  /** r13-u3 requirement 5: the drag band of the card while its text is written in it (null: none – every press drags). */
  onWriteZone?: (zone: CardWriteZone | null) => void;
  /** R13-U3-B7: the drawn lines of an item card's title while it writes (U-E8), read by the card's pan. */
  titleZone?: SharedValue<TitleZone | null>;
}

function CanvasCardFaceImpl(props: CanvasCardFaceProps) {
  useRenderProbe('CanvasCardFace');
  // U-ABN-1: a gesture counts the faces' commits beside their renders (canvasProbe.ts)
  useLayoutEffect(() => {
    noteCanvasCommit('CanvasCardFace');
  });
  const { card } = props;
  const meta = useAppStore((s) => (isDocCard(card.kind) ? s.docIndex.get(card.refId) : undefined));
  const exists = useAppStore((s) => (card.kind === 'item' ? !!s.items[card.refId] : card.kind === 'image' ? s.assets.has(card.refId) : s.docIndex.has(card.refId)));
  const ready = useAppStore((s) => s.ready);
  if (ready && !exists) return <OrphanFace theme={props.theme} />;
  if (card.collapsed) return <CollapsedFace card={card} meta={meta} theme={props.theme} />;
  if (card.kind === 'item') return <ItemFace {...props} />;
  if (card.kind === 'image') return <ImageFace card={card} theme={props.theme} />;
  if (card.kind === 'note') return <NoteFace {...props} meta={meta} />;
  return <DocumentFace {...props} meta={meta} />;
}

export const CanvasCardFace = memo(CanvasCardFaceImpl);

/** A reader inside a measured face says whether it has laid out content yet (ReaderBox → Measured). */
const ReaderContent = createContext<((height: number) => void) | null>(null);

/**
 * The box of the reader inside a measured face: reports whether the reader has content yet – on the web the reader parses after
 * it mounts and draws nothing until then (react-native-enriched-markdown), and a face without it is not as high as its text.
 */
function ReaderBox({ style, cardId, children }: { style?: StyleProp<ViewStyle>; cardId?: Id; children: React.ReactNode }) {
  const onContent = useContext(ReaderContent);
  const onLayout = useCallback(
    (e: LayoutChangeEvent) => {
      const { y, width, height } = e.nativeEvent.layout;
      onContent?.(height);
      // r14-gl6 (G-E15): natively the reader's text box in the card's units is where a tap's caret is judged (noteCaret; the web
      // reads the DOM). Its parent, the padded column, lies at the top of the face inside its border
      if (!WEB && cardId) noteReaderBox(cardId, { top: FACE_BORDER + y, height, width });
    },
    [onContent, cardId],
  );
  useEffect(() => {
    if (WEB || !cardId) return;
    return () => noteReaderBox(cardId, { top: undefined, height: undefined, width: undefined });
  }, [cardId]);
  return (
    <View style={style} onLayout={onLayout}>
      {children}
    </View>
  );
}

/**
 * The content laid out unconstrained (its natural height is measured), clipped by the card's frame (FS10-PINNWAND-B3/B4).
 * `active` = the content to measure is shown (the full level's text, the writer); `reader` = it holds a ReaderBox, measured only
 * once the reader has content (a face reporting its empty reader first – on every mount, also of a card culled in again – made
 * the card shrink and grow back, the culling ran again for it). The height laid out last is reported when the face turns active,
 * when the reader's content arrives and for a new key (a new revision, the density) – none of them needs a layout of its own
 * (the preview rows of a one-line note are as high as its text: before, no layout event came and the estimate stayed). `frame`
 * is added to the report (a face's border: the frame holds the content and its border, top = bottom).
 */
function Measured({ measureKey, active, reader = false, frame = 0, minHeight, children }: { measureKey: string; active: boolean; reader?: boolean; frame?: number; minHeight?: number; children: React.ReactNode }) {
  const last = useRef(0);
  const filled = useRef(!reader);
  const now = useRef({ measureKey, active, reader, frame });
  const report = useCallback(() => {
    const p = now.current;
    if (p.active && filled.current && last.current > 0) reportHeight(p.measureKey, last.current + p.frame);
  }, []);
  const onLayout = useCallback(
    (e: LayoutChangeEvent) => {
      last.current = e.nativeEvent.layout.height;
      report();
    },
    [report],
  );
  const onContent = useCallback(
    (height: number) => {
      const was = filled.current;
      filled.current = height > 0;
      // the face's own layout of the same pass may come after this one (web: one measuring timeout per view): report after it
      if (!was && filled.current) setTimeout(report, 0);
    },
    [report],
  );
  useLayoutEffect(() => {
    // a reader mounted anew has no content yet (its box reports it); none in the content: nothing to wait for
    if (reader !== now.current.reader || !reader) filled.current = !reader;
    now.current = { measureKey, active, reader, frame };
    report();
  }, [measureKey, active, reader, frame, report]);
  return (
    <ReaderContent.Provider value={onContent}>
      <View style={[styles.measured, minHeight ? { minHeight } : null]} onLayout={onLayout}>
        {children}
      </View>
    </ReaderContent.Provider>
  );
}

function faceFrame(theme: Theme) {
  return [styles.face, { backgroundColor: theme.c.surface, borderColor: theme.c.border, boxShadow: theme.c.shadow1 }];
}

/**
 * Is the press at the page point (x, y) the second press of a double click on card `cardId` whose first press began its writing?
 * Judged by the time the press happened (`timeStamp`, as the second-tap guard does): mounting the writer may keep the page busy
 * while the second press waits in the browser's queue.
 */
function secondPressOfTap(cardId: Id, x: number, y: number, timeStamp: number): boolean {
  const e = useCanvasUi.getState().editing;
  if (!e || e.id !== cardId || !e.tap || e.word) return false;
  const at = Date.now() - Math.max(0, performance.now() - timeStamp);
  return at - e.tap.at <= DOUBLE_TAP_MS && Math.hypot(x - e.tap.x, y - e.tap.y) <= DOUBLE_TAP_DIST;
}

/**
 * U-E8 „Doppelklick (Wort)“: the writing asks again – the word around the first press's caret marked; r14-gl6 (G-E15, PW-2) only
 * where that press hit the drawn text (`exact`) – a double press beside or below the text leaves the caret, marks nothing.
 */
function markWordOfTap(cardId: Id): void {
  const ui = useCanvasUi.getState();
  const e = ui.editing;
  if (e && e.id === cardId && e.exact) ui.startEdit(e.id, e.kind, e.caret, { word: true });
}

/**
 * Is the page point (x, y) on the drag band of the face element `el` (its head band or its edge band, cardPressOwner)? The face
 * fills its card: its layout size is the card's in world units, its page box that size times the zoom.
 */
function onDragBand(el: HTMLElement, zone: CardWriteZone | null, x: number, y: number): boolean {
  const w = el.offsetWidth;
  const h = el.offsetHeight;
  if (!zone || !(w > 0) || !(h > 0)) return false;
  const r = el.getBoundingClientRect();
  const s = r.width / w;
  return s > 0 && cardPressOwner(zone, (x - r.left) / s, (y - r.top) / s, w, h) === 'card';
}

/**
 * The frame of a note's or a document's face. r13-u3 (`writing`): web – a press on the written card itself beside its field (its
 * head, its padding, the second click of a double click on its title; its floating toolbar and grips: the controls' own keeper,
 * r14-gl6 Nachbesserung) keeps the field's focus: it belongs to the card (U-E8), it is no „Wegklicken“ that would end the writing
 * – the field takes its presses as before. The frame does not clip then and shows the hand over its drag band
 * (r13-g1, G1-E4: the field sets the text cursor over all of itself – CodeMirrorField's look, the plain field's own style). R13-U3-B1: the second press of a double click whose first press began the writing
 * (mouse or touch) is taken here before the field sees it and marks the word at the first press. R13-U3-B5: the mousedown the
 * browser sends after a touch tap (no mouse pointerdown before it – canvasPointer) is that tap's, never a second press: the single
 * second tap leaves the caret at the letter. R13-U3-B6: a touch on the drag band (`zone`) keeps the browser's own handling off –
 * it takes a touch next to the text to the nearest line of the field and then cancels the pointer for its selection, the card's
 * hold-and-drag ended there.
 */
function FaceFrame({ theme, cardId, writing, zone = null, children }: { theme: Theme; cardId: Id; writing: boolean; zone?: CardWriteZone | null; children: React.ReactNode }) {
  const ref = useRef<View>(null);
  const zoneNow = useRef(zone);
  useLayoutEffect(() => {
    zoneNow.current = zone;
  }, [zone]);
  // in the commit itself (a layout effect): the second press of a double click may come before the page paints the writer
  useLayoutEffect(() => {
    const el = writing && WEB ? (ref.current as unknown as HTMLElement | null) : null;
    if (!el || typeof el.addEventListener !== 'function') return;
    const keep = (e: MouseEvent) => {
      if (secondPressOfTap(cardId, e.clientX, e.clientY, e.timeStamp)) {
        e.preventDefault();
        e.stopPropagation();
        // a mouse (its pointerdown came first): the double click's word; a touch's compatibility mousedown is the tap the writing
        // began with – its caret stays where the reader was hit (the field would put it under the finger in its own layout)
        if (pressByMouse.value === 1) markWordOfTap(cardId);
        return;
      }
      if (!(e.target as Element | null)?.closest?.('[data-markdownfield]')) e.preventDefault();
    };
    let touchSecond = false;
    const touchStart = (e: TouchEvent) => {
      const t = e.changedTouches[0];
      touchSecond = !!t && e.touches.length === 1 && secondPressOfTap(cardId, t.clientX, t.clientY, e.timeStamp);
      if (!touchSecond && t && e.touches.length === 1 && onDragBand(el, zoneNow.current, t.clientX, t.clientY)) e.preventDefault();
    };
    const touchEnd = (e: TouchEvent) => {
      if (!touchSecond) return;
      touchSecond = false;
      // no mouse events and no caret of the browser at this point: the word of the first tap
      e.preventDefault();
      markWordOfTap(cardId);
    };
    el.addEventListener('mousedown', keep, true);
    el.addEventListener('touchstart', touchStart, { capture: true, passive: false });
    el.addEventListener('touchend', touchEnd, { capture: true, passive: false });
    return () => {
      el.removeEventListener('mousedown', keep, true);
      el.removeEventListener('touchstart', touchStart, true);
      el.removeEventListener('touchend', touchEnd, true);
    };
  }, [writing, cardId]);
  const onFaceLayout = useFaceHeight(cardId);
  return (
    <View ref={ref} style={[faceFrame(theme), writing ? styles.faceWriting : null]} onLayout={onFaceLayout}>
      {children}
    </View>
  );
}

/**
 * r14-gl6 (G-E15): natively the face's height (= its card's) for noteCaret – a tap's share of it is the point in the card; the
 * web reads the DOM (no handler there).
 */
function useFaceHeight(cardId: Id): ((e: LayoutChangeEvent) => void) | undefined {
  const onLayout = useCallback((e: LayoutChangeEvent) => noteReaderBox(cardId, { face: e.nativeEvent.layout.height }), [cardId]);
  useEffect(() => {
    if (WEB) return;
    return () => noteReaderBox(cardId, null);
  }, [cardId]);
  return WEB ? undefined : onLayout;
}

/**
 * Preview rows of a face: at the preview level as many lines as the frame holds below `head` (3–8); at the full level, until the
 * text is there, all stored rows (never coupled to the frame there – the face is measured at that level).
 */
function rowBudget(detail: CardDetail, frameHeight: number, head: number): number {
  return detail === 'preview' ? previewLines(frameHeight, head) : PREVIEW_ROWS;
}

function NoteFace({ card, detail, theme, whole, cut, measureKey, frameHeight, editing, editRequest, editCaret, editWord = false, onFieldHandle, onWriteZone, meta }: CanvasCardFaceProps & { meta: DocumentMeta | undefined }) {
  const full = detail === 'full' || editing === 'note';
  const text = useCardText(card.refId, full && editing !== 'note');
  // the phone (r12fs/fs10 Anf. 5, Z13): its start view is 100 % – the full level is its normal case; a tap on a checkbox there
  // opens the note's route like every tap on a card (the route's reader ticks), from 768 px it ticks in the card (r14-fo E11: the
  // phone's operation by width and height)
  const phone = usePhoneLayout();
  const cap = meta?.colorKey ? theme.cat(meta.colorKey) : undefined;
  const title = meta?.title ?? '';
  // a note shows all its rows (it has no title of its own on the card)
  const rows = useMemo(() => decodePreview(meta?.preview ?? ''), [meta?.preview]);
  const onToggle = useCallback(
    (index: number, checked: boolean) => {
      if (text !== undefined) void useAppStore.getState().toggleDocumentTask(card.refId, index, checked, text);
    },
    [card.refId, text],
  );
  const onMode = useCallback(
    (mode: DocMode) => {
      if (mode === 'read') useCanvasUi.getState().stopEdit(card.id);
    },
    [card.id],
  );
  // requirement 5: a note written in place drags at its padding (its head band is its top padding)
  const writingNote = editing === 'note';
  const zone = useMemo<CardWriteZone | null>(() => (writingNote ? { band: ESTIMATE.padding, head: ESTIMATE.padding } : null), [writingNote]);
  // r13-g1 (G1-E1): its field fills a fixed height (and scrolls inside), else at least its height before, without a cap
  const from = useWriteFrom(card.id);
  const field = writeFieldBounds({ kind: 'note', height: card.height, whole, start: from, around: 2 * ESTIMATE.padding, line: WRITE_LINE });
  useLayoutEffect(() => {
    if (!onWriteZone || !zone) return;
    onWriteZone(zone);
    return () => onWriteZone(null);
  }, [zone, onWriteZone]);
  return (
    <FaceFrame theme={theme} cardId={card.id} writing={writingNote} zone={zone}>
      {/* measured once its text (or the writer) shows – the preview rows standing in until then are not the note's height – and
          its reader has content */}
      <Measured measureKey={measureKey} active={editing === 'note' || (full && text !== undefined)} reader={editing !== 'note' && full && !!text?.trim()} frame={2 * FACE_BORDER}>
        <View style={styles.pad}>
          {editing === 'note' ? (
            <View {...EDITING_MARK}>
              <TextWriter documentId={card.refId} request={editRequest} caret={editCaret} word={editWord} onMode={onMode} fieldMin={field.min} fieldMax={field.max} family="ui" onFieldHandle={onFieldHandle} />
            </View>
          ) : detail === 'title' ? (
            <Text numberOfLines={2} style={[styles.titleBig, { color: theme.c.ink, fontFamily: FONT.uiSemibold }]}>
              {title}
            </Text>
          ) : full && text !== undefined ? (
            text.trim() ? (
              <ReaderBox cardId={card.id}>
                <MarkdownReader markdown={text} onTaskToggle={onToggle} size="card" family="ui" readOnlyTasks={phone} />
              </ReaderBox>
            ) : (
              <Text style={[styles.text, { color: theme.c.muted, fontFamily: FONT.ui }]}>Leere Notiz</Text>
            )
          ) : rows.length ? (
            // the preview level – and the previous level's content until the full text is there (never an empty card, V144)
            <PreviewRows rows={rows} maxLines={rowBudget(detail, frameHeight, 0)} width={card.width - 2 * FACE_PAD} family="ui" theme={theme} />
          ) : (
            <Text numberOfLines={3} style={[styles.text, { color: meta && !meta.preview ? theme.c.muted : theme.c.ink, fontFamily: FONT.ui }]}>
              {meta && !meta.preview ? 'Leere Notiz' : title}
            </Text>
          )}
        </View>
      </Measured>
      {/* r14-gl6 (PW-9): a fixed height that cuts its text off shows the fade, „Ganz zeigen“ beside it (as a document's; a stopgap,
          a deviation from KONZEPT-LEINWAND §3 until Robin's choice R4) */}
      {cut && full && !writingNote ? <PreviewFade theme={theme} cardId={card.id} /> : null}
      {cap ? <View style={[styles.cap, { backgroundColor: cap }]} /> : null}
    </FaceFrame>
  );
}

function DocumentFace(props: CanvasCardFaceProps & { meta: DocumentMeta | undefined }) {
  // r13-u3 (U-E4): a document is written in its card like a note – at every zoom level
  if (props.editing === 'doc') return <DocumentWriteFace {...props} />;
  return <DocumentReadFace {...props} />;
}

/**
 * A document written in its card (r13-u3 requirements 1 and 2): eyebrow, its own title only when the text does not begin with it
 * (R13-U3-B4: the reader's rule, withoutTitleLine – a title from the first line is that line of the field), the field without a
 * frame where the reader stood, the toolbar floating above the card. The card is as high as the writer (measured). The head band
 * – eyebrow and title – and the padding are the card's to drag (requirement 5, onWriteZone).
 * r13-g1 (G1-E1): the field's bounds from the head's height (writeFieldBounds) – the head is estimated from its title's lines and
 * on the web read before the first paint, so a field that fills a fixed height never makes the card higher for a frame.
 */
function DocumentWriteFace({ card, theme, whole, measureKey, meta, editRequest, editCaret, editWord = false, onFieldHandle, onWriteZone }: CanvasCardFaceProps & { meta: DocumentMeta | undefined }) {
  const onMode = useCallback(
    (mode: DocMode) => {
      if (mode === 'read') useCanvasUi.getState().stopEdit(card.id);
    },
    [card.id],
  );
  // decided once when the writing starts (the text then): typing in the first line never makes the head jump
  const [headTitle] = useState(() => {
    if (!meta?.ownTitle.trim()) return '';
    const md = useAppStore.getState().peekDocument(card.refId)?.markdown;
    return md !== undefined && withoutTitleLine(md, { title: meta.title, ownTitle: meta.ownTitle }) !== md ? '' : meta.title;
  });
  // the eyebrow's line, and the title's lines with the reader's gap below them (estimated; the layout gives the exact height)
  const [head, setHead] = useState<number>(() => ESTIMATE.lineHeight + (headTitle ? titleLines(headTitle, card.width) * ESTIMATE.lineHeight + HEAD_TITLE_GAP : 0));
  const onHeadLayout = useCallback((e: LayoutChangeEvent) => setHead(Math.ceil(e.nativeEvent.layout.height)), []);
  const headRef = useRef<View>(null);
  useLayoutEffect(() => {
    // web: the head as laid out, before the first paint (onLayout reports after it); offsetHeight is untouched by the zoom
    const el = WEB ? (headRef.current as unknown as HTMLElement | null) : null;
    const h = el && typeof el.offsetHeight === 'number' ? el.offsetHeight : 0;
    if (h > 0) setHead(h);
  }, []);
  const zone = useMemo<CardWriteZone>(() => ({ band: ESTIMATE.padding, head: ESTIMATE.padding + head }), [head]);
  useLayoutEffect(() => {
    if (!onWriteZone) return;
    onWriteZone(zone);
    return () => onWriteZone(null);
  }, [onWriteZone, zone]);
  // r13-g1 (G1-E1): the field fills a fixed height (and scrolls inside), else at least the card's height before – up to 560 or
  // that height, shown whole up to CARD_MAX_HEIGHT
  const from = useWriteFrom(card.id);
  const field = writeFieldBounds({ kind: 'document', height: card.height, whole, start: from, around: 2 * ESTIMATE.padding + head, line: WRITE_LINE });
  return (
    <FaceFrame theme={theme} cardId={card.id} writing zone={zone}>
      {/* the writer is measured (the card is as high as it: head and the field within its bounds) */}
      <Measured measureKey={measureKey} active frame={2 * FACE_BORDER}>
        <View style={styles.pad}>
          <View ref={headRef} onLayout={onHeadLayout}>
            <Eyebrow theme={theme} style={styles.eyebrow}>
              Dokument
            </Eyebrow>
            {headTitle ? (
              <Text numberOfLines={3} style={[styles.title, styles.headTitle, { color: theme.c.ink, fontFamily: FONT.uiSemibold }]}>
                {headTitle}
              </Text>
            ) : null}
          </View>
          <View {...EDITING_MARK}>
            <TextWriter documentId={card.refId} request={editRequest} caret={editCaret} word={editWord} onMode={onMode} fieldMin={field.min} fieldMax={field.max} family="serif" onFieldHandle={onFieldHandle} />
          </View>
        </View>
      </Measured>
    </FaceFrame>
  );
}

function DocumentReadFace({ card, detail, theme, measureKey, frameHeight, cut, meta }: CanvasCardFaceProps & { meta: DocumentMeta | undefined }) {
  const full = detail === 'full';
  const text = useCardText(card.refId, full);
  // as a note's (Z13): on the phone a tap on a card's checkbox opens the card's route
  const phone = usePhoneLayout();
  const title = meta?.title ?? '';
  // the rows after the title: the head shows it already (W19, FS-E14 – the preview shows the title once)
  const body = useMemo(() => (meta ? previewBody(meta) : []), [meta]);
  // the head shows the title: the text without its title line (own or derived title, a cut one's start; W19, FS-E14)
  const ownTitle = meta?.ownTitle ?? '';
  const shown = useMemo(() => (full && text !== undefined ? withoutTitleLine(text, { title, ownTitle }) : undefined), [full, text, title, ownTitle]);
  const onToggle = useCallback(
    (index: number, checked: boolean) => {
      if (text !== undefined) void useAppStore.getState().toggleDocumentTask(card.refId, index, checked, text);
    },
    [card.refId, text],
  );
  const onFaceLayout = useFaceHeight(card.id);
  return (
    <View style={faceFrame(theme)} onLayout={onFaceLayout}>
      <Measured measureKey={measureKey} active={shown !== undefined} reader={!!shown?.trim()} frame={2 * FACE_BORDER}>
        <View style={styles.pad}>
          <Eyebrow theme={theme} style={styles.eyebrow}>
            Dokument
          </Eyebrow>
          <Text numberOfLines={detail === 'title' ? 2 : 3} style={[detail === 'title' ? styles.titleBig : styles.title, { color: theme.c.ink, fontFamily: FONT.uiSemibold }]}>
            {title}
          </Text>
          {detail === 'title' ? null : shown !== undefined ? (
            <ReaderBox style={styles.reader} cardId={card.id}>
              <MarkdownReader markdown={shown} onTaskToggle={onToggle} size="card" readOnlyTasks={phone} />
            </ReaderBox>
          ) : body.length ? (
            <View style={styles.reader}>
              <PreviewRows rows={body} maxLines={rowBudget(detail, frameHeight, DOC_HEAD + titleLines(title, card.width) * ESTIMATE.lineHeight)} width={card.width - 2 * FACE_PAD} family="serif" theme={theme} />
            </View>
          ) : null}
        </View>
      </Measured>
      {cut && full ? <PreviewFade theme={theme} cardId={card.id} /> : null}
    </View>
  );
}

/**
 * The fade's height over the foot: a share of the card's height between FADE_LEAST and FADE_MOST (r14-gl6 Nachbesserung,
 * R14-GL6-G6: in a note 96 high the fixed 56 px ate its last readable line; a long document's preview of 480 keeps its 56 –
 * the lines above the last one stay whole, only that one fades, as in the document's „Ganz zeigen“).
 */
const FADE_SHARE = '12%';
const FADE_LEAST = 12;
const FADE_MOST = 56;

/** R14-GL6-G6: „Ganz zeigen“'s text ends at least this far above the card's bottom edge (card units, as at 100 %). */
const WHOLE_ROOM = 4;

/**
 * Web (R14-GL6-G6): the drawn lines of the card's reader in the card's units from its top – the boxes of its text pieces, the
 * card's on-screen height over its layout height (offsetHeight, without the zoom's transform) as the scale.
 */
function readerLines(card: HTMLElement): LineBox[] {
  const reader = card.querySelector<HTMLElement>('[data-reader]');
  const box = card.getBoundingClientRect();
  if (!reader || box.height <= 0 || card.offsetHeight <= 0) return [];
  const scale = box.height / card.offsetHeight;
  const boxes: LineBox[] = [];
  const range = document.createRange();
  const walk = document.createTreeWalker(reader, NodeFilter.SHOW_TEXT);
  for (let node = walk.nextNode(); node; node = walk.nextNode()) {
    if (!node.textContent?.trim()) continue;
    range.selectNodeContents(node);
    for (const r of range.getClientRects()) boxes.push({ top: (r.top - box.top) / scale, bottom: (r.bottom - box.top) / scale });
  }
  return textLines(boxes);
}

/**
 * The fade over the bottom of a long document's preview (KONZEPT-LEINWAND §3) and the quiet foot under „Ganz zeigen“, which
 * CanvasCardControls draws there beside the gesture area (P17C-F1). r14-gl5 Sammelrunde (R14-GL6-G6): on the web the face
 * measures its drawn lines and „Ganz zeigen“ takes the slot of the first line it replaces (wholeSlot) – the foot from that line's
 * top down, every line above it whole; natively (no lines to measure) the foot keeps its height on the bottom edge.
 */
function PreviewFade({ theme, cardId }: { theme: Theme; cardId: Id }) {
  const id = `fade-${cardId.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
  const ref = useRef<View>(null);
  const slot = useWholeSlots((s) => s.slots[cardId]);
  useEffect(() => {
    const el = WEB ? (ref.current as unknown as HTMLElement | null) : null;
    const card = el?.closest?.<HTMLElement>('[data-canvascard]');
    if (!card) return;
    const put = useWholeSlots.getState().put;
    let frame = 0;
    const measure = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => put(cardId, wholeSlot(readerLines(card), card.offsetHeight, LINE.chip, WHOLE_ROOM)));
    };
    measure();
    // the text drawn (the reader parses after it mounts), the card pulled higher or lower, the fonts loaded
    const reader = card.querySelector('[data-reader]');
    const seen = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
    seen?.observe(card);
    if (reader) seen?.observe(reader);
    void document.fonts?.ready.then(measure);
    return () => {
      cancelAnimationFrame(frame);
      seen?.disconnect();
      put(cardId, undefined);
    };
  }, [cardId]);
  const ramp = (
    <View style={styles.fadeRamp} {...FADE_MARK}>
      <Svg width="100%" height="100%">
        <Defs>
          <LinearGradient id={id} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={theme.c.surface} stopOpacity={0} />
            <Stop offset="1" stopColor={theme.c.surface} stopOpacity={1} />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${id})`} />
      </Svg>
    </View>
  );
  if (slot === undefined) {
    return (
      <View ref={ref} style={styles.fade}>
        {ramp}
        <View style={[styles.fadeFoot, { backgroundColor: theme.c.surface }]} />
      </View>
    );
  }
  // on the slot: the text above it whole (its last line's lower half under the ramp), the foot from the slot's line down to the
  // bottom edge – from the top, so a pull of the card's height needs no new slot until the button moves a line (the face lies
  // inside the card's border)
  return (
    <View ref={ref} style={styles.fadeSlot}>
      <View style={[styles.fadeAbove, { height: Math.max(0, slot.footTop - FACE_BORDER) }]}>{ramp}</View>
      <View style={[styles.fadeRest, { backgroundColor: theme.c.surface }]} />
    </View>
  );
}

function ItemFace({ card, theme, density, measureKey, editing, editCaret, titleZone }: CanvasCardFaceProps) {
  const item = useAppStore((s) => s.items[card.refId]);
  const colorKey = useAppStore((s) => (item ? s.columns.find((c) => c.id === item.columnId)?.colorKey : undefined));
  const timeRanges = useAppStore((s) => s.timeRanges);
  // R13-U3-B7: natively the title field's place from the board card's layout numbers (the web measures the field)
  const width = card.width;
  const nativeBox = useCallback(() => ({ left: CARD_BORDER + CARD_PAD_LEFT, top: DENSITY[density].cardPaddingVertical, width: cardTextWidth(width) }), [density, width]);
  // r14-gl4 (GL4b, G-E9 requirement 2): while another place writes the title (the details') the card reads the session's draft live
  const draft = useTitleSession((s) => (editing !== 'title' && s.id === card.refId ? s.text : undefined));
  if (!item) return null;
  // r14-bf (P11): in Lite the card's tone lay 1.02:1 on the table (olive on ground) – the notes' shadow around it and a whole edge
  // in a tone of 1.9:1 (the notes' own `border` is 1.15:1 there and lives from their white face); fill and Deep as before
  const lite = theme.name === 'lite';
  return (
    <View style={[styles.itemFrame, lite ? { boxShadow: theme.c.shadow1 } : null]}>
      {/* the board's card fills at least the kind's least height (its checkbox, drawn by CanvasCardControls over the whole
          card, sits at the right in the frame's vertical middle – r12fs/fs7) */}
      <Measured measureKey={measureKey} active minHeight={CARD_SIZES.item.minHeight}>
        <CardView
          item={item}
          colorKey={colorKey ?? 'blue'}
          timeRanges={timeRanges}
          theme={theme}
          density={density}
          // r13-si1: the pinboard is not one of the hyphenated places (Auftrag SI1 Anf. 4) – its title as it was; r14-kt
          // (R14-KT-B2): an address in it breaks after its dots
          titleFace="pinboard"
          // r14-zz: the second line's width from the card's own (nothing measured, whatever the zoom)
          lineRoom={cardTextWidth(width)}
          a11yOnWrapper
          externalCheckbox
          // r13-g31 (G31-E3): no note sign on the pinboard (its own surface for notes) – the card keeps its height
          noteSign={false}
          // r13-g19 (G19-E1): the pinboard's card keeps the tone without a category (its category shows as symbol and name)
          shaded={false}
          edge={lite ? theme.c.weekLine : undefined}
          // r14-bf (P12): title and meta line in the middle of the least height like the symbol beside them – with the mouse they
          // stood 7 px higher; on the web the title's field stays there too while it writes (natively its place is reckoned from the top)
          restLayout
          titleHeld={WEB}
          shownTitle={draft}
          titleEditor={editing === 'title' ? <CanvasItemTitle item={item} theme={theme} density={density} caret={editCaret} zone={titleZone} nativeBox={nativeBox} /> : undefined}
        />
      </Measured>
    </View>
  );
}

function CollapsedFace({ card, meta, theme }: { card: CanvasCard; meta: DocumentMeta | undefined; theme: Theme }) {
  const itemTitle = useAppStore((s) => (card.kind === 'item' ? s.items[card.refId]?.title : card.kind === 'image' ? imageTitle(s.assets.get(card.refId)) : undefined));
  const cap = meta?.colorKey ? theme.cat(meta.colorKey) : undefined;
  return (
    <View style={[faceFrame(theme), styles.collapsed]}>
      {cap ? <View style={[styles.cap, { backgroundColor: cap }]} /> : null}
      <Text numberOfLines={1} style={[styles.title, styles.collapsedTitle, { color: theme.c.ink, fontFamily: FONT.uiSemibold }]}>
        {isDocCard(card.kind) ? (meta?.title ?? '') : (itemTitle ?? '')}
      </Text>
    </View>
  );
}

/**
 * An image card (r13-s6 requirement 5): the picture fills the card (its aspect is the card's, imageCardHeight), the 512-px preview
 * only – never the stored image (Gate A with many pictures, R13-S6-B3) – with the card's radius and a hairline edge; its
 * description is its accessible name. While the bytes are looked up or missing on this device: a quiet surface with „Bild wird
 * geladen …“ / „Bild fehlt auf diesem Gerät“ in the card's size, never a broken image; the bytes arriving later replace it.
 */
const ImageFace = memo(function ImageFace({ card, theme }: { card: CanvasCard; theme: Theme }) {
  const alt = useAppStore((s) => imageTitle(s.assets.get(card.refId)));
  const url = useAssetUrl(card.refId, 'preview');
  // r13-g15 (G15-E2): a placeholder waiting for this card goes in this commit – before the browser paints the card in its place
  useLayoutEffect(() => cardFaceMounted(card.id), [card.id]);
  return (
    <View style={[styles.face, styles.imageFace, { borderColor: theme.c.border, backgroundColor: theme.c.surface2, boxShadow: theme.c.shadow1 }]} {...IMAGE_MARK}>
      {url ? (
        <Image source={{ uri: url }} style={styles.image} resizeMode="cover" accessibilityLabel={alt} {...IMAGE_DRAG_OFF} />
      ) : (
        <View style={styles.imageWait}>
          <Text numberOfLines={2} style={[styles.orphanText, { color: theme.c.muted, fontFamily: FONT.ui, textAlign: 'center' }]}>
            {url === null ? ASSET_PLACEHOLDER_TEXT.missing : ASSET_PLACEHOLDER_TEXT.loading}
          </Text>
        </View>
      )}
    </View>
  );
});

/** What an image card is called: its description, else „Bild“. */
export function imageTitle(asset: Asset | undefined): string {
  return asset?.alt?.trim() || 'Bild';
}

/**
 * A card whose target is gone (a sync removed it; requirement 1b, 17a Anf. 4): its size, muted, „Ziel gelöscht“ just above the
 * middle. Its „Entfernen“ lies below the middle beside the card's gesture area (CanvasCardControls, OrphanRemove) – inside the
 * face a finger's tap went to the card (P17C-B1).
 */
function OrphanFace({ theme }: { theme: Theme }) {
  return (
    <View style={[styles.face, styles.orphan, { borderColor: theme.c.borderStrong, backgroundColor: theme.c.ground }]} {...ORPHAN_MARK}>
      <View style={styles.orphanHalf}>
        <Text numberOfLines={1} style={[styles.orphanText, { color: theme.c.muted, fontFamily: FONT.ui }]}>
          Ziel gelöscht
        </Text>
      </View>
    </View>
  );
}

const WEB = Platform.OS === 'web';
const EDITING_MARK = (WEB ? { dataSet: { cardediting: '1' } } : {}) as object;
const ORPHAN_MARK = (WEB ? { dataSet: { cardorphan: '1' } } : {}) as object;
const IMAGE_MARK = (WEB ? { dataSet: { cardimage: '1' } } : {}) as object;
/** Web: the fade's ramp over a cut text (tests: its height). */
const FADE_MARK = (WEB ? { dataSet: { cardfade: '1' } } : {}) as object;
/** Web: the browser's own drag of an <img> would take the card's drag (the card moves by its gesture). */
const IMAGE_DRAG_OFF = (WEB ? { draggable: false } : {}) as object;

const styles = StyleSheet.create({
  // world units: the surface's transform scales it
  face: { flex: 1, borderRadius: RADIUS.card, borderWidth: FACE_BORDER, overflow: 'hidden', ...(WEB ? { userSelect: 'none' } : {}) },
  // r13-u3: unclipped while written (a card too low for one line grows by its writer); the hand over the drag band – head band and
  // edges (r13-g1, G1-E4: the field itself sets the text cursor, CodeMirrorField lookTheme and MarkdownField fieldBare; without it
  // the field inherited this hand). Its toolbar lies with the card's controls (CanvasWriteToolbar, r14-gl6 Nachbesserung).
  faceWriting: { overflow: 'visible', ...((WEB ? { cursor: 'grab' } : {}) as object) },
  // the reader's gap below the title (styles.reader) – the field's text starts where the read text did
  headTitle: { marginBottom: HEAD_TITLE_GAP },
  itemFrame: { flex: 1, overflow: 'hidden', borderRadius: RADIUS.card },
  measured: { position: 'absolute', left: 0, right: 0, top: 0 },
  pad: { padding: FACE_PAD },
  // its own top radii: the frame of a card written in does not clip (its toolbar floats above it)
  cap: { position: 'absolute', left: 0, right: 0, top: 0, height: 3, borderTopLeftRadius: RADIUS.card - FACE_BORDER, borderTopRightRadius: RADIUS.card - FACE_BORDER },
  eyebrow: { marginBottom: ESTIMATE.lineHeight - LINE.eyebrow },
  title: { fontSize: TYPE.cardTitle, lineHeight: ESTIMATE.lineHeight },
  titleBig: { fontSize: TYPE.cardTitle + 4, lineHeight: ESTIMATE.lineHeight + 6 },
  text: { fontSize: TYPE.cardTitle, lineHeight: ESTIMATE.lineHeight },
  reader: { marginTop: 4 },
  // the card's whole face: the fade's share is of the card's height (R14-GL6-G6)
  fade: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, justifyContent: 'flex-end', pointerEvents: 'box-none' },
  fadeRamp: { height: FADE_SHARE, minHeight: FADE_LEAST, maxHeight: FADE_MOST, marginBottom: -1, pointerEvents: 'none' },
  // as high as the text button stood in it before (padding 4 + line + 4, and 6 below)
  fadeFoot: { height: 2 * 4 + LINE.chip + 6 },
  // R14-GL6-G6, on the slot of „Ganz zeigen“: the text above it (the ramp at its bottom, its share of this part), the foot below
  fadeSlot: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, pointerEvents: 'box-none' },
  fadeAbove: { justifyContent: 'flex-end', pointerEvents: 'none' },
  fadeRest: { flex: 1 },
  collapsed: { justifyContent: 'center', paddingHorizontal: ESTIMATE.padding - 1 },
  collapsedTitle: { flexShrink: 1 },
  orphan: { borderStyle: 'dashed', opacity: 0.8 },
  orphanHalf: { height: '50%', alignItems: 'center', justifyContent: 'flex-end', paddingBottom: 2, paddingHorizontal: 8 },
  orphanText: { fontSize: TYPE.chip, lineHeight: LINE.chip },
  imageFace: { borderWidth: StyleSheet.hairlineWidth },
  image: { width: '100%', height: '100%' },
  imageWait: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
});
