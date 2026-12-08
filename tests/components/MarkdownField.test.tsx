// MarkdownField natively with styled writing (r13-u14 requirements 1 and 2, U-E16): the probe switch on, the multi-line TextInput
// shows the text as styled Text pieces instead of `value` – joined exactly the text (nothing converted), headings in the
// reader's sizes, the marks quiet (`muted`, one step smaller); what is typed goes to the host unchanged; above 30,000 characters
// (and with the switch off) the plain field with `value` as before.

import { describe, expect, it, jest } from '@jest/globals';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { MarkdownField, MarkdownToolChips } from '@/ui/markdown/MarkdownField';
import { READER_STEPS } from '@/ui/markdown/MarkdownReader';
import { PALETTES } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

// the reader module is imported for its measures only; its native renderer is not needed here
jest.mock('react-native-enriched-markdown', () => {
  throw new Error('no native Markdown renderer in Jest');
});
const mockSwitch = { on: true };
jest.mock('@/ui/markdown/styledField', () => ({ styledFieldOn: () => mockSwitch.on, STYLED_FIELD_KEY: 'boardy.schreiben', STYLED_FIELD_ON: 'gestaltet', STYLED_FIELD_OFF: 'textfeld' }));

const NOOP = () => {};

function field(value: string, onChangeText: (v: string) => void = NOOP) {
  return <MarkdownField value={value} onChangeText={onChangeText} minHeight={120} width={360} images={false} onModeKey={NOOP} onFocus={NOOP} onBlur={NOOP} onEscape={NOOP} />;
}

type HostNode = { type: string; props: Record<string, unknown>; children: (HostNode | string)[] | null };

/** The field and its Text pieces (text and flattened style), in tree order. */
function pieces() {
  const input = screen.getByLabelText('Dokument') as unknown as HostNode;
  const list: { text: string; style: Record<string, unknown> }[] = [];
  const walk = (n: HostNode | string) => {
    if (typeof n === 'string') return;
    const kids = n.children ?? [];
    if (n.type === 'Text' && kids.every((k) => typeof k === 'string')) list.push({ text: kids.join(''), style: StyleSheet.flatten(n.props.style as object) as Record<string, unknown> });
    else kids.forEach(walk);
  };
  (input.children ?? []).forEach(walk);
  return { input, list };
}

describe('MarkdownField natively styled (r13-u14)', () => {
  it('the text as styled pieces that join to it exactly; no `value`', async () => {
    const md = '## Überschrift\n\n**fett** und *kursiv* 👍🏽\n- [ ] Kästchen\r\n```\ncode **x**\n```\n';
    await render(field(md));
    const { input, list } = pieces();
    expect(input.props.value).toBeUndefined();
    expect(list.map((p) => p.text).join('')).toBe(md);
  });

  it('a heading in the reader size, its hashes quiet and one step smaller; bold bold; code monospace', async () => {
    const lite = PALETTES.lite;
    const step = READER_STEPS.panel;
    await render(field('## Titel\n**fett**\n```\nx\n```'));
    const { list } = pieces();
    const by = (t: string) => list.find((p) => p.text === t)!.style;
    expect(by('##')).toMatchObject({ color: lite.muted, fontSize: step.body, fontWeight: '400' });
    expect(by(' Titel\n')).toMatchObject({ fontSize: step.h2, fontWeight: '700', lineHeight: step.read });
    expect(by('fett')).toMatchObject({ fontWeight: '700', fontSize: step.body });
    expect(by('**')).toMatchObject({ color: lite.muted, fontSize: step.small });
    const code = list.find((p) => p.text.includes('x\n'))!.style;
    expect(String(code.fontFamily)).toMatch(/JetBrains/);
  });

  it('typing goes to the host unchanged (umlauts, emoji, line breaks)', async () => {
    const changed = jest.fn<(v: string) => void>();
    await render(field('Text', changed));
    const typed = 'Text äöü ß 👍🏽\r\n**neu**';
    await fireEvent.changeText(screen.getByLabelText('Dokument'), typed);
    expect(changed).toHaveBeenLastCalledWith(typed);
  });

  it('above 30,000 characters and with the switch off: the plain field with `value`', async () => {
    const long = 'a'.repeat(30_001);
    const { unmount } = await render(field(long));
    expect(pieces().input.props.value).toBe(long);
    await unmount();
    mockSwitch.on = false;
    await render(field('## Titel'));
    expect(pieces().input.props.value).toBe('## Titel');
    expect(pieces().list).toHaveLength(0);
    mockSwitch.on = true;
  });
});

// r13-g16 (G16-E5, G16-E6; Robin N098 V420): by touch the toolbar has „Einrücken“ and „Ausrücken“ after „Checkbox“, with mouse and
// keyboard not (Tab does it there); natively they nest the caret's list item like Tab; a sub-item's spaces are drawn as wide as
// the reader's level (letter spacing on their own piece).
describe('Einrücken und Ausrücken (r13-g16)', () => {
  const labels = () => screen.getAllByRole('button').map((b) => (b.props as { accessibilityLabel?: string }).accessibilityLabel);

  it('by touch both buttons after „Checkbox“; without touch neither', async () => {
    const theme = { name: 'lite', c: PALETTES.lite } as unknown as Theme;
    const { unmount } = await render(<MarkdownToolChips theme={theme} onTool={NOOP} touch />);
    expect(labels()).toEqual(['Fett einfügen', 'Überschrift: Zeile als H1, H2, H3 oder Text (Strg+1/2/3)', 'Liste einfügen', 'Checkbox einfügen', 'Einrücken', 'Ausrücken', 'Tabelle einfügen', 'Code einfügen']);
    await unmount();
    await render(<MarkdownToolChips theme={theme} onTool={NOOP} touch={false} />);
    expect(labels()).not.toContain('Einrücken');
    expect(labels()).not.toContain('Ausrücken');
  });

  it('natively (always touch): „Einrücken“ nests the caret’s item under the one above, „Ausrücken“ lifts it, outside a list nothing', async () => {
    const changed = jest.fn<(v: string) => void>();
    const { rerender } = await render(field('- a\n- b', changed));
    const input = screen.getByLabelText('Dokument');
    await fireEvent(input, 'selectionChange', { nativeEvent: { selection: { start: 7, end: 7 } } });
    await fireEvent.press(screen.getByLabelText('Einrücken'));
    expect(changed).toHaveBeenLastCalledWith('- a\n    - b');
    await rerender(field('- a\n    - b', changed));
    await fireEvent(screen.getByLabelText('Dokument'), 'selectionChange', { nativeEvent: { selection: { start: 11, end: 11 } } });
    await fireEvent.press(screen.getByLabelText('Ausrücken'));
    expect(changed).toHaveBeenLastCalledWith('- a\n- b');
    changed.mockClear();
    await rerender(field('Absatz', changed));
    await fireEvent(screen.getByLabelText('Dokument'), 'selectionChange', { nativeEvent: { selection: { start: 3, end: 3 } } });
    await fireEvent.press(screen.getByLabelText('Einrücken'));
    expect(changed).not.toHaveBeenCalled();
  });

  it('a sub-item’s spaces: their own piece, letter spacing so a level is 24 px wide; the line height stays', async () => {
    await render(field('- a\n    - b\n        - c'));
    const { list } = pieces();
    const step = READER_STEPS.panel;
    const one = list.find((p) => p.text === '    ')!.style;
    const two = list.find((p) => p.text === '        ')!.style;
    const space = 0.25 * step.body;
    expect(4 * (space + Number(one.letterSpacing))).toBeCloseTo(24, 5);
    expect(8 * (space + Number(two.letterSpacing))).toBeCloseTo(48, 5);
    expect(one.lineHeight).toBe(step.read);
    expect(one.fontSize).toBe(step.body);
  });
});
