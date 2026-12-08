// MarkdownReader (r12fs, gesammelte Verbesserungsrunde fs10-pinnwand): the style handed to the renderer and the fallback reader.
// - FS10-PINNWAND-B6: every colour of a block the reader styles comes from the theme – unset, the renderer kept its own light
//   defaults (the table's body rows #FFFFFF / #F9FAFB under the light ink of Deep: white on white). The table's body rows lie on
//   the card ground (surface) with a quiet zebra step (surface2); every text on its ground ≥ 4.5:1 in Deep and Lite.
// - FS9-LESER-B2: the fallback reader (Expo Go) cuts the last block's bottom margin as the real reader does, so the read card's
//   padding is the space below the text (top = bottom).
// - r13-kb2 (KB2-E1, FS10-PINNWAND-N1): the syntax colours of a code block come from the theme – unset, the library resolved its
//   GitHub-dark colours (#A5D6FF …) natively onto the light code block.

import { describe, expect, it, jest } from '@jest/globals';
import { render, screen } from '@testing-library/react-native';
import { processColor, StyleSheet } from 'react-native';

import { MarkdownReader, READER_BLOCK_GAP } from '@/ui/markdown/MarkdownReader';
import { codeSyntaxColors, contrast, PALETTES, type ThemeName } from '@/ui/theme/tokens';
import { ThemeNameContext } from '@/ui/theme/useTheme';

type Section = Record<string, unknown>;
type Style = Record<string, Section>;

// a development build: under jest-expo isRunningInExpoGo() is true, the reader would never load its renderer
jest.mock('expo', () => ({ ...jest.requireActual<object>('expo'), isRunningInExpoGo: () => false }));

/** `native` picks the renderer (a stand-in that keeps the style it got) or, false, the fallback reader. */
const mockReader: { native: boolean; style?: Style } = { native: true };
jest.mock('react-native-enriched-markdown', () => ({
  get EnrichedMarkdownText() {
    if (!mockReader.native) return undefined;
    return function Renderer(props: { markdownStyle: Style }) {
      mockReader.style = props.markdownStyle;
      return null;
    };
  },
}));

const THEMES: ThemeName[] = ['deep', 'lite'];
const NOOP = () => {};

/** The renderer's own defaults, native and web (the package root is mocked above; its normalising modules are not). */
type Normalize = { normalizeMarkdownStyle: (style: object) => unknown };
const RENDERER_DEFAULTS = [
  jest.requireActual<Normalize>('react-native-enriched-markdown/lib/module/normalizeMarkdownStyle'),
  jest.requireActual<Normalize>('react-native-enriched-markdown/lib/module/normalizeMarkdownStyle.web'),
].map((m) => m.normalizeMarkdownStyle({}) as Style);

async function styleOf(theme: ThemeName): Promise<Style> {
  mockReader.native = true;
  mockReader.style = undefined;
  await render(
    <ThemeNameContext.Provider value={theme}>
      <MarkdownReader markdown={'| A | B |\n| --- | --- |\n| x | y |'} onTaskToggle={NOOP} />
    </ThemeNameContext.Provider>,
  );
  expect(mockReader.style).toBeDefined();
  return mockReader.style!;
}

const color = (s: Style, section: string, key: string) => s[section][key] as string;
/** A default that lets the ground through (none or transparent) needs no colour of ours. */
const seeThrough = (v: unknown) => v === undefined || v === null || v === 0 || v === 'transparent';

describe('MarkdownReader: colours from the theme (FS10-PINNWAND-B6)', () => {
  it.each(THEMES)('%s: the table body rows lie on the card ground (surface) with a zebra step (surface2), the header on bgDeep', async (theme) => {
    const s = await styleOf(theme);
    const p = PALETTES[theme];
    expect(color(s, 'table', 'rowEvenBackgroundColor')).toBe(p.surface);
    expect(color(s, 'table', 'rowOddBackgroundColor')).toBe(p.surface2);
    expect(color(s, 'table', 'headerBackgroundColor')).toBe(p.bgDeep);
  });

  it.each(THEMES)('%s: every colour key the renderer has a default for is set in each block the reader styles', async (theme) => {
    const s = await styleOf(theme);
    const missing = new Set<string>();
    let checked = 0;
    for (const defaults of RENDERER_DEFAULTS) {
      for (const [section, ours] of Object.entries(s)) {
        const base = defaults[section];
        if (!base || typeof base !== 'object') continue;
        for (const [key, value] of Object.entries(base)) {
          if (!/(^c|C)olor$/.test(key) || seeThrough(value)) continue;
          checked++;
          if (ours[key] === undefined) missing.add(`${section}.${key}`);
        }
      }
    }
    // counter case: the defaults hold colour keys at all
    expect(checked).toBeGreaterThan(20);
    // colours left to the renderer's light defaults
    expect([...missing]).toEqual([]);
  });

  it.each(THEMES)('%s: every text on its ground ≥ 4.5:1 (body on the card, table rows and header, code, quote)', async (theme) => {
    const s = await styleOf(theme);
    const card = PALETTES[theme].surface;
    const pairs: [string, string, string][] = [
      ['paragraph', color(s, 'paragraph', 'color'), card],
      ['h1', color(s, 'h1', 'color'), card],
      ['h4', color(s, 'h4', 'color'), card],
      ['list', color(s, 'list', 'color'), card],
      ['link', color(s, 'link', 'color'), card],
      ['table even row', color(s, 'table', 'color'), color(s, 'table', 'rowEvenBackgroundColor')],
      ['table odd row', color(s, 'table', 'color'), color(s, 'table', 'rowOddBackgroundColor')],
      ['table header', color(s, 'table', 'headerTextColor'), color(s, 'table', 'headerBackgroundColor')],
      ['code block', color(s, 'codeBlock', 'color'), color(s, 'codeBlock', 'backgroundColor')],
      ['inline code', color(s, 'code', 'color'), color(s, 'code', 'backgroundColor')],
      ['quote', color(s, 'blockquote', 'color'), color(s, 'blockquote', 'backgroundColor')],
    ];
    const low = pairs.filter(([, fg, bg]) => contrast(fg, bg) < 4.5).map(([what, fg, bg]) => `${what}: ${fg} on ${bg} ${contrast(fg, bg).toFixed(2)}:1`);
    expect(low).toEqual([]);
  });
});

describe('MarkdownReader: syntax colours from the theme (r13-kb2, KB2-E1, FS10-PINNWAND-N1)', () => {
  /** The library's own native resolution of a style (the package root is mocked above; this module is not). */
  const NATIVE = jest.requireActual<Normalize>('react-native-enriched-markdown/lib/module/normalizeMarkdownStyle');

  it.each(THEMES)('%s: the code block hands over the ten kinds of the theme, nothing else', async (theme) => {
    const s = await styleOf(theme);
    expect(s.codeBlock.syntaxColors).toEqual(codeSyntaxColors(PALETTES[theme]));
  });

  it.each(THEMES)('%s: resolved by the library, all 14 kinds are ours – the ten of the theme, the four others the code’s ink – each ≥ 4.5:1 on the code block', async (theme) => {
    const s = await styleOf(theme);
    const ink = color(s, 'codeBlock', 'color');
    expect(ink).toBe(PALETTES[theme].ink);
    const want: Record<string, string> = { ...codeSyntaxColors(PALETTES[theme]), operatorColor: ink, punctuation: ink, variable: ink, embedded: ink };
    const resolved = (NATIVE.normalizeMarkdownStyle(s) as Style).codeBlock.syntaxColors as Record<string, unknown>;
    expect(Object.keys(resolved).sort()).toEqual(Object.keys(want).sort());
    for (const [kind, hex] of Object.entries(want)) expect([kind, resolved[kind]]).toEqual([kind, processColor(hex)]);
    const ground = color(s, 'codeBlock', 'backgroundColor');
    const low = Object.entries(want).filter(([, hex]) => contrast(hex, ground) < 4.5);
    expect(low).toEqual([]);
  });
});

describe('MarkdownReader: fallback reader (Expo Go, FS9-LESER-B2)', () => {
  const marginOf = (text: string) => (StyleSheet.flatten(screen.getByText(text).props.style) as { marginBottom?: number }).marginBottom ?? 0;

  async function fallback(markdown: string) {
    mockReader.native = false;
    await render(
      <ThemeNameContext.Provider value="lite">
        <MarkdownReader markdown={markdown} onTaskToggle={NOOP} />
      </ThemeNameContext.Provider>,
    );
  }

  it('the last paragraph has no bottom margin, the ones before keep the block gap', async () => {
    await fallback('Erster Absatz\n\nZweiter Absatz');
    expect(marginOf('Erster Absatz')).toBe(READER_BLOCK_GAP);
    expect(marginOf('Zweiter Absatz')).toBe(0);
  });

  it('a heading or a code block at the end has no bottom margin either', async () => {
    await fallback('Absatz\n\n## Ende');
    expect(marginOf('Absatz')).toBe(READER_BLOCK_GAP);
    expect(marginOf('Ende')).toBe(0);
    await fallback('Absatz\n\n```\nlet a = 1\n```');
    // the code block is the framed view around the code's text
    let box = screen.getByText('let a = 1').parent;
    while (box && (StyleSheet.flatten(box.props.style) as { borderWidth?: number } | undefined)?.borderWidth !== 1) box = box.parent;
    expect(box).toBeTruthy();
    expect((StyleSheet.flatten(box!.props.style) as { marginBottom?: number }).marginBottom).toBe(0);
  });
});
