// Checkbox (r12s/p04): the one building block for card, phone card, calendar block, tray chip, ghosts and details. Interactive
// with role checkbox, name „Erledigt“ and the checked state; a press calls onToggle once. Without onToggle it is decorative:
// no role, hidden from assistive tech. Open = ring (card tone muted, panel tone controlEdge), done = good fill with the tick.
// Jest runs as iOS (touch); the web attributes (aria-checked, tabindex, Space) are checked in tests/web/r12-p04.spec.ts.

import { describe, expect, it, jest } from '@jest/globals';
import { render, screen, userEvent } from '@testing-library/react-native';
import { StyleSheet, type ViewStyle } from 'react-native';

import { checkTickSize } from '@/core/layout/cardCheckbox';
import { CardView } from '@/ui/board/CardView';
import { Checkbox, CHECKBOX_LABEL } from '@/ui/common/Checkbox';

import { HIDDEN, makeItem, makeTheme } from './helpers';

jest.mock('@/ui/state/appStore', () => jest.requireActual('./appStoreMock'));

const theme = makeTheme('lite');

type Node = { props?: { style?: unknown; testID?: string }; children?: (Node | string)[] | null };

/** Border colour of every view in the tree with a 1.5-px border (the ring). */
function ringColors(tree: unknown): string[] {
  const out: string[] = [];
  const walk = (n: Node | string | null | undefined) => {
    if (!n || typeof n === 'string') return;
    const s = StyleSheet.flatten(n.props?.style as ViewStyle) as ViewStyle | undefined;
    if (s?.borderWidth === 1.5) out.push(String(s.borderColor));
    for (const c of n.children ?? []) walk(c);
  };
  for (const n of Array.isArray(tree) ? tree : [tree]) walk(n as Node);
  return out;
}

describe('Checkbox', () => {
  it('interactive: role checkbox, name „Erledigt“, not checked, ring in muted (card tone), no tick', async () => {
    await render(<Checkbox checked={false} theme={theme} onToggle={() => {}} />);
    const box = screen.getByRole('checkbox', { name: CHECKBOX_LABEL });
    expect(box).toHaveProp('accessibilityState', { checked: false });
    expect(ringColors(screen.toJSON())).toEqual([theme.c.muted]);
    expect(screen.queryByTestId('icon-Check', HIDDEN)).not.toBeOnTheScreen();
  });

  it('checked: state checked and the tick on the good fill', async () => {
    await render(<Checkbox checked theme={theme} onToggle={() => {}} />);
    expect(screen.getByRole('checkbox', { name: CHECKBOX_LABEL })).toHaveProp('accessibilityState', { checked: true });
    expect(screen.getByTestId('icon-Check', HIDDEN)).toBeOnTheScreen();
  });

  it('a press calls onToggle once; the panel tone draws the ring in controlEdge', async () => {
    const onToggle = jest.fn();
    const user = userEvent.setup();
    await render(<Checkbox checked={false} theme={theme} tone="panel" onToggle={onToggle} hitStyle={{ width: 44, height: 44 }} />);
    await user.press(screen.getByRole('checkbox', { name: CHECKBOX_LABEL }));
    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(ringColors(screen.toJSON())).toEqual([theme.c.controlEdge]);
  });

  it('description (P04-B3): the item title as accessibilityHint natively, the name stays „Erledigt“', async () => {
    await render(<Checkbox checked={false} theme={theme} onToggle={() => {}} description="Wäsche waschen" touchAction="pan-y" />);
    const box = screen.getByRole('checkbox', { name: CHECKBOX_LABEL });
    expect(box).toHaveProp('accessibilityHint', 'Wäsche waschen');
    // no copy of the title as text (the web takes it into the tooltip): lookups by the title find the card's title only
    expect(screen.queryByText('Wäsche waschen', HIDDEN)).not.toBeOnTheScreen();
  });

  it('decorative without onToggle: no checkbox for assistive tech, but the same face', async () => {
    await render(<Checkbox checked theme={theme} />);
    expect(screen.queryByRole('checkbox')).not.toBeOnTheScreen();
    expect(screen.queryByRole('checkbox', HIDDEN)).not.toBeOnTheScreen();
    expect(screen.getByTestId('icon-Check', HIDDEN)).toBeOnTheScreen();
  });

  it('r12fs/fs7: the face is a size × size box, ring and fill lie over all of it (no −1.5-px offset), the tick is checkTickSize', async () => {
    for (const size of [20, 14]) {
      await render(<Checkbox checked theme={theme} size={size} />);
      const tick = screen.getByTestId('icon-Check', HIDDEN);
      expect(tick).toHaveProp('width', checkTickSize(size));
      expect(tick).toHaveProp('height', checkTickSize(size));
      // the ring: an absolute layer at 0 on every side of the face; nothing in the face sits at a fractional offset
      const layers: ViewStyle[] = [];
      const walk = (n: Node | string | null | undefined) => {
        if (!n || typeof n === 'string') return;
        const s = StyleSheet.flatten(n.props?.style as ViewStyle) as ViewStyle | undefined;
        if (s?.position === 'absolute') layers.push(s);
        for (const c of n.children ?? []) walk(c);
      };
      walk(screen.toJSON() as unknown as Node);
      const ring = layers.find((s) => s.borderWidth === 1.5)!;
      expect(ring).toMatchObject({ top: 0, left: 0, right: 0, bottom: 0, borderRadius: size / 2 });
      for (const s of layers) for (const k of ['top', 'left'] as const) if (typeof s[k] === 'number') expect(Number.isInteger(s[k])).toBe(true);
      await screen.unmount();
    }
  });

  it('r13-u8: an open stage – the arrow in the ring is a button „Weiter nach …“, its press moves on; checked it is the checkbox again', async () => {
    const onAdvance = jest.fn();
    const onToggle = jest.fn();
    const user = userEvent.setup();
    const advance = { label: 'Weiter nach „Do“', onAdvance };
    await render(<Checkbox checked={false} theme={theme} onToggle={onToggle} advance={advance} hitStyle={{ width: 44, height: 44 }} />);
    expect(screen.queryByRole('checkbox')).not.toBeOnTheScreen();
    const arrow = screen.getByRole('button', { name: 'Weiter nach „Do“' });
    expect(screen.getByTestId('icon-ArrowDown', HIDDEN)).toBeOnTheScreen();
    // the arrow sits in the same ring (muted, card tone)
    expect(ringColors(screen.toJSON())).toEqual([theme.c.muted]);
    await user.press(arrow);
    expect(onAdvance).toHaveBeenCalledTimes(1);
    expect(onToggle).not.toHaveBeenCalled();
    // done (the last stage): the checkbox with the tick, the press opens it again
    await screen.rerender(<Checkbox checked theme={theme} onToggle={onToggle} advance={advance} hitStyle={{ width: 44, height: 44 }} />);
    expect(screen.queryByTestId('icon-ArrowDown', HIDDEN)).not.toBeOnTheScreen();
    await user.press(screen.getByRole('checkbox', { name: CHECKBOX_LABEL }));
    expect(onToggle).toHaveBeenCalledTimes(1);
    // decorative (the ghost): the arrow without a role
    await screen.rerender(<Checkbox checked={false} theme={theme} advance={{ label: '' }} />);
    expect(screen.queryByRole('button')).not.toBeOnTheScreen();
    expect(screen.getByTestId('icon-ArrowDown', HIDDEN)).toBeOnTheScreen();
  });
});

describe('CardView with the checkbox (r12s/p04)', () => {
  it('an open card draws the open ring; externalCheckbox leaves the drawing to the card (Card, MobileCard)', async () => {
    const props = { item: makeItem(), colorKey: 'blue' as const, timeRanges: [], theme, density: 'comfortable' as const };
    await render(<CardView {...props} />);
    expect(ringColors(screen.toJSON())).toEqual([theme.c.muted]);
    await screen.rerender(<CardView {...props} externalCheckbox />);
    expect(ringColors(screen.toJSON())).toEqual([]);
    await screen.rerender(<CardView {...props} placeholder />);
    // the dashed placeholder shows none
    expect(ringColors(screen.toJSON())).toEqual([]);
  });
});
