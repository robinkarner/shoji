// What the pinboard does, in one place for its surface, its tab actions, its keys, its card menu and its list (r12c/p17b
// requirements 2 and 6 to 8): new notes at the pointer or in the middle of the view, the double action (a note and – since r13-u3
// – a document are written in the card, an item card's title gets the caret), choosing, removing, duplicating, copying and
// pasting, the details panel on request (r13-u3: „⋯ › Details“, the key I), and the camera moves. The visible surface registers
// itself as the host (its camera, size, pointer and the routed selection); without one (the list, the phone's route) the actions
// that need a camera do nothing.

import { Image } from 'react-native';

import { type CanvasTool, escapeEndsTool, type ToolInput, toolAfter } from '@/core/canvas/arrowTool';
import { CARD_SIZES, imageCardSize } from '@/core/canvas/autoSize';
import { cameraForWriting, cameraShowing, nextZoomStep, zoomAboutCentre } from '@/core/canvas/camera';
import { facingSides, SIDE_BOTTOM, SIDE_LEFT, SIDE_RIGHT, SIDE_TOP } from '@/core/canvas/edges';
import { type Camera, FIT_ISLANDS, fitAll, type Point, type Rect, type Size, worldToScreen } from '@/core/canvas/geometry';
import { canvasCardId, snapToGrid } from '@/core/canvas/cardRules';
import { writesInCard } from '@/core/canvas/cardTap';
import { COPIED_FILE_NOTICE, imageRow, namesImageFile, newImageCardSize } from '@/core/canvas/imageDrop';
import { readingOrder } from '@/core/canvas/selection';
import type { Asset, AssetSource, CanvasCard, Id } from '@/core/domain/types';
import { plainTextOf } from '@/core/domain/markdownBlocks';
import { decodePreview, previewPlainText } from '@/core/domain/markdownPreview';
import { IMAGE_REFUSAL_TEXT } from '@/core/media/imageRules';
import { installTextReadHook } from '@/dev/textReadSwitch';
import type { DecodedImage, ImageSourceInput } from '@/platform/assets/types';
import { useAppStore } from '@/ui/state/appStore';
import { useLibraryUi } from '@/ui/state/libraryUi';
import { isTouchPointer } from '@/ui/common/IconButton';
import { DOUBLE_TAP_MS } from '@/ui/common/tapSequence';
import { phoneLayoutNow } from '@/ui/common/usePhoneLayout';
import { warmAssetUrl } from '@/ui/markdown/useAssetMarkdown';
import { addImage, canDecodeAhead, decodeImage, imageInputRefusal, pickImages, shownImageUrl } from '@/ui/state/mediaActions';
import { TYPE } from '@/ui/theme/tokens';

import type { CanvasCommand } from './canvasCommands';

import { type CardEditStart, primaryCard, useCanvasUi, writesText } from './canvasUi';
import { findCanvasCard } from './cardRoute';
import { awaitCardFaces, placeholderKey, removePlaceholders, settlePlaceholders, showPlaceholders } from './imagePlaceholders';
import { useCanvasView } from './canvasViewStore';
import { noteHitForDouble } from './noteCaret';

/** What the visible surface offers the actions. */
export interface CanvasSurfaceHost {
  canvasId: Id;
  camera(): Camera;
  size(): Size;
  /** The last pointer position over the surface (world units), if it was there. */
  pointerWorld(): Point | undefined;
  /** The rectangles of the cards (world units, heights as drawn). */
  rects(): readonly (Rect & { id: Id })[];
  /** A programmatic camera move (spring; Reduced Motion: 120 ms linear). */
  flyTo(camera: Camera): void;
  /** The routed selection (?card=, the panel): the primary card. */
  select(id?: Id): void;
  /** Moves the keyboard focus onto a card (mounting it first). */
  focusCard(id: Id): void;
  /** r13-z0: a page point in world units, and back (a right click on a connection, its menu by keys). */
  worldAt(pageX: number, pageY: number): Point;
  pageAt(world: Point): Point;
  /** r13-g15 (G15-E1): the middle of the free area in world units – beside the open details panel, else of the view. */
  freeCentre(): Point;
  /** r13-g15 (G15-E7): the camera stays as it is when cards are added (an empty pinboard's pending start view is given up). */
  holdView(): void;
}

let host: CanvasSurfaceHost | undefined;

export function setCanvasHost(next: CanvasSurfaceHost | undefined): void {
  host = next;
}

// r13-pw1 (Anf. 6 (c)): the spec's second load of the store while the note texts are read – the start's load once more (init, as
// „Erneut versuchen“ after a failed start runs it; the data and the remembered views stay), only with the test switch
// __APP_TEXT_READ__ (src/dev/textReadSwitch.ts); the documents in the index afterwards
installTextReadHook(async () => {
  await useAppStore.getState().init();
  return useAppStore.getState().docIndex.size;
});

export function canvasHost(): CanvasSurfaceHost | undefined {
  return host;
}

/** The chosen pinboard (canvasViewStore), the default one if it does not exist. */
export function activeCanvasId(): Id {
  const id = useCanvasView.getState().activeCanvasId;
  const canvases = useAppStore.getState().canvases;
  return canvases.some((c) => c.id === id) ? id : (canvases[0]?.id ?? id);
}

function cardsOf(canvasId: Id): CanvasCard[] {
  return [...(useAppStore.getState().canvasCards.get(canvasId)?.values() ?? [])];
}

// ── camera ──

/** „Einpassen“ and „Alles zeigen“ (r13-gk2, SPEZ §6.1): every card in view, none under an island (FIT_ISLANDS). */
export function fitView(): void {
  const h = host;
  if (!h) return;
  h.flyTo(fitAll(h.rects(), h.size(), FIT_ISLANDS));
}

export function zoomTo(zoom: number): void {
  const h = host;
  if (!h) return;
  h.flyTo(zoomAboutCentre(h.camera(), h.size(), zoom));
}

export function zoomStep(dir: 1 | -1): void {
  const h = host;
  if (!h) return;
  zoomTo(nextZoomStep(h.camera().zoom, dir));
}

/** The step the zoom buttons last asked for and until when the camera is still on its way there. */
let stepGoal: { zoom: number; until: number } | undefined;
/** How long a step's flight may take (the camera's spring settles well within it), ms. */
const STEP_FLIGHT_MS = 500;

/**
 * − and + of the zoom island (r13-gk2, SPEZ §6.1): one step of the keys' ladder per press. A press while the camera still flies
 * to the step before counts on from that step, not from the frame in between – two quick presses are two steps (the keys' repeat
 * keeps zoomStep: a held key moves with the camera).
 */
export function zoomStepOn(dir: 1 | -1): void {
  const h = host;
  if (!h) return;
  const from = stepGoal && Date.now() < stepGoal.until ? stepGoal.zoom : h.camera().zoom;
  const next = nextZoomStep(from, dir);
  stepGoal = { zoom: next, until: Date.now() + STEP_FLIGHT_MS };
  zoomTo(next);
}

/** goToCard (requirement 2): the least camera move that shows the card. */
export function goToCard(id: Id): void {
  const h = host;
  if (!h) return;
  const rect = h.rects().find((r) => r.id === id);
  if (!rect) return;
  const cam = h.camera();
  const next = cameraShowing(cam, h.size(), rect);
  if (next !== cam) h.flyTo(next);
}

/**
 * „Anzeigen“ from another view (r12c/p17c requirement 1): the card the surface of `canvasId` brings into view once it stands on that
 * pinboard (after its remembered view is placed). A request older than SHOW_REQUEST_MS is dropped (the view was never reached).
 */
let showRequest: { canvasId: Id; cardId: Id; at: number } | undefined;
const SHOW_REQUEST_MS = 10_000;
const showListeners = new Set<() => void>();

export function requestCardShow(canvasId: Id, cardId: Id): void {
  showRequest = { canvasId, cardId, at: Date.now() };
  for (const l of [...showListeners]) l();
}

/** The card to bring into view on this pinboard, if one was asked for (taken: it is answered once). */
export function takeCardShow(canvasId: Id): Id | undefined {
  const r = showRequest;
  if (!r || r.canvasId !== canvasId) return undefined;
  showRequest = undefined;
  return Date.now() - r.at <= SHOW_REQUEST_MS ? r.cardId : undefined;
}

/** Is a card waiting to be shown on this pinboard? */
export function cardShowPending(canvasId: Id): boolean {
  return showRequest?.canvasId === canvasId;
}

export function onCardShowRequest(listener: () => void): () => void {
  showListeners.add(listener);
  return () => {
    showListeners.delete(listener);
  };
}

/** The middle of the view in world units (a new note from „+ Notiz“, a paste without pointer). */
function centreWorld(): Point | undefined {
  const h = host;
  if (!h) return undefined;
  const cam = h.camera();
  const s = h.size();
  return { x: cam.x + s.width / 2 / cam.zoom, y: cam.y + s.height / 2 / cam.zoom };
}

// ── creating ──

/**
 * A new note on the chosen pinboard (Doppelklick or N at the pointer, „+ Notiz“ in the middle): one undo entry with its
 * document; it is chosen and written in place (requirement 6: „im Schreiben, Cursor im Text“). Below 768 px it opens as its route
 * (requirement 8), whose editor starts in writing with the caret in the text – the card is not written in place under it
 * (P17B-B8). r13-pw1 (PW1-E2): with `size` the note of an empty marquee – its corner at `world` as given (not on the grid), that
 * width and a fixed height.
 */
export async function createNoteAt(world?: Point, size?: { width: number; height: number }): Promise<Id | undefined> {
  const canvasId = activeCanvasId();
  const at = world ?? centreWorld() ?? { x: 0, y: 0 };
  // on the grid the card snaps the exact place (newCard): rounding to whole units first moved a place 0.5 short of a half step
  // across it – the note stood 8 units off the pointer (r13-gk3, r12-p17b at the 57-px bar); a marquee's note keeps whole units
  const made = size
    ? await useAppStore.getState().createNoteOnCanvas(canvasId, Math.round(at.x), Math.round(at.y), size)
    : await useAppStore.getState().createNoteOnCanvas(canvasId, at.x, at.y);
  if (!made) return undefined;
  if (phoneLayoutNow()) {
    useLibraryUi.getState().askEditor(made.documentId, 'write');
    useCanvasUi.getState().select([made.cardId]);
    host?.select(made.cardId);
    return made.cardId;
  }
  host?.select(made.cardId);
  useCanvasUi.getState().select([made.cardId]);
  useCanvasUi.getState().startEdit(made.cardId, 'note');
  return made.cardId;
}

/** r13-g15: the middle of the free area beside an open panel (G15-E1), without a surface the middle of the view. */
function freeCentreWorld(): Point | undefined {
  return host?.freeCentre() ?? centreWorld();
}

/** r13-g15: the longest the faces' addresses are looked up ahead before the cards are placed (a slow store never holds them up). */
const WARM_MAX_MS = 500;
/** r13-g15: the longest a placeholder waits for its card's face once the cards are placed (a card outside the mounted part). */
const HANDOVER_MAX_MS = 1000;

/**
 * After the next paint (web): the placeholders are drawn before the heavy work of making the pictures smaller begins – it ran in
 * the same task and held their first frame back.
 */
const afterPaint = () => new Promise<void>((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));

/** The preview of a new image card looked up and decoded ahead: the card shows its picture in its first frame. */
async function warmFace(assetId: Id): Promise<void> {
  const url = await warmAssetUrl(assetId, 'preview');
  if (url) await Image.prefetch(url).catch(() => undefined);
}

const within = (work: Promise<unknown>, ms: number) => Promise.race([work, new Promise((resolve) => setTimeout(resolve, ms))]);

/**
 * r13-g15: decoded pictures kept for processImage at most this many pixels together (about four photos of 12 MP, some 200 MB);
 * of the rest only the size is kept, the picture is decoded again when its turn comes (Risiken: large photos decoded twice cost
 * memory – many at once would cost more). Pictures decoded side by side: at most DECODE_AT_ONCE.
 */
const KEEP_DECODED_PIXELS = 50_000_000;
const DECODE_AT_ONCE = 4;

/** Every input decoded (web) – its size for the row, its bitmap within KEEP_DECODED_PIXELS; undefined: not decodable. */
async function decodeAll(inputs: readonly ImageSourceInput[]): Promise<(DecodedImage | undefined)[]> {
  const out: (DecodedImage | undefined)[] = inputs.map(() => undefined);
  let kept = 0;
  let next = 0;
  const worker = async () => {
    while (next < inputs.length) {
      const i = next++;
      const d = await decodeImage(inputs[i]);
      if (!d) continue;
      const pixels = d.width * d.height;
      if (kept + pixels <= KEEP_DECODED_PIXELS) {
        kept += pixels;
        out[i] = d;
      } else {
        d.close();
        out[i] = { width: d.width, height: d.height, handle: undefined, close: () => undefined };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(DECODE_AT_ONCE, inputs.length) }, worker));
  return out;
}

/**
 * r13-s6 requirement 5: images onto the chosen pinboard – pasted, dropped (at the drop point) or picked („+ Bild“) – media first,
 * then their cards side by side in ONE undo entry; they are chosen (the last one's details show its description field).
 * r13-g15: the row's middle at the point (G15-E1; without one the last pointer place over the surface, else the middle of the free
 * area beside an open panel); on the web every picture is decoded right away, and once all sizes are known each stands as its
 * placeholder at its card's final rectangle (G15-E2) – the image cards take exactly these rectangles. A file refused before decoding
 * (type, size) gets no placeholder, one the browser cannot decode a quiet surface; refused ones go with the one toast of before.
 */
export async function placeImagesHere(inputs: readonly ImageSourceInput[], source: AssetSource, world?: Point): Promise<Id[]> {
  if (inputs.length === 0) return [];
  const canvasId = activeCanvasId();
  const at = world ?? host?.pointerWorld() ?? freeCentreWorld() ?? { x: 0, y: 0 };
  // G15-E7: the camera stays (on an empty pinboard too)
  if (host?.canvasId === canvasId) host.holdView();
  const refused: string[] = [];
  const tried: ImageSourceInput[] = [];
  for (const input of inputs) {
    const why = imageInputRefusal(input);
    if (why) refused.push(why);
    else tried.push(input);
  }
  // all sizes first (decoded side by side), then the row: no placeholder moves afterwards
  const decoded = canDecodeAhead ? await decodeAll(tried) : tried.map(() => undefined);
  const rects = canDecodeAhead ? imageRow(at, decoded.map((d) => newImageCardSize(d))) : [];
  const keys = rects.map(() => placeholderKey());
  if (keys.length) {
    // each placeholder with its picture drawn small from the decoded file – painted at once (the whole photo would be decoded again)
    const urls = await Promise.all(tried.map((input, i) => (decoded[i] ? shownImageUrl(input, decoded[i]) : undefined)));
    showPlaceholders(rects.map((rect, i) => ({ key: keys[i], canvasId, rect, url: urls[i] })));
    await afterPaint();
  }
  // the media one after the other, each from its decoded picture; a file the browser could not decode is refused at once
  const added: { asset: Asset; index: number }[] = [];
  for (const [index, input] of tried.entries()) {
    try {
      const out = canDecodeAhead && !decoded[index] ? { refused: IMAGE_REFUSAL_TEXT.unreadable } : await addImage(input, source, decoded[index]);
      if ('refused' in out) refused.push(out.refused);
      else added.push({ asset: out.asset, index });
    } catch {
      refused.push('Bild konnte nicht gespeichert werden');
    }
  }
  // a refused picture takes its placeholder along with the toast of before – when others are placed, once they are (the toast of
  // the placing would cover it at once: the reason why one is missing stays the last word)
  const kept = new Set(added.map((a) => a.index));
  const refusedKeys = keys.filter((_, i) => !kept.has(i));
  const tellRefused = () => {
    if (refused.length) useAppStore.getState().showToast([...new Set(refused)].join(' · '));
    removePlaceholders(refusedKeys);
  };
  if (added.length === 0) {
    tellRefused();
    return [];
  }
  // natively (no placeholders) the row is laid out from the stored sizes – the same rule
  const row = canDecodeAhead ? added.map((a) => rects[a.index]) : imageRow(at, added.map((a) => imageCardSize(a.asset)));
  const placements = added.map((a, i) => ({ assetId: a.asset.id, x: row[i].x, y: row[i].y }));
  if (keys.length) await within(Promise.all(added.map((a) => warmFace(a.asset.id))), WARM_MAX_MS);
  // the handover: a new card's face takes its placeholder's place in its first commit; a picture that lay here already has none
  const there = useAppStore.getState().canvasCards.get(canvasId);
  const waiting: { cardId: Id; key: string }[] = [];
  const known: string[] = [];
  for (const a of added) {
    const key = keys[a.index];
    if (key === undefined) continue;
    const cardId = canvasCardId(canvasId, 'image', a.asset.id);
    if (there?.has(cardId)) known.push(key);
    else waiting.push({ cardId, key });
  }
  awaitCardFaces(waiting);
  let ids: Id[] = [];
  try {
    ids = await useAppStore.getState().placeImages(canvasId, placements);
  } finally {
    removePlaceholders(known);
    tellRefused();
    settlePlaceholders(
      waiting.map((w) => w.key),
      HANDOVER_MAX_MS,
    );
  }
  if (ids.length) {
    useCanvasUi.getState().select(ids);
    host?.select(ids[ids.length - 1]);
  }
  return ids;
}

/** „+ Bild“: the system's file dialog, the pictures in the middle of the free area (r13-g15: beside an open panel). */
export async function pickImagesOntoCanvas(): Promise<void> {
  const inputs = await pickImages().catch(() => []);
  if (inputs.length) await placeImagesHere(inputs, 'picker', freeCentreWorld());
}

/** N: at the pointer when it is over the surface, else in the middle of the view. */
export function createNoteAtPointer(): Promise<Id | undefined> {
  return createNoteAt(host?.pointerWorld());
}

// ── the double action and opening ──

/** The id a tap on free space registers in the double-tap sequence (tapSequence). */
export const FREE_TAP_ID = 'canvas:free';

/**
 * The second tap of a double tap taken by the guard (secondTapGuard.web.ts, ViewShell onSecondTap): on a card its double action,
 * on free space a new note at the pointer (requirement 6: „Doppelklick … auf freie Fläche … legt eine Notiz am Zeiger an“).
 * r13-u1: a note takes the caret where the second press was (U-E1).
 */
export function secondTapAction(id: Id, at?: { x: number; y: number }): void {
  // r13-gk4 (SPEZ §6.4): in the tool „Pfeil“ a double tap writes nothing and puts no note – on a card it is a tap of the tool
  const ui0 = useCanvasUi.getState();
  if (ui0.tool === 'arrow') {
    if (id !== FREE_TAP_ID && !id.startsWith(EDGE_TAP_PREFIX)) ui0.setTouched(id);
    return;
  }
  if (id === FREE_TAP_ID) {
    void createNoteAtPointer();
    return;
  }
  // r13-z0 (Z-E4): a double click on a connection writes its label
  if (id.startsWith(EDGE_TAP_PREFIX)) {
    const edgeId = id.slice(EDGE_TAP_PREFIX.length);
    if (useCanvasUi.getState().edge === edgeId) useCanvasUi.getState().editEdgeLabel(edgeId);
    return;
  }
  const card = findCanvasCard(useAppStore.getState().canvasCards, id);
  // r13-u3: a card whose text is written in it owns its presses (U-E8 „im Schreiben gehört der Druck dem Text“) – the second press
  // of a double click whose first press began the writing marks the word there (CanvasCardFace); nothing to do here
  const editing = useCanvasUi.getState().editing;
  if (editing?.id === id && writesText(editing.kind)) return;
  // no share of the card's height is known here: without the text's position the caret goes to the end, as before; r13-u3: a
  // double click that hit the text marks its word (U-E8)
  const hit = card && writesInCard(card.kind) && at ? noteHitForDouble(id, card.refId, at.x, at.y, 1) : undefined;
  doubleAction(id, hit?.caret, { word: hit?.exact });
}

/**
 * The pinboard's double action (Doppelklick, Doppeltipp, Enter, „Bearbeiten“; also the second tap the guard takes – ViewShell
 * onSecondTap): a note and a document are written in the card (r13-u3, U-E4 „Notiz und Dokument gleich“), an item card's title
 * gets the caret – at `caret` (where it was clicked) or the end; `start` (r13-u3): the word around the caret marked (a double
 * click on the text, U-E8), the tap the writing began with (its double click's second press marks the word, CanvasCardFace).
 * Requirement 4: once the double-click window has passed, the camera flies the card to 100 % when its text would be too small to
 * write (zoomForWriting; r13-g1: large text keeps the zoom).
 */
export function doubleAction(cardId: Id, caret?: number, start?: CardEditStart): void {
  const card = findCanvasCard(useAppStore.getState().canvasCards, cardId);
  if (!card) return;
  const ui = useCanvasUi.getState();
  if (!ui.selected.includes(cardId)) {
    host?.select(cardId);
    ui.select([cardId]);
  }
  // r13-g1 (G1-E1): the card's height as drawn now – while it is written it never gets lower (a further request of a writing
  // under way keeps the height of its start)
  const writing = useCanvasUi.getState().editing;
  const from = writing?.id === cardId && writesText(writing.kind) ? undefined : host?.rects().find((r) => r.id === cardId)?.height;
  if (card.kind === 'note') ui.startEdit(cardId, 'note', caret, { ...start, from });
  else if (card.kind === 'document') ui.startEdit(cardId, 'doc', caret, { ...start, from });
  // R13-U3-B7 (U-E8): the double action writes the title at once (a tap only chooses it, „gewählt“)
  else if (card.kind === 'item') ui.startEdit(cardId, 'title', caret, { writes: true });
  // r13-s6: an image card has nothing to write in place – its description is in its details („⋯ › Details“, I)
  if (writesInCard(card.kind)) scheduleWriteZoom(cardId);
}

/** The body text of a card's reader and writer, world px (READER_STEPS.card.body): what requirement 4 measures on the screen. */
const CARD_TEXT_PX = TYPE.chip;
let writeZoomTimer: ReturnType<typeof setTimeout> | null = null;

/** Requirement 4 after the double-click window (its second press still finds the card under the pointer). */
function scheduleWriteZoom(cardId: Id): void {
  if (writeZoomTimer) clearTimeout(writeZoomTimer);
  writeZoomTimer = setTimeout(() => {
    writeZoomTimer = null;
    zoomForWriting(cardId);
  }, DOUBLE_TAP_MS);
}

/**
 * r13-u3 requirement 4: while card `cardId` is written in, its text on the screen smaller than about 12 px – the camera flies it to
 * 100 % (one spring) about the pointer (the line written stays under it) and shows it; r13-g1 (G1-E2): large text keeps the zoom.
 * False: the camera stays (the text is readable, the card is not written in, no surface).
 */
export function zoomForWriting(cardId: Id): boolean {
  const h = host;
  const e = useCanvasUi.getState().editing;
  if (!h || !e || e.id !== cardId || !writesText(e.kind)) return false;
  const rect = h.rects().find((r) => r.id === cardId);
  if (!rect) return false;
  const cam = h.camera();
  const size = h.size();
  const p = h.pointerWorld();
  const at = p && p.x >= rect.x && p.x <= rect.x + rect.width && p.y >= rect.y && p.y <= rect.y + rect.height ? worldToScreen(cam, p) : undefined;
  const next = cameraForWriting(cam, size, rect, CARD_TEXT_PX, at);
  if (next === cam) return false;
  h.flyTo(next);
  return true;
}

/**
 * The details panel for the chosen card (r13-u3, U-E4: „⋯ › Details“ and the key I): the wish holds while a card is chosen; the
 * address ?card= follows once the panel is open (useRoutedSelection's gate). `id` chooses that card first. False: nothing chosen.
 */
export function openCanvasPanel(id?: Id): boolean {
  const ui = useCanvasUi.getState();
  if (id && (!ui.selected.includes(id) || primaryCard(ui.selected) !== id)) ui.select(ui.selected.includes(id) ? [...ui.selected.filter((s) => s !== id), id] : [id]);
  const chosen = primaryCard(useCanvasUi.getState().selected);
  if (!chosen || !findCanvasCard(useAppStore.getState().canvasCards, chosen)) return false;
  useCanvasUi.getState().setPanelOpen(true);
  // the panel opens over the surface: the chosen card is shown and freed beside it (17b requirement 6 „Kamera und Leiste“, as a
  // click did when the click opened the panel)
  const h = host;
  if (h && !phoneLayoutNow()) requestCardShow(h.canvasId, chosen);
  return true;
}

/**
 * r13-u3 requirement 3 (U-E4 „Felder einer Elementkarte in einem kleinen Fenster an der Karte“): the item card's window with its
 * fields – the card menu's host shows it at `anchor` (CanvasCardMenu, `from: 'fields'`).
 */
export function openItemFields(cardId: Id, anchor: { x: number; y: number; width: number; height: number }): void {
  const ui = useCanvasUi.getState();
  if (!ui.selected.includes(cardId)) ui.select([cardId]);
  ui.showMenu({ cardIds: [cardId], anchor: { button: anchor }, from: 'fields' });
}

/** Gap between an item card and a document put beside it, world units (the snapping's gap, 16 + 8). */
const BESIDE_GAP = 24;

/**
 * A document of an item card (its window's „Dokumente“, requirement 3) on this pinboard: one that lies here already is chosen and
 * shown; otherwise it is put right beside the item card (ONE entry, placeDocumentOnCanvas) and chosen – it is written in its card
 * like every document (a second click).
 */
export async function placeDocumentBeside(cardId: Id, docId: Id): Promise<Id | undefined> {
  const s = useAppStore.getState();
  const card = findCanvasCard(s.canvasCards, cardId);
  if (!card) return undefined;
  let id: Id | undefined = canvasCardId(card.canvasId, 'document', docId);
  if (!findCanvasCard(s.canvasCards, id)) {
    const drawn = host?.rects().find((r) => r.id === cardId);
    const placed = await s.placeDocumentOnCanvas(card.canvasId, docId, snapToGrid(card.x + (drawn?.width ?? card.width) + BESIDE_GAP), card.y);
    id = placed?.cardId;
  }
  if (!id) return undefined;
  useCanvasUi.getState().select([id]);
  host?.select(id);
  requestCardShow(card.canvasId, id);
  return id;
}

/**
 * R13-U3-B9 (requirement 3): „Neues Dokument“ in the small window of an item card – a new document of its item, laid beside the
 * card (one undo entry with its link and its card), chosen and written in its card at once (U-E4). The caller asks the limit of
 * documents per item first (mayAddDocument and its toast).
 */
export async function newDocumentBeside(cardId: Id): Promise<Id | undefined> {
  const s = useAppStore.getState();
  const card = findCanvasCard(s.canvasCards, cardId);
  if (!card || card.kind !== 'item') return undefined;
  const drawn = host?.rects().find((r) => r.id === cardId);
  const made = await s.createItemDocumentOnCanvas(cardId, snapToGrid(card.x + (drawn?.width ?? card.width) + BESIDE_GAP), card.y);
  if (!made) return undefined;
  const ui = useCanvasUi.getState();
  ui.select([made.cardId]);
  host?.select(made.cardId);
  requestCardShow(card.canvasId, made.cardId);
  ui.startEdit(made.cardId, 'doc');
  return made.cardId;
}

/**
 * Enter in „Liste“ (r13-u3): the list shows no card to write in – the details panel opens for the card (the list keeps it open)
 * and a note or a document goes into writing there.
 */
export function writeFromList(cardId: Id): void {
  const card = findCanvasCard(useAppStore.getState().canvasCards, cardId);
  if (!card || !openCanvasPanel(cardId)) return;
  if (writesInCard(card.kind)) useLibraryUi.getState().askEditor(card.refId, 'write');
}

// ── choosing, removing, duplicating ──

/** The chosen cards that still exist on the chosen pinboard. */
export function chosenCards(): Id[] {
  const cards = useAppStore.getState().canvasCards.get(activeCanvasId());
  return useCanvasUi.getState().selected.filter((id) => cards?.has(id));
}

/**
 * Strg/Cmd+A and „Alle auswählen“ (r14-pt, E61: the menu of the free area, the menu „Ansicht“): every card of the pinboard (reading
 * order; the first one is the primary). The phone chooses them and opens no page (a routed choice would).
 */
export function chooseAll(): void {
  const order = readingOrder(cardsOf(activeCanvasId()));
  if (order.length === 0) return;
  const ui = useCanvasUi.getState();
  // in the tool „Pfeil“ nothing is chosen: the row of a menu ends it first
  if (ui.tool === 'arrow') chooseTool('press-select');
  ui.select([...order.slice(1), order[0]]);
  if (!phoneLayoutNow()) host?.select(order[0]);
}

/**
 * r14-pt (E61): „Alle auswählen“ as a row of a menu. With a mouse or keys the first chosen card takes the focus once the menu gave its
 * own back (two frames): a button of the head bar keeps Entf and the arrows for itself, so they would not reach the choice.
 */
export function chooseAllFromMenu(): void {
  chooseAll();
  if (isTouchPointer()) return;
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      const first = primaryChosen();
      if (first) host?.focusCard(first);
    }),
  );
}

/**
 * r14-pt (E61): the menu of the free area („Alle auswählen“) at a window point – a finger held there (`held`) or a right click. Not in
 * the tool „Pfeil“ nor in the target mode of „Verbinden mit …“ (a press there means the connection), nor while something is written in
 * a card. Returns whether it opened.
 */
export function openFreeMenu(point: Point, held = false): boolean {
  const ui = useCanvasUi.getState();
  if (ui.tool === 'arrow' || ui.connecting || ui.editing || ui.labelEdit) return false;
  ui.showPageMenu({ kind: 'free', anchor: { point }, held });
  return true;
}

/** Lets go of the choice (Esc, a tap on free space) – a chosen connection too (r13-z0). */
export function chooseNone(): void {
  useCanvasUi.getState().select([]);
  useCanvasUi.getState().stopEdit();
  useCanvasUi.getState().chooseEdge(undefined);
  host?.select(undefined);
}

/**
 * r13-gk4 (Robin N187 „Die Pfeile sind eher als optionales Tool irgendwo aufzufinden“; SPEZ §6.4): a key (P, V, Esc) or a button
 * of the toolbar changes the tool. The arrow on lets go of the chosen cards and connection, an edit, the target mode of „Verbinden
 * mit …“ and „Mehrere auswählen“ – in the tool only the card under the pointer shows something. Returns the tool now.
 */
export function chooseTool(input: ToolInput): CanvasTool {
  const ui = useCanvasUi.getState();
  const next = toolAfter(ui.tool, input);
  if (next === ui.tool) return next;
  if (next === 'arrow') {
    chooseNone();
    ui.hideMenu();
    ui.setConnecting(undefined);
  }
  ui.setTool(next);
  return next;
}

// ── connections (r13-z0 requirements 4 and 5; Z-E3, Z-E4) ──

/** The id a tap on a connection registers in the double-tap sequence (tapSequence; the guard's second tap comes back with it). */
export const EDGE_TAP_PREFIX = 'canvas:edge:';

/** A card's plain title (menus, the target mode's bar, a screen reader's name of a connection): „Ziel gelöscht“ for a lost target. */
export function cardTitleOf(s: ReturnType<typeof useAppStore.getState>, cardId: Id): string {
  const card = findCanvasCard(s.canvasCards, cardId);
  if (!card) return 'Karte';
  if (card.kind === 'item') return s.items[card.refId]?.title ?? 'Ziel gelöscht';
  if (card.kind === 'image') return s.assets.has(card.refId) ? s.assets.get(card.refId)?.alt?.trim() || 'Bild' : 'Ziel gelöscht';
  const meta = s.docIndex.get(card.refId);
  return meta ? meta.title || 'Ohne Titel' : 'Ziel gelöscht';
}

/** Chooses a connection (Z-E4: a click or tap on its line, a row of „Verbindungen (n)“): no card stays chosen, no card is written in. */
export function chooseEdge(id: Id | undefined): void {
  const ui = useCanvasUi.getState();
  if (id) {
    ui.stopEdit();
    host?.select(undefined);
  }
  ui.chooseEdge(id);
}

/** „Verbindung löschen“ and Entf (Z-E4): without a question, the toast offers undo; the choice goes with it. */
export async function removeChosenEdge(id: Id): Promise<boolean> {
  const ok = await useAppStore.getState().removeEdges([id]);
  if (ok && useCanvasUi.getState().edge === id) useCanvasUi.getState().chooseEdge(undefined);
  return ok;
}

/** „⋯ › Verbinden mit …“ (Z-E3): the target mode – a click or tap on another card connects it; Esc and „Abbrechen“ end it. */
export function startConnecting(fromId: Id): void {
  const ui = useCanvasUi.getState();
  ui.hideMenu();
  ui.setConnecting(fromId);
}

export function stopConnecting(): void {
  useCanvasUi.getState().setConnecting(undefined);
}

/**
 * Connects two cards (a pull from a point onto a card, the target mode): ONE undo entry; the connection – new, or the one that
 * joins them already (Z-E3 „gibt es die Verbindung schon, wird sie gewählt“) – is chosen. undefined = not connected (the toast says
 * why: a card with itself, two pinboards).
 */
export async function connectCards(fromId: Id, toId: Id): Promise<Id | undefined> {
  if (fromId === toId) return undefined;
  const made = await useAppStore.getState().connectCards(fromId, toId);
  if (!made) return undefined;
  chooseEdge(made.edgeId);
  return made.edgeId;
}

/**
 * A pull from a point released on free space (Z-E3): a new note there, connected – ONE undo entry. The note lies on the far side
 * of the point, so the pointer marks the middle of its side that faces the card; it is chosen and written in (like a note from a
 * double click).
 */
export async function connectToNewNoteAt(fromId: Id, at: Point): Promise<Id | undefined> {
  const s = useAppStore.getState();
  const from = findCanvasCard(s.canvasCards, fromId);
  if (!from) return undefined;
  const r = host?.rects().find((c) => c.id === fromId) ?? { x: from.x, y: from.y, width: from.width, height: from.height ?? CARD_SIZES[from.kind].minHeight };
  const side = facingSides(r.x, r.y, r.width, r.height, at.x, at.y, 0, 0).from;
  const { width, minHeight: height } = CARD_SIZES.note;
  const x = side === SIDE_RIGHT ? at.x : side === SIDE_LEFT ? at.x - width : at.x - width / 2;
  const y = side === SIDE_BOTTOM ? at.y : side === SIDE_TOP ? at.y - height : at.y - height / 2;
  const made = await s.connectToNewNote(fromId, Math.round(x), Math.round(y));
  if (!made) return undefined;
  const ui = useCanvasUi.getState();
  ui.select([made.cardId]);
  host?.select(made.cardId);
  ui.startEdit(made.cardId, 'note');
  return made.cardId;
}

/**
 * A tap on a card in the target mode (Z-E3): connects it to the card the mode began at and ends the mode – on the card itself the
 * mode ends without a connection. False: no target mode (the tap means what it always meant).
 */
export function connectModeTap(cardId: Id): boolean {
  const from = useCanvasUi.getState().connecting;
  if (!from) return false;
  stopConnecting();
  if (from !== cardId) void connectCards(from, cardId);
  return true;
}

/** „Von der Pinnwand entfernen“ (Entf, the menu, the delete zone): the targets stay; the toast offers undo. */
export async function removeFromCanvas(ids: readonly Id[]): Promise<boolean> {
  if (ids.length === 0) return false;
  const ui = useCanvasUi.getState();
  const left = ui.selected.filter((id) => !ids.includes(id));
  const ok = await useAppStore.getState().removeCards(ids);
  if (ok) {
    ui.select(left);
    if (left.length === 0) host?.select(undefined);
  }
  return ok;
}

/**
 * „Als Aufgabe anlegen …“ (r12c/p17c requirement 2): the note becomes a task in `columnId` of the current week, its card an item
 * card at the same place; that card is chosen and brought into view (r13-u3: its details only when the panel is open already).
 */
export async function noteAsTask(cardId: Id, columnId: Id): Promise<Id | undefined> {
  const ui = useCanvasUi.getState();
  if (ui.editing?.id === cardId) ui.stopEdit();
  const made = await useAppStore.getState().noteToItem(cardId, columnId);
  if (!made) return undefined;
  useCanvasUi.getState().select([made.cardId]);
  const h = host;
  if (h && !phoneLayoutNow()) {
    h.select(made.cardId);
    // its details open over the surface: a card under them is freed beside them, as after a click (17b requirement 6)
    requestCardShow(h.canvasId, made.cardId);
  }
  return made.cardId;
}

/** Strg/Cmd+D and „Duplizieren“ (requirement 7): notes and documents; the copies become the choice. */
export async function duplicateChosen(ids: readonly Id[]): Promise<void> {
  const made = await useAppStore.getState().duplicateCards(ids);
  if (made.length === 0) return;
  useCanvasUi.getState().select(made);
  host?.select(made[made.length - 1]);
}

/** The plain text the last copy wrote: a paste of exactly that text pastes the cards, any other text becomes a note. */
let lastCopiedText: string | undefined;

/**
 * Strg/Cmd+V (requirement 7): copied cards when the clipboard holds what the copy wrote (or nothing readable), else the text as a
 * new note at the pointer (createNoteFromText). Pasted cards become the choice.
 */
export async function pasteHere(text: string | undefined): Promise<void> {
  const canvasId = activeCanvasId();
  const at = host?.pointerWorld() ?? centreWorld() ?? { x: 0, y: 0 };
  const copied = useCanvasUi.getState().copied;
  const fromCopy = copied.length > 0 && (text === undefined || text === '' || text === lastCopiedText);
  if (fromCopy) {
    const r = await useAppStore.getState().pasteCards(canvasId, copied, { x: Math.round(at.x), y: Math.round(at.y) });
    const chosen = [...r.existing, ...r.created];
    if (chosen.length) {
      useCanvasUi.getState().select(chosen);
      host?.select(chosen[chosen.length - 1]);
    }
    return;
  }
  if (!text || !text.trim()) return;
  // r13-g15 (G15-E6): only the name or path of a picture file (a file copied in the explorer, its picture did not come along): no
  // note, a hint how it comes in
  if (namesImageFile(text)) {
    useAppStore.getState().showToast(COPIED_FILE_NOTICE);
    return;
  }
  const made = await useAppStore.getState().createNoteFromText(canvasId, text, Math.round(at.x), Math.round(at.y));
  if (!made) return;
  useCanvasUi.getState().select([made.cardId]);
  host?.select(made.cardId);
}

/**
 * The cards' plain text at once (the browser's copy event wants it in the same task): the text in the preload store, else the
 * index's preview rows as plain lines (r12fs/fs10: without their marks – no „☐“ and no tabs in the clipboard).
 */
function plainTextOfCardsSync(ids: readonly Id[]): string {
  const s = useAppStore.getState();
  const parts: string[] = [];
  for (const id of ids) {
    const card = findCanvasCard(s.canvasCards, id);
    if (!card) continue;
    if (card.kind === 'item') {
      const title = s.items[card.refId]?.title;
      if (title) parts.push(title);
      continue;
    }
    const doc = s.peekDocument(card.refId);
    const meta = s.docIndex.get(card.refId);
    parts.push(doc ? plainTextOf(doc.markdown).trim() : (meta?.preview ? previewPlainText(decodePreview(meta.preview)) : '') || meta?.title || '');
  }
  return parts.filter(Boolean).join('\n\n');
}

/** Strg/Cmd+C in the browser's copy event: the cards are copied, their plain text goes to the system clipboard. */
export function copyChosenSync(ids: readonly Id[]): string {
  const s = useAppStore.getState();
  const cards = ids.map((id) => findCanvasCard(s.canvasCards, id)).filter((c): c is CanvasCard => !!c);
  useCanvasUi.getState().setCopied(cards);
  const text = plainTextOfCardsSync(ids);
  lastCopiedText = text;
  return text;
}

/**
 * What a pinboard key does (canvasCommands.ts; the visible surface registers this): false = nothing to do, the key goes on.
 * Held keys repeat only the moves and the zoom.
 */
export function runCanvasCommand(cmd: CanvasCommand, repeat: boolean): boolean {
  const chosen = chosenCards();
  // r13-z0 (Z-E4): a chosen connection – Entf deletes it, Enter writes its label, Esc lets go of it
  const edge = chosenEdge();
  // r13-z0 (Z-E3): the target mode – Enter connects the card the focus is on
  const connecting = useCanvasUi.getState().connecting;
  switch (cmd.kind) {
    case 'newNote':
      if (repeat) return true;
      // r13-gk4: a new card is written in – the arrow ends first
      chooseTool('create');
      void createNoteAtPointer();
      return true;
    case 'arrowTool':
      if (!repeat) chooseTool('key-p');
      return true;
    case 'selectTool':
      if (useCanvasUi.getState().tool === 'select') return false;
      if (!repeat) chooseTool('key-v');
      return true;
    case 'zoom':
      zoomStep(cmd.dir);
      return true;
    case 'zoom100':
      if (!repeat) zoomTo(1);
      return true;
    case 'fit':
      if (!repeat) fitView();
      return true;
    case 'remove':
      if (chosen.length === 0 && edge) {
        if (!repeat) void removeChosenEdge(edge);
        return true;
      }
      if (chosen.length === 0) return false;
      if (!repeat) void removeFromCanvas(chosen);
      return true;
    case 'nudge':
      if (chosen.length === 0) return false;
      void useAppStore.getState().moveCards(chosen, cmd.delta);
      return true;
    case 'selectAll':
      chooseAll();
      return true;
    case 'duplicate':
      if (chosen.length === 0) return false;
      if (!repeat) void duplicateChosen(chosen);
      return true;
    case 'open': {
      if (connecting) {
        const target = useCanvasUi.getState().focusId ?? primaryChosen();
        if (!repeat && target) connectModeTap(target);
        return true;
      }
      if (chosen.length === 0 && edge) {
        if (!repeat) useCanvasUi.getState().editEdgeLabel(edge);
        return true;
      }
      const id = primaryChosen();
      if (!id) return false;
      if (!repeat) doubleAction(id);
      return true;
    }
    case 'details':
      // r13-u3 (U-E4): I opens the details panel for the chosen card
      if (repeat) return primaryChosen() !== undefined;
      return openCanvasPanel();
    case 'escape':
      // r13-gk4 (SPEZ §6.4): Esc ends the arrow first
      if (escapeEndsTool(useCanvasUi.getState().tool)) {
        chooseTool('escape');
        return true;
      }
      if (useCanvasUi.getState().selected.length === 0 && !edge) return false;
      chooseNone();
      return true;
    default:
      return false;
  }
}

/** The chosen connection (r13-z0), if it exists on the chosen pinboard. */
export function chosenEdge(): Id | undefined {
  const id = useCanvasUi.getState().edge;
  return id && useAppStore.getState().canvasEdges.get(activeCanvasId())?.has(id) ? id : undefined;
}

/** The primary chosen card, if it exists. */
export function primaryChosen(): Id | undefined {
  const id = primaryCard(useCanvasUi.getState().selected);
  return id && findCanvasCard(useAppStore.getState().canvasCards, id) ? id : undefined;
}
