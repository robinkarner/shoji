// Esc and Android back on a screen over the views (settings, „Sync & Geräte“; decision D18): an open layer of the settings stack
// (escapeLayers) closes first, otherwise the screen closes. Web: a window capture listener runs before the global Esc on the
// document (useKeyboardShortcuts), which would otherwise clear the board's selection – only while the screen has the focus; an
// Esc already handled (defaultPrevented) or typed into a field (the field owns it) stays untouched.

import { router, useFocusEffect } from 'expo-router';
import { useCallback } from 'react';
import { BackHandler, Platform } from 'react-native';

import { VIEW_PATH } from '@/ui/app/views';

import { closeTopEscapeLayer } from './escapeLayers';

/** Leave the screen: back, or (opened directly, no history) to the board. */
export function closeScreen(): void {
  if (router.canGoBack()) router.back();
  else router.replace(VIEW_PATH.board);
}

/** The key's target is a field: Esc there belongs to the field (discard the draft), not to the screen. */
function isEditableTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || typeof el.tagName !== 'string') return false;
  return el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable;
}

export function useScreenEscape(close: () => void = closeScreen): void {
  useFocusEffect(
    useCallback(() => {
      if (Platform.OS === 'android') {
        const sub = BackHandler.addEventListener('hardwareBackPress', () => closeTopEscapeLayer());
        return () => sub.remove();
      }
      if (Platform.OS !== 'web' || typeof window === 'undefined') return;
      const onKey = (e: KeyboardEvent) => {
        if (e.key !== 'Escape' || e.defaultPrevented || isEditableTarget(e.target)) return;
        e.preventDefault();
        e.stopPropagation();
        if (!closeTopEscapeLayer()) close();
      };
      window.addEventListener('keydown', onKey, true);
      return () => window.removeEventListener('keydown', onKey, true);
    }, [close]),
  );
}
