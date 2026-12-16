// Lucide-Icons für Komponententests: echte Icons (react-native-svg), aber mit testID „icon-<Name>“,
// damit Tests Form-Signale wie den Erledigt-Haken (Check) oder das Ungültig-Zeichen ⊘ (Ban) abfragen können.
// RNTL 14 kennt keine Abfrage nach Komponententyp mehr; die Komponenten selbst sollen keine Test-IDs tragen müssen.

import { jest } from '@jest/globals';
import { type ComponentType, createElement, forwardRef } from 'react';

type IconModule = Record<string | symbol, unknown>;

export function createLucideMock(): IconModule {
  const actual = jest.requireActual<IconModule>('lucide-react-native');
  const wrapped = new Map<string, unknown>();
  return new Proxy(actual, {
    get(target, prop) {
      const value = target[prop];
      // Icons sind forwardRef-Objekte mit großem Anfangsbuchstaben; Hilfsfunktionen (createLucideIcon, …) bleiben unberührt
      if (typeof prop !== 'string' || !/^[A-Z]/.test(prop) || value == null || typeof value !== 'object') return value;
      let icon = wrapped.get(prop);
      if (!icon) {
        const Icon = value as ComponentType<Record<string, unknown>>;
        const name = prop;
        const Wrapped = forwardRef<unknown, Record<string, unknown>>((props, ref) => createElement(Icon, { testID: `icon-${name}`, ...props, ref }));
        Wrapped.displayName = `${name}Mock`;
        icon = Wrapped;
        wrapped.set(prop, icon);
      }
      return icon;
    },
  });
}
