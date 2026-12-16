// Sorting a tray chip with the keyboard (r13-kd6a, Auftrag runde13-kalender Paket KD6a requirement 3; Durchsicht §5 Runde 5: „Mit
// der Tastatur verschiebst du wie im Board: Leertaste hebt, Pfeile verschieben, Enter legt ab“). Like the board: Space lifts the
// focused chip, ↑/← and ↓/→ move it one place in its column group, Space or Enter put it down there, Esc (and Strg/Cmd+Z) cancel.
//
// A slim module store like calendarCommands.ts: the calendar registers what lifting, moving, dropping and cancelling do
// (subscribeTrayKeyboard, in an effect – the return value unregisters); the keyboard listener (useKeyboardShortcuts.web.ts) sends
// the keys to the last registered calendar. `itemId` is the chip lifted now: it shows raised (only it renders, at the lift and the
// drop); the steps write the neighbours' offsets as SharedValues (useCalendarDrag showTraySort) and render nothing.

import { create } from 'zustand';

import type { Id } from '@/core/domain/types';

/** The chip lifted by the keyboard (undefined = none). */
export const useTrayKeyboard = create<{ itemId: Id | undefined }>(() => ({ itemId: undefined }));

/** What a registered calendar does with the keys (Calendar.tsx). */
export interface TrayKeyboardTarget {
  /** Lift the chip `itemId` of pack `pack` (it is focused in the tray); false = it does not sort there (nothing happens). */
  lift(itemId: Id, pack: string): boolean;
  /** One place on (−1 earlier, +1 later in its group); false = at the group's end (it stays). */
  move(dir: -1 | 1): boolean;
  /** Put it down where it is shown (a sort when that is not its place). */
  drop(): void;
  /** Back to its place, nothing changes. */
  cancel(): void;
}

interface TrayKeyboardState {
  targets: TrayKeyboardTarget[];
}

/** One stack per page, also across Fast Refresh (a reloaded module would not see the mounted calendar otherwise). */
function keyboardState(): TrayKeyboardState {
  const g = globalThis as unknown as { __appTrayKeyboard?: TrayKeyboardState };
  if (!g.__appTrayKeyboard) g.__appTrayKeyboard = { targets: [] };
  return g.__appTrayKeyboard;
}

/** Register a calendar; the return value unregisters it (fits as an effect's cleanup). The last registered one gets the keys. */
export function subscribeTrayKeyboard(target: TrayKeyboardTarget): () => void {
  const state = keyboardState();
  const entry: TrayKeyboardTarget = {
    lift: (id, pack) => target.lift(id, pack),
    move: (dir) => target.move(dir),
    drop: () => target.drop(),
    cancel: () => target.cancel(),
  };
  state.targets.push(entry);
  return () => {
    const i = state.targets.indexOf(entry);
    if (i >= 0) state.targets.splice(i, 1);
  };
}

function target(): TrayKeyboardTarget | undefined {
  const { targets } = keyboardState();
  return targets[targets.length - 1];
}

/** Is a tray chip lifted by the keyboard now? */
export function trayKeyboardLifted(): Id | undefined {
  return useTrayKeyboard.getState().itemId;
}

/** Space on a focused tray chip of pack `pack` (its data-traychip): lift it (false = no calendar or it does not sort). */
export function liftTrayChip(itemId: Id, pack: string): boolean {
  return target()?.lift(itemId, pack) ?? false;
}

/** An arrow while a chip is lifted. */
export function moveTrayChip(dir: -1 | 1): boolean {
  return target()?.move(dir) ?? false;
}

/** Space or Enter while a chip is lifted. */
export function dropTrayChip(): void {
  target()?.drop();
}

/** Esc (or leaving the calendar) while a chip is lifted. */
export function cancelTrayChip(): void {
  const t = target();
  if (t) t.cancel();
  else useTrayKeyboard.setState({ itemId: undefined });
}
