// The window „Springen zu“ as iOS renders it (Paket r14-kw, Auftrag runde14-1.1-marke-1 KE6): one part for the week board and the
// calendar – the shown week or day in words under the field (never blank, also typed), only weeks to choose where a week is, with
// Heute and Morgen where a day is, the buttons in columns of one width, and on the phone across two columns in a sheet that does
// not scroll, inside the safe area. The keys and the docking are web only (Playwright, tests/web/woche-waehlen.spec.ts).

import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Dimensions, PixelRatio, Platform, type StyleProp, StyleSheet, type ViewStyle } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import type { CalendarJumpMode } from '@/core/domain/calendarJump';
import { JUMP_CHIP_PAD } from '@/core/layout/jumpPicker';
import { nativeFontSize, textWidth } from '@/core/layout/textWidth';
import { JumpPicker } from '@/ui/common/JumpPicker';

import { makeTheme } from './helpers';

const mockTheme = makeTheme('lite');
jest.mock('@/ui/theme/useTheme', () => ({ useTheme: () => mockTheme }));

/** Friday, 9 October 2026 (KW 41). */
const TODAY = '2026-10-09';
const original = Dimensions.get('window');
const onPick = jest.fn();

type Inst = { type: unknown; props: Record<string, unknown>; children?: unknown[]; queryAll(p: (i: Inst) => boolean): Inst[] };
const root = () => (screen as unknown as { container: Inst }).container;
const styleOf = (i: Inst) => (StyleSheet.flatten(i.props.style as StyleProp<ViewStyle>) ?? {}) as ViewStyle;
const plain = (s: string) => s.replace(/ /g, ' ');

async function open(size: { width: number; height: number }, mode: CalendarJumpMode, insets = { top: 0, left: 0, right: 0, bottom: 0 }): Promise<void> {
  Dimensions.set({ window: { ...size, scale: 3, fontScale: 1 }, screen: { ...size, scale: 3, fontScale: 1 } });
  await render(
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, ...size }, insets }}>
      <JumpPicker anchor={{ x: 20, y: 60, width: 120, height: 44 }} label="Woche wählen" mode={mode} today={TODAY} week="2026-W41" value={mode === 'week' ? undefined : TODAY} touch returnTo={null} onPick={onPick} onClose={() => undefined} />
    </SafeAreaProvider>,
  );
}

const CHOICES = ['Heute', 'Morgen', 'Vorige Woche', 'Diese Woche', 'Nächste Woche', 'In 2 Wochen', 'In 4 Wochen'];
/** The quick choices shown, in order. */
const shown = () => CHOICES.filter((c) => screen.queryByText(c) !== null);
/** The widths of the views around the buttons (the grid's columns). */
const columns = () =>
  root()
    .queryAll((i) => i.type === 'View' && styleOf(i).width !== undefined && (i.children ?? []).length === 1)
    .filter((i) => i.queryAll((c) => typeof c.props.accessibilityLabel === 'string' && /^(Heute|Morgen|Vorige|Diese|Nächste|In \d) ?.*\(/.test(c.props.accessibilityLabel as string)).length === 1)
    .map((i) => styleOf(i).width as number);
const panel = () => styleOf(root().queryAll((i) => i.props.role === 'dialog')[0]);
const scrolls = () => root().queryAll((i) => i.type === 'RCTScrollView').length;

beforeEach(() => {
  onPick.mockClear();
});

afterEach(() => {
  Dimensions.set({ window: original, screen: original });
});

describe('„Springen zu“ natively (KE6)', () => {
  it('choosing a week: five weeks and no days, the shown week in words; a press hands the week on', async () => {
    await open({ width: 390, height: 844 }, 'week');
    expect(shown()).toEqual(['Vorige Woche', 'Diese Woche', 'Nächste Woche', 'In 2 Wochen', 'In 4 Wochen']);
    expect(screen.getByText(/^KW 41 · /).props.children).toBeTruthy();
    expect(plain(String(screen.getByText(/^KW 41 · /).props.children))).toBe('KW 41 · 5.–11. Okt');
    await act(async () => {
      fireEvent.press(screen.getByLabelText(/^Nächste Woche \(/));
    });
    expect(onPick).toHaveBeenLastCalledWith({ week: '2026-W42' });
  });

  it('choosing a day („Tag“, „3 Tage“): Heute and Morgen stay, the shown day in words', async () => {
    for (const mode of ['day', '3day'] as const) {
      await open({ width: 390, height: 844 }, mode);
      expect(shown()).toEqual(CHOICES);
      expect(screen.getByText('Freitag, 9. Oktober · KW 41')).toBeTruthy();
      await screen.unmount();
    }
  });

  it('the line is never blank: typed what Enter takes, else a short reason, emptied the shown week', async () => {
    await open({ width: 390, height: 844 }, 'week');
    const field = screen.getByLabelText('Woche oder Tag eintippen');
    for (const [text, line] of [['kw 46', 'KW 46 · 9.–15. Nov'], ['xyz', 'Nicht erkannt – z. B. KW 46, 15.11.'], ['', /^(KW 41 · |Hier braucht)/]] as const) {
      await act(async () => {
        fireEvent.changeText(field, text);
      });
      const texts = root().queryAll((i) => i.props.accessibilityLiveRegion === 'polite').map((i) => plain(String(i.children?.[0] ?? '')));
      if (typeof line === 'string') expect(texts).toContain(line);
      else expect(texts.some((t) => line.test(t))).toBe(true);
    }
  });

  it('the buttons stand in columns of one width (390: three, 360: two)', async () => {
    await open({ width: 390, height: 844 }, 'week');
    expect(columns()).toEqual([112, 112, 112, 112, 112]);
    await screen.unmount();
    await open({ width: 360, height: 800 }, 'week');
    const at360 = columns();
    expect(at360).toHaveLength(5);
    expect(new Set(at360).size).toBe(1);
    expect(at360[0]).toBeGreaterThan(112);
  });

  // Sammelrunde 1.1-M (NATIV-6): Android rounds 13 dp up to whole device pixels (2.625 px/dp: 35 px, 13.33 dp) – „Nächste Woche“
  // drew 101.4 dp in a label room of 100 (columns of 112) and was cut to „Nächste Woc…“. The grid now reckons with the drawn width.
  it('Android (2.625 px/dp): every column holds its label as the device draws it, „Nächste Woche“ whole', async () => {
    const os = Platform.OS;
    const ratio = jest.spyOn(PixelRatio, 'get').mockReturnValue(2.625);
    try {
      (Platform as { OS: string }).OS = 'android';
      await open({ width: 390, height: 844 }, 'week');
      const widths = columns();
      expect(widths).toHaveLength(5);
      const drawn = textWidth('Nächste Woche', 'medium', nativeFontSize(13, { fontScale: 1, pixelRatio: 2.625, android: true }));
      expect(drawn).toBeGreaterThan(100);
      // the label's room: the column less the chip's padding and border (JUMP_CHIP_PAD on each side)
      for (const w of widths) expect(w - 2 * JUMP_CHIP_PAD).toBeGreaterThanOrEqual(drawn);
    } finally {
      (Platform as { OS: string }).OS = os;
      ratio.mockRestore();
    }
  });

  it('from 590 px a sheet of at most 420 px in the middle', async () => {
    await open({ width: 744, height: 1133 }, 'week');
    const p = panel();
    expect(p.width as number).toBeLessThanOrEqual(420);
    expect(Math.abs((p.left as number) + (p.width as number) / 2 - 372)).toBeLessThanOrEqual(0.5);
  });

  it('the phone across (844 × 390, 47/47/21): the month beside the field, nothing scrolls, inside the safe area; its heading stands once', async () => {
    for (const mode of ['week', 'day'] as const) {
      await open({ width: 844, height: 390 }, mode, { top: 0, left: 47, right: 47, bottom: 21 });
      expect(scrolls()).toBe(0);
      const p = panel();
      expect(p.left as number).toBeGreaterThanOrEqual(47 + 8);
      expect((p.left as number) + (p.width as number)).toBeLessThanOrEqual(844 - 47 - 8);
      expect(p.bottom).toBe(21 + 8);
      expect(screen.getAllByText('SPRINGEN ZU')).toHaveLength(1);
      expect(root().queryAll((i) => styleOf(i).flexDirection === 'row' && styleOf(i).columnGap === 24)).toHaveLength(1);
      await screen.unmount();
    }
  });
});
