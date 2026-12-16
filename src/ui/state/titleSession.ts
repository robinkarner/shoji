// The title session of the app (r14-gl4, G-E9; N372, N024; rule: core/layout/titleSession). One draft per item while its
// title is written: the card or block (InlineTitle, place 'item'), the calendar's detail card head ('card') and the details' title
// ('panel') all show it; the place with the caret writes. A place that takes the caret (`claimTitle`) moves the session there –
// nothing is saved, no undo entry, no toast. A field that loses its caret or goes (`leaveTitle`) takes the session only when no
// other place took it since (its turn is still the last) – decided once no pointer is pressed and a task later, when the click that
// moves the caret has run (with the mouse the blur comes at the press, the click that moves it at the release). Enter takes it at
// once (`commitTitleSession`), Esc gives the start back (`cancelTitleSession`), a view switch takes it (a transient layer), leaving
// the app saves it and the session stays (an open draft). One session is one undo entry with one toast (none when it lived only in
// the details' title); the first title of a new item goes into its creation's entry (appStore applyAction, GL9).
// The published draft (`id`, `text`) is what the board lays the card out with and what the other places show – from the first
// input on (r14-kt KE2: an open title nothing was typed in is drawn as at rest). It replaces useTitleDraft (r12s/p10's one-way
// mirror). The pinboard's card writes through the session as well (GL4b, place 'item').
// Every field that writes registers while it can (`registerTitleWriter`): a session whose place has no field left (R14-GL4-B1: the
// caret moved to a place that then opened none) is taken at the next press anywhere and when the details change their item – it
// never hangs on, swallowing keys.

import { Platform } from 'react-native';
import { create } from 'zustand';

import type { Id } from '@/core/domain/types';
import { beginTitleSession, followStoredInSession, moveSession, savedInSession, sessionToast, type TitlePlace, type TitleSession, titleToCommit, titleToRestore, typeInSession } from '@/core/layout/titleSession';
import { registerTransientLayer } from '@/ui/app/transientLayers';
import { watchPressedPointers, whenReleased } from '@/ui/common/pressedPointers';
import { useAppStore } from '@/ui/state/appStore';
import { useTitleEdit } from '@/ui/state/itemUi';
import { registerOpenDraft } from '@/ui/state/openDrafts';

export type { TitlePlace } from '@/core/layout/titleSession';

interface TitleSessionState {
  /** The running session (one item at a time). */
  session: TitleSession | undefined;
  /** How often a place took the caret – a field takes the session at its end only while its own turn is the last. */
  turn: number;
  /** The published draft: its item (undefined: none) and text. */
  id: Id | undefined;
  text: string;
  /** Publishes `text` as the draft of `id` (a field whose drawn title gave way or whose lines were measured). */
  set(id: Id, text: string): void;
}

export const useTitleSession = create<TitleSessionState>((set, get) => ({
  session: undefined,
  turn: 0,
  id: undefined,
  text: '',
  set: (id, text) => {
    const s = get();
    if (s.id !== id || s.text !== text) set({ id, text });
  },
}));

/** The open fields of each item's title (mounted and able to write), counted. */
const writers = new Map<Id, number>();

/**
 * A field of `id`'s title is open (the item's own, the card's head, the details', the pinboard's) – returns its end. R14-GL4-B1: a
 * session no field of its item writes any more is taken at the next press (takeOrphanTitle) and when the details change their
 * item. Counted per item, not per place: a field that stays mounted while the session moved (the card's head of a day without a
 * readable field) takes the caret back at its focus or key (InlineTitle ownCaret).
 */
export function registerTitleWriter(id: Id): () => void {
  writers.set(id, (writers.get(id) ?? 0) + 1);
  let done = false;
  return () => {
    if (done) return;
    done = true;
    const n = (writers.get(id) ?? 1) - 1;
    if (n > 0) writers.set(id, n);
    else writers.delete(id);
  };
}

/** Does the session of `id` run while no field of the item is open (any more)? */
export function titleSessionOrphaned(id: Id): boolean {
  return !!titleSessionOf(id) && !writers.has(id);
}

/**
 * R14-GL4-B1: the running session is taken when no field of its item is open – called at the start of every press (web: the window's
 * pointerdown in the capture phase; natively the root's touch start, cardTap ROOT_TOUCH_PROPS), before that press's own handlers.
 */
export function takeOrphanTitle(): void {
  const s = useTitleSession.getState().session;
  if (s && titleSessionOrphaned(s.itemId)) commitTitleSession(s.itemId);
}

/** How long a tap on a place that does not take the caret holds it in the details' title (the rest of that tap, web touch). */
const HOLD_CARET_MS = 350;
let caretHeld: { id: Id; at: number } | undefined;

/**
 * R14-GL4-B1: a tap on a place of `id` that writes no field of its own while the details' title writes it (a block whose day holds no
 * readable field, the overlay over it) – the details' title keeps the caret. Web: the rest of that tap (the compatibility mousedown,
 * which would focus the block) is kept from moving the focus, so the field never blurs and a key typed right after the tap arrives;
 * a refocus after a blur came too late for it (the browser handles keys before timers). A blur that still comes gives the focus
 * back (TitleField `holdsCaret`, the net).
 */
export function holdTitleCaret(id: Id): void {
  caretHeld = { id, at: Date.now() };
  if (Platform.OS !== 'web' || typeof window === 'undefined') return;
  const keep = (e: Event) => {
    window.removeEventListener('mousedown', keep, true);
    if (titleCaretHeld(id)) e.preventDefault();
  };
  window.addEventListener('mousedown', keep, true);
  setTimeout(() => window.removeEventListener('mousedown', keep, true), HOLD_CARET_MS);
}

/** Does a tap of just now hold the caret of `id` in the details' title (holdTitleCaret)? */
export function titleCaretHeld(id: Id): boolean {
  return caretHeld?.id === id && Date.now() - caretHeld.at < HOLD_CARET_MS;
}

const TITLE_CHANGED = 'Titel geändert';

/** The unregistrations of the running session's transient layer and open draft. */
let unwatch: (() => void) | undefined;

function stored(id: Id): string | undefined {
  return useAppStore.getState().items[id]?.title;
}

/** The running session of `id`, else undefined. */
export function titleSessionOf(id: Id): TitleSession | undefined {
  const s = useTitleSession.getState().session;
  return s?.itemId === id ? s : undefined;
}

/** The draft every place of `id` shows while its session runs, else undefined. */
export function titleDraftOf(id: Id): string | undefined {
  return titleSessionOf(id)?.text;
}

/**
 * The place `place` takes the caret of `id`'s title: the running session moves there (nothing saved), else one begins with the
 * stored title – a session of another item is taken first (a change of selection takes it). Returns this place's turn. The details'
 * title taking it ends the edit in the item (its field goes, the item shows the draft).
 */
export function claimTitle(id: Id, place: TitlePlace): number {
  // the presses from now on: a blur at a press waits for its release (leaveTitle)
  watchPressedPointers();
  const running = useTitleSession.getState().session;
  if (running && running.itemId !== id) commitTitleSession(running.itemId);
  const cur = titleSessionOf(id);
  const title = stored(id);
  const next = cur ? moveSession(cur, place) : beginTitleSession(id, title ?? '', place);
  const turn = useTitleSession.getState().turn + 1;
  useTitleSession.setState({ session: next, turn });
  if (!cur) watch(id);
  if (place === 'panel') useTitleEdit.getState().stopIf(id);
  return turn;
}

/** `text` was typed at `place` – the draft of every place of `id` (a session begins when none runs). */
export function typeTitle(id: Id, text: string, place: TitlePlace): void {
  if (!titleSessionOf(id)) claimTitle(id, place);
  const cur = titleSessionOf(id);
  if (!cur) return;
  const next = typeInSession(cur, text, place);
  const st = useTitleSession.getState();
  if (next === cur && st.id === id && st.text === text) return;
  useTitleSession.setState({ session: next, id, text });
}

/** The stored title of `id` changed: an untouched draft follows it, a typed one stays (followDrafts). Returns the draft now. */
export function followTitle(id: Id, title: string): string | undefined {
  const cur = titleSessionOf(id);
  if (!cur) return undefined;
  const next = followStoredInSession(cur, title);
  if (next === cur) return cur.text;
  const st = useTitleSession.getState();
  useTitleSession.setState(st.id === id ? { session: next, text: next.text } : { session: next });
  return next.text;
}

/** Did another place take the caret of `id` since `turn` (the session runs on elsewhere)? */
export function titleMovedOn(id: Id, turn: number): boolean {
  return !!titleSessionOf(id) && useTitleSession.getState().turn !== turn;
}

/**
 * The field at turn `turn` lost its caret or went: the session of `id` is taken unless another place takes the caret meanwhile –
 * decided once no pointer is pressed, a task after the release (natively at once, a task later). `quiet`: without a toast.
 */
export function leaveTitle(id: Id, turn: number, quiet = false): void {
  whenReleased(() =>
    setTimeout(() => {
      if (titleSessionOf(id) && useTitleSession.getState().turn === turn) commitTitleSession(id, quiet);
    }, 0),
  );
}

function end(): void {
  unwatch?.();
  unwatch = undefined;
  // after the save (r13-k1): the board takes the saved title in the same step as the draft's end, the card keeps its height
  useTitleSession.setState({ session: undefined, id: undefined, text: '' });
}

/**
 * Takes the session of `id` now (Enter, a press elsewhere decided, a change of selection or view): its draft is stored – one undo
 * entry, one toast unless it lived only in the details (or `quiet`). Returns whether a title was stored.
 */
export function commitTitleSession(id: Id, quiet = false): boolean {
  const cur = titleSessionOf(id);
  if (!cur) return false;
  const app = useAppStore.getState();
  const item = app.items[id];
  const title = item ? titleToCommit(cur, item.title) : undefined;
  if (item && title) store(id, item.title, title, !quiet && sessionToast(cur));
  end();
  return title !== undefined;
}

/** One undo entry „Titel geändert“ (`toast`: with its toast, the store's default). */
function store(id: Id, before: string, title: string, toast: boolean): void {
  const app = useAppStore.getState();
  const patches = [{ itemId: id, before: { title: before }, after: { title } }];
  void (toast ? app.applyAction(TITLE_CHANGED, patches) : app.applyAction(TITLE_CHANGED, patches, false));
}

/** Esc: the session of `id` ends; what it saved on its way (leaving the app) is given back – one undo entry, no toast. */
export function cancelTitleSession(id: Id): void {
  const cur = titleSessionOf(id);
  if (!cur) return;
  const app = useAppStore.getState();
  const item = app.items[id];
  const back = item ? titleToRestore(cur, item.title) : undefined;
  if (item && back !== undefined) store(id, item.title, back, false);
  end();
}

/** Saves the draft of `id` now, the session stays (leaving the app, the calendar's lift of the item). */
export function saveTitleNow(id: Id): void {
  const cur = titleSessionOf(id);
  if (!cur) return;
  const app = useAppStore.getState();
  const item = app.items[id];
  const title = item ? titleToCommit(cur, item.title) : undefined;
  if (!item || !title) return;
  store(id, item.title, title, sessionToast(cur));
  const now = titleSessionOf(id);
  if (now) useTitleSession.setState({ session: savedInSession(now, title) });
}

/** Tests: no session, no draft, nothing registered (a field left open by the case before ends with its timers cleared). */
export function resetTitleSessionForTests(): void {
  end();
  caretHeld = undefined;
  useTitleSession.setState({ turn: 0 });
}

/**
 * A view switch takes the session, leaving the app saves it – registered while the session runs; in the web every press first takes
 * a session no field writes any more (R14-GL4-B1; natively the root's touch start does, cardTap ROOT_TOUCH_PROPS).
 */
function watch(id: Id): void {
  unwatch?.();
  const offLayer = registerTransientLayer(() => commitTitleSession(id));
  const offDraft = registerOpenDraft(() => saveTitleNow(id));
  const web = Platform.OS === 'web' && typeof window !== 'undefined';
  if (web) window.addEventListener('pointerdown', takeOrphanTitle, { capture: true, passive: true });
  unwatch = () => {
    offLayer();
    offDraft();
    if (web) window.removeEventListener('pointerdown', takeOrphanTitle, { capture: true });
  };
}
