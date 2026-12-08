// Eyebrow (Plan §7.1/§7.2): versal, muted, einzeilig – Umlaute und ß werden mit umgewandelt.

import { describe, expect, it } from '@jest/globals';
import { render, screen } from '@testing-library/react-native';

import { Eyebrow } from '@/ui/common/Eyebrow';

import { makeTheme } from './helpers';

const theme = makeTheme('lite');

describe('Eyebrow', () => {
  it('schreibt den Text versal', async () => {
    await render(<Eyebrow theme={theme}>Spalten</Eyebrow>);
    expect(screen.getByText('SPALTEN')).toBeOnTheScreen();
    expect(screen.queryByText('Spalten')).not.toBeOnTheScreen();
  });

  it('wandelt Umlaute und ß um', async () => {
    await render(<Eyebrow theme={theme}>Größe übernehmen</Eyebrow>);
    expect(screen.getByText('GRÖSSE ÜBERNEHMEN')).toBeOnTheScreen();
  });

  it('Farbe muted als Vorgabe, eigene Farbe und Ausrichtung überschreiben', async () => {
    await render(<Eyebrow theme={theme}>Zeit</Eyebrow>);
    expect(screen.getByText('ZEIT')).toHaveStyle({ color: theme.c.muted, textAlign: 'left' });
    await screen.rerender(
      <Eyebrow theme={theme} color={theme.c.ink} align="right">
        Zeit
      </Eyebrow>,
    );
    expect(screen.getByText('ZEIT')).toHaveStyle({ color: theme.c.ink, textAlign: 'right' });
  });

  it('einzeilig, außer numberOfLines wird gesetzt', async () => {
    await render(<Eyebrow theme={theme}>Notiz</Eyebrow>);
    expect(screen.getByText('NOTIZ')).toHaveProp('numberOfLines', 1);
    await screen.rerender(
      <Eyebrow theme={theme} numberOfLines={2}>
        Notiz
      </Eyebrow>,
    );
    expect(screen.getByText('NOTIZ')).toHaveProp('numberOfLines', 2);
  });
});
