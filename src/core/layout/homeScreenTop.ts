// The top of a web app on Apple's home screen (N422; N415, N422,
// docs/wissen/geraete-sonderfaelle.md GSF-02, GSF-04).
// The page lies under the status bar (public/index.html: viewport-fit=cover, status bar black-translucent), so the top inset
// (env(safe-area-inset-top), react-native-safe-area-context) is the status bar's height and the header starts below it. iOS and
// iPadOS 27.0 to 27.2 draw a frosted edge effect over the status bar AND about 35–40 px below it, over whatever the page draws
// there, opaque bars included (WebKit bugs 324438, 301994); a page cannot switch it off. So in exactly that case the top inset
// grows by a reserve: the band above the header then carries only a plain tone, and a blur over a plain tone cannot be seen.
// Nothing changes in a browser tab (no standalone display), on a PC or another platform's installed app (no Apple touch device,
// no top inset) and natively (the web variant alone asks, src/ui/app/HomeScreenTop.web.tsx).

/**
 * The reserve below the status bar: the depth of the frosted band under it – 40 px on Robin's iPad (inset 32, grain down to
 * y = 71, flat from 72; GSF-02), 35 pt on an iPhone 18 Pro Max (inset 62, sharp from 97; GSF-04). The larger one, so that even
 * content flush with the header's top edge stands outside.
 */
export const HOME_SCREEN_TOP_RESERVE = 40;

/** What the page knows about where it runs (read once by the web variant). */
export interface HomeScreenEnv {
  /** matchMedia('(display-mode: standalone)'): opened from the home screen (or an installed app elsewhere). */
  displayStandalone: boolean;
  /** navigator.standalone: Apple's own mark of a home-screen web app (iOS/iPadOS only; undefined in every other browser). */
  navigatorStandalone: boolean | undefined;
  userAgent: string;
  /** navigator.maxTouchPoints */
  maxTouchPoints: number;
}

/**
 * An iPhone, iPod or iPad: the agent names it, or – iPadOS asks for the desktop site by default – it says „Macintosh“ but has
 * touch points (no Mac has a touch screen).
 */
export function isAppleTouchDevice(userAgent: string, maxTouchPoints: number): boolean {
  if (/\b(iPhone|iPad|iPod)\b/.test(userAgent)) return true;
  return /\bMacintosh\b/.test(userAgent) && maxTouchPoints > 1;
}

/** A web app opened from the home screen of an iPhone or iPad – added from Safari or from Chrome alike (GSF-13). */
export function isAppleHomeScreenWebApp(env: HomeScreenEnv): boolean {
  if (env.navigatorStandalone === true) return true;
  return env.displayStandalone && isAppleTouchDevice(env.userAgent, env.maxTouchPoints);
}

/**
 * The reserve added to the top inset: HOME_SCREEN_TOP_RESERVE in an Apple home-screen web app whose page lies under the status
 * bar (top inset > 0), else 0. With the status bar style „default“ the page starts below the bar (inset 0, GSF-11) and keeps
 * its place; iPhone across has no status bar (inset 0) either.
 */
export function homeScreenTopReserve(env: HomeScreenEnv | null, insetTop: number): number {
  return env !== null && insetTop > 0 && isAppleHomeScreenWebApp(env) ? HOME_SCREEN_TOP_RESERVE : 0;
}
