// The key N creates an item in Board and Calendar (r12c/p18 requirement 3b, Musterkatalog 15a Anf. 7, row „Anlegen“). The key
// handler (useKeyboardShortcuts.web.ts) cannot reach what „new item“ means in each view – the board knows its cells and its
// details, the phone board its FAB, the calendar its days – so each view announces its answer here and the handler asks the one of
// the view that is showing. Like calendarCommands.ts, a slim module store without React: no state, no render.

import type { KindChoice } from '@/core/domain/itemKind';
import type { Id } from '@/core/domain/types';

/** Which view answers: the board (matrix or phone) or the calendar. */
export type CreateScope = 'board' | 'calendar';

/**
 * Creates the item; `anchorId` = the item the user has chosen (focused card, else the selection), if any; `kind` = what to create
 * (r13-g11, G11-E6: N a task, Umschalt+N an appointment – a view that knows only one way creates that one).
 */
export type CreateHandler = (anchorId?: Id, kind?: KindChoice) => void;

interface CreateState {
  handlers: Record<CreateScope, CreateHandler[]>;
}

/** One list per page, also across Fast Refresh (a reloaded module would otherwise not see the mounted view). */
function createState(): CreateState {
  const g = globalThis as unknown as { __appCreateCommands?: CreateState };
  if (!g.__appCreateCommands) g.__appCreateCommands = { handlers: { board: [], calendar: [] } };
  return g.__appCreateCommands;
}

/** Announce a view's answer; the return value withdraws it (an effect's cleanup). The last announced one of a scope answers. */
export function subscribeCreateCommand(scope: CreateScope, handler: CreateHandler): () => void {
  const list = createState().handlers[scope];
  // an own wrapper: the same function announced twice can be withdrawn twice
  const entry: CreateHandler = (anchorId, kind) => handler(anchorId, kind);
  list.push(entry);
  return () => {
    const i = list.indexOf(entry);
    if (i >= 0) list.splice(i, 1);
  };
}

/** Ask the view of `scope` to create an item of `kind`. false = no view announced itself (the key stays unhandled). */
export function emitCreateCommand(scope: CreateScope, anchorId?: Id, kind: KindChoice = 'task'): boolean {
  const list = createState().handlers[scope];
  const handler = list[list.length - 1];
  if (!handler) return false;
  handler(anchorId, kind);
  return true;
}

// ── The chosen place (r14-gl9, Auftrag runde14-1.1-grundlagen Paket GL9 requirement 1, GPV2) ──
// A first click or tap on free area chooses a place for a new item: the calendar's ring (createFlow useCreateSpot), the board's chosen
// area (addFieldReveal chosenArea). While one stands, a typed character creates there – the item of the kind the place's preselected
// button names, the character the first of its title – instead of reaching a shortcut (before: „Zahnarzt“ at the ring gave „arzt“,
// all-day today). Each view announces its place here as it announces N; the key handler asks the shown view's.

/** A view's chosen place: the kind its preselected button names while one stands (undefined: none), and the way to create there. */
export interface CreateSpotTarget {
  kind(): KindChoice | undefined;
  create(kind: KindChoice): void;
}

interface SpotState {
  spots: Record<CreateScope, CreateSpotTarget[]>;
}

function spotState(): SpotState {
  const g = globalThis as unknown as { __appCreateSpots?: SpotState };
  if (!g.__appCreateSpots) g.__appCreateSpots = { spots: { board: [], calendar: [] } };
  return g.__appCreateSpots;
}

/** Announce a view's chosen place; the return value withdraws it. The last announced one of a scope answers. */
export function subscribeCreateSpot(scope: CreateScope, target: CreateSpotTarget): () => void {
  const list = spotState().spots[scope];
  const entry: CreateSpotTarget = { kind: () => target.kind(), create: (kind) => target.create(kind) };
  list.push(entry);
  return () => {
    const i = list.indexOf(entry);
    if (i >= 0) list.splice(i, 1);
  };
}

/** The kind of the place chosen in the view of `scope` – undefined while none stands (or no view announced itself). */
export function chosenSpotKind(scope: CreateScope): KindChoice | undefined {
  const list = spotState().spots[scope];
  return list[list.length - 1]?.kind();
}

/** Creates an item of `kind` at the place chosen in the view of `scope`; false when none stands. */
export function createAtSpot(scope: CreateScope, kind: KindChoice): boolean {
  const list = spotState().spots[scope];
  const target = list[list.length - 1];
  if (!target?.kind()) return false;
  target.create(kind);
  return true;
}

/** A key as the rules below read it (KeyboardEvent has it; `altGraph`: AltGr held, which types „@“ or „€“ with Strg+Alt set). */
export interface TypedKeyLike {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  isComposing?: boolean;
  altGraph?: boolean;
}

/** One printable character (a code point that is no control; „ä“, „€“, an emoji count as one), not a named key like „Enter“. */
const ONE_CHAR = /^[^\p{Cc}]$/u;

/** The key types a character: one printable code point without Strg, Cmd or Alt (AltGr types; an input method composing does not). */
export function typedCharacter(ev: TypedKeyLike): boolean {
  if (ev.isComposing || ev.metaKey) return false;
  if ((ev.ctrlKey || ev.altKey) && !ev.altGraph) return false;
  return ONE_CHAR.test(ev.key);
}

/**
 * What a key does while a place is chosen (the table in docs/nachweise/runde14/r14-gl9): 'type' – a character creates there and
 * begins the title (capitals, digits and T too); 'create' – Enter creates there with the title marked, as the preselected button does;
 * 'swallow' – Space does nothing (no title begins with it, and it neither scrolls the page nor presses the focused control). Every
 * other key stays the command it is (Esc, the arrows, Strg/Cmd and Alt combinations, Tab, Entf): undefined.
 */
export function spotKey(ev: TypedKeyLike): 'type' | 'create' | 'swallow' | undefined {
  if (ev.isComposing || ev.ctrlKey || ev.metaKey || ev.altKey) return ev.altGraph && typedCharacter(ev) && ev.key !== ' ' ? 'type' : undefined;
  if (ev.key === 'Enter') return ev.shiftKey ? undefined : 'create';
  if (ev.key === ' ') return 'swallow';
  return typedCharacter(ev) ? 'type' : undefined;
}
