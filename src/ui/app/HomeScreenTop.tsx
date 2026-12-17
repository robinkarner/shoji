// The top of a web app on Apple's home screen (N422, core/layout/homeScreenTop.ts). Natively nothing: the app has no home-screen
// web app and keeps its insets as they are. Web variant: HomeScreenTop.web.tsx.
import type { ReactNode } from 'react';

/** Natively a pass-through. */
export function HomeScreenTop({ children }: { children: ReactNode }) {
  return <>{children}</>;
}

/** Natively no reserve. */
export function useHomeScreenTopReserve(): number {
  return 0;
}

/** Natively no band. */
export function HomeScreenTopBand(_props: { height: number; color: string }) {
  return null;
}
