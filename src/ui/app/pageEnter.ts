// One entrance for the phone's three pages – an element's details (item/[id]), a document (doc/[id]) and a picture (image/[id])
// (r14-kr3, E60 Fassung 2; Robin N215-9 „vielleicht kann man es ein bisschen smoother gestalten“, N310 „das X bleibt“):
// - natively the stack slides the page in from the right (`slide_from_right`; on iOS the system's push, whose swipe from the edge
//   goes back), with „Bewegung reduzieren“ it only fades;
// - on the web the page's content takes a short step from the right with a fade, about 200 ms, transform and opacity only, from a
//   commit after the first painted frame (useEnteredAfterPaint); with „Bewegung reduzieren“ only the fade.
// Settings and sync have no entrance, no head changes. Replaces (r12s/p08): the same step from the LEFT in each of the three pages on
// the web, and no entrance at all natively (the stack's `animation: 'none'`).

import { AccessibilityInfo, Platform } from 'react-native';

import { pageFade, useEnteredAfterPaint, webTransition } from '@/ui/theme/webTransition';

/** The web's step: a short one, not the whole width (the page's ground covers the view at once). */
export const PAGE_ENTER_PX = 32;
export const PAGE_ENTER_MS = 200;

const web = Platform.OS === 'web';

// natively „Bewegung reduzieren“ as it is now, read when the stack builds a page's options (no render of the root for it)
let reduced = false;
if (!web) {
  void AccessibilityInfo.isReduceMotionEnabled().then(
    (on) => {
      reduced = on;
    },
    () => undefined,
  );
  AccessibilityInfo.addEventListener('reduceMotionChanged', (on) => {
    reduced = on;
  });
}

/** Natively: the stack options of one of the three pages (a function: the navigator asks again at every navigation). */
export function pageEnterOptions(): { animation: 'slide_from_right' | 'fade' } {
  return { animation: reduced ? 'fade' : 'slide_from_right' };
}

const STEP = webTransition('transform, opacity', PAGE_ENTER_MS);
const FADE = pageFade(PAGE_ENTER_MS);
/** Web: `data-pageenter` on the page's content (tests and measurements read its step). */
export const PAGE_ENTER_MARK = (web ? { dataSet: { pageenter: '1' } } : {}) as object;
/** The page's ground on the web: what stands a step to the right never widens the page. */
export const PAGE_GROUND = web ? ({ overflow: 'hidden' } as const) : null;

/** The style of the page's content (web: the entrance; natively none – the stack moves the whole page). */
export function usePageEnter(): object | null {
  const entered = useEnteredAfterPaint(true);
  if (!web) return null;
  // „Bewegung reduzieren“ (webTransition gives nothing then): the fade alone
  if (FADE) return [{ opacity: entered ? 1 : 0 }, FADE];
  return [{ opacity: entered ? 1 : 0, transform: [{ translateX: entered ? 0 : PAGE_ENTER_PX }] }, STEP];
}
