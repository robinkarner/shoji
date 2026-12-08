// Farbschema: wie das Gerät, Hell oder Dunkel (r14-fs, Auftrag 1.0.2 Teil A Paket FS; E1, Robin N214-17; acceptance (c)).
// In the browser the device is `prefers-color-scheme` (page.emulateMedia), the stored choice `theme` stays `auto` by default:
// - „Wie das Gerät“ follows a switch of the device in the running app: the shown view at once, a mounted but hidden tab after it
//   caught up in idle time (D3, ThemeNameContext), the page's `color-scheme` (form controls, scroll bars) with it;
// - „Hell“ and „Dunkel“ hold against the device, „Wie das Gerät“ gives it back; a choice stays after a reload;
// - the words: „Wie das Gerät | Hell | Dunkel“ in the settings, the account menu's symbols with the word as title, both named
//   „Darstellung: …“ for screen readers (requirement 2); at the touch readable and ≥ 44 px at 820 and 390 px.
// Natively (keyboard, sheets, alerts, status bar) tests/components/colorScheme.test.tsx, the core tests/unit/themeChoice.test.ts.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { Page } from '@playwright/test';

import { ansicht } from './ansicht';
import { expect, gotoReady, test } from './fixtures';
import { expectLesbar, expectTouchZiel } from './lesbarkeit';

/** A palette colour as the browser computes it. */
function rgb(hex: string): string {
  const n = Number.parseInt(hex.slice(1), 16);
  return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`;
}

/** Both palettes' ground `bg`, read from the source of tokens.ts (the module needs react-native): Deep first, then Lite. */
function grounds(): { deep: string; lite: string } {
  const src = readFileSync(join(__dirname, '..', '..', 'src', 'ui', 'theme', 'tokens.ts'), 'utf8');
  const body = src.slice(src.indexOf('export const PALETTES'));
  const hits = [...body.matchAll(/\n\s*bg: '(#[0-9a-f]{6})'/g)].map((m) => m[1]);
  expect(hits, 'PALETTES: one ground per theme, Deep first').toHaveLength(2);
  return { deep: rgb(hits[0]), lite: rgb(hits[1]) };
}
const GROUND = grounds();

/** The ground of a view's scene (its first element with a background), shown or hidden (content-visibility keeps the style). */
async function sceneGround(page: Page, view: 'board' | 'calendar'): Promise<string | null> {
  return page.evaluate((key) => {
    const scene = document.querySelector<HTMLElement>(`[data-tabscene][data-view="${key}"]`);
    if (!scene) return null;
    const walker = document.createTreeWalker(scene, NodeFilter.SHOW_ELEMENT);
    for (let el = walker.currentNode as HTMLElement | null; el; el = walker.nextNode() as HTMLElement | null) {
      const bg = getComputedStyle(el).backgroundColor;
      if (bg && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent') return bg;
    }
    return null;
  }, view);
}

/** The page's `color-scheme` (useThemeColorMeta.web.ts: the palette the app draws). */
const pageScheme = (page: Page) => page.evaluate(() => document.documentElement.style.colorScheme);

const sceneState = (page: Page, view: 'board' | 'calendar') => page.locator(`[data-tabscene][data-view="${view}"]`).getAttribute('data-tabscene');

test.describe('farbschema: wie das Gerät, Hell oder Dunkel (1440) @desktop', { tag: ['@einstellungen', '@kopfzeile', '@board', '@kalender'] }, () => {
  test('„Wie das Gerät“: a switch of the device recolours the shown view at once and a hidden tab after it caught up', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await gotoReady(page, '/');
    // the calendar mounts on its first visit and stays mounted, hidden, after the way back
    await ansicht(page, 'Kalender');
    await ansicht(page, 'Wochenboard');
    expect(await sceneState(page, 'calendar')).toBe('hidden');
    expect({ board: await sceneGround(page, 'board'), calendar: await sceneGround(page, 'calendar'), scheme: await pageScheme(page) }).toEqual({ board: GROUND.lite, calendar: GROUND.lite, scheme: 'light' });

    await page.emulateMedia({ colorScheme: 'dark' });
    await expect.poll(() => sceneGround(page, 'board')).toBe(GROUND.deep);
    await expect.poll(() => pageScheme(page)).toBe('dark');
    // D3: the hidden tab keeps the old palette until idle time, then catches up (requestIdleCallback, at most 2 s)
    await expect.poll(() => sceneGround(page, 'calendar'), { timeout: 8_000 }).toBe(GROUND.deep);
    expect(await sceneState(page, 'calendar')).toBe('hidden');
    await ansicht(page, 'Kalender');
    expect(await sceneGround(page, 'calendar')).toBe(GROUND.deep);
    // and back: the board, hidden now, follows the device to light as well
    await page.emulateMedia({ colorScheme: 'light' });
    await expect.poll(() => sceneGround(page, 'calendar')).toBe(GROUND.lite);
    await expect.poll(() => sceneGround(page, 'board'), { timeout: 8_000 }).toBe(GROUND.lite);
  });

  test('Einstellungen: Hell and Dunkel hold against the device, „Wie das Gerät“ gives it back; the choice stays after a reload', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await gotoReady(page, '/settings');
    const auto = page.getByRole('button', { name: 'Darstellung: wie das Gerät', exact: true });
    const lite = page.getByRole('button', { name: 'Darstellung: Hell', exact: true });
    const deep = page.getByRole('button', { name: 'Darstellung: Dunkel', exact: true });
    await expect(auto).toHaveAttribute('aria-pressed', 'true');
    // the words (requirement 2): no „System“ any more, the hint names where the choice holds
    await expect(auto).toHaveText('Wie das Gerät');
    await expect(page.getByText('Gilt nur auf diesem Gerät', { exact: true })).toBeVisible();
    await expect(page.getByText('System', { exact: true })).toHaveCount(0);

    await deep.click();
    await expect.poll(() => pageScheme(page)).toBe('dark');
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.emulateMedia({ colorScheme: 'light' });
    expect(await pageScheme(page), 'Dunkel holds against a light device').toBe('dark');
    await page.reload();
    await expect(page.getByRole('button', { name: 'Darstellung: Dunkel', exact: true })).toHaveAttribute('aria-pressed', 'true', { timeout: 30_000 });
    await expect.poll(() => pageScheme(page)).toBe('dark');

    await page.emulateMedia({ colorScheme: 'dark' });
    await lite.click();
    await expect.poll(() => pageScheme(page)).toBe('light');
    await auto.click();
    await expect(auto).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => pageScheme(page)).toBe('dark');
    await page.emulateMedia({ colorScheme: 'light' });
    await expect.poll(() => pageScheme(page)).toBe('light');
  });

  test('Konto-Menü: three symbols named „Darstellung: …“, the word as title; the topbar button still switches to the other one', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await gotoReady(page, '/');
    await page.getByRole('button', { name: /^Konto und Einstellungen/ }).click();
    const menu = page.getByRole('menu', { name: 'Konto' });
    await expect(menu).toBeVisible();
    const segments = menu.getByRole('button', { name: /^Darstellung: / });
    expect(await segments.evaluateAll((els) => els.map((el) => [el.getAttribute('aria-label'), el.getAttribute('title'), el.getAttribute('aria-pressed')]))).toEqual([
      ['Darstellung: wie das Gerät', 'Wie das Gerät', 'true'],
      ['Darstellung: Hell', 'Hell', 'false'],
      ['Darstellung: Dunkel', 'Dunkel', 'false'],
    ]);
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    // requirement 6: the bar's button switches to the other palette – on a dark device from „Wie das Gerät“ to Hell
    await page.getByRole('button', { name: 'Helle Darstellung' }).click();
    await expect.poll(() => pageScheme(page)).toBe('light');
    await page.getByRole('button', { name: /^Konto und Einstellungen/ }).click();
    await expect(page.getByRole('button', { name: 'Darstellung: Hell', exact: true })).toHaveAttribute('aria-pressed', 'true');
  });
});

for (const project of ['ipad', 'mobile'] as const) {
  test.describe(`farbschema: lesbar und groß genug am Touch (${project === 'ipad' ? 820 : 390}) @${project}`, { tag: ['@einstellungen'] }, () => {
    test('Einstellungen › Hell oder dunkel and the account menu: whole words, every segment ≥ 44 px', async ({ page }) => {
      await gotoReady(page, '/settings');
      for (const word of ['Wie das Gerät', 'Hell', 'Dunkel']) {
        const segment = page.getByRole('button', { name: `Darstellung: ${word === 'Wie das Gerät' ? 'wie das Gerät' : word}`, exact: true });
        await expectTouchZiel(segment, 44, { name: word });
        // a segment's label on one line, whole, never cut or split (a wrapped „Wie das Gerät“ would have to be wide enough)
        await expectLesbar(segment.getByText(word, { exact: true }), { name: word });
      }
      await expectLesbar(page.getByText('Gilt nur auf diesem Gerät', { exact: true }), { name: 'hint' });

      await gotoReady(page, '/');
      await page.getByRole('button', { name: /^Konto und Einstellungen/ }).tap();
      const menu = page.getByRole('menu', { name: 'Konto' });
      await expect(menu).toBeVisible();
      for (const name of ['Darstellung: wie das Gerät', 'Darstellung: Hell', 'Darstellung: Dunkel']) await expectTouchZiel(menu.getByRole('button', { name, exact: true }), 44, { name });
    });
  });
}
