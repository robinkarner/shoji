// The top of a web app on Apple's home screen (N422; rule and reasons: core/layout/homeScreenTop.ts). Below the router's
// SafeAreaProvider the top inset of every reader – the views' shell, the pages, the menus that place themselves under the bar
// (safe.top + topbarHeight) – grows by the reserve at once, so they all stay in step; one place instead of each reader.
// Everywhere else (browser tab, PC, an installed app elsewhere) the insets pass through as they are.
import { createContext, type ReactNode, useContext, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { type EdgeInsets, SafeAreaInsetsContext } from 'react-native-safe-area-context';

import { type HomeScreenEnv, homeScreenTopReserve } from '@/core/layout/homeScreenTop';

let cached: HomeScreenEnv | null | undefined;

/** Where the page runs, read once: display mode and agent do not change while the page lives. */
function homeScreenEnv(): HomeScreenEnv | null {
  if (cached !== undefined) return cached;
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return null;
  cached = {
    displayStandalone: typeof window.matchMedia === 'function' && window.matchMedia('(display-mode: standalone)').matches,
    navigatorStandalone: (navigator as Navigator & { standalone?: boolean }).standalone,
    userAgent: navigator.userAgent ?? '',
    maxTouchPoints: navigator.maxTouchPoints ?? 0,
  };
  return cached;
}

/** The reserve in force (0 outside an Apple home-screen web app). */
const ReserveContext = createContext(0);

/** Adds the reserve to the top inset of everything below it (always the same two providers: the tree never remounts). */
export function HomeScreenTop({ children }: { children: ReactNode }) {
  const insets = useContext(SafeAreaInsetsContext);
  const reserve = insets ? homeScreenTopReserve(homeScreenEnv(), insets.top) : 0;
  const value = useMemo<EdgeInsets | null>(() => (insets && reserve > 0 ? { ...insets, top: insets.top + reserve } : insets), [insets, reserve]);
  return (
    <SafeAreaInsetsContext.Provider value={value}>
      <ReserveContext.Provider value={reserve}>{children}</ReserveContext.Provider>
    </SafeAreaInsetsContext.Provider>
  );
}

/** The reserve in force: the views' shell paints the band above its bar in the bar's tone while it is > 0. */
export function useHomeScreenTopReserve(): number {
  return useContext(ReserveContext);
}

/**
 * The band above a page's own head in the head's tone while the reserve holds – for the pages outside the views' shell that pad
 * their top themselves (settings, sync): without it the band (status bar and reserve) would stand in the page's ground, a dark
 * strip above a lighter head in the dark theme. Lies in the parent's top padding (absolute, top 0), so nothing moves.
 */
export function HomeScreenTopBand({ height, color }: { height: number; color: string }) {
  if (useContext(ReserveContext) <= 0) return null;
  return <View style={[styles.band, { height, backgroundColor: color }]} />;
}

const styles = StyleSheet.create({
  band: { position: 'absolute', left: 0, right: 0, top: 0, pointerEvents: 'none' },
});
