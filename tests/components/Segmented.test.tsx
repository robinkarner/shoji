// Segmented (Plan §7.1): das aktive Segment trägt accessibilityState.selected; Drücken meldet den Wert über onChange.
// Jedes Segment ist eine Zelle der Spur (Taste bis an den Spurrand, D7) mit der sichtbaren Fläche darin.

import { describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen, userEvent, within } from '@testing-library/react-native';
import { type StyleProp, StyleSheet, type ViewStyle } from 'react-native';

import { dayLongLabel, dayNumberLabel, dayParts, weekDays } from '@/core/domain/isoWeek';
import { boldReserve } from '@/core/layout/textWidth';
import { Segmented } from '@/ui/common/Segmented';

import { makeTheme } from './helpers';

jest.mock('@/ui/state/appStore', () => jest.requireActual('./appStoreMock'));

const theme = makeTheme('lite');
type View = 'board' | 'calendar';
/** Sichtbare Fläche eines Segments: das einzige Kind der Taste. */
function faceOf(cell: unknown): ViewStyle & { boxShadow?: string } {
  const face = (cell as { children: { props: { style?: unknown } }[] }).children[0];
  return StyleSheet.flatten(face.props.style as StyleProp<ViewStyle>) as ViewStyle & { boxShadow?: string };
}

/** Stil der Taste (Zelle) selbst. */
function cellStyle(cell: unknown): ViewStyle {
  return StyleSheet.flatten((cell as { props: { style?: unknown } }).props.style as StyleProp<ViewStyle>);
}

const OPTIONS: { value: View; label: string }[] = [
  { value: 'board', label: 'Board' },
  { value: 'calendar', label: 'Kalender' },
];

describe('Segmented', () => {
  it('nur das aktive Segment ist ausgewählt', async () => {
    await render(<Segmented<View> options={OPTIONS} value="board" onChange={() => {}} theme={theme} variant="primary" />);
    expect(screen.getByRole('button', { name: 'Board' })).toBeSelected();
    expect(screen.getByRole('button', { name: 'Kalender' })).not.toBeSelected();
  });

  it('Drücken ruft onChange mit dem Wert des Segments auf; die Auswahl bleibt gesteuert', async () => {
    const onChange = jest.fn();
    const user = userEvent.setup();
    await render(<Segmented<View> options={OPTIONS} value="board" onChange={onChange} theme={theme} />);
    await user.press(screen.getByRole('button', { name: 'Kalender' }));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith('calendar');
    // gesteuerte Komponente: ohne neuen value bleibt „Board“ aktiv
    expect(screen.getByRole('button', { name: 'Board' })).toBeSelected();
  });

  it('accessibilityLabel der Option ersetzt den sichtbaren Text als Name', async () => {
    const options = [
      { value: 'day', label: 'T', accessibilityLabel: 'Tag' },
      { value: 'three', label: '3T', accessibilityLabel: '3 Tage' },
    ];
    await render(<Segmented options={options} value="three" onChange={() => {}} theme={theme} />);
    expect(screen.getByRole('button', { name: '3 Tage' })).toBeSelected();
    expect(screen.getByRole('button', { name: 'Tag' })).not.toBeSelected();
  });

  it.each(['lite', 'deep'] as const)('%s: primary – aktives Segment trägt accessibilityState.selected und ist gehoben (Fläche navActive + Schatten)', async (name) => {
    const t = makeTheme(name);
    await render(<Segmented<View> options={OPTIONS} value="calendar" onChange={() => {}} theme={t} variant="primary" />);
    const active = screen.getByRole('button', { name: 'Kalender' });
    const inactive = screen.getByRole('button', { name: 'Board' });
    expect(active.props.accessibilityState).toMatchObject({ selected: true });
    expect(inactive.props.accessibilityState).toMatchObject({ selected: false });
    expect(active).toBeSelected();
    expect(inactive).not.toBeSelected();
    // Auswahl hängt nicht an der Fläche allein (§7.1): gehoben (Schatten), halbfett und – mit Symbol – Akzent am Symbol.
    // Die Kontraste (Symbol accent auf navActive, Beschriftungen) prüft der Kontrast-Test („aktives Segment“).
    expect(faceOf(active).backgroundColor).toBe(t.c.navActive);
    expect(faceOf(active).boxShadow).toBe(t.c.shadow1);
    expect(faceOf(inactive).backgroundColor).toBe('transparent');
    expect(faceOf(inactive).boxShadow).toBeUndefined();
  });

  // r13-gk2 (Robin N187 „vom Design abweichen“; SPEZ §4.1, Q1): ONE recipe – quiet raises its chosen face like primary (navActive
  // with shadow1 on the track navTrack), in the dark lighter than the track, never pressed in; no accent. r13-gk5 (Robin N195
  // „genauso hässlich“, R7-E2 fashion b): the track carries a 1-px frame in controlBorder inside its edge – 1 frame + 0 padding +
  // the cell's 1 keep the face 2 px from the edge. Überholt durch N195: „quiet ohne Rahmen“ (the track's frame; the face still has none)
  // r14-fm2 (L-78 with N309, ME12): the track a control (4), the chosen face a part (2) – überholt: 8 and 6
  it.each(['lite', 'deep'] as const)('%s: Lautstärken – primary und quiet heben die Wahl (navActive + Schatten auf der Spur navTrack), die Spur mit 1-px-Rahmen controlBorder', async (name) => {
    const t = makeTheme(name);
    await render(<Segmented<View> options={OPTIONS} value="board" onChange={() => {}} theme={t} variant="primary" />);
    const primaryChosen = screen.getByRole('button', { name: 'Board' });
    expect(faceOf(primaryChosen)).toMatchObject({ backgroundColor: t.c.navActive, borderRadius: 2 });
    // r14-fm2 (ME12): primary (the account menu's „Darstellung“) in the same form – track 4, chosen face 2 (überholt: 11 and 8)
    expect(StyleSheet.flatten((primaryChosen.parent as unknown as { props: { style?: StyleProp<ViewStyle> } }).props.style).borderRadius).toBe(4);
    await screen.rerender(<Segmented<View> options={OPTIONS} value="board" onChange={() => {}} theme={t} variant="quiet" />);
    const chosen = screen.getByRole('button', { name: 'Board' });
    expect(faceOf(chosen)).toMatchObject({ backgroundColor: t.c.navActive, boxShadow: t.c.shadow1, borderRadius: 2 });
    expect(faceOf(chosen).borderWidth).toBeUndefined();
    expect(faceOf(screen.getByRole('button', { name: 'Kalender' })).backgroundColor).toBe('transparent');
    expect(faceOf(screen.getByRole('button', { name: 'Kalender' })).boxShadow).toBeUndefined();
    // the track: navTrack with radius 4 and its 1-px frame; beside the outer cells 0 px (frame 1, half of the 2-px gap is the
    // cell's 1 – the outer cell reaches over the frame by its negative margin)
    const track = StyleSheet.flatten((chosen.parent as unknown as { props: { style?: StyleProp<ViewStyle> } }).props.style);
    expect(track).toMatchObject({ backgroundColor: t.c.navTrack, borderRadius: 4, paddingHorizontal: 0, borderWidth: 1, borderColor: t.c.controlBorder });
    // the first cell over the frame: 1 + 1 left of its face, 1 right of it (half of the gap)
    expect(cellStyle(chosen)).toMatchObject({ paddingLeft: 2, paddingRight: 1, paddingVertical: 2, marginVertical: -1, marginLeft: -1 });
    // the chosen label semibold in ink, the other medium in ink2; both keep their semibold width (choosing moves nothing)
    expect(within(chosen).getByText('Board')).toHaveStyle({ fontFamily: 'Inter_600SemiBold', color: t.c.ink });
    expect(within(screen.getByRole('button', { name: 'Kalender' })).getByText('Kalender')).toHaveStyle({ fontFamily: 'Inter_500Medium', color: t.c.ink2 });
    for (const label of ['Board', 'Kalender']) expect(StyleSheet.flatten(within(screen.getByRole('button', { name: label })).getByText(label).props.style).minWidth).toBe(boldReserve(label, 14));
  });

  it('D7 am Touch: die Zelle ist 44 × 44 (Fläche 40 + 2 × 2 px Spurrand), auch für „2“ und „3“', async () => {
    const two = [
      { value: '2', label: '2' },
      { value: '3', label: '3' },
    ];
    await render(<Segmented options={two} value="2" onChange={() => {}} theme={theme} />);
    const cell = screen.getByRole('button', { name: '2' });
    expect(cellStyle(cell).minWidth).toBe(44);
    expect(cellStyle(cell).paddingVertical).toBe(2);
    expect(faceOf(cell).minHeight).toBe(40);
  });

  // r13-gk2 (SPEZ §4.1): two sizes – the head size 14/20, the small one 13/18; a set height makes two switches of one row equal
  it('r13-gk2 Größen: Kopf 14/20, klein 13/18; `height` setzt die Spur (34 → Fläche 30)', async () => {
    await render(<Segmented<View> options={OPTIONS} value="board" onChange={() => {}} theme={theme} />);
    expect(within(screen.getByRole('button', { name: 'Board' })).getByText('Board')).toHaveStyle({ fontSize: 14, lineHeight: 20 });
    await screen.rerender(<Segmented<View> options={OPTIONS} value="board" onChange={() => {}} theme={theme} size="s" />);
    expect(within(screen.getByRole('button', { name: 'Board' })).getByText('Board')).toHaveStyle({ fontSize: 13, lineHeight: 18 });
    expect(faceOf(screen.getByRole('button', { name: 'Board' })).paddingHorizontal).toBe(10);
    await screen.rerender(<Segmented<View> options={OPTIONS} value="board" onChange={() => {}} theme={theme} height={34} />);
    expect(faceOf(screen.getByRole('button', { name: 'Board' })).minHeight).toBe(30);
  });

  it('r12c/p18 Tag-Wahl: jedes Tagessegment ist zweizeilig – Wochentag über der Zahl, „1.11.“ am Monatswechsel; der Name ist der volle Tag', async () => {
    const days = weekDays('2026-W44').map((d) => {
      const p = dayParts(d);
      return { value: d, label: p.weekdayShort, sub: dayNumberLabel(p), accessibilityLabel: dayLongLabel(d) };
    });
    const onChange = jest.fn();
    await render(<Segmented options={[{ value: 'none', label: '–', accessibilityLabel: 'kein Tag' }, ...days]} value="2026-10-27" onChange={onChange} theme={theme} size="s" stretch />);
    const tuesday = screen.getByRole('button', { name: 'Dienstag, 27. Oktober' });
    expect(tuesday).toBeSelected();
    expect(within(tuesday).getAllByText(/./).map((t) => t.props.children)).toEqual(['Di', '27']);
    const sunday = screen.getByRole('button', { name: 'Sonntag, 1. November' });
    expect(within(sunday).getAllByText(/./).map((t) => t.props.children)).toEqual(['So', '1.11.']);
    // the cell around the two lines is still 44 px at the touch, the face 40 (r13-gk2: 2 px of track above and below)
    expect(faceOf(tuesday).minHeight).toBe(40);
    // stacked: the weekday over the number (the quiet face is a row for a symbol beside its text)
    expect(faceOf(tuesday).flexDirection).toBe('column');
    expect(cellStyle(tuesday).minWidth).toBe(44);
    // the „no day“ segment has one line
    expect(within(screen.getByRole('button', { name: 'kein Tag' })).getAllByText(/./)).toHaveLength(1);
    await userEvent.setup().press(sunday);
    expect(onChange).toHaveBeenCalledWith('2026-11-01');
  });

  // r14-gf8 (Robin N218-1, Bild 9 from the iPad app: „Sa 21“ and „So 22“ over the heading „ZEIT“): natively the day row stands in
  // rows of their own from the first frame (`widthHint`, before onLayout) – never flex wrapping with percentage bases, which Yoga
  // resolved only in its second pass (six cells in the first line, two outside the track). onLayout lays it out again
  it('r14-gf8 nativ: Tag-Wahl in eigenen Zeilen – 4 + 4 bei 288 px ab dem ersten Bild, eine Zeile ab 352 px; kein Umbruch, keine Prozent-Basis', async () => {
    const days = weekDays('2026-W47').map((d) => {
      const p = dayParts(d);
      return { value: d, label: p.weekdayShort, sub: dayNumberLabel(p), accessibilityLabel: dayLongLabel(d) };
    });
    const options = [{ value: 'none', label: '–', accessibilityLabel: 'kein Tag' }, ...days];
    await render(<Segmented options={options} value="2026-11-17" onChange={() => {}} theme={theme} size="s" stretch widthHint={288} />);
    const rows = screen.getAllByTestId('segmented-row');
    expect(rows).toHaveLength(2);
    const names = (row: (typeof rows)[number]) => within(row).getAllByRole('button').map((b) => b.props.accessibilityLabel);
    expect(names(rows[0])).toEqual(['kein Tag', 'Montag, 16. November', 'Dienstag, 17. November', 'Mittwoch, 18. November']);
    expect(names(rows[1])).toEqual(['Donnerstag, 19. November', 'Freitag, 20. November', 'Samstag, 21. November', 'Sonntag, 22. November']);
    const track = rows[0].parent as unknown as { props: { style?: StyleProp<ViewStyle>; onLayout?: unknown } };
    const trackStyle = StyleSheet.flatten(track.props.style);
    // the track is a column of rows, nothing wraps; no cell carries a percentage basis, every cell a 44-px target sharing its row
    expect(trackStyle.flexDirection).toBe('column');
    expect(trackStyle.flexWrap).toBeUndefined();
    for (const b of screen.getAllByRole('button')) {
      expect(cellStyle(b).flexBasis).toBeUndefined();
      expect(cellStyle(b)).toMatchObject({ flex: 1, minWidth: 44, paddingVertical: 2 });
    }
    // the rows: the first over the track's top frame, the second 2 px up (2 px between the faces), the last over the bottom frame
    expect(StyleSheet.flatten(rows[0].props.style)).toMatchObject({ flexDirection: 'row', marginTop: -1, marginBottom: 0 });
    expect(StyleSheet.flatten(rows[1].props.style)).toMatchObject({ marginTop: -2, marginBottom: -1 });
    // the measured width (the phone's 358 px) holds all eight targets: one row, as before
    await act(async () => fireEvent(rows[0].parent as never, 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 358, height: 88 } } }));
    expect(screen.queryAllByTestId('segmented-row')).toHaveLength(0);
    expect(cellStyle(screen.getByRole('button', { name: 'kein Tag' }))).toMatchObject({ marginLeft: -1, paddingLeft: 2 });
  });

  it('r14-gf8 nativ: eine kurze letzte Zeile behält die Spalten (leere Zellen), ohne Breite eine Zeile wie bisher', async () => {
    const seven = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((v) => ({ value: v, label: v.toUpperCase() }));
    await render(<Segmented options={seven} value="a" onChange={() => {}} theme={theme} size="s" stretch widthHint={200} />);
    const rows = screen.getAllByTestId('segmented-row');
    // 198 px for 44-px cells: four fit, seven → four and three, the second row filled by one empty cell
    expect(rows.map((r) => within(r).getAllByRole('button').length)).toEqual([4, 3]);
    expect((rows[1].children as unknown[]).length).toBe(4);
    await screen.rerender(<Segmented options={seven} value="a" onChange={() => {}} theme={theme} size="s" stretch />);
    expect(screen.queryAllByTestId('segmented-row')).toHaveLength(0);
  });

  // r13-gk2 (SPEZ §4.2 to §4.4): Zeitbereiche | Stunden in the calendar's head – with text, or as a pair of symbols that shows the
  // current state; at the touch the 44-px cells can hold a smaller track (`inset`, R13-G8-B2)
  it('r13-gk2: Zeitbereiche | Stunden – mit Text ohne Akzent; als Symbolpaar quadratische Flächen (Touch 44), die Namen bleiben', async () => {
    const colors: string[] = [];
    const icon = (c: string) => {
      colors.push(c);
      return null;
    };
    const options = [
      { value: 'board' as const, label: 'Zeitbereiche', accessibilityLabel: 'Zeitbereiche anzeigen', icon },
      { value: 'calendar' as const, label: 'Stunden', accessibilityLabel: 'Stunden anzeigen', icon },
    ];
    await render(<Segmented<View> options={options} value="board" onChange={() => {}} theme={theme} height={44} inset={3} padX={12} />);
    const ranges = screen.getByRole('button', { name: 'Zeitbereiche anzeigen' });
    const hours = screen.getByRole('button', { name: 'Stunden anzeigen' });
    expect(ranges).toBeSelected();
    // the chosen face: raised, never the accent; the cells' 44 px minus 2 · (3 inset + 2 track): symbol and text in a row
    expect(faceOf(ranges)).toMatchObject({ flexDirection: 'row', gap: 6, paddingHorizontal: 12, minHeight: 34, backgroundColor: theme.c.navActive });
    expect(faceOf(hours).backgroundColor).toBe('transparent');
    // the outer cells reach past the drawn track by the inset and over its 1-px frame (r13-gk5: negative margins 3 + 1), their faces
    // 3 + 1 + 1 inside; between two faces 1 + 1
    expect(cellStyle(ranges)).toMatchObject({ paddingLeft: 5, paddingRight: 1, paddingVertical: 5, marginVertical: -4, marginLeft: -4, marginRight: 0 });
    expect(cellStyle(hours)).toMatchObject({ paddingLeft: 1, paddingRight: 5, marginLeft: 0, marginRight: -4 });
    // text 14 px; symbols ink when chosen, ink2 otherwise – never accent or muted (G3)
    expect(within(ranges).getByText('Zeitbereiche')).toHaveStyle({ fontSize: 14 });
    expect(colors.slice(-2)).toEqual([theme.c.ink, theme.c.ink2]);
    // the pair of symbols: no text, faces 44 wide at the touch, the names for assistive technology stay
    await screen.rerender(<Segmented<View> options={options} value="calendar" onChange={() => {}} theme={theme} height={44} iconOnly />);
    expect(screen.getByRole('button', { name: 'Stunden anzeigen' })).toBeSelected();
    expect(screen.queryByText('Stunden')).toBeNull();
    expect(faceOf(screen.getByRole('button', { name: 'Stunden anzeigen' }))).toMatchObject({ minWidth: 44, minHeight: 40, paddingHorizontal: 0, backgroundColor: theme.c.navActive });
    expect(colors.slice(-2)).toEqual([theme.c.ink2, theme.c.ink]);
  });

  // fs6 (FS6-KOPFZEILE-B4, G3): the view track's symbols rest in ink2 like its labels – never muted in a bar; the active one accent
  it('fs6 primary: the chosen symbol in accent, the others in ink2 (not muted); r13-gk2 quiet: ink and ink2, never the accent', async () => {
    const colors: string[] = [];
    const icon = (c: string) => {
      colors.push(c);
      return null;
    };
    const options = OPTIONS.map((o) => ({ ...o, icon }));
    await render(<Segmented<View> options={options} value="board" onChange={() => {}} theme={theme} variant="primary" />);
    expect(colors.slice(-2)).toEqual([theme.c.accent, theme.c.ink2]);
    await screen.rerender(<Segmented<View> options={options} value="board" onChange={() => {}} theme={theme} />);
    expect(colors.slice(-2)).toEqual([theme.c.ink, theme.c.ink2]);
  });

  // r13-gk5: the cells carry their padding per side (the outer ones also reach over the track's frame) – between two faces it stays
  it('Abstände der Flächen bleiben: quiet 2 px (je 1 px Zellenrand), primary 3 px (je 1,5 px)', async () => {
    await render(<Segmented<View> options={OPTIONS} value="board" onChange={() => {}} theme={theme} />);
    expect(cellStyle(screen.getByRole('button', { name: 'Board' })).paddingRight).toBe(1);
    expect(cellStyle(screen.getByRole('button', { name: 'Kalender' })).paddingLeft).toBe(1);
    await screen.rerender(<Segmented<View> options={OPTIONS} value="board" onChange={() => {}} theme={theme} variant="primary" />);
    expect(cellStyle(screen.getByRole('button', { name: 'Board' })).paddingRight).toBe(1.5);
    expect(cellStyle(screen.getByRole('button', { name: 'Kalender' })).paddingLeft).toBe(1.5);
  });
});
