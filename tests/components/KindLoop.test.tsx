// The picture of the kind „Heute“ (r13-g23, G23-E3; Robin V415 „Bleibt in „Heute“ mit Hinweis“): natively (jest-expo renders as
// iOS) with „Bewegung reduzieren“ it is a still image – the day turned („Heute · Di“ shown, „Heute · Mo“ gone), the card in
// „Heute“ with „seit Mo“ (its first day „Mo“ gone) – and it stands whatever the clock says. Without it the loop follows the clock:
// at the start the card is invisible in the free area and the first names show. Decorative: hidden from assistive technology.

import { describe, expect, it } from '@jest/globals';
import { render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import type { SharedValue } from 'react-native-reanimated';

import { KIND_SCENE, sceneCardTop } from '@/core/layout/kindLoops';
import { KindLoop } from '@/ui/common/KindLoop';

import { HIDDEN, makeTheme } from './helpers';

const theme = makeTheme('lite');
/** The kind cards' clock at `t` (the Reanimated mock reads `.value` once per render). */
const clockAt = (t: number) => ({ value: t }) as unknown as SharedValue<number>;

type Style = { opacity?: number; transform?: Record<string, number>[] };
const styleOf = (text: string): Style => StyleSheet.flatten(screen.getByText(text, HIDDEN).props.style as object) as Style;

type Host = { props: { style?: unknown }; parent: Host | null };
/** The card around its day: the nearest element above it that moves (carries a transform). */
function cardStyle(): Style {
  let n = (screen.getByText('seit Mo', HIDDEN) as unknown as Host).parent;
  while (n && !(StyleSheet.flatten((n.props.style ?? {}) as object) as Style).transform) n = n.parent;
  return StyleSheet.flatten((n?.props.style ?? {}) as object) as Style;
}

/** Opacity of each name and day of the scene, and the card's place. */
function pose(): { names: number[]; days: number[]; card: Style } {
  return {
    names: ['Heute · Mo', 'Heute · Di'].map((n) => styleOf(n).opacity ?? 1),
    days: ['Mo', 'seit Mo'].map((n) => styleOf(n).opacity ?? 1),
    card: cardStyle(),
  };
}

const translate = (s: Style, key: string) => s.transform?.find((t) => key in t)?.[key];

describe('KindLoop „Heute“ (r13-g23)', () => {
  it('„Bewegung reduzieren“: a still image after the day turned – „Heute · Di“, the card in „Heute“ with „seit Mo“, at any clock', async () => {
    const seen = [];
    for (const t of [0, 0.3, 0.97]) {
      const view = await render(<KindLoop kind="today" clock={clockAt(t)} still theme={theme} colorKey="violet" />);
      const p = pose();
      expect(p.names).toEqual([0, 1]);
      expect(p.days).toEqual([0, 1]);
      expect(p.card.opacity).toBe(1);
      expect(translate(p.card, 'translateY')).toBe(sceneCardTop(1));
      expect(translate(p.card, 'translateX')).toBe(KIND_SCENE.labelLeft);
      seen.push(JSON.stringify(p));
      await view.unmount();
    }
    // it stands: the same pose at every clock
    expect(new Set(seen).size).toBe(1);
  });

  it('moving: at the start the card is invisible below „Heute“ and the first names show; later it stands in „Heute“ with „seit Mo“', async () => {
    const start = await render(<KindLoop kind="today" clock={clockAt(0)} still={false} theme={theme} colorKey="violet" />);
    let p = pose();
    expect(p.names).toEqual([1, 0]);
    expect(p.days).toEqual([0, 0]);
    expect(p.card.opacity).toBe(0);
    expect(translate(p.card, 'translateY')).toBe(sceneCardTop(2));
    await start.unmount();
    await render(<KindLoop kind="today" clock={clockAt(0.8)} still={false} theme={theme} colorKey="violet" />);
    p = pose();
    expect(p.names).toEqual([0, 1]);
    expect(p.days).toEqual([0, 1]);
    expect(translate(p.card, 'translateY')).toBe(sceneCardTop(1));
  });

  it('hidden from assistive technology', async () => {
    await render(<KindLoop kind="today" clock={clockAt(0.5)} still theme={theme} colorKey="violet" />);
    expect(screen.queryByText('Heute · Di')).toBeNull();
    expect(screen.getByText('Heute · Di', HIDDEN)).toBeTruthy();
  });
});
