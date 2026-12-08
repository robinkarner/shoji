// Idle time and input in the web for the daily backup (r13-k3, 23b requirement 3): a step of the backup runs in an idle callback
// (requestIdleCallback; where it is missing – Safari – one frame later through setTimeout; an event backup, which the user waits
// for, in its own task: `soon`), and every input of the user –
// pressing, a move with a pressed button or a finger, a key, the wheel – is reported, so the backup pauses until the next rest.
// Listeners in the capture phase and passive: they never delay or change an event. The native app takes idle.ts.

import type { IdleSlot, SchedulerHost } from '@/core/store/backupRun';

/** The idle callback comes after this long at the latest, even when the page is never idle (an animation without end). */
const IDLE_TIMEOUT_MS = 1000;
/** Without requestIdleCallback: the time after a frame that counts as idle. */
const FALLBACK_SLOT_MS = 6;
/** An event backup's slot in its own task (the user waits; well below a long task of 50 ms). */
const SOON_SLOT_MS = 10;

type IdleWindow = { requestIdleCallback?: (cb: (deadline: IdleSlot & { didTimeout: boolean }) => void, opts?: { timeout: number }) => number };

export const idleHost: SchedulerHost = {
  now: () => performance.now(),
  wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  idle: () =>
    new Promise<IdleSlot>((resolve) => {
      const ric = (globalThis as IdleWindow).requestIdleCallback;
      // a callback after its timeout (the page was never idle) grants one step only
      if (typeof ric === 'function') ric((d) => resolve(d.didTimeout ? { timeRemaining: () => 0 } : d), { timeout: IDLE_TIMEOUT_MS });
      else
        requestAnimationFrame(() =>
          setTimeout(() => {
            const end = performance.now() + FALLBACK_SLOT_MS;
            resolve({ timeRemaining: () => Math.max(0, end - performance.now()) });
          }, 0),
        );
    }),
  soon: () =>
    new Promise<IdleSlot>((resolve) =>
      setTimeout(() => {
        const end = performance.now() + SOON_SLOT_MS;
        resolve({ timeRemaining: () => Math.max(0, end - performance.now()) });
      }, 0),
    ),
};

/** Reports every input of the user to `onInput`; returns the function that stops listening. */
export function watchInput(onInput: () => void): () => void {
  if (typeof window === 'undefined') return () => undefined;
  const opts: AddEventListenerOptions = { capture: true, passive: true };
  const any = () => onInput();
  const moved = (e: PointerEvent) => {
    if (e.buttons !== 0 || e.pointerType === 'touch') onInput();
  };
  const plain = ['pointerdown', 'keydown', 'wheel', 'touchstart', 'touchmove'] as const;
  for (const type of plain) window.addEventListener(type, any, opts);
  window.addEventListener('pointermove', moved, opts);
  return () => {
    for (const type of plain) window.removeEventListener(type, any, opts);
    window.removeEventListener('pointermove', moved, opts);
  };
}
