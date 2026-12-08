// The small cloud at the avatar (r13-s2 requirement 6): the state of the sync wherever the topbar is – its symbol per state
// (cloud with check, with arrows, crossed out, with exclamation mark: shape, not only colour) in the state's colour on the bar's
// tone, at the avatar's lower right. Drawn inside the avatar's button (no target of its own, no width in the topbar); hidden
// from assistive technology – the avatar's name says the state. Nothing while no target is connected.

import { Cloud, CloudAlert, CloudCheck, CloudOff, CloudSync, CloudUpload } from 'lucide-react-native';
import type { ComponentType } from 'react';
import { StyleSheet, View } from 'react-native';

import { type SyncIndicator, syncIndicator, syncStateLabel, useSyncStore } from '@/ui/state/syncStore';
import type { Theme } from '@/ui/theme/useTheme';

type IconComponent = ComponentType<{ size?: number; color?: string; strokeWidth?: number }>;

/** Symbol of each state (shape, not only colour) – also used by the cloud at the account menu. */
export const INDICATOR_ICON: Record<SyncIndicator, IconComponent> = {
  off: Cloud,
  current: CloudCheck,
  syncing: CloudSync,
  offline: CloudOff,
  action: CloudAlert,
  // r13-sic2: iCloud still uploads or gives no upload values – never the check of „aktuell“
  pending: CloudUpload,
};

/** Colour of each state from the theme's tokens. */
export function indicatorColor(theme: Theme, s: SyncIndicator): string {
  return s === 'current' ? theme.c.good : s === 'action' ? theme.c.bad : s === 'syncing' || s === 'pending' ? theme.c.accentInk : theme.c.muted;
}

/** The store's state in one word (re-renders only when the word changes). */
export function useSyncIndicator(): SyncIndicator {
  return useSyncStore((s) => syncIndicator(s));
}

/** r13-sic2: the state in words („Wartet auf iCloud (2 Dateien)“, „Upload-Stand unbekannt“ …; re-renders when they change). */
export function useSyncLabel(): string {
  return useSyncStore((s) => syncStateLabel(s));
}

/** Face of the badge (px) and its symbol. */
export const SYNC_BADGE_SIZE = 16;
const ICON = 11;

export function SyncBadge({ theme, state }: { theme: Theme; state: SyncIndicator }) {
  const Icon = INDICATOR_ICON[state];
  return (
    <View
      testID="sync-badge"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      {...({ 'aria-hidden': true, dataSet: { syncstate: state } } as object)}
      style={[styles.badge, { backgroundColor: theme.c.bar, borderColor: theme.c.border }]}
    >
      <Icon size={ICON} color={indicatorColor(theme, state)} strokeWidth={2.4} />
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    pointerEvents: 'none',
    position: 'absolute',
    right: -SYNC_BADGE_SIZE / 2 + 2,
    bottom: -SYNC_BADGE_SIZE / 2 + 2,
    width: SYNC_BADGE_SIZE,
    height: SYNC_BADGE_SIZE,
    borderRadius: SYNC_BADGE_SIZE / 2,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
