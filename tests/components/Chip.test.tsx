// Chip (Plan §7.1): Toggle-Chips zeigen aktiv einen Haken (Form, nicht nur Farbe); ohne onPress ist der Chip keine Taste;
// disabled bleibt eine Taste mit Zustand „deaktiviert“, nimmt aber kein Drücken an.
// Touch-Ziel (Entscheidung D7): Taste (Pressable) und Fläche sind zwei Ebenen – am Touch (Jest läuft als iOS) ist die Taste
// mindestens 44 × 44, die Fläche behält ihre Höhe (Filter-Chip 28, Kopfzeilen-Reiter mit height).

import { describe, expect, it, jest } from '@jest/globals';
import { render, screen, userEvent } from '@testing-library/react-native';
import { CircleCheck, List } from 'lucide-react-native';
import { StyleSheet, type ViewStyle } from 'react-native';

import { Chip } from '@/ui/common/Chip';

import { HIDDEN, makeTheme } from './helpers';

jest.mock('@/ui/state/appStore', () => jest.requireActual('./appStoreMock'));

const theme = makeTheme('lite');

/** Sichtbare Fläche eines Chips: das einzige Kind der Taste. */
function faceOf(button: unknown): ViewStyle {
  const face = (button as { children: { props: { style?: unknown } }[] }).children[0];
  return StyleSheet.flatten(face.props.style as ViewStyle);
}

describe('Chip', () => {
  it('aktiver Toggle-Chip zeigt den Haken und ist ausgewählt', async () => {
    await render(<Chip label="Erledigte" theme={theme} toggle active onPress={() => {}} />);
    const chip = screen.getByRole('button', { name: 'Erledigte' });
    expect(chip).toBeSelected();
    expect(screen.getByTestId('icon-Check', HIDDEN)).toBeOnTheScreen();
    // r14-fa (ME4, Robin N292 „Bengara ruhig“; L-78 – before: an accent wash): the edge in accent on the button's own face
    // (on the face, not on the invisible button)
    expect(faceOf(chip)).toMatchObject({ backgroundColor: theme.c.controlBg, borderColor: theme.c.accent });
  });

  it('r14-fa ME4: a chosen chip is an outline in accent on controlBg, no wash – in both themes', async () => {
    for (const name of ['lite', 'deep'] as const) {
      const t = makeTheme(name);
      await render(<Chip label="Arbeit" theme={t} active onPress={() => {}} />);
      const chip = screen.getByRole('button', { name: 'Arbeit' });
      expect(chip).toBeSelected();
      const face = faceOf(chip);
      expect(face).toMatchObject({ backgroundColor: t.c.controlBg, borderColor: t.c.accent });
      expect(face.backgroundColor).not.toBe(t.c.accentSoft);
      expect(screen.getByText('Arbeit')).toHaveStyle({ color: t.c.ink });
      await screen.unmount();
    }
  });

  it('r14-fa ME4: a main button (`filled`) is filled in accentFill with its label in accentContrast; not announced as pressed', async () => {
    for (const name of ['lite', 'deep'] as const) {
      const t = makeTheme(name);
      const onPress = jest.fn();
      const user = userEvent.setup();
      await render(<Chip label="Fertig" theme={t} filled onPress={onPress} />);
      const chip = screen.getByRole('button', { name: 'Fertig' });
      expect(chip).not.toBeSelected();
      expect(faceOf(chip)).toMatchObject({ backgroundColor: t.c.accentFill, borderColor: t.c.accentFill });
      expect(screen.getByText('Fertig')).toHaveStyle({ color: t.c.accentContrast });
      await user.press(chip);
      expect(onPress).toHaveBeenCalledTimes(1);
      await screen.unmount();
    }
    // Deep: the deeper Bengara, not the rosé accent (white on the rosé would be 2:1)
    expect(makeTheme('deep').c.accentFill).not.toBe(makeTheme('deep').c.accent);
  });

  it('r14-fa ME4: a danger chip ignores `filled` – Löschen stays in the error red', async () => {
    await render(<Chip label="Löschen" theme={theme} tone="danger" filled onPress={() => {}} />);
    const chip = screen.getByRole('button', { name: 'Löschen' });
    expect(faceOf(chip)).toMatchObject({ backgroundColor: theme.c.badSoft, borderColor: theme.c.bad });
    expect(screen.getByText('Löschen')).toHaveStyle({ color: theme.c.bad });
  });

  it('inaktiver Toggle-Chip und aktiver Nicht-Toggle-Chip zeigen keinen Haken', async () => {
    await render(<Chip label="Erledigte" theme={theme} toggle onPress={() => {}} />);
    expect(screen.getByRole('button', { name: 'Erledigte' })).not.toBeSelected();
    expect(screen.queryByTestId('icon-Check', HIDDEN)).not.toBeOnTheScreen();

    await screen.rerender(<Chip label="Woche" theme={theme} active onPress={() => {}} />);
    expect(screen.getByRole('button', { name: 'Woche' })).toBeSelected();
    expect(screen.queryByTestId('icon-Check', HIDDEN)).not.toBeOnTheScreen();
  });

  it('Drücken ruft onPress auf', async () => {
    const onPress = jest.fn();
    const user = userEvent.setup();
    await render(<Chip label="Filter" theme={theme} onPress={onPress} />);
    await user.press(screen.getByRole('button', { name: 'Filter' }));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('ohne onPress: keine Taste, deaktiviert', async () => {
    await render(<Chip label="KW 41" theme={theme} />);
    expect(screen.queryByRole('button')).not.toBeOnTheScreen();
    expect(screen.getByText('KW 41')).toBeDisabled();
  });

  it('tone „label“ bleibt Beschriftung: deaktiviert, onPress wird nie aufgerufen', async () => {
    const onPress = jest.fn();
    const user = userEvent.setup();
    await render(<Chip label="3 offen" theme={theme} tone="label" onPress={onPress} />);
    const label = screen.getByText('3 offen');
    expect(label).toBeDisabled();
    await user.press(label);
    expect(onPress).not.toHaveBeenCalled();
  });

  it('disabled: bleibt Taste mit Zustand „deaktiviert“, onPress wird nie aufgerufen', async () => {
    const onPress = jest.fn();
    const user = userEvent.setup();
    await render(<Chip label="Duplizieren" theme={theme} disabled onPress={onPress} />);
    const chip = screen.getByRole('button', { name: 'Duplizieren' });
    expect(chip.props.accessibilityState).toMatchObject({ disabled: true });
    expect(chip).toBeDisabled();
    await user.press(chip);
    expect(onPress).not.toHaveBeenCalled();
  });

  it('disabled ohne onPress: Rolle button bleibt für Screenreader, deaktiviert', async () => {
    await render(<Chip label="Duplizieren" theme={theme} disabled />);
    const chip = screen.getByRole('button', { name: 'Duplizieren' });
    expect(chip.props.accessibilityState).toMatchObject({ disabled: true });
    expect(chip).toBeDisabled();
  });

  it('wieder aktiviert: derselbe Chip nimmt Drücken an', async () => {
    const onPress = jest.fn();
    const user = userEvent.setup();
    await render(<Chip label="Duplizieren" theme={theme} disabled onPress={onPress} />);
    await screen.rerender(<Chip label="Duplizieren" theme={theme} onPress={onPress} />);
    const chip = screen.getByRole('button', { name: 'Duplizieren' });
    expect(chip).toBeEnabled();
    await user.press(chip);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('announceActive false: active shows only visually (the label carries the state, Bearbeiten ↔ Fertig)', async () => {
    await render(<Chip label="Fertig" theme={theme} toggle active announceActive={false} onPress={() => {}} />);
    const chip = screen.getByRole('button', { name: 'Fertig' });
    expect(chip).not.toBeSelected();
    expect(screen.getByTestId('icon-Check', HIDDEN)).toBeOnTheScreen();
    // r14-fa (ME4; L-78): the outline on the button's own face
    expect(faceOf(chip)).toMatchObject({ backgroundColor: theme.c.controlBg, borderColor: theme.c.accent });
  });

  it('Touch-Ziel komfortabel: Mindesthöhe 44 px (Plan §7.2)', async () => {
    await render(<Chip label="Filter" theme={theme} onPress={() => {}} />);
    expect(screen.getByRole('button', { name: 'Filter' })).toHaveStyle({ minHeight: 44 });
  });

  it('D7 am Touch: kleiner Chip (28) und fester Reiter (38) treffen auf 44 × 44, die Fläche bleibt so hoch', async () => {
    await render(<Chip label="2" theme={theme} size="s" onPress={() => {}} />);
    const small = screen.getByRole('button', { name: '2' });
    expect(small).toHaveStyle({ minHeight: 44, minWidth: 44 });
    expect(faceOf(small).minHeight).toBe(28);

    await screen.rerender(<Chip label="Heute" theme={theme} height={38} onPress={() => {}} />);
    const tab = screen.getByRole('button', { name: 'Heute' });
    expect(tab).toHaveStyle({ minHeight: 44 });
    expect(faceOf(tab).minHeight).toBe(38);
  });

  it('Nur-Symbol-Chip bleibt quadratisch in seiner Fläche, die Taste ist am Touch 44 breit', async () => {
    await render(<Chip theme={theme} height={34} accessibilityLabel="Spalten bearbeiten" onPress={() => {}} />);
    const chip = screen.getByRole('button', { name: 'Spalten bearbeiten' });
    expect(chip).toHaveStyle({ minHeight: 44, minWidth: 44 });
    expect(faceOf(chip)).toMatchObject({ width: 34, minHeight: 34 });
  });

  // r12fs/fs6 (Robin N056 point 3, V285; KZ-2): the topbar tab's buttons. Überholt durch N056: `align="start"` (P15-V128-B1) –
  // no reserved width, no hole; the content stays centered.
  it('fs6: the content stays centered in its face', async () => {
    await render(<Chip label="Erledigte" theme={theme} height={34} onPress={() => {}} />);
    expect(faceOf(screen.getByRole('button', { name: 'Erledigte' })).justifyContent).toBe('center');
  });

  it('fs6 size l: the content stands 10 px from the face edge (border 1 + padding 9), symbol and text 6 apart', async () => {
    await render(<Chip label="Notiz" theme={theme} size="l" height={34} variant="ghost" onPress={() => {}} />);
    expect(faceOf(screen.getByRole('button', { name: 'Notiz' }))).toMatchObject({ paddingHorizontal: 9, borderWidth: 1, gap: 6 });
  });

  it('fs6 toggle with a glyph: the check takes the symbol box of the same size while on, the text stays; ink2 at rest, ink on', async () => {
    const glyph = (c: string) => <CircleCheck size={16} color={c} />;
    await render(<Chip label="Erledigte ausblenden" theme={theme} size="l" height={34} variant="ghost" toggle glyph={glyph} glyphSize={16} onPress={() => {}} />);
    const rest = screen.getByTestId('icon-CircleCheck', HIDDEN);
    expect(rest).toHaveProp('width', 16);
    expect(rest).toHaveProp('stroke', theme.c.ink2);
    expect(screen.queryByTestId('icon-Check', HIDDEN)).not.toBeOnTheScreen();

    await screen.rerender(<Chip label="Erledigte ausblenden" theme={theme} size="l" height={34} variant="ghost" toggle active glyph={glyph} glyphSize={16} onPress={() => {}} />);
    expect(screen.getByTestId('icon-Check', HIDDEN)).toHaveProp('width', 16);
    expect(screen.getByTestId('icon-Check', HIDDEN)).toHaveProp('stroke', theme.c.ink);
    expect(screen.queryByTestId('icon-CircleCheck', HIDDEN)).not.toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Erledigte ausblenden' })).toBeSelected();
    expect(screen.getByText('Erledigte ausblenden')).toBeOnTheScreen();
  });

  it('FS6-KOPFZEILE-B6: a bare-symbol toggle keeps its own symbol while on (no lone check), its face carries the state', async () => {
    const glyph = (c: string) => <List size={18} color={c} />;
    await render(<Chip theme={theme} size="l" height={34} variant="ghost" toggle active glyph={glyph} glyphSize={18} accessibilityLabel="Liste" onPress={() => {}} />);
    const symbol = screen.getByTestId('icon-List', HIDDEN);
    expect(symbol).toHaveProp('width', 18);
    expect(symbol).toHaveProp('stroke', theme.c.ink);
    expect(screen.queryByTestId('icon-Check', HIDDEN)).not.toBeOnTheScreen();
    const chip = screen.getByRole('button', { name: 'Liste' });
    expect(chip).toBeSelected();
    // r14-fa (ME4; L-78): the outline on the button's own face – a ghost's face too
    expect(faceOf(chip)).toMatchObject({ backgroundColor: theme.c.controlBg, borderColor: theme.c.accent });
    // with a label the check takes the symbol's box as before
    await screen.rerender(<Chip label="Liste" theme={theme} size="l" height={34} variant="ghost" toggle active glyph={glyph} glyphSize={16} onPress={() => {}} />);
    expect(screen.getByTestId('icon-Check', HIDDEN)).toHaveProp('width', 16);
    expect(screen.queryByTestId('icon-List', HIDDEN)).not.toBeOnTheScreen();
  });

  it('fs6 badge: the count as a pill beside the text (mono, surface with border), none at 0', async () => {
    await render(<Chip label="Erledigte" theme={theme} size="l" height={34} variant="ghost" badge={236} accessibilityLabel="Erledigte ausblenden, 236 erledigte" onPress={() => {}} />);
    const digits = screen.getByText('236', HIDDEN);
    expect(digits).toHaveStyle({ fontSize: 12, fontVariant: ['tabular-nums'] });
    const pill = StyleSheet.flatten((digits.parent as unknown as { props: { style?: unknown } }).props.style as ViewStyle);
    // at least 18 high: r14-rb1 (E6) lets the pill grow with the system's text size (18 at the normal size, its line 16 + border)
    expect(pill).toMatchObject({ minHeight: 18, borderRadius: 9, borderWidth: 1, backgroundColor: theme.c.surface, borderColor: theme.c.border });

    await screen.rerender(<Chip label="Erledigte" theme={theme} size="l" height={34} variant="ghost" badge={0} onPress={() => {}} />);
    expect(screen.queryByText('0', HIDDEN)).not.toBeOnTheScreen();
  });

  it('fs6 menu: ▾ after the value; while open the face shows the hover fill and the state is expanded', async () => {
    await render(<Chip label="3 Spalten ausgeblendet" theme={theme} size="l" height={34} variant="ghost" chevron popup={{ open: false }} hoverFill={theme.c.tabHover} onPress={() => {}} />);
    expect(screen.getByTestId('icon-ChevronDown', HIDDEN)).toHaveProp('width', 14);
    const closed = screen.getByRole('button', { name: '3 Spalten ausgeblendet' });
    expect(closed.props.accessibilityState).toMatchObject({ expanded: false });
    expect(faceOf(closed).backgroundColor).toBe('transparent');

    await screen.rerender(<Chip label="3 Spalten ausgeblendet" theme={theme} size="l" height={34} variant="ghost" chevron popup={{ open: true }} hoverFill={theme.c.tabHover} onPress={() => {}} />);
    const open = screen.getByRole('button', { name: '3 Spalten ausgeblendet' });
    expect(open.props.accessibilityState).toMatchObject({ expanded: true });
    expect(faceOf(open).backgroundColor).toBe(theme.c.tabHover);
  });

  // r13-u13 (U-E15, U9a VORGABE §4): „Ansicht ▾•“ – the dot lies over the face's padding beside ▾: absolute, 6 × 6 in accent
  it('r13-u13 dot: a 6 × 6 accent dot at the top right of ▾, absolute (no width of its own); none without `dot`', async () => {
    type Node = { props?: { style?: unknown }; children?: (Node | string)[] | null };
    const dotOf = () => {
      const found: ViewStyle[] = [];
      const walk = (n: Node | string | null) => {
        if (!n || typeof n === 'string') return;
        const s = StyleSheet.flatten(n.props?.style as ViewStyle | undefined);
        if (s && s.width === 6 && s.height === 6 && s.position === 'absolute') found.push(s);
        for (const c of n.children ?? []) walk(c);
      };
      const tree = screen.toJSON() as Node | Node[] | null;
      for (const n of Array.isArray(tree) ? tree : [tree]) walk(n);
      return found;
    };
    await render(<Chip label="Ansicht" theme={theme} size="l" height={34} variant="ghost" chevron onPress={() => {}} />);
    expect(dotOf()).toHaveLength(0);
    await screen.rerender(<Chip label="Ansicht" theme={theme} size="l" height={34} variant="ghost" chevron dot onPress={() => {}} />);
    const [d] = dotOf();
    expect(d).toMatchObject({ left: 14, top: 0, borderRadius: 3, backgroundColor: theme.c.accent });
  });

  it('fs6 reserve: the other state lies under the content as an invisible zero-height twin, hidden from assistive technology', async () => {
    await render(<Chip label="Fertig" theme={theme} size="l" height={34} variant="ghost" active reserve={[{ text: 'Bearbeiten', glyph: true }]} accessibilityLabel="Fertig" onPress={() => {}} />);
    expect(screen.getByRole('button', { name: 'Fertig' })).toBeOnTheScreen();
    // not found by default (hidden), found among hidden elements
    expect(screen.queryByText('Bearbeiten')).not.toBeOnTheScreen();
    const twin = screen.getByText('Bearbeiten', HIDDEN);
    expect(twin).toHaveStyle({ height: 0 });
    const line = StyleSheet.flatten((twin.parent as unknown as { props: { style?: unknown } }).props.style as ViewStyle);
    expect(line).toMatchObject({ height: 0, overflow: 'hidden', flexDirection: 'row' });
  });

  it('fs6 labelMax: a long menu value ends in „…“ at this width (one line), without it the label is free', async () => {
    const long = 'Ideen für den Umbau der Wohnung im Frühjahr';
    await render(<Chip label={long} theme={theme} size="l" height={34} variant="ghost" chevron labelMax={144} onPress={() => {}} />);
    const text = screen.getByText(long);
    expect(text).toHaveStyle({ maxWidth: 144 });
    expect(text.props.numberOfLines).toBe(1);

    await screen.rerender(<Chip label={long} theme={theme} size="l" height={34} variant="ghost" chevron onPress={() => {}} />);
    expect(StyleSheet.flatten(screen.getByText(long).props.style as ViewStyle).maxWidth).toBeUndefined();
  });

  it('V128 inset: the face keeps this space to the button edges at the sides (touch: centered in the 44 px button), none by default', async () => {
    await render(<Chip label="Erledigte" theme={theme} height={38} inset={3} onPress={() => {}} />);
    expect(screen.getByRole('button', { name: 'Erledigte' })).toHaveStyle({ minHeight: 44, paddingHorizontal: 3 });

    await screen.rerender(<Chip label="Erledigte" theme={theme} height={38} onPress={() => {}} />);
    const hit = StyleSheet.flatten(screen.getByRole('button', { name: 'Erledigte' }).props.style as ViewStyle);
    expect(hit.paddingHorizontal).toBeUndefined();
  });

  it('Beschriftung ohne Druck (tone „label“) ist kein Ziel und wächst nicht auf 44', async () => {
    await render(<Chip label="KW 41" theme={theme} size="s" tone="label" />);
    expect(screen.queryByRole('button')).not.toBeOnTheScreen();
    const face = screen.getByText('KW 41').parent as unknown as { props: { style?: unknown }; parent: { props: { style?: unknown } } };
    // Text → Fläche → Taste: die Taste ist so hoch wie die Fläche (28), nicht 44
    const hit = StyleSheet.flatten(face.parent.props.style as ViewStyle);
    expect(hit.minHeight).toBe(28);
    expect(hit.minWidth).toBeUndefined();
  });

  // r14-gf8 (Überläufe Fund 5, Robin N222 „brutale Schlitzer“): natively a chip is at most as wide as its place – button and face
  // take at most 100 %, the label shrinks into „…“ (one line), the trail (a range's bounds) never shrinks
  it('r14-gf8: Taste und Fläche höchstens 100 % breit, das Label gibt nach (eine Zeile), der Zusatz „trail“ nie', async () => {
    await render(<Chip label="Früher Morgen vor der Arbeit und Sport" trail="05:00–06:45" accessibilityLabel="Früher Morgen vor der Arbeit und Sport 05:00–06:45" theme={theme} onPress={() => {}} />);
    const chip = screen.getByRole('button', { name: 'Früher Morgen vor der Arbeit und Sport 05:00–06:45' });
    expect(StyleSheet.flatten(chip.props.style as ViewStyle).maxWidth).toBe('100%');
    expect(faceOf(chip).maxWidth).toBe('100%');
    const label = screen.getByText('Früher Morgen vor der Arbeit und Sport');
    expect(label.props.numberOfLines).toBe(1);
    expect(label).toHaveStyle({ flexShrink: 1 });
    const trail = screen.getByText('05:00–06:45');
    expect(trail.props.numberOfLines).toBe(1);
    expect(trail).toHaveStyle({ flexShrink: 0, fontVariant: ['tabular-nums'] });
    // without a trail nothing more is drawn
    await screen.rerender(<Chip label="Vormittag" theme={theme} onPress={() => {}} />);
    expect(screen.getAllByText(/./)).toHaveLength(1);
  });

  // r14-gf8 Nachbesserung (R14-GF8-G4): a list of time ranges – every chip its place's whole width, the bounds at its end
  it('r14-gf8: `spread` – the chip takes its place’s width, the label at the start, the trail at the end; without it centred', async () => {
    await render(<Chip label="Vormittag" trail="07:00–11:45" spread accessibilityLabel="Vormittag 07:00–11:45" theme={theme} onPress={() => {}} />);
    const chip = screen.getByRole('button', { name: 'Vormittag 07:00–11:45' });
    expect(StyleSheet.flatten(chip.props.style as ViewStyle).alignSelf).toBe('stretch');
    expect(faceOf(chip).justifyContent).toBe('space-between');
    await screen.rerender(<Chip label="Vormittag" trail="07:00–11:45" accessibilityLabel="Vormittag 07:00–11:45" theme={theme} onPress={() => {}} />);
    const plain = screen.getByRole('button', { name: 'Vormittag 07:00–11:45' });
    expect(StyleSheet.flatten(plain.props.style as ViewStyle).alignSelf).toBeUndefined();
    expect(faceOf(plain).justifyContent).toBe('center');
  });
});
