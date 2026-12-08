// ConfirmDialog (r12fs/fs8 Anf. 1, W11, G7): the one simple question before a deletion – an alertdialog named by its title, the
// second line, „Abbrechen“ left of the danger button, „Löschen“ confirms, „Abbrechen“ and the system's back (onRequestClose)
// cancel, under the button that asked (right-aligned) or in the middle, width min(320, window − 16); it closes with a view switch
// (a transient layer while open) and shows nothing over a hidden scene. Esc and the first focus are web only (Playwright,
// tests/web/r12-fs-details.spec.ts).

import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { render, screen, userEvent } from '@testing-library/react-native';
import { StyleSheet, type ViewStyle } from 'react-native';

import { closeRegisteredLayers } from '@/ui/app/transientLayers';
import { CONFIRM_WIDTH, ConfirmDialog } from '@/ui/common/ConfirmDialog';

import { makeTheme } from './helpers';

const mockTheme = makeTheme('lite');
let mockSceneActive = true;
jest.mock('@/ui/state/appStore', () => jest.requireActual('./appStoreMock'));
jest.mock('@/ui/theme/useTheme', () => ({ useTheme: () => mockTheme }));
jest.mock('@/ui/app/viewScene', () => ({ useViewSceneActive: () => mockSceneActive }));

const onConfirm = jest.fn();
const onCancel = jest.fn();

type Host = { props: Record<string, unknown>; parent: Host | null };

/** The panel: named by its title (natively its accessibilityLabel; in the web aria-labelledby). */
function dialog(title = '„A“ löschen?'): Host {
  const panel = screen.getAllByLabelText(title, { includeHiddenElements: true }).find((e) => e.props.role === 'alertdialog');
  if (!panel) throw new Error(`no alertdialog named ${title}`);
  return panel as unknown as Host;
}

/** Is a question shown (any title)? */
function shown(): number {
  return screen.queryAllByText(/^(Abbrechen)$/).length;
}

/** The modal around the panel (its onRequestClose is the system back). */
function modalOf(el: Host): Host {
  let n: Host | null = el;
  while (n && typeof n.props.onRequestClose !== 'function') n = n.parent;
  if (!n) throw new Error('no modal');
  return n;
}

function panelStyle(): ViewStyle {
  return StyleSheet.flatten(dialog().props.style as ViewStyle);
}

beforeEach(() => {
  onConfirm.mockClear();
  onCancel.mockClear();
  mockSceneActive = true;
});

describe('ConfirmDialog', () => {
  it('is an alertdialog named by its title, with the second line; „Abbrechen“ stands left of „Löschen“', async () => {
    await render(<ConfirmDialog open title="„Packliste“ löschen?" text="1 Dokument bleibt unter „Markdown“." confirmLabel="Löschen" onConfirm={onConfirm} onCancel={onCancel} />);
    // named by its title: aria-labelledby is the title's nativeID
    const title = screen.getByText('„Packliste“ löschen?');
    expect(dialog('„Packliste“ löschen?').props['aria-labelledby']).toBe(title.props.nativeID);
    expect(dialog('„Packliste“ löschen?').props['aria-modal']).toBe(true);
    expect(screen.getByText('1 Dokument bleibt unter „Markdown“.')).toBeOnTheScreen();
    // tree order = reading order: „Abbrechen“ first (left), the danger button with its verb last (right)
    expect(screen.getAllByText(/^(Abbrechen|Löschen)$/).map((t) => t.props.children)).toEqual(['Abbrechen', 'Löschen']);
    expect(screen.getByRole('button', { name: 'Abbrechen' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Löschen' })).toBeOnTheScreen();
  });

  it('„Löschen“ confirms, „Abbrechen“ and the system back cancel', async () => {
    const user = userEvent.setup();
    await render(<ConfirmDialog open title="„A“ löschen?" text="Lässt sich danach rückgängig machen." confirmLabel="Löschen" onConfirm={onConfirm} onCancel={onCancel} />);
    await user.press(screen.getByRole('button', { name: 'Löschen' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onCancel).not.toHaveBeenCalled();
    await user.press(screen.getByRole('button', { name: 'Abbrechen' }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    (modalOf(dialog()).props.onRequestClose as () => void)();
    expect(onCancel).toHaveBeenCalledTimes(2);
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  // r14-fa (ME4, Robin N292 „Bengara ruhig“): a question whose answer is no deletion has a filled main button (accentFill, white
  // label); a deletion keeps its danger button in the error red
  it('r14-fa: the accent answer is a filled main button, „Löschen“ stays in the error red', async () => {
    const faceOf = (name: string) => {
      const b = screen.getByRole('button', { name }) as unknown as { children: { props: { style?: unknown } }[] };
      return StyleSheet.flatten(b.children[0].props.style as ViewStyle);
    };
    await render(<ConfirmDialog open title="„A“ verschieben?" text="In KW 42." confirmLabel="Verschieben" confirmTone="accent" onConfirm={onConfirm} onCancel={onCancel} />);
    expect(faceOf('Verschieben')).toMatchObject({ backgroundColor: mockTheme.c.accentFill, borderColor: mockTheme.c.accentFill });
    expect(screen.getByText('Verschieben')).toHaveStyle({ color: mockTheme.c.accentContrast });
    expect(screen.getByRole('button', { name: 'Verschieben' })).not.toBeSelected();
    await screen.unmount();
    await render(<ConfirmDialog open title="„A“ löschen?" text="Lässt sich danach rückgängig machen." confirmLabel="Löschen" onConfirm={onConfirm} onCancel={onCancel} />);
    expect(faceOf('Löschen')).toMatchObject({ backgroundColor: mockTheme.c.badSoft, borderColor: mockTheme.c.bad });
  });

  it('closed: nothing; over a hidden scene: nothing either', async () => {
    const { rerender } = await render(<ConfirmDialog open={false} title="„A“ löschen?" text="x" confirmLabel="Löschen" onConfirm={onConfirm} onCancel={onCancel} />);
    expect(shown()).toBe(0);
    mockSceneActive = false;
    await rerender(<ConfirmDialog open title="„A“ löschen?" text="x" confirmLabel="Löschen" onConfirm={onConfirm} onCancel={onCancel} />);
    expect(shown()).toBe(0);
    mockSceneActive = true;
    await rerender(<ConfirmDialog open title="„A“ löschen?" text="y" confirmLabel="Löschen" onConfirm={onConfirm} onCancel={onCancel} />);
    expect(shown()).toBe(1);
  });

  it('a view switch closes it (a transient layer while open, W10)', async () => {
    await render(<ConfirmDialog open title="„A“ löschen?" text="x" confirmLabel="Löschen" onConfirm={onConfirm} onCancel={onCancel} />);
    closeRegisteredLayers();
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  // r13-u4 (U-E9): the question takes choice rows (Los W: routines, U12: several items); without them it looks as before
  it('choice rows: a radio group named by the question, the first chosen; „Löschen“ reports the chosen row; none without rows', async () => {
    const user = userEvent.setup();
    const choices = [
      { key: 'day', label: 'Nur dieser Tag' },
      { key: 'rest', label: 'Ab hier beenden' },
      { key: 'all', label: 'Ganze Routine', hint: 'Alle Tage der Routine' },
    ];
    const { rerender } = await render(<ConfirmDialog open title="„A“ löschen?" text="x" confirmLabel="Löschen" onConfirm={onConfirm} onCancel={onCancel} choices={choices} />);
    const radios = screen.getAllByRole('radio');
    expect(radios.map((r) => r.props.accessibilityLabel)).toEqual(['Nur dieser Tag', 'Ab hier beenden', 'Ganze Routine, Alle Tage der Routine']);
    expect(radios.map((r) => r.props.accessibilityState?.checked)).toEqual([true, false, false]);
    await user.press(radios[2]);
    expect(screen.getAllByRole('radio').map((r) => r.props.accessibilityState?.checked)).toEqual([false, false, true]);
    await user.press(screen.getByRole('button', { name: 'Löschen' }));
    expect(onConfirm).toHaveBeenLastCalledWith('all');
    // without rows: no radio group, „Löschen“ reports nothing
    await rerender(<ConfirmDialog open title="„B“ löschen?" text="x" confirmLabel="Löschen" onConfirm={onConfirm} onCancel={onCancel} />);
    expect(screen.queryAllByRole('radio')).toHaveLength(0);
    expect(screen.queryAllByRole('radiogroup')).toHaveLength(0);
    await user.press(screen.getByRole('button', { name: 'Löschen' }));
    expect(onConfirm).toHaveBeenLastCalledWith(undefined);
  });

  it('under the button that asked, right-aligned with it; without one in the middle; never wider than 320 or the window less 16', async () => {
    // Jest's window: 750 × 1334
    const { rerender } = await render(<ConfirmDialog open title="„A“ löschen?" text="x" confirmLabel="Löschen" onConfirm={onConfirm} onCancel={onCancel} anchor={{ button: { x: 600, y: 100, width: 32, height: 32 } }} />);
    let s = panelStyle();
    expect(s.width).toBe(CONFIRM_WIDTH);
    expect(s.left).toBe(600 + 32 - CONFIRM_WIDTH);
    expect(s.top).toBe(100 + 32 + 4);
    await rerender(<ConfirmDialog open title="„A“ löschen?" text="x" confirmLabel="Löschen" onConfirm={onConfirm} onCancel={onCancel} />);
    s = panelStyle();
    expect(s.left).toBe((750 - CONFIRM_WIDTH) / 2);
  });
});
