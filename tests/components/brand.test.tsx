// The brand for VoiceOver (r14-kr1, V591; jest-expo, iOS): one heading „Shoji“, read once – the symbol and the wordmark are
// drawings the screen reader does not see; also where only the symbol stands, and in the fallback that sets the name as text.

import { describe, expect, it } from '@jest/globals';
import { isHiddenFromAccessibility, render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { APP_NAME } from '@/core/domain/appName';
import { MARK_SHAPES } from '@/core/layout/brandMark';
import { Brand } from '@/ui/app/Brand';
import { BRAND_MARK, PALETTES, type ThemeName } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

// r14-ze: the mark takes its tones by the theme's name (BRAND_MARK), so the stand-in theme carries it
const themeOf = (name: ThemeName) => ({ name, c: PALETTES[name] }) as unknown as Theme;
const THEME = themeOf('lite');

/** How many drawings (Svg) the rendered tree holds. */
function drawings(): number {
  const count = (node: unknown): number => {
    if (Array.isArray(node)) return node.reduce<number>((n, x) => n + count(x), 0);
    if (!node || typeof node !== 'object') return 0;
    const el = node as { type?: string; children?: unknown };
    return (el.type === 'RNSVGSvgView' ? 1 : 0) + count(el.children);
  };
  return count(screen.toJSON());
}

describe('Marke für Vorleser (r14-kr1)', () => {
  it.each([
    { name: 'Zeichen und Schriftzug', showText: true, title: undefined, svgs: 2 },
    { name: 'nur das Zeichen', showText: false, title: undefined, svgs: 1 },
    { name: 'Rückfall: der Name als Text', showText: true, title: 'Anderer Titel', svgs: 1 },
  ])('$name: eine Überschrift, der Name einmal, kein zugängliches Bild', async ({ showText, title, svgs }) => {
    await render(<Brand theme={THEME} showText={showText} title={title} />);
    const name = title ?? APP_NAME;
    // the heading itself is the one element VoiceOver stops at
    const heading = screen.getByRole('header', { name });
    expect(heading.props.accessible).toBe(true);
    expect(heading.props.accessibilityLabel).toBe(name);
    expect(isHiddenFromAccessibility(heading)).toBe(false);
    // named once, hidden elements counted too
    expect(screen.getAllByLabelText(name, { includeHiddenElements: true })).toHaveLength(1);
    // the drawings are there, and nothing of them (nor the fallback's text) reaches the screen reader
    expect(drawings()).toBe(svgs);
    expect(screen.queryAllByRole('image', { includeHiddenElements: true })).toHaveLength(0);
    expect(screen.queryAllByText(name)).toHaveLength(0);
    expect(screen.queryAllByText(name, { includeHiddenElements: true })).toHaveLength(title ? 1 : 0);
    const box = heading.children[0] as typeof heading;
    expect(box.props.accessibilityElementsHidden).toBe(true);
    expect(box.props.importantForAccessibility).toBe('no-hide-descendants');
    expect(isHiddenFromAccessibility(box)).toBe(true);
  });

  // r14-ze (ME8): the folded sheet – the sheet turned away, two lit pages, the band, and only in the dark the cut edge (its tones
  // BRAND_MARK; the colour values themselves: tests/unit/brandMark.test.ts)
  it.each(['lite', 'deep'] as const)('das Zeichen ist das Faltblatt, die Kante oben nur im Dunkeln (%s)', async (name) => {
    await render(<Brand theme={themeOf(name)} showText />);
    const t = BRAND_MARK[name];
    const paths: string[] = [];
    const walk = (node: unknown): void => {
      if (Array.isArray(node)) return node.forEach(walk);
      if (!node || typeof node !== 'object') return;
      const el = node as { type?: string; props?: { d?: string }; children?: unknown };
      if (el.type === 'RNSVGPath') paths.push(el.props?.d ?? '');
      walk(el.children);
    };
    walk(screen.toJSON());
    const mark = paths.filter((d) => [MARK_SHAPES.sheet, ...MARK_SHAPES.lit, MARK_SHAPES.band, MARK_SHAPES.edge].includes(d));
    expect(mark).toEqual([MARK_SHAPES.sheet, ...MARK_SHAPES.lit, MARK_SHAPES.band, ...(t.edge ? [MARK_SHAPES.edge] : [])]);
    expect(!!t.edge).toBe(name === 'deep');
  });

  it('die Form bleibt: Zeichen, 9 px, Schriftzug in einer Zeile, mittig', async () => {
    await render(<Brand theme={THEME} showText />);
    const heading = screen.getByRole('header');
    const box = heading.children[0] as typeof heading;
    expect(StyleSheet.flatten(box.props.style as object)).toMatchObject({ flexDirection: 'row', alignItems: 'center', gap: 9 });
  });
});
