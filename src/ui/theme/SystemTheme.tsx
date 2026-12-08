// The choice for the system's own parts (r14-fs, Auftrag 1.0.2 Teil A Paket FS requirement 4; E1): once at the root, after the
// settings are loaded (src/app/_layout.tsx). Natively it hands the stored choice to the system before the frame is drawn – the
// keyboard, the sheets and the alerts follow „Hell“ and „Dunkel“, „Wie das Gerät“ gives them back to the device (deviceScheme.ts)
// – and sets the status bar's content colour from the palette the app draws (with „Wie das Gerät“ the device's). In the web the
// page's `color-scheme` carries it (useThemeColorMeta.web.ts) and expo-status-bar draws nothing.

import { StatusBar } from 'expo-status-bar';
import { useLayoutEffect } from 'react';

import { statusBarStyleFor } from '@/core/domain/themeChoice';
import { useAppStore } from '@/ui/state/appStore';

import { applyThemeChoice } from './deviceScheme';
import { useThemeName } from './useTheme';

export function SystemTheme() {
  const choice = useAppStore((s) => s.settings.theme);
  const name = useThemeName();
  useLayoutEffect(() => applyThemeChoice(choice), [choice]);
  return <StatusBar style={statusBarStyleFor(name)} />;
}
