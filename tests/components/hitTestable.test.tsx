// r14-gf1 (Auftrag runde14-1.0.1 Paket GF1 requirement 4): the hit-test guard expectHitTestable (tests/components/hitTestable.ts)
// on small native trees – what takes a control out of the iOS hit test at rest, and what does not.

import { describe, expect, it } from '@jest/globals';
import { render, screen } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';

import { expectHitTestable, type HitNode, hitTestBlockers } from './hitTestable';

// hidden ones too: RNTL leaves elements under display none or opacity 0 out of its queries by default
const button = () => screen.getByRole('button', { name: 'Anlegen', includeHiddenElements: true }) as unknown as HitNode;
const Knopf = ({ pointerEvents }: { pointerEvents?: 'box-none' | 'none' | 'auto' }) => (
  <Pressable accessibilityRole="button" accessibilityLabel="Anlegen" pointerEvents={pointerEvents} onPress={() => undefined}>
    <Text>Anlegen</Text>
  </Pressable>
);
const blockers = () => hitTestBlockers(button()).map((b) => `${b.depth}: ${b.why}`);
const show = (tree: ReactNode) => render(<View testID="wurzel">{tree}</View>);

describe('expectHitTestable', () => {
  it('a button in plain views can be hit; a faint (0.02) ancestor and a box-none ancestor do not block it', async () => {
    await show(
      <View style={{ opacity: 0.02 }} pointerEvents="box-none">
        <Knopf />
      </View>,
    );
    expect(blockers()).toEqual([]);
    expectHitTestable(button());
  });

  it('an ancestor with opacity below 0.01 (also in a style array) blocks it – iOS leaves such a view out of the hit test', async () => {
    await show(
      <View style={[{ flex: 1 }, { opacity: 0 }]}>
        <View style={{ opacity: 0.005 }}>
          <Knopf />
        </View>
      </View>,
    );
    // depth: 0 the button's host view, 1 its parent, …
    expect(blockers()).toEqual(['1: opacity 0.005 (iOS: alpha < 0,01 fällt aus dem Hit-Test)', '2: opacity 0 (iOS: alpha < 0,01 fällt aus dem Hit-Test)']);
    expect(() => expectHitTestable(button())).toThrow();
  });

  it('pointerEvents: none anywhere (prop or style), box-only on an ancestor and box-none on the button block it; display none too', async () => {
    await show(
      <View style={{ pointerEvents: 'none' }}>
        <View pointerEvents="box-only">
          <View style={{ display: 'none' }}>
            <Knopf pointerEvents="box-none" />
          </View>
        </View>
      </View>,
    );
    expect(blockers()).toEqual(['0: pointerEvents box-none am Knopf selbst', '1: display none', '2: pointerEvents box-only an einem Vorfahren', '3: pointerEvents none']);
  });

  it('an exception needs its reason', async () => {
    await show(
      <View testID="ruhend" style={{ opacity: 0 }}>
        <Knopf />
      </View>,
    );
    const resting = (n: HitNode) => n.props.testID === 'ruhend';
    expectHitTestable(button(), { allow: [{ where: resting, grund: 'fades in with the row; GF5 checks the faces' }] });
    expect(() => expectHitTestable(button(), { allow: [{ where: resting, grund: ' ' }] })).toThrow();
  });
});
