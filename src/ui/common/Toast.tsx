// Undo-Toast (Plan §7.2): invers zum Theme, 5 s, Aktion „Rückgängig“. Respektiert die Safe-Area.
// Abstand nach unten: 24 px über der Safe-Area; auf dem Handy-Board und im Handy-Kalender liegt er über dem FAB (Plan §6.7 Nr. 6;
// der Kalender seit der Sammelrunde 1.1-M, NATIV-5). Seiten mit eigener Bodenleiste oder offenem Menü setzen ihn über
// setToastBottomInset (Modul-Speicher, kein Store-Render): Handy-Board mit offenem FAB-Menü über dem Menü.
// Touch-Ziel (Entscheidung D7): „Rückgängig“ ist die ganze Höhe des Toasts (≥ 44 px) und mindestens 44 px breit; vorher
// 88 × 23 px mit hitSlop, das react-native-web an Pressable nicht auswertet. r12c/p15a (C-E2, Anf. 2): the toast is no longer
// the only way back on the phone – the compact topbar carries a Rückgängig button in every view (Wiederholen on a long press).
// r12c/p17c (Anf. 1): an optional second action before „Rückgängig“ (`toast.action`, „Anzeigen“ after „Auf Pinnwand legen …“) –
// the same full-height button of at least 44 × 44 px (D7); a press closes the toast first, then runs it. r14-ko (KE3): after an undo
// it is the toast's only button, „Wiederholen“ (appStore undo).
// R13-U11-B2: the card itself lives in ToastCard.tsx (without the router); an open window with undoable actions draws it above its
// scrim (WindowToast) – then this host draws nothing and keeps only the timer.

import { usePathname } from 'expo-router';
import { useEffect, useSyncExternalStore } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { TOAST_DEFAULT_BOTTOM, ToastCard } from './ToastCard';
import { getToastBottomInset, getToastWindows, setToastBottomInset, subscribeToastBottomInset, subscribeToastWindows } from './toastInset';
import { usePhoneLayout } from './usePhoneLayout';

import { fabToastInset } from '@/core/layout/fabCorner';
import { viewOfPath } from '@/ui/app/views';
import { useAppStore } from '@/ui/state/appStore';

/**
 * Abstand über dem FAB des Handy-Boards ohne Safe-Area (MobileBoard): der Toast sitzt 12 px über dem „+“. r14-gf7: one rule with
 * the button's place (core/layout/fabCorner, N215-6) – without a safe area 16 + 56 + 12.
 */
export const TOAST_ABOVE_FAB = fabToastInset(0);

// ---- Abstand nach unten als Modul-Speicher: seit r13-u0 in toastInset.ts (ohne Router), hier weitergereicht
export { getToastBottomInset, setToastBottomInset };

/**
 * Standardabstand ohne gesetzten Wert: über dem FAB auf dem Handy-Board (dessen Fuß hängt an der Safe-Area, fabCorner). r14-fo
 * (E11): `phone` is the phone's operation (isPhoneLayout) – the phone's board also across below 500 px high. Sammelrunde 1.1-M
 * (NATIV-5): the phone's calendar too – it has the same „+“ in the corner since r14-gf7. Its own inset (CalendarCreateFab) was
 * reset by the board's leaving (MobileBoard's focus effect runs after it natively), and in the app the toast covered the „+“.
 */
export function defaultToastBottom(pathname: string, phone: boolean, insetBottom = 0): number {
  const view = viewOfPath(pathname);
  return phone && (view === 'board' || view === 'calendar') ? fabToastInset(insetBottom) : TOAST_DEFAULT_BOTTOM;
}

/** The app's toast (at the root): its 5-s timer; drawn here unless an open window draws it (R13-U11-B2, WindowToast). */
export function ToastHost() {
  const toast = useAppStore((s) => s.toast);
  // r14-wn3 (LW-1): the standing hint stands whenever no toast does (ToastCard draws it, no timer)
  const standing = useAppStore((s) => !!s.standingHint);
  const dismiss = useAppStore((s) => s.dismissToast);
  const insets = useSafeAreaInsets();
  const pathname = usePathname();
  const phone = usePhoneLayout();
  const inset = useSyncExternalStore(subscribeToastBottomInset, getToastBottomInset, getToastBottomInset);
  const inWindow = useSyncExternalStore(subscribeToastWindows, getToastWindows, getToastWindows) > 0;
  useEffect(() => {
    // r14-gf14: a sticky toast („Nicht gespeichert“ with „Erneut versuchen“) stays until its action or the next toast
    if (!toast || toast.sticky) return;
    const t = setTimeout(dismiss, 5000);
    return () => clearTimeout(t);
  }, [toast, dismiss]);
  if ((!toast && !standing) || inWindow) return null;
  return <ToastCard bottom={(inset ?? defaultToastBottom(pathname, phone, insets.bottom)) + insets.bottom} />;
}
