// r14-pw (Auftrag runde14-1.0.2-teil-c Paket PW, E27; Robin N214 „Diese schönen Verzugssymbole, jeweils rechts und unten“), native
// (iOS preset): the chosen card's controls carry the size pills again – a right band „Breite ändern“ and, for a note or a document, a
// bottom band „Höhe ändern“, no corner grip („Größe ändern“ of GK4); a connection at the right side splits the right band in two
// pieces around its free middle; an element card has the right band only (its height follows its title), with a fixed height both.

import { describe, expect, it, jest } from '@jest/globals';
import { render, screen } from '@testing-library/react-native';
import { useMemo } from 'react';
import { Gesture } from 'react-native-gesture-handler';
import { useSharedValue } from 'react-native-reanimated';

import { canvasCardId, DEFAULT_CANVAS_ID } from '@/core/canvas/cardRules';
import { ARROW_BOTTOM, ARROW_RIGHT } from '@/core/canvas/cardTap';
import type { CanvasCard } from '@/core/domain/types';
import { CanvasCardControls } from '@/ui/canvas/CanvasCardControls';
import { useAppStore } from '@/ui/state/appStore';

import { HIDDEN, makeItem, makeTheme } from './helpers';

jest.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), navigate: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => false, setParams: jest.fn() },
  usePathname: () => '/pinnwand',
  useLocalSearchParams: () => ({}),
}));

const theme = makeTheme('deep');

function card(kind: CanvasCard['kind'], patch: Partial<CanvasCard> = {}): CanvasCard {
  return { id: canvasCardId(DEFAULT_CANVAS_ID, kind, 'r1'), canvasId: DEFAULT_CANVAS_ID, kind, refId: 'r1', x: 0, y: 0, width: 240, z: 'a0', collapsed: false, createdAt: 0, updatedAt: 0, ...patch };
}

function Chosen({ c, arrows }: { c: CanvasCard; arrows: number }) {
  const px = useSharedValue(0);
  const py = useSharedValue(0);
  const w = useSharedValue(c.width);
  const h = useSharedValue(120);
  const phase = useSharedValue(0);
  const resizing = useSharedValue(0);
  const zoom = useSharedValue(1);
  const surface = useMemo(() => ({ pan: Gesture.Pan(), tap: Gesture.Tap(), marquee: Gesture.Pan() }), []);
  return (
    <CanvasCardControls
      card={c}
      theme={theme}
      density="comfortable"
      px={px}
      py={py}
      w={w}
      h={h}
      phase={phase}
      resizing={resizing}
      zoom={zoom}
      selected
      primary
      grips
      arrows={arrows}
      touch
      editing={undefined}
      cut={false}
      textChars={20}
      textParagraphs={1}
      surfacePan={surface.pan}
      surfaceTap={surface.tap}
      surfaceMarquee={surface.marquee}
      onResize={jest.fn()}
      onMenu={jest.fn()}
    />
  );
}

const count = (label: string) => screen.queryAllByLabelText(label, HIDDEN).length;

describe('CanvasCardControls: the size pills right and bottom (r14-pw, E27), native', () => {
  it('a note: one right band, one bottom band, no corner grip', async () => {
    await render(<Chosen c={card('note')} arrows={0} />);
    expect([count('Breite ändern'), count('Höhe ändern'), count('Größe ändern')]).toEqual([1, 1, 0]);
  });

  it('a connection at the right and at the bottom: each band in two pieces around the free middle', async () => {
    await render(<Chosen c={card('document')} arrows={ARROW_RIGHT | ARROW_BOTTOM} />);
    expect([count('Breite ändern'), count('Höhe ändern')]).toEqual([2, 2]);
  });

  it('an element card: the right band only; with a fixed height the bottom one too', async () => {
    await render(<Chosen c={card('item')} arrows={ARROW_RIGHT} />);
    expect([count('Breite ändern'), count('Höhe ändern')]).toEqual([2, 0]);
    await render(<Chosen c={card('item', { height: 120 })} arrows={0} />);
    expect([count('Breite ändern'), count('Höhe ändern')]).toEqual([1, 1]);
  });

  // R14-PW-B1 (Robin N214 „am iPad auch nicht so optimal“): natively the later sibling takes the touch – the checkbox lies above the
  // bottom band and below the right band, which ends where the drawn circle begins (cardTap bandInnerMax)
  it('an element card with a fixed height: bottom band, then its checkbox, then the right band (a finger on the right pill pulls)', async () => {
    useAppStore.setState({ items: { r1: makeItem({ id: 'r1' }) } });
    await render(<Chosen c={card('item', { height: 120 })} arrows={0} />);
    const order: string[] = [];
    const walk = (n: unknown): void => {
      if (!n || typeof n !== 'object') return;
      if (Array.isArray(n)) return n.forEach(walk);
      const node = n as { props?: Record<string, unknown>; children?: unknown[] | null };
      const label = node.props?.accessibilityLabel ?? node.props?.['aria-label'];
      const role = node.props?.accessibilityRole ?? node.props?.role;
      if (label === 'Breite ändern' || label === 'Höhe ändern') order.push(label);
      else if (role === 'checkbox') order.push('Erledigt');
      walk(node.children);
    };
    walk(screen.toJSON());
    expect(order).toEqual(['Höhe ändern', 'Erledigt', 'Breite ändern']);
  });
});
