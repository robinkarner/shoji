// Idle time and input on iOS/Android for the daily backup (r13-k3, 23b requirement 3): a step of the backup runs after the running
// interactions (InteractionManager.runAfterInteractions; at the latest after IDLE_TIMEOUT_MS), and the app's return to the
// foreground counts as an input. Touches themselves reach the backup through the store (backupService: every change of the app's
// state counts as an input there); a direct touch listener at the root is not wired yet (Handtest). The web takes idle.web.ts.

import { AppState, InteractionManager } from 'react-native';

import type { IdleSlot, SchedulerHost } from '@/core/store/backupRun';

/** The step comes after this long at the latest, even when an interaction never ends. */
const IDLE_TIMEOUT_MS = 1000;
/** After the interactions: this long counts as idle for further steps (the JS thread; gestures run on the UI thread). */
const SLOT_MS = 6;

const clock = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

export const idleHost: SchedulerHost = {
  now: clock,
  wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  idle: () =>
    new Promise<IdleSlot>((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        const end = clock() + SLOT_MS;
        resolve({ timeRemaining: () => Math.max(0, end - clock()) });
      };
      InteractionManager.runAfterInteractions(finish);
      setTimeout(finish, IDLE_TIMEOUT_MS);
    }),
  // an event backup (the user waits): the next task, not after the interactions
  soon: () =>
    new Promise<IdleSlot>((resolve) =>
      setTimeout(() => {
        const end = clock() + SLOT_MS;
        resolve({ timeRemaining: () => Math.max(0, end - clock()) });
      }, 0),
    ),
};

/** Reports the return to the foreground to `onInput`; returns the function that stops listening. */
export function watchInput(onInput: () => void): () => void {
  const sub = AppState.addEventListener('change', (state) => {
    if (state === 'active') onInput();
  });
  return () => sub.remove();
}
