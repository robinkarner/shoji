// The quiet sign of an item that lies on a pinboard (r14-tp3, Auftrag runde14-1.1-tagesplan Paket TP3, TP-E13: „Am Kasterl nur leise
// Zeichen: Büroklammer (Dokument) und Pinnwand-Zeichen, wenn es auf einer Pinnwand liegt“): the pinboard's own symbol (VIEW_ICONS) at
// the paperclip's size and tone, in the meta line after it (CardView `pinboard`). Purely a view, hidden from assistive tech – the
// card's spoken name says „auf der Pinnwand …“. Web: the tooltip names the pinboard. usePinboardOf finds the first pinboard holding
// the item's card (a string: placing or removing it elsewhere renders only this item's card).

import { Platform, StyleSheet, View } from 'react-native';

import { canvasCardId } from '@/core/canvas/cardRules';
import type { Id } from '@/core/domain/types';
import { PinboardIcon } from '@/ui/app/ViewIcons';
import { type AppState, useAppStore } from '@/ui/state/appStore';
import type { Theme } from '@/ui/theme/useTheme';

import { DOC_CLIP_SIZE } from './DocClip';

/** The sign's width in a meta line (the paperclip's symbol). */
export const PINBOARD_SIGN_SIZE = DOC_CLIP_SIZE;

/** The spoken addition of an item on the pinboard `name`. */
export function pinboardSpoken(name: string | undefined): string {
  return name ? `, auf der Pinnwand ${name}` : '';
}

/** The name of the first pinboard (in their order) that holds the card of item `id`, else undefined. */
export function pinboardOf(s: Pick<AppState, 'canvases' | 'canvasCards'>, id: Id | undefined): string | undefined {
  if (!id) return undefined;
  for (const c of s.canvases) if (s.canvasCards.get(c.id)?.has(canvasCardId(c.id, 'item', id))) return c.title;
  return undefined;
}

/** Hook: the pinboard item `id` lies on (a string, see pinboardOf). */
export function usePinboardOf(id: Id | undefined): string | undefined {
  return useAppStore((s) => pinboardOf(s, id));
}

export function PinboardSign({ name, theme, lineHeight }: { name: string; theme: Theme; lineHeight: number }) {
  return (
    <View
      style={[styles.sign, { height: lineHeight }]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      {...(Platform.OS === 'web' ? ({ 'aria-hidden': true, title: `Auf der Pinnwand ${name}`, dataSet: { pinsign: name } } as object) : null)}
    >
      <PinboardIcon size={PINBOARD_SIGN_SIZE} color={theme.c.ink2} strokeWidth={2} />
    </View>
  );
}

const styles = StyleSheet.create({
  sign: { flexDirection: 'row', alignItems: 'center', flexShrink: 0 },
});
