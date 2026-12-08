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
