// r12fs/fs10 (requirement 3, Jest „neu PreviewRows“): the preview rows of a card – open and done boxes (done struck through in
// ink2, the tick of checkTickSize), the cell separator „ · “ in muted, the mark field and the indent, headings semibold, and the
// line budget (numberOfLines per row, rows beyond the budget left out). Nothing in it takes a press.

import { describe, expect, it } from '@jest/globals';
import { render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { previewRowsOf } from '@/core/domain/markdownPreview';
import { checkTickSize } from '@/core/layout/cardCheckbox';
import { PREVIEW_BOX, PREVIEW_INDENT, PreviewRows } from '@/ui/markdown/PreviewRows';
import { FONT } from '@/ui/theme/tokens';

import { HIDDEN, makeTheme } from './helpers';

const theme = makeTheme('lite');
const flat = (node: { props: { style?: unknown } }) => StyleSheet.flatten(node.props.style as never) as Record<string, unknown>;

type JsonNode = { props?: { style?: unknown }; children?: (JsonNode | string)[] | null };
/** The flattened styles of every rendered view and text, in tree order (the host tree of toJSON). */
function styles(tree: unknown): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  const walk = (n: JsonNode | string | null | undefined) => {
    if (!n || typeof n === 'string') return;
    const st = StyleSheet.flatten(n.props?.style as never) as Record<string, unknown> | undefined;
    if (st) out.push(st);
    for (const c of n.children ?? []) walk(c);
  };
  for (const n of Array.isArray(tree) ? tree : [tree]) walk(n as JsonNode);
  return out;
}

async function rows(markdown: string, maxLines = 8, width = 216, family: 'ui' | 'serif' = 'ui') {
  await render(<PreviewRows rows={previewRowsOf(markdown)} maxLines={maxLines} width={width} family={family} theme={theme} />);
}

describe('PreviewRows', () => {
  it('open and done boxes: 12 px, open with the control edge, done filled „good“ with the tick, its text ink2 and struck through', async () => {
    await rows('- [ ] Fahrrad zur Werkstatt\n- [x] Steuer bis Juli');
    const open = screen.getByText('Fahrrad zur Werkstatt');
    const done = screen.getByText('Steuer bis Juli');
    expect(flat(open).textDecorationLine).toBeUndefined();
    expect(flat(done)).toMatchObject({ color: theme.c.ink2, textDecorationLine: 'line-through' });
    expect(flat(open).color).toBe(theme.c.ink);
    const boxes = styles(screen.toJSON()).filter((st) => st.width === PREVIEW_BOX && st.height === PREVIEW_BOX && st.borderWidth !== undefined);
    expect(boxes).toHaveLength(2);
    expect(boxes[0]).toMatchObject({ borderColor: theme.c.controlEdge, borderWidth: 1.5, borderRadius: 3 });
    expect(boxes[1]).toMatchObject({ backgroundColor: theme.c.good, borderColor: theme.c.good });
    const tick = screen.getByTestId('icon-Check', HIDDEN);
    // the host svg of the icon: its size and its stroke
    expect(tick.props).toMatchObject({ width: checkTickSize(PREVIEW_BOX), height: checkTickSize(PREVIEW_BOX), stroke: theme.c.goodContrast });
  });

  it('bullets and numbers in muted in the mark field, the indent 12 px a level, headings semibold', async () => {
    await rows('# Plan\n- eins\n  - zwei\n1. drei');
    const bullets = screen.getAllByText('•', HIDDEN);
    expect(bullets).toHaveLength(2);
    for (const b of bullets) expect(flat(b).color).toBe(theme.c.muted);
    expect(flat(screen.getByText('1.', HIDDEN)).color).toBe(theme.c.muted);
    expect(flat(screen.getByText('Plan')).fontFamily).toBe(FONT.uiSemibold);
    // the list rows' indent: eins 0, zwei one level, the number 0
    expect(styles(screen.toJSON()).filter((st) => st.paddingLeft !== undefined).map((st) => st.paddingLeft)).toEqual([0, PREVIEW_INDENT, 0]);
    // a document's heading: the serif face, weight 600
    await rows('# Plan\nText', 8, 216, 'serif');
    expect(flat(screen.getByText('Plan'))).toMatchObject({ fontFamily: FONT.serif, fontWeight: '600' });
  });

  it('table cells joined by „ · “ with the dot in muted; the reader card measures 13/20', async () => {
    await rows('| Der Zauberberg | begonnen |');
    const row = screen.getByText(/Der Zauberberg/);
    expect(flat(row)).toMatchObject({ fontSize: 13, lineHeight: 20 });
    expect(flat(screen.getByText(' · ')).color).toBe(theme.c.muted);
  });

  it('the line budget: a paragraph takes the lines it needs, a list row one, rows past the budget are left out', async () => {
    const long = 'Wort '.repeat(20).trim(); // 99 characters: 4 lines at 216 px, the budget gives 3
    await rows(`${long}\n- danach\n- noch eins`, 3, 216);
    expect(screen.getByText(long).props.numberOfLines).toBe(3);
    expect(screen.queryByText('danach')).toBeNull();
    await rows(`kurz\n- danach\n- noch eins\n- und vier`, 3, 216);
    expect(screen.getByText('danach').props.numberOfLines).toBe(1);
    expect(screen.queryByText('und vier')).toBeNull();
  });

  it('takes no press: no button and no checkbox role in it', async () => {
    await rows('- [ ] a\n- [x] b');
    expect(screen.queryAllByRole('checkbox', HIDDEN)).toHaveLength(0);
    expect(screen.queryAllByRole('button', HIDDEN)).toHaveLength(0);
  });
});
