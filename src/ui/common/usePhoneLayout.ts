// The phone's operation from the window (r14-fo, E11; Robin N224 „Das Problem heute sieht man quer vom Kalender nichts.“, N235
// Ansatz A R1): narrower than 768 px OR lower than 500 px – the rule itself is core/layout/breakpoints isPhoneLayout, these are only
// its two readers in the UI: the hook for a render (from useWindowDimensions, so a component renders as it did with the width)
// and the read of the moment for handlers outside a render (taps, menus, store actions). No other place compares the window with
// 768 or 500 (tests/unit/phoneLayoutGuard.test.ts).

import { type Context, createContext, useContext } from 'react';
import { Dimensions, useWindowDimensions } from 'react-native';
import { type EdgeInsets, SafeAreaInsetsContext } from 'react-native-safe-area-context';

import { isPhoneLayout } from '@/core/layout/breakpoints';

const NO_INSETS: EdgeInsets = { top: 0, right: 0, bottom: 0, left: 0 };
/** Stands in where the library's context is missing (a test that mocks the module with useSafeAreaInsets only). */
const NO_CONTEXT = createContext<EdgeInsets | null>(null);

/**
 * The safe area's insets (notch, home indicator) for what the phone's operation places itself – the sheets and menus across
 * (R14-FO-B1, R14-FO-G2); zero outside a SafeAreaProvider (component tests, a host without it) instead of throwing as
 * useSafeAreaInsets does.
 */
export function useSafeInsets(): EdgeInsets {
  const context = (SafeAreaInsetsContext as Context<EdgeInsets | null> | undefined) ?? NO_CONTEXT;
  return useContext(context) ?? NO_INSETS;
}

/** Hook: the window asks for the phone's operation now (the form of a view, details as a page, sheets, the phone's bar). */
export function usePhoneLayout(): boolean {
  const { width, height } = useWindowDimensions();
  return isPhoneLayout(width, height);
}

/** The same rule read now, outside a render (a tap, a menu row, a store action). */
export function phoneLayoutNow(): boolean {
  const { width, height } = Dimensions.get('window');
  return isPhoneLayout(width, height);
}

/** The window's size now, for core rules that take width and height (inspectorPlacement, sidePlacement) outside a render. */
export function windowNow(): { width: number; height: number } {
  const { width, height } = Dimensions.get('window');
  return { width, height };
}
