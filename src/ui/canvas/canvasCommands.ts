// Keys of the pinboard (r12c/p17b requirement 7; pattern calendarCommands.ts): N new note at the pointer, + / − zoom a step,
// 0 = 100 %, 1 = fit everything, Entf (and the Rücktaste) takes the chosen cards off the pinboard, the arrows move them by 8
// world units (Shift 64), Strg/Cmd+A chooses every card, Strg/Cmd+D duplicates, Strg/Cmd+C copies, Enter edits or opens, I opens
// the details panel for the chosen card (r13-u3, U-E4: a tap chooses without it),
// Umschalt+F10 and the context-menu key open the card menu, Tab and Umschalt+Tab walk the cards in reading order, Esc lets go of
// the choice (a second Esc hands the focus to the topbar). Strg/Cmd+V is not a key command: the browser's paste event carries the
// clipboard (useCanvasDom.web.ts). r13-gk4 (SPEZ §6.4): P switches the tool „Pfeil“ on and off, V goes back to „Auswählen“, and
// Esc ends the arrow before anything else.
//
// A slim module store without React: the visible pinboard registers what it does (subscribeCanvasCommands, its effect's cleanup
// unregisters), the key hook translates a key with canvasKeyboardCommand and sends it with emitCanvasCommand. Locked while the
// scene is hidden (the hook only listens while the pinboard is the visible view). Mapping in Vitest (tests/unit/canvasSelection.test.ts).

import type { Point } from '@/core/canvas/geometry';
import { arrowDelta } from '@/core/canvas/selection';
import type { KeyLike } from '@/ui/state/appStore';

export type CanvasCommand =
  | { kind: 'newNote' }
  | { kind: 'zoom'; dir: 1 | -1 }
  | { kind: 'zoom100' }
  | { kind: 'fit' }
  | { kind: 'remove' }
  | { kind: 'nudge'; delta: Point }
  | { kind: 'selectAll' }
  | { kind: 'duplicate' }
  | { kind: 'copy' }
  | { kind: 'open' }
  | { kind: 'details' }
  | { kind: 'menu' }
  | { kind: 'tab'; dir: 1 | -1 }
  | { kind: 'arrowTool' }
  | { kind: 'selectTool' }
  | { kind: 'escape' };

/** The command of a key on the pinboard; undefined = not a pinboard key (it goes on to the global keys). */
export function canvasKeyboardCommand(ev: KeyLike): CanvasCommand | undefined {
  const mod = ev.ctrlKey || ev.metaKey;
  const key = ev.key.length === 1 ? ev.key.toLowerCase() : ev.key;
  if (ev.altKey) return undefined;
  if (mod) {
    if (ev.shiftKey) return undefined;
    if (key === 'a') return { kind: 'selectAll' };
    if (key === 'd') return { kind: 'duplicate' };
    if (key === 'c') return { kind: 'copy' };
    return undefined;
  }
  if (key === 'Tab') return { kind: 'tab', dir: ev.shiftKey ? -1 : 1 };
  if ((key === 'F10' && ev.shiftKey) || key === 'ContextMenu') return { kind: 'menu' };
  const delta = arrowDelta(ev.key, ev.shiftKey);
  if (delta) return { kind: 'nudge', delta };
  // + and − as typed (a German keyboard has its own +; the US one types it with Shift on =), the number block's as well
  if (key === '+' || key === '=') return { kind: 'zoom', dir: 1 };
  if (key === '-' || key === '−' || key === '_') return { kind: 'zoom', dir: -1 };
  if (ev.shiftKey) return undefined;
  switch (key) {
    case 'n':
      return { kind: 'newNote' };
    case 'i':
      return { kind: 'details' };
    case 'p':
      return { kind: 'arrowTool' };
    case 'v':
      return { kind: 'selectTool' };
    case '0':
      return { kind: 'zoom100' };
    case '1':
      return { kind: 'fit' };
    case 'Delete':
    case 'Backspace':
      return { kind: 'remove' };
    case 'Enter':
      return { kind: 'open' };
    case 'Escape':
      return { kind: 'escape' };
    default:
      return undefined;
  }
}

/** What the visible pinboard does for a command; false = nothing to do (the key goes on unhandled). */
export type CanvasCommandTarget = (cmd: CanvasCommand, repeat: boolean) => boolean;

interface CommandState {
  targets: CanvasCommandTarget[];
}

/** One stack per page, also over Fast Refresh. */
function commandState(): CommandState {
  const g = globalThis as unknown as { __appCanvasCommands?: CommandState };
  if (!g.__appCanvasCommands) g.__appCanvasCommands = { targets: [] };
  return g.__appCanvasCommands;
}

/** Registers the pinboard; the result unregisters it. The last registered one gets the commands. */
export function subscribeCanvasCommands(target: CanvasCommandTarget): () => void {
  const state = commandState();
  const entry: CanvasCommandTarget = (cmd, repeat) => target(cmd, repeat);
  state.targets.push(entry);
  return () => {
    const i = state.targets.indexOf(entry);
    if (i >= 0) state.targets.splice(i, 1);
  };
}

/** Sends a command to the last registered pinboard; false = none registered or it had nothing to do. */
export function emitCanvasCommand(cmd: CanvasCommand, repeat = false): boolean {
  const { targets } = commandState();
  const target = targets[targets.length - 1];
  return target ? target(cmd, repeat) : false;
}
