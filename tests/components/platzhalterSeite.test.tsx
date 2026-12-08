// The pages that come later in the iOS app (r14-ph, ME20, ADR 0025; Robin N314 „eine Comes Later, wie wir es ursprünglich auch
// dann in Tagesplan hatten“; jest-expo, iOS):
// - the photos page: the badge „Kommt in einer späteren Version“, the heading „Fotos“ (not on the phone), the sentence word for
//   word, no button, the sketch hidden from screen readers;
// - the day plan's page draws with the same frame (PlaceholderPage): the same badge, heading and sentence styles, its own texts.

import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { cleanup, render, screen } from '@testing-library/react-native';
import { Dimensions, StyleSheet } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { DAYPLAN_TEXT, DayPlanPage } from '@/ui/app/DayPlanPage';
import { PHOTOS_TEXT, PhotosPage } from '@/ui/app/PhotosPage';
import { PLACEHOLDER_BADGE } from '@/ui/app/PlaceholderPage';
import { ThemeProvider } from '@/ui/theme/useTheme';

jest.mock('@/core/store/createRepository', () => ({ createRepository: () => ({}) }));
jest.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));

const metrics = { frame: { x: 0, y: 0, width: 820, height: 1180 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };

async function show(page: 'photos' | 'dayplan', compact: boolean): Promise<void> {
  await render(
    <SafeAreaProvider initialMetrics={metrics}>
      <ThemeProvider>{page === 'photos' ? <PhotosPage compact={compact} /> : <DayPlanPage compact={compact} />}</ThemeProvider>
    </SafeAreaProvider>,
  );
}

type Host = ReturnType<typeof screen.getByText>;
const flat = (node: Host) => StyleSheet.flatten(node.props.style) as Record<string, unknown>;

afterEach(() => {
  cleanup();
});

describe('the photos page (r14-ph, ME20)', () => {
  it('iPad: badge, heading „Fotos“ and the sentence word for word; no button', async () => {
    await show('photos', false);
    expect(screen.getByText(PLACEHOLDER_BADGE)).toBeTruthy();
    expect(PLACEHOLDER_BADGE).toBe('Kommt in einer späteren Version');
    expect(screen.getByRole('header', { name: 'Fotos' })).toBeTruthy();
    expect(PHOTOS_TEXT).toBe('Hier bekommen deine Fotos und Videos einen Platz: auf einer Zeitleiste, leicht zu finden und verbunden mit deinen Wochen, Terminen und Dokumenten.');
    expect(screen.getByText(PHOTOS_TEXT)).toBeTruthy();
    expect(screen.queryAllByRole('button')).toHaveLength(0);
  });

  it('iPhone: no heading (the switcher names the view), badge and sentence stay', async () => {
    await show('photos', true);
    expect(screen.queryByRole('header')).toBeNull();
    expect(screen.getByText(PLACEHOLDER_BADGE)).toBeTruthy();
    expect(screen.getByText(PHOTOS_TEXT)).toBeTruthy();
  });

  it('the sketch is hidden from screen readers: its days („Sa“, „So“, „Mi“) are in no accessible tree', async () => {
    await show('photos', false);
    for (const day of ['Sa', 'So', 'Mi']) {
      expect(screen.queryByText(day)).toBeNull();
      const node = screen.getByText(day, { includeHiddenElements: true });
      let hidden = false;
      for (let n: Host | null = node; n; n = n.parent as Host | null) if (n.props.accessibilityElementsHidden && n.props.importantForAccessibility === 'no-hide-descendants') hidden = true;
      expect({ day, hidden }).toEqual({ day, hidden: true });
    }
  });
});

// Nachbesserung r14-ph (R14-PH-G1): the iPhone across (844 × 390) leaves 333 px under the bar – the column was about 380 px high
// and the sentence cut at the bottom. In a window lower than 500 px the sketch stands beside badge and sentence; upright stays the
// column (the day plan pixel for pixel as before).
describe('the phone across: sketch beside the words (R14-PH-G1)', () => {
  const original = Dimensions.get('window');
  const at = (width: number, height: number) => Dimensions.set({ window: { width, height, scale: 3, fontScale: 1 }, screen: { width, height, scale: 3, fontScale: 1 } });
  afterEach(() => {
    Dimensions.set({ window: original, screen: original });
  });

  /** Does an ancestor of `node` lay its children out in a row (the block's row beside the sketch)? */
  function inRow(node: Host): boolean {
    for (let n = node.parent as Host | null; n; n = n.parent as Host | null) if (n.props.style && flat(n).flexDirection === 'row') return true;
    return false;
  }

  for (const page of ['photos', 'dayplan'] as const) {
    const text = page === 'photos' ? PHOTOS_TEXT : DAYPLAN_TEXT;
    it(`${page}: 844 × 390 – one row, the sentence left-aligned beside the sketch; 390 × 844 the column, centred`, async () => {
      at(844, 390);
      await show(page, true);
      expect({ row: inRow(screen.getByText(text)), align: flat(screen.getByText(text)).textAlign }).toEqual({ row: true, align: 'left' });
      expect(screen.getByText(PLACEHOLDER_BADGE)).toBeTruthy();
      // the unmount is async (RNTL 14): awaited, else it lands on the next render
      await cleanup();
      at(390, 844);
      await show(page, true);
      expect({ row: inRow(screen.getByText(text)), align: flat(screen.getByText(text)).textAlign }).toEqual({ row: false, align: 'center' });
    });
  }
});

describe('one frame for both pages (PlaceholderPage)', () => {
  it('the day plan keeps its texts; badge, heading and sentence are drawn alike on both pages', async () => {
    await render(
      <SafeAreaProvider initialMetrics={metrics}>
        <ThemeProvider>
          <DayPlanPage compact={false} />
          <PhotosPage compact={false} />
        </ThemeProvider>
      </SafeAreaProvider>,
    );
    const badges = screen.getAllByText(PLACEHOLDER_BADGE);
    expect(badges).toHaveLength(2);
    const day = { badge: flat(badges[0]), title: flat(screen.getByRole('header', { name: 'Tagesplan' })), text: flat(screen.getByText(DAYPLAN_TEXT)) };
    const photos = { badge: flat(badges[1]), title: flat(screen.getByRole('header', { name: 'Fotos' })), text: flat(screen.getByText(PHOTOS_TEXT)) };
    expect(photos).toEqual(day);
  });
});
