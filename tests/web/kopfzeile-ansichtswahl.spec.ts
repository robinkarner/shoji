// The topbar's view choice „Karton“ (r14-kz, Auftrag runde14-1.0.2-teil-d Paket KZ, E39; Robin N287: „das Menü oben … darf es
// nicht rund sein und das Format nochmal aufs nächste Level bringen … professionell, elegant“; N289: „ich finde ehrlich C am besten.
// Vielleicht mit ein bisschen deutlicher noch die Schrift, also das Wochenwort, Tagesplan und so weiter, die Icons logischerweise“):
// - the views (six since r14-ph) lie in a hollow let into the bar (`viewWell`, radius 4, a 1-px shadow inside), the chosen one is a card on it
//   (`viewCard`, radius 2, `viewCardShadow`), the others have no face; no accent in the view choice; names and symbols in `ink` in
//   every state, the chosen name semibold 600, the others 500 – for each of the views chosen, light and dark;
// - no radius over 4 px in the view choice, the symbol buttons on the right (↶ ↷, menu, light/dark) and „Fertig“; the account is a
//   circle;
// - states: hover `viewHover`, pressed `viewPressed`, the keyboard's focus a 2-px accent ring 2 px apart on the radius-2 tab;
// - at the touch (820 and 1180) the same hollow and card, every tab and button ≥ 44 px, the chosen name whole (lesbarkeit.ts);
// - the phone (390): the switcher lies as a card on the bar (radius 2, a shadow), symbol and name in ink, its menu's rows whole and
//   44 px, the chosen row's symbol in ink.
// r14-fm2 (form language B, ME12; Robin N309 „maßvoll aber denken wo überalle zu ändern vorsicht.“; DURCHSICHT §7 „Kommt dazu“ 2):
// - the phone's switcher sinks pressed and open into `viewPressed` without its shadow, with a mouse it hovers in `viewHover`; its
//   menu has the corners of every menu (6, rows 2);
// - the calendar on the phone (390 and 844 across): in the bar no corner over 4 – the tray's handle 2 with its drop ring 4, the
//   switch „Tag | 3 Tage | Woche“ track 4 and chosen part 2, across the title „KW ▾“ and the jump button 2 (before, only 1440 was
//   measured, so the tray's handle never showed).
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

/** Checks the hollow, the card of `chosen` and the ink of every tab (E39). */
function expectKarton(look: Awaited<ReturnType<typeof choiceLook>>, t: Record<Tone, string>, chosen: string, label: string): void {
  expect(look.well.bg, `${label}: the hollow`).toBe(rgb(t.viewWell));
  expect(look.well.radius, `${label}: the hollow's radius`).toBe(4);
  expect(look.well.shadow, `${label}: the hollow's inner shadow`).toContain('inset');
  expect(look.tabs.map((x) => x.name)).toEqual([...VIEW_NAMES]);
  for (const tab of look.tabs) {
    const note = `${label}, ${tab.name}: ${JSON.stringify(tab)}`;
    expect(tab.radius, note).toBe(2);
    expect(tab.selected, note).toBe(tab.name === chosen);
    if (tab.selected) {
      expect(tab.bg, `the card (${note})`).toBe(rgb(t.viewCard));
      expect(tab.shadow, `the card's shadow (${note})`).not.toBe('none');
    } else {
      expect(tab.bg, `no face at rest (${note})`).toMatch(NONE);
      expect(tab.shadow, note).toBe('none');
    }
    // ink in every state, never the accent (E39: the chosen symbol without accent)
    expect(tab.strokes, `symbol in ink (${note})`).toEqual([rgb(t.ink)]);
    if (tab.text) {
      expect(tab.text.color, `name in ink (${note})`).toBe(rgb(t.ink));
      expect(tab.text.weight, `name's weight (${note})`).toBe(tab.selected ? '600' : '500');
    }
  }
}

/** Every element of the view choice and of the bar's buttons (not the account) with a corner over 4 px. */
async function roundOnes(page: Page): Promise<string[]> {
  return kopfzeile(page).evaluate((bar) => {
    const out: string[] = [];
    const roots = [...bar.querySelectorAll<HTMLElement>('[role="tablist"], [role="button"]')].filter((b) => !/^Konto und Einstellungen/.test(b.getAttribute('aria-label') ?? ''));
    for (const root of roots) {
      for (const el of [root, ...root.querySelectorAll<HTMLElement>('*')]) {
        if (el instanceof SVGElement) continue;
        const r = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0;
        if (r > 4) out.push(`${root.getAttribute('aria-label') ?? root.getAttribute('role')}: ${el.tagName} ${r}px`);
      }
    }
    return out;
  });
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

    test(`1440: no corner over 4 px in the view choice, ↶ ↷, the menu, light/dark and „Fertig“; the account a circle (${scheme})`, async ({ page }) => {
      await gotoReady(page, '/');
      expect(await roundOnes(page)).toEqual([]);
      await ansichtMenue(page, 'Spalten bearbeiten');
      await expect(fertigKnopf(page)).toBeVisible();
      expect(await fertigKnopf(page).evaluate((b) => parseFloat(getComputedStyle(b).borderTopLeftRadius))).toBe(2);
      expect(await roundOnes(page)).toEqual([]);
      const account = kopfzeile(page).getByRole('button', { name: /^Konto und Einstellungen/ });
      const round = await account.evaluate((b) => [...b.querySelectorAll<HTMLElement>('*')].some((e) => parseFloat(getComputedStyle(e).borderTopLeftRadius) >= e.getBoundingClientRect().width / 2 - 0.5 && e.getBoundingClientRect().width > 20));
      expect(round, 'the account stays a circle').toBe(true);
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
      // the keyboard: from „Kalender“ one Tab on to „Wochenboard“ (the chosen card) – the ring follows the tab's corner of 2
      await ansichtReiter(page, 'Kalender').focus();
      await page.keyboard.press('Tab');
      const ring = await page.evaluate(() => {
        const el = document.activeElement as Element;
        const s = getComputedStyle(el);
        return { name: el.getAttribute('aria-label'), style: s.outlineStyle, width: s.outlineWidth, color: s.outlineColor, offset: s.outlineOffset, radius: s.borderTopLeftRadius, visible: el.matches(':focus-visible') };
      });
      expect(ring, JSON.stringify(ring)).toEqual({ name: 'Wochenboard', style: 'solid', width: '2px', color: rgb(t.accent), offset: '2px', radius: '2px', visible: true });
    });
  });
}

test.describe('kopfzeile-ansichtswahl Tablet 1024 (Maus)', { tag: ['@tablet', '@kopfzeile'] }, () => {
  test('1024: hollow and card, names in ink (stage of 1024 unchanged)', async ({ page }) => {
    await gotoReady(page, '/');
    expectKarton(await choiceLook(page), TOKENS.lite, 'Wochenboard', '1024');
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
        expectKarton(await choiceLook(page), TOKENS.lite, name, `${width}t ${name}`);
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
});

test.describe('kopfzeile-ansichtswahl Handy 390', { tag: ['@mobile', '@kopfzeile'] }, () => {
  for (const [scheme, theme] of SCHEMES) {
    test(`390: the switcher lies as a card on the bar, radius 2, symbol and name in ink; its menu whole and 44 px (${scheme})`, async ({ page }) => {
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
      expect(look.radius, JSON.stringify(look)).toBe('2px');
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
    test(`${width} × ${height}: the calendar in the phone's bar – no corner over 4; the tray's handle 2 with its ring 4, the switch 4 and 2${width > height ? ', title and jump button 2' : ''}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await page.emulateMedia({ colorScheme: 'dark' });
      await gotoReady(page, '/calendar');
      await expect(page.locator('[data-tabscene="active"][data-view="calendar"]')).toHaveCount(1, { timeout: 15_000 });
      await expect(kopfzeile(page).locator('[data-trayhandle]')).toHaveCount(1);
      expect(await roundOnes(page)).toEqual([]);
      const c = await phoneBarCorners(page);
      const note = JSON.stringify(c);
      // the bar's rule (DURCHSICHT §2, „Kopfzeile“): the hollow 4, everything else 2 – the handle beside the switcher a part
      expect([c.switcher, c.handle, c.handleFace], `switcher and the tray's handle 2 (${note})`).toEqual([2, 2, 2]);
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
