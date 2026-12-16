// IconButton (Plan §7.1, Entscheidung D7): am Touch ist die Taste mindestens 44 × 44 px, die sichtbare Fläche behält `size`
// und sitzt mittig darin; mit feinem Zeiger ist die Taste so groß wie die Fläche (controlSize). Jest läuft als iOS = Touch.

import { describe, expect, it, jest } from '@jest/globals';
import { render, screen, userEvent } from '@testing-library/react-native';
import { createRef } from 'react';
import { StyleSheet, Text, View, type ViewStyle } from 'react-native';

import { controlSize, IconButton, isTouchPointer } from '@/ui/common/IconButton';

import { makeTheme } from './helpers';

jest.mock('@/ui/state/appStore', () => jest.requireActual('./appStoreMock'));

const theme = makeTheme('lite');
const flat = (el: unknown) => StyleSheet.flatten((el as { props: { style?: unknown } }).props.style as ViewStyle);

describe('controlSize', () => {
  it('am Touch mindestens 44, mit Maus unverändert', () => {
    expect(controlSize(24, true)).toBe(44);
    expect(controlSize(40, true)).toBe(44);
    expect(controlSize(56, true)).toBe(56);
    expect(controlSize(24, false)).toBe(24);
    expect(controlSize(40, false)).toBe(40);
  });

  it('nativ gilt immer Touch', () => {
    expect(isTouchPointer()).toBe(true);
    expect(controlSize(28)).toBe(44);
  });
});

describe('IconButton', () => {
  it('kleine Fläche (24) in einer 44-px-Taste', async () => {
    await render(
      <IconButton onPress={() => {}} label="Ablage: Vorwoche" theme={theme} size={24}>
        {() => <Text>‹</Text>}
      </IconButton>,
    );
    const button = screen.getByRole('button', { name: 'Ablage: Vorwoche' });
    expect(flat(button)).toMatchObject({ width: 44, height: 44 });
    const face = (button as unknown as { children: unknown[] }).children[0];
    expect(flat(face)).toMatchObject({ width: 24, height: 24 });
  });

  it('Drücken ruft onPress; deaktiviert nimmt kein Drücken an und ist gedimmt', async () => {
    const onPress = jest.fn();
    const user = userEvent.setup();
    await render(
      <IconButton onPress={onPress} label="Schließen" theme={theme}>
        {() => <Text>×</Text>}
      </IconButton>,
    );
    await user.press(screen.getByRole('button', { name: 'Schließen' }));
    expect(onPress).toHaveBeenCalledTimes(1);

    await screen.rerender(
      <IconButton onPress={onPress} label="Schließen" theme={theme} disabled>
        {() => <Text>×</Text>}
      </IconButton>,
    );
    const disabled = screen.getByRole('button', { name: 'Schließen' });
    expect(disabled).toBeDisabled();
    expect(flat(disabled).opacity).toBe(0.45);
    await user.press(disabled);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('aktiv: Fläche surface mit Rand (Modus-Schalter), Icon in ink', async () => {
    const colors: string[] = [];
    await render(
      <IconButton onPress={() => {}} label="Stunden anzeigen" theme={theme} active>
        {(c) => {
          colors.push(c);
          return <Text>h</Text>;
        }}
      </IconButton>,
    );
    const button = screen.getByRole('button', { name: 'Stunden anzeigen' });
    expect(button).toBeSelected();
    const face = (button as unknown as { children: unknown[] }).children[0];
    expect(flat(face)).toMatchObject({ backgroundColor: theme.c.surface, borderColor: theme.c.border });
    expect(colors.at(-1)).toBe(theme.c.ink);
  });

  // r12fs/fs6 (G3): in bars the symbol rests in ink2 (never muted), ink on hover; disabled 45 % of ink2
  it('fs6 rest ink2: the symbol rests in ink2 instead of muted; disabled stays 45 % of it', async () => {
    const colors: string[] = [];
    const child = (c: string) => {
      colors.push(c);
      return <Text>↶</Text>;
    };
    await render(
      <IconButton onPress={() => {}} label="Rückgängig" theme={theme} rest="ink2" title="Rückgängig · Strg+Z" disabled>
        {child}
      </IconButton>,
    );
    expect(colors.at(-1)).toBe(theme.c.ink2);
    expect(flat(screen.getByRole('button', { name: 'Rückgängig' })).opacity).toBe(0.45);
    await screen.rerender(
      <IconButton onPress={() => {}} label="Rückgängig" theme={theme}>
        {child}
      </IconButton>,
    );
    expect(colors.at(-1)).toBe(theme.c.muted);
  });

  it('Menü-Auslöser (KAL-08): ref reicht die Taste nach außen, aufgeklappt folgt dem offenen Menü', async () => {
    const ref = createRef<View>();
    await render(
      <IconButton ref={ref} onPress={() => {}} label="Mehr" theme={theme} popup={{ open: false }}>
        {() => <Text>…</Text>}
      </IconButton>,
    );
    expect(ref.current).not.toBeNull();
    expect(screen.getByRole('button', { name: 'Mehr' })).toBeCollapsed();
    await screen.rerender(
      <IconButton ref={ref} onPress={() => {}} label="Mehr" theme={theme} popup={{ open: true }}>
        {() => <Text>…</Text>}
      </IconButton>,
    );
    expect(screen.getByRole('button', { name: 'Mehr' })).toBeExpanded();
  });
});
