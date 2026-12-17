// The topbar's view choice „Karton“ (r14-kz, Auftrag runde14-1.0.2-teil-d Paket KZ, E39; N287
// N289
//):
// - the views (six since r14-ph) lie in a hollow let into the bar (`viewWell`, radius 4, a 1-px shadow inside), the chosen one is a card on it
//   (`viewCard`, radius 2, `viewCardShadow`), the others have no face; no accent in the view choice; names and symbols in `ink` in
//   every state, the chosen name semibold 600, the others 500 – for each of the views chosen, light and dark;
// - no radius over 4 px in the view choice, the symbol buttons on the right (↶ ↷, menu, light/dark) and „Fertig“; the account is a
//   circle;
// - states: hover `viewHover`, pressed `viewPressed`, the keyboard's focus a 2-px accent ring 2 px apart on the radius-2 tab;
// - at the touch (820 and 1180) the same hollow and card, every tab and button ≥ 44 px, the chosen name whole (lesbarkeit.ts);
// - the phone (390): the switcher lies as a card on the bar (radius 2, a shadow), symbol and name in ink, its menu's rows whole and
//   44 px, the chosen row's symbol in ink.
// r14-fm2 (form language B, ME12; N309; DURCHSICHT §7 2):
// - the phone's switcher sinks pressed and open into `viewPressed` without its shadow, with a mouse it hovers in `viewHover`; its
//   menu has the corners of every menu (6, rows 2);
// - the calendar on the phone (390 and 844 across): in the bar no corner over 4 – the tray's handle 2 with its drop ring 4, the
//   switch „Tag | 3 Tage | Woche“ track 4 and chosen part 2, across the title „KW ▾“ and the jump button 2 (before, only 1440 was
//   measured, so the tray's handle never showed).
// r14-gl3 (G-E17; L-78 with N377, mock-up of the branch varianten/n373-menue): the view choice takes its own corners – the
// hollow 8 (`RADIUS.view`), a tab with its hover and press face, the phone's switcher and the bar's buttons right (↶ ↷, menu,
// light/dark, „Fertig“) 6 (`RADIUS.viewFace`). The rule of r14-kz/fm2 becomes
// the switches below the bar (the tray's handle 2 with its ring 4, „Tag | 3 Tage | Woche“ 4 and 2, title and
// jump button 2) stay. Überholt in this file: hollow 4, tabs, switcher, buttons and „Fertig“ 2.
// r14-gl3 (G-E17 „Namen“; N377, N365): all six names whole at 820 and 834 at the touch (stage 8, without symbols) and at
// 1024 and 1440 (with symbols); no tab over the brand or a button.
// Colours are read from the source of src/ui/theme/tokens.ts (the module itself needs react-native).

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { Page } from '@playwright/test';

import { ansicht, ansichtMenue, ansichtReiter, ansichtUmschalter, type AnsichtName, fertigKnopf, kopfzeile } from './ansicht';
import { expect, gotoReady, test } from './fixtures';
import { expectLesbar, expectTouchZiel } from './lesbarkeit';

// r14-ze (N315): „Markdown“ instead of „Markdown-Editor“; r14-ph (L-78 with N314, ME20): „Fotos“ as the sixth view
const VIEW_NAMES: readonly AnsichtName[] = ['Kalender', 'Wochenboard', 'Tagesplan', 'Pinnwand', 'Markdown', 'Fotos'];
type ThemeName = 'deep' | 'lite';
type Tone = 'viewWell' | 'viewCard' | 'viewHover' | 'viewPressed' | 'ink' | 'accent' | 'controlPressed';
const TONES: readonly Tone[] = ['viewWell', 'viewCard', 'viewHover', 'viewPressed', 'ink', 'accent', 'controlPressed'];
const SCHEMES = [
  ['light', 'lite'],
  ['dark', 'deep'],
] as const;

/** The palette's tones per theme, read from the PALETTES block of tokens.ts (Deep first, then Lite). */
function paletteTones(): Record<ThemeName, Record<Tone, string>> {
  const src = readFileSync(join(__dirname, '..', '..', 'src', 'ui', 'theme', 'tokens.ts'), 'utf8');
  const start = src.indexOf('export const PALETTES');
  const body = src.slice(start, src.indexOf('\n};\n', start));
  const liteAt = body.indexOf('\n  lite: {');
  const out = { deep: {}, lite: {} } as Record<ThemeName, Record<Tone, string>>;
  for (const tone of TONES) {
    const hits = [...body.matchAll(new RegExp(`\\n\\s*${tone}: '(#[0-9a-f]{6})'`, 'g'))];
    expect(hits, `${tone}: one value per theme`).toHaveLength(2);
    for (const hit of hits) out[hit.index! < liteAt ? 'deep' : 'lite'][tone] = hit[1];
  }
  return out;
}
const TOKENS = paletteTones();

/** A token as Chrome computes it: `rgb(r, g, b)`. */
const rgb = (hex: string): string => `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(', ')})`;
const NONE = /^(transparent|rgba\(\d+, \d+, \d+, 0\))$/;

interface TabLook {
  name: string;
  selected: boolean;
  bg: string;
  radius: number;
  shadow: string;
  /** Computed stroke of every drawn part of the symbol (Lucide and the pinboard's symbol B: paths; B's pin head is filled). */
  strokes: string[];
  text: { color: string; weight: string } | null;
}

/** The view choice as drawn: the hollow and each tab. */
async function choiceLook(page: Page): Promise<{ well: { bg: string; radius: number; shadow: string }; tabs: TabLook[] }> {
  return kopfzeile(page)
    .getByRole('tablist')
    .evaluate((list) => {
      const cs = getComputedStyle(list);
      const tabs = [...list.querySelectorAll<HTMLElement>('[role="tab"]')].map((tab) => {
        const s = getComputedStyle(tab);
        const label = [...tab.querySelectorAll<HTMLElement>('[dir="auto"]')].find((e) => e.getBoundingClientRect().width > 0);
        const parts = [...tab.querySelectorAll('svg path, svg rect, svg line, svg polyline, svg circle')];
        return {
          name: tab.getAttribute('aria-label') ?? '',
          selected: tab.getAttribute('aria-selected') === 'true',
          bg: s.backgroundColor,
          radius: parseFloat(s.borderTopLeftRadius) || 0,
          shadow: s.boxShadow,
          strokes: [...new Set(parts.map((p) => getComputedStyle(p).stroke).filter((v) => v && v !== 'none'))],
          // the weight is the family's (Inter_600SemiBold, Inter_500Medium; FONT in tokens.ts)
          text: label ? { color: getComputedStyle(label).color, weight: /_600/.test(getComputedStyle(label).fontFamily) ? '600' : /_500/.test(getComputedStyle(label).fontFamily) ? '500' : getComputedStyle(label).fontFamily } : null,
        };
      });
      return { well: { bg: cs.backgroundColor, radius: parseFloat(cs.borderTopLeftRadius) || 0, shadow: cs.boxShadow }, tabs };
    });
}

/** Checks the hollow, the card of `chosen` and the ink of every tab (E39); `icons` false: the stage draws no symbols (r14-gl3). */
function expectKarton(look: Awaited<ReturnType<typeof choiceLook>>, t: Record<Tone, string>, chosen: string, label: string, icons = true): void {
  expect(look.well.bg, `${label}: the hollow`).toBe(rgb(t.viewWell));
  expect(look.well.radius, `${label}: the hollow's radius (r14-gl3: 8)`).toBe(8);
  expect(look.well.shadow, `${label}: the hollow's inner shadow`).toContain('inset');
  expect(look.tabs.map((x) => x.name)).toEqual([...VIEW_NAMES]);
  for (const tab of look.tabs) {
    const note = `${label}, ${tab.name}: ${JSON.stringify(tab)}`;
    expect(tab.radius, `the tab's radius (r14-gl3: 6; ${note})`).toBe(6);
    expect(tab.selected, note).toBe(tab.name === chosen);
    if (tab.selected) {
      expect(tab.bg, `the card (${note})`).toBe(rgb(t.viewCard));
      expect(tab.shadow, `the card's shadow (${note})`).not.toBe('none');
    } else {
      expect(tab.bg, `no face at rest (${note})`).toMatch(NONE);
      expect(tab.shadow, note).toBe('none');
    }
    // ink in every state, never the accent (E39: the chosen symbol without accent); stage 8 without symbols (r14-gl3, G-E17)
    expect(tab.strokes, `symbol in ink (${note})`).toEqual(icons ? [rgb(t.ink)] : []);
    if (tab.text) {
      expect(tab.text.color, `name in ink (${note})`).toBe(rgb(t.ink));
      expect(tab.text.weight, `name's weight (${note})`).toBe(tab.selected ? '600' : '500');
    }
  }
}

/**
 * Every element of the view choice and of the bar's buttons (not the account) rounder than its role allows (r14-gl3, G-E17): the
 * hollow itself 8, everything inside it and every button with its face at most 6 (before r14-gl3: nothing over 4).
 */
async function roundOnes(page: Page): Promise<string[]> {
  return kopfzeile(page).evaluate((bar) => {
    const out: string[] = [];
    const roots = [...bar.querySelectorAll<HTMLElement>('[role="tablist"], [role="button"]')].filter((b) => !/^Konto und Einstellungen/.test(b.getAttribute('aria-label') ?? ''));
    for (const root of roots) {
      for (const el of [root, ...root.querySelectorAll<HTMLElement>('*')]) {
        if (el instanceof SVGElement) continue;
        const r = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0;
        const limit = el === root && root.getAttribute('role') === 'tablist' ? 8 : 6;
        if (r > limit) out.push(`${root.getAttribute('aria-label') ?? root.getAttribute('role')}: ${el.tagName} ${r}px`);
      }
    }
    return out;
  });
}

/**
 * r14-gl3 (G-E17 „Namen“; N377, N365): all six names whole in the bar – each tab's name shows, nothing of it clipped, its
 * symbol drawn as the stage says (`icons`), and no tab lies over the brand or a button: the group keeps its 24 px after the brand
 * and before the tools (topbarFit NAV_SIDE_GAP; the tools keep 32 plus what is left).
 */
async function expectSixNamesWhole(page: Page, label: string, icons: boolean): Promise<void> {
  const bar = kopfzeile(page);
  const tabs = await bar.getByRole('tab').all();
  expect(tabs, `${label}: six tabs`).toHaveLength(6);
  const look = await bar.evaluate((root) => {
    const box = (el: Element) => el.getBoundingClientRect();
    const list = root.querySelector('[role="tablist"]')!;
    const brand = root.querySelector('[role="heading"]');
    const buttons = [...root.querySelectorAll('[role="button"]')].filter((b) => box(b).width > 0).map((b) => ({ name: b.getAttribute('aria-label') ?? '', left: box(b).left }));
    const tabs = [...list.querySelectorAll<HTMLElement>('[role="tab"]')].map((tab) => {
      const text = [...tab.querySelectorAll<HTMLElement>('[dir="auto"]')].find((e) => box(e).width > 0);
      return {
        name: tab.getAttribute('aria-label') ?? '',
        shown: text?.textContent ?? '',
        clipped: text ? text.scrollWidth > text.clientWidth + 0.5 || box(text).right > box(tab).right + 0.5 : true,
        symbol: (() => {
          const svg = tab.querySelector('svg');
          return !!svg && box(svg).width > 0;
        })(),
      };
    });
    return { track: { left: box(list).left, right: box(list).right }, brandRight: brand ? box(brand).right : null, tools: buttons, tabs, width: root.getBoundingClientRect().width };
  });
  const note = JSON.stringify(look);
  for (const tab of look.tabs) {
    expect(tab.shown, `${label}: ${tab.name} sagt seinen Namen (${note})`).toBe(tab.name);
    expect(tab.clipped, `${label}: ${tab.name} nicht abgeschnitten`).toBe(false);
    expect(tab.symbol, `${label}: ${tab.name} Symbol`).toBe(icons);
  }
  expect(look.brandRight, `${label}: die Marke`).not.toBeNull();
  expect(look.track.left - look.brandRight!, `${label}: kein Reiter über der Marke (${note})`).toBeGreaterThanOrEqual(24);
  // the tools: the buttons right of the group's start (the bar has none before it)
  const firstTool = Math.min(...look.tools.filter((t) => t.left > look.track.left).map((t) => t.left));
  expect(firstTool - look.track.right, `${label}: kein Reiter über den Knöpfen (${note})`).toBeGreaterThanOrEqual(24);
  test.info().annotations.push({ type: `G-E17 ${label}`, description: `Marke→Spur ${Math.round(look.track.left - look.brandRight!)} px, Spur→Knöpfe ${Math.round(firstTool - look.track.right)} px` });
  for (const tab of tabs) await expectLesbar(tab.getByText((await tab.getAttribute('aria-label')) ?? '', { exact: true }), { name: `${label}: Reiter ${await tab.getAttribute('aria-label')}` });
}

for (const [scheme, theme] of SCHEMES) {
  test.describe(`kopfzeile-ansichtswahl Maus (${scheme})`, { tag: ['@desktop', '@kopfzeile'] }, () => {
    test.use({ colorScheme: scheme });

    test(`1440: hollow and card for each of the six views chosen, names and symbols in ink, chosen 600 (${scheme})`, async ({ page }) => {
      await gotoReady(page, '/');
      for (const name of VIEW_NAMES) {
        await ansicht(page, name);
        await page.mouse.move(5, 500);
        expectKarton(await choiceLook(page), TOKENS[theme], name, `1440 ${name}`);
      }
    });

    test(`1440: the hollow 8, tabs, ↶ ↷, the menu, light/dark and „Fertig“ 6; the account a circle (${scheme})`, async ({ page }) => {
      await gotoReady(page, '/');
      expect(await roundOnes(page)).toEqual([]);
      // r14-gl3 (G-E17): the buttons right take the tab's corner 6, their face too (before 2)
      const bar = kopfzeile(page);
      for (const name of [/^Rückgängig/, /^Wiederholen/, /^Ansicht/, /Darstellung$/]) {
        const button = bar.getByRole('button', { name }).first();
        const corners = await button.evaluate((b) => [b, b.firstElementChild].map((e) => (e ? parseFloat(getComputedStyle(e).borderTopLeftRadius) || 0 : null)));
        expect(corners[0], `${name}: the button's corner 6`).toBe(6);
      }
      await ansichtMenue(page, 'Spalten bearbeiten');
      await expect(fertigKnopf(page)).toBeVisible();
      expect(await fertigKnopf(page).evaluate((b) => parseFloat(getComputedStyle(b).borderTopLeftRadius))).toBe(6);
      expect(await roundOnes(page)).toEqual([]);
      const account = kopfzeile(page).getByRole('button', { name: /^Konto und Einstellungen/ });
      const round = await account.evaluate((b) => [...b.querySelectorAll<HTMLElement>('*')].some((e) => parseFloat(getComputedStyle(e).borderTopLeftRadius) >= e.getBoundingClientRect().width / 2 - 0.5 && e.getBoundingClientRect().width > 20));
      expect(round, 'the account stays a circle').toBe(true);
    });

    // r14-gl3 (G-E17): 1440 keeps stage 1 – all six names with their symbols
    test(`G-E17 1440: all six names whole with their symbols, no tab over the brand or a button (${scheme})`, async ({ page }) => {
      await gotoReady(page, '/');
      await expectSixNamesWhole(page, '1440', true);
    });

    test(`1440: hover viewHover, pressed viewPressed, the keyboard's focus a 2-px accent ring on the square tab (${scheme})`, async ({ page }) => {
      await gotoReady(page, '/');
      const t = TOKENS[theme];
      const tab = ansichtReiter(page, 'Tagesplan');
      const bg = () => tab.evaluate((e) => getComputedStyle(e).backgroundColor);
      await tab.hover();
      await expect.poll(bg).toBe(rgb(t.viewHover));
      await page.mouse.down();
      await expect.poll(bg).toBe(rgb(t.viewPressed));
      await page.mouse.move(5, 500);
      await page.mouse.up();
      await expect.poll(bg).toMatch(NONE);
      // the keyboard: from „Kalender“ one Tab on to „Wochenboard“ (the chosen card) – the ring follows the tab's corner of 6 (r14-gl3)
      await ansichtReiter(page, 'Kalender').focus();
      await page.keyboard.press('Tab');
      const ring = await page.evaluate(() => {
        const el = document.activeElement as Element;
        const s = getComputedStyle(el);
        return { name: el.getAttribute('aria-label'), style: s.outlineStyle, width: s.outlineWidth, color: s.outlineColor, offset: s.outlineOffset, radius: s.borderTopLeftRadius, visible: el.matches(':focus-visible') };
      });
      expect(ring, JSON.stringify(ring)).toEqual({ name: 'Wochenboard', style: 'solid', width: '2px', color: rgb(t.accent), offset: '2px', radius: '6px', visible: true });
    });
  });
}

test.describe('kopfzeile-ansichtswahl Tablet 1024 (Maus)', { tag: ['@tablet', '@kopfzeile'] }, () => {
  test('1024: hollow and card, names in ink (stage of 1024 unchanged)', async ({ page }) => {
    await gotoReady(page, '/');
    expectKarton(await choiceLook(page), TOKENS.lite, 'Wochenboard', '1024');
    expect(await roundOnes(page)).toEqual([]);
  });

  // r14-gl3 (G-E17): 1024 keeps stage 7 – all six names with their symbols
  test('G-E17 1024: all six names whole with their symbols, no tab over the brand or a button', async ({ page }) => {
    await gotoReady(page, '/');
    await expectSixNamesWhole(page, '1024', true);
  });
});

// r14-gl3 (G-E17 „Namen“; N377 with the mock-up of varianten/n373-menue, N365 for the iPad upright): the iPad Pro 11" upright
// (834 × 1194) – stage 8, all six names without symbols, 14 px to spare
test.describe('kopfzeile-ansichtswahl iPad 834 × 1194 (Touch)', { tag: ['@ipad', '@kopfzeile'] }, () => {
  test.use({ viewport: { width: 834, height: 1194 }, hasTouch: true });

  test('G-E17 834t: all six names whole without symbols, no tab over the brand or a button; hollow 8, tabs 6', async ({ page }) => {
    await gotoReady(page, '/');
    for (const name of ['Wochenboard', 'Kalender'] as const) {
      await ansicht(page, name);
      expectKarton(await choiceLook(page), TOKENS.lite, name, `834t ${name}`, false);
      await expectSixNamesWhole(page, `834t ${name}`, false);
    }
    expect(await roundOnes(page)).toEqual([]);
  });
});

test.describe('kopfzeile-ansichtswahl iPad (Touch 820 und 1180)', { tag: ['@ipad', '@kopfzeile'] }, () => {
  for (const width of [820, 1180]) {
    test(`${width}: hollow and card, every tab and button ≥ 44 px, the chosen name whole`, async ({ page }) => {
      await page.setViewportSize({ width, height: width === 820 ? 1180 : 820 });
      await gotoReady(page, '/');
      for (const name of ['Wochenboard', 'Kalender'] as const) {
        await ansicht(page, name);
        // r14-gl3 (G-E17): 820 is stage 8 – the names without symbols
        expectKarton(await choiceLook(page), TOKENS.lite, name, `${width}t ${name}`, width !== 820);
        await expectLesbar(ansichtReiter(page, name), { name: `${width}t: Reiter ${name}` });
      }
      expect(await roundOnes(page)).toEqual([]);
      const bar = kopfzeile(page);
      for (const tab of await bar.getByRole('tab').all()) await expectTouchZiel(tab, 44, { name: `${width}t: ${await tab.getAttribute('aria-label')}` });
      for (const button of await bar.getByRole('button').all()) {
        if (!(await button.isVisible())) continue;
        await expectTouchZiel(button, 44, { name: `${width}t: ${await button.getAttribute('aria-label')}` });
      }
    });
  }

  // r14-gl3 (G-E17; N377, N365): the iPad upright says all six names – without symbols (stage 8, exactly 820 px); 1180 keeps
  // them with symbols (stage 3). Überholt (L-78 with N377): 820 with only the chosen name (stage 8 of r14-ph, now 9)
  test('G-E17 820t: all six names whole without symbols, no tab over the brand or a button; 1180t with symbols', async ({ page }) => {
    await gotoReady(page, '/');
    await expectSixNamesWhole(page, '820t', false);
    await ansicht(page, 'Kalender');
    await expectSixNamesWhole(page, '820t Kalender', false);
    await page.setViewportSize({ width: 1180, height: 820 });
    await expect.poll(async () => (await kopfzeile(page).getByRole('tablist').locator('svg').count()) > 0).toBe(true);
    await expectSixNamesWhole(page, '1180t', true);
  });
});

test.describe('kopfzeile-ansichtswahl Handy 390', { tag: ['@mobile', '@kopfzeile'] }, () => {
  for (const [scheme, theme] of SCHEMES) {
    test(`390: the switcher lies as a card on the bar, radius 6, symbol and name in ink; its menu whole and 44 px (${scheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await gotoReady(page, '/');
      const t = TOKENS[theme];
      const switcher = ansichtUmschalter(page);
      const look = await switcher.evaluate((b) => {
        const s = getComputedStyle(b);
        const svg = b.querySelector('svg path, svg rect');
        const name = [...b.querySelectorAll<HTMLElement>('[dir="auto"]')].find((e) => e.getBoundingClientRect().width > 0);
        return { bg: s.backgroundColor, radius: s.borderTopLeftRadius, shadow: s.boxShadow, stroke: svg ? getComputedStyle(svg).stroke : '', name: name ? getComputedStyle(name).color : '' };
      });
      expect(look.bg, JSON.stringify(look)).toBe(rgb(t.viewCard));
      expect(look.radius, JSON.stringify(look)).toBe('6px');
      expect(look.shadow, JSON.stringify(look)).not.toBe('none');
      expect(look.stroke, 'the symbol in ink, no accent').toBe(rgb(t.ink));
      expect(look.name).toBe(rgb(t.ink));
      expect(await roundOnes(page)).toEqual([]);
      await expectTouchZiel(switcher, 44, { name: '390: Umschalter' });
      await expectLesbar(switcher, { name: '390: Umschalter' });
      await switcher.tap();
      const menu = page.getByRole('menu', { name: 'Ansichten', exact: true });
      await expect(menu).toBeVisible();
      // r14-fm2 (L-78 with ME12, E64 a; R14-KZ-B2): open it sinks into viewPressed without its shadow (before: controlPressed, in
      // the dark lighter than the card)
      await expect.poll(() => switcher.evaluate((b) => getComputedStyle(b).backgroundColor)).toBe(rgb(t.viewPressed));
      expect(await switcher.evaluate((b) => getComputedStyle(b).boxShadow), 'open: no shadow').toBe('none');
      // its menu has the corners of every menu: the surface 6, the rows 2 (ME12; not the 4 of E64 a)
      expect(await menu.evaluate((m) => getComputedStyle(m).borderTopLeftRadius), 'the menu').toBe('6px');
      expect(await menu.getByRole('menuitemradio', { name: 'Kalender', exact: true }).evaluate((r) => getComputedStyle(r).borderTopLeftRadius), 'a row').toBe('2px');
      for (const name of VIEW_NAMES) {
        const row = menu.getByRole('menuitemradio', { name, exact: true });
        await expectTouchZiel(row, 44, { name: `390: Zeile ${name}` });
        await expectLesbar(row, { name: `390: Zeile ${name}` });
      }
      const chosen = menu.getByRole('menuitemradio', { name: 'Wochenboard', exact: true });
      const stroke = await chosen.evaluate((r) => {
        const p = r.querySelector('svg path, svg rect');
        return p ? getComputedStyle(p).stroke : '';
      });
      expect(stroke, 'the chosen row`s symbol in ink').toBe(rgb(t.ink));
    });
  }
});

/** The corners of the phone's bar in the calendar (r14-fm2): the tray's handle and its ring, the switches, title and jump button. */
async function phoneBarCorners(page: Page): Promise<Record<string, number | null>> {
  return kopfzeile(page).evaluate((bar) => {
    const r = (el: Element | null | undefined) => (el ? parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0 : null);
    const handle = bar.querySelector('[data-trayhandle]');
    const segment = bar.querySelector('[data-segmented]');
    const named = (re: RegExp) => [...bar.querySelectorAll('[role="button"]')].find((b) => re.test(b.getAttribute('aria-label') ?? ''));
    return {
      switcher: r(named(/^Ansicht wechseln/)),
      handle: r(handle),
      handleFace: r(handle?.firstElementChild),
      ring: r(bar.querySelector('[data-trayring]')),
      track: r(segment),
      chosen: r(segment?.querySelector('[aria-pressed="true"]')?.firstElementChild),
      title: r(named(/^Woche oder Tag wählen/)),
      jump: r(named(/^Zu(r aktuellen KW| heute)$/)),
    };
  });
}

test.describe('kopfzeile-ansichtswahl Handy im Kalender (390 und 844 quer)', { tag: ['@mobile', '@kopfzeile', '@kalender'] }, () => {
  for (const [width, height] of [
    [390, 844],
    [844, 390],
  ] as const) {
    test(`${width} × ${height}: the calendar in the phone's bar – the switcher 6, the tray's handle 2 with its ring 4, the switch 4 and 2${width > height ? ', title and jump button 2' : ''}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await page.emulateMedia({ colorScheme: 'dark' });
      await gotoReady(page, '/calendar');
      await expect(page.locator('[data-tabscene="active"][data-view="calendar"]')).toHaveCount(1, { timeout: 15_000 });
      await expect(kopfzeile(page).locator('[data-trayhandle]')).toHaveCount(1);
      expect(await roundOnes(page)).toEqual([]);
      const c = await phoneBarCorners(page);
      const note = JSON.stringify(c);
      // the bar's rule (DURCHSICHT §2, „Kopfzeile“; r14-gl3, G-E17): the view choice 8 and 6, the switcher 6; the handle beside it
      // stays a part (2)
      expect([c.switcher, c.handle, c.handleFace], `the switcher 6, the tray's handle 2 (${note})`).toEqual([6, 2, 2]);
      expect(c.ring, `the handle's drop ring: its corner plus the 2-px gap (${note})`).toBe(4);
      if (width > height) {
        // across the head stands in the bar: „KW ▾“ and the jump button are parts (2), the switch like every switch 4 and 2
        expect([c.title, c.jump], `title and jump button 2 (${note})`).toEqual([2, 2]);
        expect([c.track, c.chosen], `the switch in the bar (${note})`).toEqual([4, 2]);
      } else {
        // upright the head stands under the bar: its switch in the same form (one form per screen, R14-KZ-B3, -G1)
        const seg = page.locator('[data-tabscene="active"] [data-segmented]').first();
        const form = await seg.evaluate((el) => [el, el.querySelector('[aria-pressed="true"]')?.firstElementChild].map((e) => (e ? getComputedStyle(e).borderTopLeftRadius : '')));
        expect(form, 'the head`s switch: track 4, chosen 2').toEqual(['4px', '2px']);
      }
    });
  }
});

test.describe('kopfzeile-ansichtswahl Handy-Umschalter mit Maus (390)', { tag: ['@desktop', '@kopfzeile'] }, () => {
  for (const [scheme, theme] of SCHEMES) {
    test(`390 with a mouse: the switcher hovers in viewHover, pressed it sinks into viewPressed without its shadow (${scheme})`, async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.emulateMedia({ colorScheme: scheme });
      await gotoReady(page, '/');
      const t = TOKENS[theme];
      const switcher = ansichtUmschalter(page);
      const look = () => switcher.evaluate((b) => ({ bg: getComputedStyle(b).backgroundColor, shadow: getComputedStyle(b).boxShadow }));
      await page.mouse.move(5, 600);
      await expect.poll(async () => (await look()).bg).toBe(rgb(t.viewCard));
      await switcher.hover();
      await expect.poll(async () => (await look()).bg, 'hover').toBe(rgb(t.viewHover));
      await page.mouse.down();
      await expect.poll(async () => (await look()).bg, 'pressed').toBe(rgb(t.viewPressed));
      expect((await look()).shadow, 'pressed: no shadow').toBe('none');
      await page.mouse.move(5, 600);
      await page.mouse.up();
      await expect.poll(async () => (await look()).bg, 'let go away from it: the card again').toBe(rgb(t.viewCard));
    });
  }
});
