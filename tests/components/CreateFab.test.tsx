// The floating „+“ rendered natively (jest-expo renders as iOS) – the native path of the iPad and iPhone app, which the browser specs
// do not reach. Nachbesserung r14-al2 (R14-AL2-B4): the pair „+“ and „Termin“ (r13-g12, V410) and its column choice are gone – no
// host drew them any more (the board, the phone and the calendar take the one „+“ with the sheet „Neu“, r14-al1, r14-al2); the
// pair's corner and toast cases hold for the one „+“.

import { describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { createRef } from 'react';
import { StyleSheet } from 'react-native';

import type { KindChoice } from '@/core/domain/itemKind';
import type { Column } from '@/core/domain/types';
import { CreateFab, type CreateFabHandle, FAB_SIZE } from '@/ui/common/CreateFab';
import { getToastBottomInset, setToastBottomInset } from '@/ui/common/toastInset';
import { SideBesideRightContext, SideCoverContext } from '@/ui/inspector/sideCover';

import { HIDDEN, makeTheme } from './helpers';

const theme = makeTheme('lite');
const COLUMNS: Column[] = [
  { id: 'col-a', name: 'Medizin', colorKey: 'blue', order: 0, createdAt: 0, updatedAt: 0 },
  { id: 'col-b', name: 'Sport', colorKey: 'red', order: 1, createdAt: 0, updatedAt: 0 },
];
const WEEK = '2026-W48';
/** A host's sheet: it offers `col-a` in KW 48 and records what is created. */
const SHEET = { open: () => ({ week: WEEK, columnId: 'col-a' }), create: () => undefined };

const plus = () => screen.getByRole('button', { name: 'Neu anlegen' });

/** The „+“'s absolute place: the view that carries `bottom` and `right`. */
function plusPlace(): { bottom: number; right: number; translateX: number } {
  let v = plus().parent;
  while (v && StyleSheet.flatten(v.props.style)?.bottom === undefined) v = v.parent;
  const s = StyleSheet.flatten(v?.props.style) as { bottom: number; right: number; transform?: { translateX: number }[] };
  return { bottom: s.bottom, right: s.right, translateX: s.transform?.[0]?.translateX ?? 0 };
}

// r14-gf7 (Robin N215-6 „das größte Problem, dass es nicht ganz unten in der Ecke ist … wie bei Google … in jedem Format“): the safe
// area exists only natively – the „+“ stands 16 px from the right and on the home indicator's edge (iPhone 34, iPad 20), without
// one 16 px from the foot; before 20 px from the right and 20 px ABOVE the safe area (iPad 40, iPhone 54).
describe('CreateFab: in the corner (r14-gf7)', () => {
  for (const [inset, foot] of [
    [0, 16],
    [20, 20],
    [34, 34],
  ] as const) {
    it(`safe area ${inset}: the foot ${foot} px above the screen's edge, 16 px from the right`, async () => {
      await render(<CreateFab theme={theme} columns={COLUMNS} sheet={SHEET} insetBottom={inset} fadeStyle={{}} />);
      expect(plusPlace()).toMatchObject({ bottom: foot, right: 16 });
    });
  }

  it('a scroll bar at the foot lifts the „+“ by its height; a bar at the right edge keeps it 16 px beside the bar', async () => {
    await render(<CreateFab theme={theme} columns={COLUMNS} sheet={SHEET} insetBottom={20} extraBottom={10} barRight={10} fadeStyle={{}} />);
    expect(plusPlace()).toMatchObject({ bottom: 30, right: 26 });
  });

  // Nachbesserung r14-gf7 (R14-GF7-G2): beside the open details overlay the „+“ keeps 16 px from the overlay's edge – the scroll bar
  // it stood beside lies under the overlay (before: 26 or 31 px)
  it('beside the details overlay 16 px from its edge, the bar under the overlay not counted again', async () => {
    await render(
      <SideCoverContext.Provider value={320}>
        <CreateFab theme={theme} columns={COLUMNS} sheet={SHEET} insetBottom={0} barRight={10} fadeStyle={{}} />
      </SideCoverContext.Provider>,
    );
    const s = plusPlace();
    // right edge from the view's edge: right − translateX = 26 + 310 = 320 + 16
    expect(s.right - s.translateX).toBe(320 + 16);
  });
});

// r14-al1 (E48; Robin N214-12 „wieso ein Icon ein Plus ist und das andere ein Kalender Plus“, N283, N215-6): ONE „+“ in the corner;
// it opens the sheet „Neu“ – the columns as chips (the one the host offers chosen), „Aufgabe“ and „Termin“ with the elements'
// symbols; a button creates in the chosen column and closes the sheet.
describe('CreateFab: one „+“ and the sheet „Neu“ (r14-al1)', () => {
  function renderOne(offer: string | undefined = 'col-a', inset = 0) {
    const open = jest.fn(() => (offer === 'none' ? undefined : { week: WEEK, columnId: offer }));
    const create = jest.fn<(kind: KindChoice, columnId: string, week: string) => void>();
    const ref = createRef<CreateFabHandle>();
    return { open, create, ref, view: render(<CreateFab ref={ref} theme={theme} columns={COLUMNS} sheet={{ open, create }} insetBottom={inset} fadeStyle={{}} />) };
  }

  it('one „+“ (Plus, no calendar-plus, no „Termin“ beside it), in the corner: 16 px from the right, on the safe area’s edge', async () => {
    const { view } = renderOne(undefined, 34);
    await view;
    expect(plus()).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Termin anlegen' })).toBeNull();
    expect(screen.getAllByTestId('icon-Plus', HIDDEN)).toHaveLength(1);
    expect(screen.queryByTestId('icon-CalendarPlus', HIDDEN)).toBeNull();
    let v = plus().parent;
    while (v && StyleSheet.flatten(v.props.style)?.bottom === undefined) v = v.parent;
    const s = StyleSheet.flatten(v?.props.style) as { bottom: number; right: number; width: number };
    expect({ bottom: s.bottom, right: s.right, width: s.width }).toEqual({ bottom: 34, right: 16, width: FAB_SIZE });
  });

  it('a press opens the sheet with the offered column chosen; „Termin“ after the chip „Sport“ creates there and closes it', async () => {
    const { open, create, view } = renderOne('col-a');
    await view;
    await fireEvent.press(plus());
    expect(open).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Neu')).toBeOnTheScreen();
    expect(screen.getByText('KW 48')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Aufgabe in Medizin, KW 48 anlegen' })).toBeOnTheScreen();
    expect(screen.getAllByTestId('icon-Circle', HIDDEN).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByTestId('icon-Calendar', HIDDEN).length).toBeGreaterThanOrEqual(1);
    await fireEvent.press(screen.getByRole('button', { name: /^Sport/ }));
    await fireEvent.press(screen.getByRole('button', { name: 'Termin in Sport, KW 48 anlegen' }));
    expect(create).toHaveBeenCalledWith('event', 'col-b', WEEK);
    expect(create).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Neu')).toBeNull();
  });

  // r14-fa (ME2, Robin N292 „Bengara ruhig“): the „+“ is a filled face – accentFill with the white Plus, in Deep the deeper Bengara
  // #BB4D38 (≥ 3:1 on the sheet), never the rosé accent
  it('r14-fa: the „+“ is filled in accentFill, its Plus in accentContrast – in both themes', async () => {
    for (const name of ['lite', 'deep'] as const) {
      const t = makeTheme(name);
      await render(<CreateFab theme={t} columns={COLUMNS} sheet={SHEET} insetBottom={0} fadeStyle={{}} />);
      expect(StyleSheet.flatten(plus().props.style)).toMatchObject({ backgroundColor: t.c.accentFill });
      expect(screen.getByTestId('icon-Plus', HIDDEN)).toHaveProp('stroke', t.c.accentContrast);
      await screen.unmount();
    }
  });

  it('the two buttons are large and equal (48 px, at least the touch’s 44)', async () => {
    const { view } = renderOne('col-b');
    await view;
    await fireEvent.press(plus());
    const task = StyleSheet.flatten(screen.getByTestId('newsheet-task').props.style) as { height: number; flex: number };
    const event = StyleSheet.flatten(screen.getByTestId('newsheet-event').props.style) as { height: number; flex: number };
    expect(task.height).toBeGreaterThanOrEqual(44);
    expect({ h: event.height, f: event.flex }).toEqual({ h: task.height, f: task.flex });
  });

  it('X and the handle close it; the handle opens it (key N); a press the host only ends (undefined) opens nothing', async () => {
    const { create, ref, view } = renderOne('col-a');
    await view;
    await act(async () => ref.current?.setChoice('task'));
    expect(screen.getByText('Neu')).toBeOnTheScreen();
    expect(ref.current?.choice()).toBe('task');
    await fireEvent.press(screen.getByRole('button', { name: 'Schließen' }));
    expect(screen.queryByText('Neu')).toBeNull();
    expect(ref.current?.choice()).toBeNull();
    await act(async () => ref.current?.setChoice('task'));
    await act(async () => ref.current?.setChoice(null));
    expect(screen.queryByText('Neu')).toBeNull();
    expect(create).not.toHaveBeenCalled();
  });

  it('a host that answers undefined (the column edit mode ended, an edit ended): no sheet', async () => {
    const { view } = renderOne('none');
    await view;
    await fireEvent.press(plus());
    expect(screen.queryByText('Neu')).toBeNull();
  });
});

// Nacharbeit Los 1.0.2-B (r14-sl1, E19): beside the panel in the flow on the right the board is narrower and the „+“ stands near
// the window's middle, where the toast stands – the toast goes above the „+“ as beside the overlay (it lay on the „+“ for its 5 s)
describe('CreateFab: the toast above the „+“ near the middle (r13-g5, Nacharbeit Los 1.0.2-B)', () => {
  const fab = <CreateFab theme={theme} columns={COLUMNS} sheet={SHEET} insetBottom={0} fadeStyle={{}} />;

  it('at the window’s edge the toast keeps its own place; beside the overlay and beside the panel in the flow on the right it stands 12 px above the „+“', async () => {
    setToastBottomInset(null);
    const view = await render(fab);
    expect(getToastBottomInset()).toBeNull();
    await view.rerender(<SideCoverContext.Provider value={320}>{fab}</SideCoverContext.Provider>);
    expect(getToastBottomInset()).toBe(16 + FAB_SIZE + 12);
    await view.rerender(<SideBesideRightContext.Provider value={384}>{fab}</SideBesideRightContext.Provider>);
    expect(getToastBottomInset()).toBe(16 + FAB_SIZE + 12);
    await view.rerender(fab);
    expect(getToastBottomInset()).toBeNull();
  });
});
