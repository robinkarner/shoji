// Theme-Mechanik (Plan §7.5): Auto → Lite → Deep im Kreis; Auto folgt ausschließlich der Systempräferenz.
// r14-fs (E1): the choice is resolved in src/core/domain/themeChoice.ts (resolveThemeName), „Auto“ follows the device's own scheme
// from deviceScheme.ts – never useColorScheme, which natively echoes the app's own wish to the system (applyThemeChoice).
//
// Wechsel ohne Einfrieren (Entscheidung D3, Prüfung 11): Der Umschalter liest die gewählte Darstellung sofort
// (useRequestedThemeName – sein Symbol wechselt im selben Frame). Die Farben der Oberfläche kommen aus ThemeProvider: er
// reicht die Wahl über useDeferredValue weiter, React rendert die ganze App mit der neuen Palette also im Hintergrund
// (unterbrechbar, in Scheiben) statt in einem 180-ms-Block (gemessen ×1: 184 ms, ×4: 1,2 s). Verborgene Ansichten
// (Reiter, unter einer Route) halten die alte Palette und ziehen in Leerlaufzeit nach (ThemeNameContext, src/app/(tabs)).
// Ohne Provider (Boot-Schirme vor dem Store) gilt die Wahl direkt aus Store und System, ohne Abo.

import { createContext, createElement, type ReactNode, useContext, useDeferredValue, useMemo } from 'react';

import { resolveThemeName } from '@/core/domain/themeChoice';
import type { CategoryColorKey } from '@/core/domain/types';
import { useAppStore } from '@/ui/state/appStore';

import { getDeviceScheme, useDeviceScheme } from './deviceScheme';
import { categoryColor, categoryShade, categorySoft, PALETTES, type Palette, type ThemeName } from './tokens';

export interface Theme {
  name: ThemeName;
  c: Palette;
  cat: (key: CategoryColorKey) => string;
  catSoft: (key: CategoryColorKey) => string;
  /** r13-g19: the fill of an item in column colour `key` whose category has `shade` (1–10; 0 = without a category = catSoft). */
  catShade: (key: CategoryColorKey, shade: number) => string;
}

/** Palette, mit der die Oberfläche gerade gezeichnet wird (ThemeProvider; Reiter-Szenen können sie festhalten). */
export const ThemeNameContext = createContext<ThemeName | null>(null);

/** Gewählte Darstellung ohne Verzögerung – für den Umschalter selbst, Statusleiste und Browser-Rahmen. */
export function useRequestedThemeName(): ThemeName {
  const setting = useAppStore((s) => s.settings.theme);
  const device = useDeviceScheme();
  return resolveThemeName(setting, device);
}

/** Einmal am Root (src/app/_layout.tsx, nach dem Laden der Einstellungen): die App zeichnet die Wahl im Hintergrund nach. */
export function ThemeProvider({ children }: { children: ReactNode }) {
  const name = useDeferredValue(useRequestedThemeName());
  return createElement(ThemeNameContext.Provider, { value: name }, children);
}

export function useThemeName(): ThemeName {
  const fromContext = useContext(ThemeNameContext);
  // Abo nur ohne Provider: mit Provider liefert der Selektor konstant null, ein Theme-Wechsel rendert hier nichts synchron
  const setting = useAppStore((s) => (fromContext ? null : s.settings.theme));
  if (fromContext) return fromContext;
  return resolveThemeName(setting, getDeviceScheme());
}

/** Palette vor dem Laden der Settings (Boot-Schirme): nur die Systempräferenz zählt. */
export function useBootPalette(): Palette {
  return PALETTES[resolveThemeName('auto', useDeviceScheme())];
}

/** Theme-Objekt zu einem Namen: je Name genau ein Objekt (stabile Referenz für memo über alle Verbraucher hinweg). */
const THEMES: Partial<Record<ThemeName, Theme>> = {};
export function themeFor(name: ThemeName): Theme {
  let t = THEMES[name];
  if (!t) {
    t = {
      name,
      c: PALETTES[name],
      cat: (key: CategoryColorKey) => categoryColor(key, name),
      catSoft: (key: CategoryColorKey) => categorySoft(key, name),
      catShade: (key: CategoryColorKey, shade: number) => categoryShade(key, name, shade),
    };
    THEMES[name] = t;
  }
  return t;
}

export function useTheme(): Theme {
  const name = useThemeName();
  return useMemo(() => themeFor(name), [name]);
}
