// CardView (Plan §7.4): Zustände des Kasterls als reine Darstellung – Ruhe, Ausgewählt, Erledigt, Platzhalter. „Ungültig“ (the
// `invalid` prop) had no caller and is gone (r12fs/fs7 req. 6): its ⊘ at top 6, right 6 would have overlapped grip and circle.

import { describe, expect, it } from '@jest/globals';
import { act, render, screen } from '@testing-library/react-native';
import { StyleSheet, Text } from 'react-native';

import type { Item, Label, Recurrence, RecurrenceDay, TimeRange } from '@/core/domain/types';
import { DENSITY } from '@/core/layout/density';
import { routineShapeOf } from '@/core/layout/routineCard';
import { CardView, type CardViewProps } from '@/ui/board/CardView';
import { useAppStore } from '@/ui/state/appStore';

import { dotViews, HIDDEN, makeItem, makeTheme } from './helpers';

const theme = makeTheme('lite');
const TITLE = 'Steuererklärung abgeben';
const TIME_RANGES: TimeRange[] = [{ id: 'tr-abend', name: 'Abend', from: '18:00', to: '22:00', order: 0 }];

async function renderCard(item: Partial<Item> = {}, props: Partial<CardViewProps> = {}) {
  await render(<CardView item={makeItem({ title: TITLE, ...item })} colorKey="blue" timeRanges={TIME_RANGES} theme={theme} density="comfortable" {...props} />);
  return screen.getByRole('button');
}

describe('CardView', () => {
  it('Ruhe: Titel, Soft-Füllung der Kategorie, durchgezogene Hairline, weder ausgewählt noch erledigt', async () => {
    const card = await renderCard();
    expect(card).toHaveAccessibleName(TITLE);
    // „erledigt“ steht als accessibilityState.checked am Knopf (toBeChecked gilt nur für checkbox/radio/switch)
    expect(card).toHaveProp('accessibilityState', { selected: false, checked: false });
    expect(card).toHaveStyle({ backgroundColor: theme.catSoft('blue'), borderColor: theme.c.border, borderStyle: 'solid', opacity: 1 });
    expect(screen.getByText(TITLE)).not.toHaveStyle({ textDecorationLine: 'line-through' });
    expect(screen.queryByTestId('icon-Check', HIDDEN)).not.toBeOnTheScreen();
    expect(screen.queryByTestId('icon-Ban', HIDDEN)).not.toBeOnTheScreen();
  });

  it('Meta-Zeile: Uhrzeit und Zeitbereich stehen im Text und im Bedienhilfen-Namen', async () => {
    const card = await renderCard({ date: '2026-10-06', start: '14:00', end: '15:30' }, { columnName: 'Arbeit' });
    expect(card).toHaveAccessibleName(`${TITLE}, Di 14:00–15:30, Arbeit`);
    // r14-gf9 (requirement 5): day, start and end drawn apart in reading order (MetaTime), so the time is never cut mid-value
    expect(screen.getByText('Di')).toBeOnTheScreen();
    expect(screen.getByText('14:00')).toBeOnTheScreen();
    expect(screen.getByText('–15:30')).toBeOnTheScreen();
    await screen.rerender(<CardView item={makeItem({ title: TITLE, date: '2026-10-08', timeRangeId: 'tr-abend' })} colorKey="blue" timeRanges={TIME_RANGES} theme={theme} density="comfortable" />);
    expect(screen.getByText('Do · Abend')).toBeOnTheScreen();
  });

  // r14-gf9 (Auftrag runde14-1.0.1 GF9 requirements 1, 2 and 5; Robin N220): on the board's card today and tomorrow read „heute“ and
  // „morgen“, the day clock's change (the store's `today`) turns them without a reload. r14-zz (KE15, L-78; NATIV-3): the parts stand
  // one after the other, each as wide as its text – no box of a reckoned width any more (the wrapping boxes of GF9 cut „12:30“ to
  // „12:…“ on Android); what does not fit is left out before, by the body's width (onLayout)
  it('r14-gf9, r14-zz: „heute · 14:00–15:30“, „morgen“, der Tageswechsel des Stores dreht das Wort; die Teile der Uhrzeit ganz, nebeneinander', async () => {
    const before = useAppStore.getState().today;
    try {
      await act(async () => useAppStore.setState({ today: '2026-10-09' }));
      const card = await renderCard({ date: '2026-10-09', start: '14:00', end: '15:30' }, { columnName: 'Arbeit' });
      expect(card).toHaveAccessibleName(`${TITLE}, heute · 14:00–15:30, Arbeit`);
      const day = screen.getByText('heute ·');
      const start = screen.getByText('14:00');
      const end = screen.getByText('–15:30');
      const lineH = DENSITY.comfortable.metaLineHeight;
      const line = start.parent;
      expect(line).toHaveStyle({ flexDirection: 'row', height: lineH });
      expect(StyleSheet.flatten(line?.props.style as never)).not.toHaveProperty('flexWrap');
      for (const part of [day, start, end]) {
        expect(part.parent === line).toBe(true);
        expect(part).toHaveStyle({ flexShrink: 0 });
        expect(StyleSheet.flatten(part.props.style as never)).not.toHaveProperty('width');
        expect(part).toHaveProp('ellipsizeMode', 'clip');
      }
      // the weekday stands only in the word's place
      expect(screen.queryByText('Fr')).not.toBeOnTheScreen();
      // the day clock: the day before it is „morgen“, the day after its weekday – only the near card's word changes
      await act(async () => useAppStore.setState({ today: '2026-10-08' }));
      expect(screen.getByText('morgen ·')).toBeOnTheScreen();
      expect(screen.getByRole('button')).toHaveAccessibleName(`${TITLE}, morgen · 14:00–15:30, Arbeit`);
      await act(async () => useAppStore.setState({ today: '2026-10-10' }));
      // a past day: its weekday is the day itself, beside the start
      expect(screen.getByText('Fr').parent === screen.getByText('14:00').parent).toBe(true);
      expect(screen.queryByText(/^(heute|morgen)/)).not.toBeOnTheScreen();
      // a day alone and a time range: the word, then „ · “ and the range
      await act(async () => useAppStore.setState({ today: '2026-10-09' }));
      await screen.rerender(<CardView item={makeItem({ title: TITLE, date: '2026-10-10', timeRangeId: 'tr-abend' })} colorKey="blue" timeRanges={TIME_RANGES} theme={theme} density="comfortable" />);
      expect(screen.getByText('morgen · Abend')).toBeOnTheScreen();
      await screen.rerender(<CardView item={makeItem({ title: TITLE, date: '2026-10-09' })} colorKey="blue" timeRanges={TIME_RANGES} theme={theme} density="comfortable" />);
      expect(screen.getByText('heute')).toBeOnTheScreen();
    } finally {
      await act(async () => useAppStore.setState({ today: before }));
    }
  });

  // r13-u11 (U11 requirement 3): its column's label – symbol (ink2) and name first in the meta line, also without a date; the name for
  // assistive tech; a label of another column stays stored and shows nothing (requirement 4)
  it('Kategorie-Zeile: Symbol und Name in der Meta-Zeile vor dem Datum, auch ohne Datum; im Namen; in fremder Spalte keins', async () => {
    const label: Label = { id: 'lab-1', name: 'Prüfung', icon: 'graduation-cap', columnId: 'col-test', order: 0, createdAt: 1, updatedAt: 1 };
    useAppStore.setState({ labels: new Map([[label.id, label]]) });
    try {
      const card = await renderCard({ labelId: label.id });
      expect(card).toHaveAccessibleName(`${TITLE}, Kategorie Prüfung`);
      expect(screen.getByText('Prüfung')).toHaveStyle({ color: theme.c.ink2 });
      const glyph = screen.getByTestId('icon-GraduationCap', HIDDEN);
      expect(glyph).toHaveProp('stroke', theme.c.ink2);
      expect(glyph).toHaveProp('width', 12);
      // with a date: one meta line, the label before the date
      await screen.rerender(<CardView item={makeItem({ title: TITLE, labelId: label.id, date: '2026-10-06', start: '14:00', end: '15:30' })} colorKey="blue" timeRanges={TIME_RANGES} theme={theme} density="comfortable" />);
      const name = screen.getByText('Prüfung');
      // the start time stands in the line's text, that in the meta line's row; r14-zz: beside the label the text keeps its width, the
      // name alone gives way (L-78: GF9's slack of 2 px is gone with its wrapping boxes)
      const time = screen.getByText('14:00');
      expect(name.parent?.parent === time.parent?.parent).toBe(true);
      expect(time.parent).toHaveStyle({ flexShrink: 0 });
      // another column: nothing shows, the title alone
      await screen.rerender(<CardView item={makeItem({ title: TITLE, labelId: label.id, columnId: 'col-other' })} colorKey="blue" timeRanges={TIME_RANGES} theme={theme} density="comfortable" />);
      expect(screen.queryByText('Prüfung')).not.toBeOnTheScreen();
      expect(screen.queryByTestId('icon-GraduationCap', HIDDEN)).not.toBeOnTheScreen();
      expect(screen.getByRole('button')).toHaveAccessibleName(TITLE);
    } finally {
      useAppStore.setState({ labels: new Map() });
    }
  });

  // r13-g19 (G19-E1, requirement 4): the whole fill in the column colour's shade of the shown category; without one, with one of
  // another column and on the pinboard (shaded false) the tone without a category; the stripe stays the column colour
  it('Ton der Kategorie: Fläche in der Stufe (gespeichert oder Vorgabe), ohne und in fremder Spalte der Ton ohne Kategorie, Pinnwand ohne Ton', async () => {
    const stored: Label = { id: 'lab-1', name: 'Prüfung', icon: 'graduation-cap', columnId: 'col-test', order: 0, shade: 7, createdAt: 1, updatedAt: 1 };
    const legacy: Label = { id: 'lab-2', name: 'Abgabe', icon: 'flag', columnId: 'col-test', order: 1, createdAt: 2, updatedAt: 2 };
    useAppStore.setState({ labels: new Map([stored, legacy].map((l) => [l.id, l] as const)) });
    try {
      const card = await renderCard({ labelId: stored.id });
      expect(card).toHaveStyle({ backgroundColor: theme.catShade('blue', 7) });
      expect(theme.catShade('blue', 7)).not.toBe(theme.catSoft('blue'));
      // a label without a stored shade shows its default (the first default no earlier label bears: 5)
      await screen.rerender(<CardView item={makeItem({ title: TITLE, labelId: legacy.id })} colorKey="blue" timeRanges={TIME_RANGES} theme={theme} density="comfortable" />);
      expect(screen.getByRole('button')).toHaveStyle({ backgroundColor: theme.catShade('blue', 5) });
      // the same label in another column colour: the shade of that colour
      await screen.rerender(<CardView item={makeItem({ title: TITLE, labelId: stored.id })} colorKey="petrol" timeRanges={TIME_RANGES} theme={theme} density="comfortable" />);
      expect(screen.getByRole('button')).toHaveStyle({ backgroundColor: theme.catShade('petrol', 7) });
      // without a label, with one of another column and on the pinboard: the tone without a category
      await screen.rerender(<CardView item={makeItem({ title: TITLE })} colorKey="blue" timeRanges={TIME_RANGES} theme={theme} density="comfortable" />);
      expect(screen.getByRole('button')).toHaveStyle({ backgroundColor: theme.catSoft('blue') });
      await screen.rerender(<CardView item={makeItem({ title: TITLE, labelId: stored.id, columnId: 'col-other' })} colorKey="blue" timeRanges={TIME_RANGES} theme={theme} density="comfortable" />);
      expect(screen.getByRole('button')).toHaveStyle({ backgroundColor: theme.catSoft('blue') });
      await screen.rerender(<CardView item={makeItem({ title: TITLE, labelId: stored.id })} colorKey="blue" timeRanges={TIME_RANGES} theme={theme} density="comfortable" shaded={false} />);
      expect(screen.getByRole('button')).toHaveStyle({ backgroundColor: theme.catSoft('blue') });
      // a new shade in the store: the card follows; the placeholder stays transparent
      await screen.rerender(<CardView item={makeItem({ title: TITLE, labelId: stored.id })} colorKey="blue" timeRanges={TIME_RANGES} theme={theme} density="comfortable" />);
      useAppStore.setState({ labels: new Map([[stored.id, { ...stored, shade: 2 }]]) });
      expect(await screen.findByRole('button')).toHaveStyle({ backgroundColor: theme.catShade('blue', 2) });
      await screen.rerender(<CardView item={makeItem({ title: TITLE, labelId: stored.id })} colorKey="blue" timeRanges={TIME_RANGES} theme={theme} density="comfortable" placeholder />);
      expect(screen.getByRole('button')).toHaveStyle({ backgroundColor: 'transparent' });
    } finally {
      useAppStore.setState({ labels: new Map() });
    }
  });

  // r13-g31 (G31-E1 to E3): a short note puts a quiet sign (TextAlignStart, 12 px, ink2) into the meta line – natively too, also
  // without a date; the name ends with „, mit Kurznotiz“; blanks are no note; the pinboard's card (noteSign false) shows none
  it('Kurznotiz: leises Zeichen in der Meta-Zeile, auch ohne Datum; im Namen; Leerzeichen und Pinnwand ohne Zeichen', async () => {
    const card = await renderCard({ note: 'Unterlagen mitnehmen' });
    expect(card).toHaveAccessibleName(`${TITLE}, mit Kurznotiz`);
    const glyph = screen.getByTestId('icon-TextAlignStart', HIDDEN);
    expect(glyph).toHaveProp('stroke', theme.c.ink2);
    expect(glyph).toHaveProp('width', 12);
    // with a date: the sign after the date in the same line
    await screen.rerender(<CardView item={makeItem({ title: TITLE, note: 'x', date: '2026-10-06' })} colorKey="blue" timeRanges={TIME_RANGES} theme={theme} density="comfortable" />);
    expect(screen.getByRole('button')).toHaveAccessibleName(`${TITLE}, Di, mit Kurznotiz`);
    expect(screen.getByTestId('icon-TextAlignStart', HIDDEN)).toBeOnTheScreen();
    // blanks only: no note
    await screen.rerender(<CardView item={makeItem({ title: TITLE, note: '   ' })} colorKey="blue" timeRanges={TIME_RANGES} theme={theme} density="comfortable" />);
    expect(screen.queryByTestId('icon-TextAlignStart', HIDDEN)).not.toBeOnTheScreen();
    expect(screen.getByRole('button')).toHaveAccessibleName(TITLE);
    // the pinboard's card
    await screen.rerender(<CardView item={makeItem({ title: TITLE, note: 'Unterlagen' })} colorKey="blue" timeRanges={TIME_RANGES} theme={theme} density="comfortable" noteSign={false} />);
    expect(screen.queryByTestId('icon-TextAlignStart', HIDDEN)).not.toBeOnTheScreen();
    expect(screen.getByRole('button')).toHaveAccessibleName(TITLE);
  });

  // r13-kd7 (KD7 requirement 5, V141): an estimate „~1 h“ in the meta line (mono, ink2), also without a date; „Dauer etwa 1 h“ in the
  // name; beside a clock time it is passed over (the time says the duration)
  it('Dauer: „~1 h“ in der Meta-Zeile, auch ohne Datum; im Namen; neben einer Uhrzeit keine', async () => {
    const card = await renderCard({ durationMin: 60 });
    expect(card).toHaveAccessibleName(`${TITLE}, Dauer etwa 1 h`);
    expect(screen.getByText('~1 h', HIDDEN)).toHaveStyle({ color: theme.c.ink2 });
    // with a day and a range: after „Do · Abend“ in the same line
    await screen.rerender(<CardView item={makeItem({ title: TITLE, date: '2026-10-08', timeRangeId: 'tr-abend', durationMin: 90 })} colorKey="blue" timeRanges={TIME_RANGES} theme={theme} density="comfortable" />);
    expect(screen.getByRole('button')).toHaveAccessibleName(`${TITLE}, Do · Abend, Dauer etwa 1 h 30`);
    expect(screen.getByText('~1 h 30', HIDDEN)).toBeOnTheScreen();
    expect(screen.getByText('Do · Abend')).toBeOnTheScreen();
    // beside a clock time: no estimate
    await screen.rerender(<CardView item={makeItem({ title: TITLE, date: '2026-10-06', start: '14:00', end: '15:30', durationMin: 30 })} colorKey="blue" timeRanges={TIME_RANGES} theme={theme} density="comfortable" />);
    expect(screen.queryByText(/^~/, HIDDEN)).not.toBeOnTheScreen();
    expect(screen.getByRole('button')).toHaveAccessibleName(`${TITLE}, Di 14:00–15:30`);
  });

  it('Ausgewählt: accessibilityState.selected und Akzent-Ring', async () => {
    const card = await renderCard({}, { selected: true });
    expect(card).toBeSelected();
    expect(card).toHaveStyle({ borderColor: theme.c.accent });
  });

  it('Erledigt: Titel durchgestrichen, Haken sichtbar, accessibilityState.checked', async () => {
    const card = await renderCard({ doneAt: 1_760_100_000_000 });
    expect(card).toHaveProp('accessibilityState', { selected: false, checked: true });
    expect(screen.getByText(TITLE)).toHaveStyle({ textDecorationLine: 'line-through', color: theme.c.ink2 });
    expect(screen.getByTestId('icon-Check', HIDDEN)).toBeOnTheScreen();
  });

  // r13-u6 (U-E10): an appointment shows the quiet calendar sign (Lucide Calendar in muted) instead of the circle, says „Termin“,
  // has no done state (the title's width: tests/web/r13-u6.spec.ts)
  it('Termin: Kalender-Zeichen statt Kreis, „Termin“ im Namen, kein Erledigt-Zustand; als Aufgabe ohne Zeichen', async () => {
    const card = await renderCard({ kind: 'event' });
    expect(card).toHaveAccessibleName(`${TITLE}, Termin`);
    expect(card).toHaveProp('accessibilityState', { selected: false });
    const sign = screen.getByTestId('icon-Calendar', HIDDEN);
    expect(sign).toBeOnTheScreen();
    expect(sign).toHaveProp('stroke', theme.c.muted);
    // an 18-px glyph in the 20-px box; its strokes 1.5 px like the ring (absolute: 1.5 · 24 / 18 = 2 in the 24-unit grid)
    expect(sign).toHaveProp('width', 18);
    expect(sign).toHaveProp('strokeWidth', 2);
    expect(screen.queryByRole('checkbox', HIDDEN)).not.toBeOnTheScreen();
    expect(screen.getByText(TITLE)).not.toHaveStyle({ textDecorationLine: 'line-through' });
    await screen.rerender(<CardView item={makeItem({ title: TITLE })} colorKey="blue" timeRanges={TIME_RANGES} theme={theme} density="comfortable" />);
    expect(screen.queryByTestId('icon-Calendar', HIDDEN)).not.toBeOnTheScreen();
  });

  it('R13-U6-B2: a future appointment with an old done mark reads open (ink, no strike)', async () => {
    await renderCard({ kind: 'event', date: '2999-12-30', week: '2999-W52', doneAt: Date.UTC(2026, 9, 1) });
    expect(screen.getByText(TITLE)).toHaveStyle({ color: theme.c.ink });
    expect(screen.getByText(TITLE)).not.toHaveStyle({ textDecorationLine: 'line-through' });
  });

  it('Termin eines vergangenen Tages: Titel leiser (ink2), nicht durchgestrichen; ein offener Termin heute in ink', async () => {
    await renderCard({ kind: 'event', date: '2000-01-03', week: '2000-W01' });
    expect(screen.getByText(TITLE)).toHaveStyle({ color: theme.c.ink2 });
    expect(screen.getByText(TITLE)).not.toHaveStyle({ textDecorationLine: 'line-through' });
    await screen.rerender(<CardView item={makeItem({ title: TITLE, kind: 'event', date: '2999-12-30', week: '2999-W52' })} colorKey="blue" timeRanges={TIME_RANGES} theme={theme} density="comfortable" />);
    expect(screen.getByText(TITLE)).toHaveStyle({ color: theme.c.ink });
  });

  it('Platzhalter: transparent, gestrichelt, 40 % Deckkraft', async () => {
    const card = await renderCard({}, { placeholder: true });
    expect(card).toHaveStyle({ backgroundColor: 'transparent', borderStyle: 'dashed', opacity: 0.4 });
  });

  // r14-ks (E22, Robin N236; L-78): no grip in any input mode, the hint says how the whole card moves. r14-gp (E35, Robin N265;
  // L-78): the corner dots only where the caller asks for them (`dotsOpacity`: the board's card from 768 px, its ghost) – the phone's
  // card and the pinboard's item card pass none
  it('kein Griff: ohne Eckpunkte keine Punkte am Kasterl und am Geist, der Bedienhinweis sagt Halten', async () => {
    const card = await renderCard({});
    expect(card).toHaveProp('accessibilityHint', 'Halten zum Verschieben');
    expect(screen.queryByLabelText('Griff zum Verschieben', HIDDEN)).toBeNull();
    // the dots are 2 × 2 views of 2 × 2 px: none in the rendered tree
    expect(dotViews(screen.toJSON())).toBe(0);
    // the ghost (DragLayer draws CardView lifted) the same; null (the phone's operation) as well
    await renderCard({}, { lifted: true });
    expect(dotViews(screen.toJSON())).toBe(0);
    await renderCard({}, { lifted: true, dotsOpacity: null });
    expect(dotViews(screen.toJSON())).toBe(0);
    // counter-check: the helper finds such a view
    expect(dotViews({ type: 'View', props: { style: { width: 2, height: 2 } }, children: null })).toBe(1);
  });

  // r14-gp (E35, Robin N265 „ganz oben dezent im Eck, ganz klein … kaum Breite nehmend“): at the touch the card carries the dots top
  // right at 0.35 – 6 px inside its 1-px border (outer 7–13 px), no target, nothing for VoiceOver, the title's room unchanged
  it('Eckpunkte am Touch: 2 × 2 Punkte oben rechts mit 0,35, ohne Druckziel und ohne Namen; der Titel behält seine Breite', async () => {
    const card = await renderCard({}, { dotsOpacity: 0.35 });
    expect(dotViews(screen.toJSON())).toBe(4);
    const place = findView(screen.toJSON(), (s) => s.width === 6 && s.height === 6 && s.position === 'absolute');
    expect(place).toBeDefined();
    const s = StyleSheet.flatten(place!.props.style as never) as Record<string, unknown>;
    expect(s).toMatchObject({ top: 6, right: 6, opacity: 0.35, pointerEvents: 'none' });
    expect(place!.props.accessibilityElementsHidden).toBe(true);
    expect(place!.props.importantForAccessibility).toBe('no-hide-descendants');
    // the dots are in muted, the form before r14-ks
    const dot = findView(screen.toJSON(), (d) => d.width === 2 && d.height === 2);
    expect(StyleSheet.flatten(dot!.props.style as never)).toMatchObject({ backgroundColor: theme.c.muted, borderRadius: 1 });
    // no new target, the same name and hint; the body keeps its reserve of 32 (cardBodyReserve)
    expect(card).toHaveProp('accessibilityHint', 'Halten zum Verschieben');
    expect(screen.getAllByRole('button')).toHaveLength(1);
    // with a mouse not over the card: drawn, invisible; over it: 1
    await renderCard({}, { dotsOpacity: 0 });
    expect(StyleSheet.flatten(findView(screen.toJSON(), (d) => d.width === 6 && d.position === 'absolute')!.props.style as never)).toMatchObject({ opacity: 0 });
    // the landing place (a dashed outline) never
    await renderCard({}, { dotsOpacity: 0.35, placeholder: true });
    expect(dotViews(screen.toJSON())).toBe(0);
  });
});

type JsonNode = { type: string; props: Record<string, unknown>; children: (JsonNode | string)[] | null };

/** The first host view whose flattened style matches. */
function findView(node: unknown, match: (s: Record<string, unknown>) => boolean): JsonNode | undefined {
  if (!node || typeof node === 'string') return undefined;
  if (Array.isArray(node)) {
    for (const c of node) {
      const f = findView(c, match);
      if (f) return f;
    }
    return undefined;
  }
  const n = node as JsonNode;
  if (n.type === 'View' && match((StyleSheet.flatten(n.props.style as never) ?? {}) as Record<string, unknown>)) return n;
  return findView(n.children ?? [], match);
}

// r13-w2 (W2 requirement 2): the week item of a routine with points – the ghost draws its rows (CardView without
// externalCheckbox), the board card the same rows over the card (RoutineRows `place: 'card'`, tests/web/r13-w2.spec.ts).
describe('CardView: Routine mit Punkten (r13-w2)', () => {
  const RULE: Recurrence = { id: 's1', seriesId: 's1', title: 'Meditieren', columnId: 'col-test', counts: true, unit: 'day', every: 1, from: '2026-09-28', createdAt: 0, updatedAt: 0 };
  const done = (key: string): RecurrenceDay => ({ id: `s1~${key}`, seriesId: 's1', key, doneAt: 1, updatedAt: 1 });
  function setSeries(rule: Recurrence, days: RecurrenceDay[]) {
    useAppStore.setState({ today: '2026-10-09', currentWeek: '2026-W41', seriesSections: new Map([['s1', [rule]]]), seriesDays: new Map(days.length ? [['s1', days]] : []) });
  }
  async function renderRoutine(week = '2026-W41') {
    const shape = routineShapeOf(useAppStore.getState().seriesSections.get('s1'), week, '2026-W41')!;
    await render(<CardView item={makeItem({ id: `s1~${week}`, title: 'Meditieren', week, recurrenceId: 's1' })} colorKey="blue" timeRanges={TIME_RANGES} theme={theme} density="comfortable" routine={{ seriesId: 's1', week, shape }} />);
  }

  it('Punkte, Heute-Zeile mit Kreis, Repeat; die Flamme erst ab einer Serie von 2', async () => {
    setSeries(RULE, [done('2026-10-08')]);
    await renderRoutine();
    // the head always, the pattern after it (it gives way on a narrow card: a hidden second line, R13-W2-B4); r14-gf9 (Robin
    // N220): „heute“ as in the card's meta line (before: „heute Fr“)
    expect(screen.getByText('heute')).toBeOnTheScreen();
    expect(screen.getByText('· täglich')).toBeOnTheScreen();
    expect(screen.getByTestId('icon-Repeat', HIDDEN)).toBeOnTheScreen();
    expect(screen.queryByTestId('icon-Flame', HIDDEN)).not.toBeOnTheScreen();
    setSeries(RULE, [done('2026-10-07'), done('2026-10-08')]);
    await screen.rerender(<CardView item={makeItem({ id: 's1~2026-W41', title: 'Meditieren', recurrenceId: 's1' })} colorKey="blue" timeRanges={TIME_RANGES} theme={theme} density="comfortable" routine={{ seriesId: 's1', week: '2026-W41', shape: routineShapeOf([RULE], '2026-W41', '2026-W41')! }} />);
    expect(screen.getByTestId('icon-Flame', HIDDEN)).toBeOnTheScreen();
    expect(screen.getByText('2')).toBeOnTheScreen();
  });

  it('R13-W4-B3: ohne Punkte sagt ein Kasterl einer ausgelassenen Woche es nach seinem Tag („Fr · ausgelassen“)', async () => {
    const friday: Recurrence = { ...RULE, counts: undefined, unit: 'week', weekdays: [5] };
    setSeries(friday, [{ id: 's1~2026-10-02', seriesId: 's1', key: '2026-10-02', skipped: true, updatedAt: 1 }]);
    const shape = routineShapeOf([friday], '2026-W40', '2026-W41')!;
    await render(<CardView item={makeItem({ id: 's1~2026-W40', title: 'Rückblick', week: '2026-W40', date: '2026-10-02', recurrenceId: 's1' })} colorKey="blue" timeRanges={TIME_RANGES} theme={theme} density="comfortable" routine={{ seriesId: 's1', week: '2026-W40', shape }} />);
    expect(screen.getByText('Fr · ausgelassen')).toBeOnTheScreen();
    // a week that is due says nothing more
    await screen.rerender(<CardView item={makeItem({ id: 's1~2026-W39', title: 'Rückblick', week: '2026-W39', date: '2026-09-25', recurrenceId: 's1' })} colorKey="blue" timeRanges={TIME_RANGES} theme={theme} density="comfortable" routine={{ seriesId: 's1', week: '2026-W39', shape: routineShapeOf([friday], '2026-W39', '2026-W41')! }} />);
    expect(screen.getByText('Fr')).toBeOnTheScreen();
  });

  // r13-kb2 (KB2-E2): a week item without a day, a document or „Als Routine zählen“ has no meta line – it gets none, its spoken
  // name ends with the week's state; the same with points and with a meta line (whose „Fr · ausgelassen“ stays)
  it('KB2-E2: the week’s state in the spoken name – no new line without a meta line, with points and with a day alike', async () => {
    const anyDay: Recurrence = { ...RULE, counts: undefined, unit: 'week', from: '2026-09-14' };
    const skip = (key: string): RecurrenceDay => ({ id: `s1~${key}`, seriesId: 's1', key, skipped: true, updatedAt: 1 });
    const view = (rule: Recurrence, week: string, item: Partial<Item> = {}) => (
      <CardView item={makeItem({ id: `s1~${week}`, title: 'Planen', week, recurrenceId: 's1', ...item })} colorKey="blue" timeRanges={TIME_RANGES} theme={theme} density="comfortable" routine={{ seriesId: 's1', week, shape: routineShapeOf([rule], week, '2026-W41')! }} />
    );
    const card = (name: string) => screen.getByRole('button', { name });
    // without a day: no meta line before and after – the name says it
    setSeries(anyDay, [skip('2026-W40')]);
    expect(routineShapeOf([anyDay], '2026-W40', '2026-W41')).toMatchObject({ points: false, metaSigns: false });
    await render(view(anyDay, '2026-W40'));
    expect(card('Planen, diese Woche ausgelassen')).toBeOnTheScreen();
    expect(screen.queryByText(/ausgelassen/)).not.toBeOnTheScreen();
    // after the end
    const ended: Recurrence = { ...anyDay, until: '2026-10-04' };
    setSeries(ended, []);
    await screen.rerender(view(ended, '2026-W41'));
    expect(card('Planen, beendet')).toBeOnTheScreen();
    expect(screen.queryByText(/beendet/)).not.toBeOnTheScreen();
    // a due week says nothing
    setSeries(anyDay, []);
    await screen.rerender(view(anyDay, '2026-W41'));
    expect(card('Planen')).toBeOnTheScreen();
    // with a day: the meta line keeps „Fr · ausgelassen“, the name ends with the week's state
    const friday: Recurrence = { ...anyDay, weekdays: [5] };
    setSeries(friday, [skip('2026-10-02')]);
    await screen.rerender(view(friday, '2026-W40', { date: '2026-10-02' }));
    expect(screen.getByText('Fr · ausgelassen')).toBeOnTheScreen();
    expect(card('Planen, Fr, diese Woche ausgelassen')).toBeOnTheScreen();
    // with points (daily), a week skipped wholly: the dots show „–“, the name says it
    setSeries(RULE, [skip('2026-W40')]);
    await screen.rerender(view(RULE, '2026-W40'));
    expect(card('Planen, diese Woche ausgelassen')).toBeOnTheScreen();
  });

  it('heute nicht fällig: „nächster: morgen“ ohne Kreis; eine andere Woche ohne Heute-Zeile', async () => {
    setSeries({ ...RULE, unit: 'week', weekdays: [1, 3, 6] }, []);
    await renderRoutine();
    // r14-gf9 (Robin N220): Saturday is tomorrow – „morgen“ (before: „nächster: Sa“)
    expect(screen.getByText('nächster: morgen')).toBeOnTheScreen();
    expect(screen.queryByText(/^heute( |$)/)).not.toBeOnTheScreen();
    setSeries(RULE, []);
    await screen.rerender(<CardView item={makeItem({ id: 's1~2026-W40', title: 'Meditieren', week: '2026-W40', recurrenceId: 's1' })} colorKey="blue" timeRanges={TIME_RANGES} theme={theme} density="comfortable" routine={{ seriesId: 's1', week: '2026-W40', shape: routineShapeOf([RULE], '2026-W40', '2026-W41')! }} />);
    expect(screen.queryByText(/^heute( |$)|^nächster/)).not.toBeOnTheScreen();
  });

  it('Ziel „12/30“ und Flamme in der Heute-Zeile; x-mal pro Woche zählt im Kopf der Zeile', async () => {
    setSeries({ ...RULE, goal: { target: 30, since: '2026-09-28', atGoal: 'continue' } }, [done('2026-10-07'), done('2026-10-08')]);
    await renderRoutine();
    expect(screen.getByText('2/30')).toBeOnTheScreen();
    expect(screen.getByTestId('icon-Flame', HIDDEN)).toBeOnTheScreen();
    setSeries({ ...RULE, unit: 'week', timesPerWeek: 3 }, [done('2026-10-06')]);
    await screen.rerender(<CardView item={makeItem({ id: 's1~2026-W41', title: 'Meditieren', recurrenceId: 's1' })} colorKey="blue" timeRanges={TIME_RANGES} theme={theme} density="comfortable" routine={{ seriesId: 's1', week: '2026-W41', shape: routineShapeOf([{ ...RULE, unit: 'week', timesPerWeek: 3 }], '2026-W41', '2026-W41')! }} />);
    expect(screen.getByText('heute · 1/3')).toBeOnTheScreen();
    expect(screen.getByText('· 3× pro Woche')).toBeOnTheScreen();
  });

  it('Termin-Serie mit mehreren Tagen (W-E12): eine leise Zeile der Tage, kein Kreis, keine Punkte, keine Zahl', async () => {
    const rule: Recurrence = { ...RULE, kind: 'event', counts: undefined, unit: 'week', weekdays: [2, 4], start: '18:00', end: '19:00' };
    setSeries(rule, []);
    const shape = routineShapeOf([rule], '2026-W41', '2026-W41')!;
    await render(<CardView item={makeItem({ id: 's1~2026-W41', title: 'Chor', recurrenceId: 's1', kind: 'event' })} colorKey="blue" timeRanges={TIME_RANGES} theme={theme} density="comfortable" routine={{ seriesId: 's1', week: '2026-W41', shape }} />);
    expect(screen.getByText('Di 18:00 · Do 18:00')).toBeOnTheScreen();
    expect(screen.queryByText(/^heute( |$)/)).not.toBeOnTheScreen();
    expect(screen.queryByTestId('icon-Flame', HIDDEN)).not.toBeOnTheScreen();
    expect(screen.queryByRole('checkbox')).not.toBeOnTheScreen();
  });

  it('R13-W2-B6: ohne Punkte stehen Flamme und Ziel in der Meta-Zeile, ohne Datum mit dem Muster; der Titel behält nur den Platz von Repeat', async () => {
    const rule: Recurrence = { ...RULE, unit: 'week', every: 1, from: '2026-09-21', goal: { target: 12, since: '2026-09-21', atGoal: 'continue' } };
    // two finished weeks in a row (KW 39, 40): the streak counts weeks (W-E4), the goal both
    setSeries(rule, []);
    const items = ['2026-W39', '2026-W40'].map((w) => makeItem({ id: `s1~${w}`, title: 'Steuer', week: w, recurrenceId: 's1', doneAt: 1 }));
    useAppStore.setState({ items: Object.fromEntries(items.map((i) => [i.id, i])) });
    const shape = routineShapeOf([rule], '2026-W41', '2026-W41')!;
    expect(shape).toMatchObject({ points: false, metaSigns: true, pattern: 'jede Woche' });
    await render(<CardView item={makeItem({ id: 's1~2026-W41', title: 'Steuer', recurrenceId: 's1' })} colorKey="blue" timeRanges={TIME_RANGES} theme={theme} density="comfortable" routine={{ seriesId: 's1', week: '2026-W41', shape }} />);
    expect(screen.getByText('jede Woche')).toBeOnTheScreen();
    expect(screen.getByText('2/12')).toBeOnTheScreen();
    expect(screen.getByTestId('icon-Flame', HIDDEN)).toBeOnTheScreen();
    expect(screen.getByTestId('icon-Repeat', HIDDEN)).toBeOnTheScreen();
    // the title's wrapper keeps the place of Repeat only (14 + 4 px), the meta line keeps the body's full width
    expect(screen.getByText('Steuer').parent).toHaveStyle({ marginRight: 18 });
    // another week: no meta line of its own, no signs
    await screen.rerender(<CardView item={makeItem({ id: 's1~2026-W40', title: 'Steuer', week: '2026-W40', recurrenceId: 's1' })} colorKey="blue" timeRanges={TIME_RANGES} theme={theme} density="comfortable" routine={{ seriesId: 's1', week: '2026-W40', shape: routineShapeOf([rule], '2026-W40', '2026-W41')! }} />);
    expect(screen.queryByText('jede Woche')).not.toBeOnTheScreen();
    expect(screen.queryByText('2/12')).not.toBeOnTheScreen();
  });
});

// r13-kh1 (KH1-E1, KH1-E3): in a layout with a rest height a card centres its content in the room above it (no extra rows), `Repeat`
// on its sign's axis keeps its reserve in the meta line beside exactly one title line (the board's count, `titleLines`)
describe('CardView: Ruhehöhe und Repeat (r13-kh1)', () => {
  const FRIDAY: Recurrence = { id: 's1', seriesId: 's1', title: 'Rückblick', columnId: 'col-test', unit: 'week', every: 1, weekdays: [5], from: '2026-09-28', createdAt: 0, updatedAt: 0 };
  const view = (props: Partial<CardViewProps>, item: Partial<Item> = {}) => <CardView item={makeItem({ title: TITLE, ...item })} colorKey="blue" timeRanges={TIME_RANGES} theme={theme} density="compact" {...props} />;
  const bodyOf = () => screen.getByText(TITLE).parent!;
  /** The growing rooms around the content (R13-F1S-B1: safe centring by flex, no flag per card): the body's growing children. */
  const roomsIn = (body: ReturnType<typeof bodyOf>) => body.children.filter((c) => typeof c !== 'string' && StyleSheet.flatten(c.props.style)?.flexGrow === 1);

  it('Layout mit Ruhehöhe ohne Zusatzzeilen: Titel und Meta-Zeile zwischen zwei wachsenden Räumen (Mitte); ohne Ruhehöhe oben wie vorher', async () => {
    await render(view({ restLayout: true }));
    const body = bodyOf();
    const rooms = roomsIn(body);
    expect(rooms).toHaveLength(2);
    // before and after the content, both 0 at their base: the content stands in the middle of the room, never above the top
    expect(body.children[0]).toBe(rooms[0]);
    expect(body.children[body.children.length - 1]).toBe(rooms[1]);
    expect(StyleSheet.flatten((rooms[0] as typeof body).props.style)).toMatchObject({ flexBasis: 0, flexShrink: 1 });
    expect(body).not.toHaveStyle({ justifyContent: 'center' });
    // a lone title line: the room below keeps the 2 px of the least height (32 = 18 + 12 + 2) – at its own height the title stays
    // at the top, raised it stands exactly in the middle
    expect(StyleSheet.flatten((rooms[1] as typeof body).props.style)).toMatchObject({ minHeight: 2 });
    expect(StyleSheet.flatten((rooms[0] as typeof body).props.style).minHeight).toBe(0);
    // with a meta line (a date) the content fills the least height: no such room
    await screen.rerender(view({ restLayout: true }, { date: '2026-10-09' }));
    expect(StyleSheet.flatten((roomsIn(bodyOf())[1] as typeof body).props.style).minHeight).toBe(0);
    await screen.rerender(view({ restLayout: false }));
    expect(roomsIn(bodyOf())).toHaveLength(0);
  });

  it('Layout mit Ruhehöhe beim Schreiben des Titels: keine Räume – das Feld füllt das Kasterl und wächst mit ihm (r13-k1)', async () => {
    await render(view({ restLayout: true, titleEditor: <Text>{TITLE}</Text> }));
    expect(roomsIn(bodyOf())).toHaveLength(0);
  });

  it('Layout mit Ruhehöhe und den Zeilen einer Routine: der Titel bleibt oben', async () => {
    const daily: Recurrence = { ...FRIDAY, unit: 'day', weekdays: undefined, counts: true };
    useAppStore.setState({ today: '2026-10-09', currentWeek: '2026-W41', seriesSections: new Map([['s1', [daily]]]), seriesDays: new Map() });
    const shape = routineShapeOf([daily], '2026-W42', '2026-W41')!;
    expect(shape.rows).toBe(1);
    await render(view({ restLayout: true, routine: { seriesId: 's1', week: '2026-W42', shape } }, { id: 's1~2026-W42', week: '2026-W42', recurrenceId: 's1' }));
    // the routine's title stands in the reserve's wrapper; the body is its parent
    expect(roomsIn(screen.getByText(TITLE).parent!.parent!)).toHaveLength(0);
  });

  it('Repeat neben einer Titelzeile: die Meta-Zeile hält seine Reserve; bei zwei Zeilen nicht', async () => {
    useAppStore.setState({ today: '2026-10-09', currentWeek: '2026-W41', seriesSections: new Map([['s1', [FRIDAY]]]), seriesDays: new Map() });
    const shape = routineShapeOf([FRIDAY], '2026-W41', '2026-W41')!;
    const item = { id: 's1~2026-W41', week: '2026-W41', date: '2026-10-09', recurrenceId: 's1' };
    await render(view({ routine: { seriesId: 's1', week: '2026-W41', shape }, titleLines: 1 }, item));
    // r14-gf9 (Robin N220): the store's today is the item's day – „heute“ (before: „Fr“)
    expect(screen.getByText('heute')).toHaveStyle({ marginRight: shape.signsExtra });
    await screen.rerender(view({ routine: { seriesId: 's1', week: '2026-W41', shape }, titleLines: 2 }, item));
    expect(screen.getByText('heute')).toHaveStyle({ marginRight: 0 });
  });
});
