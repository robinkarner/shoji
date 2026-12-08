// r12fs/fs6 (Auftrag runde12-feinschliff, Paket fs6; Robin N056 point 3, V285: „schau dir mal erlediget ausbleden bearbeiten und
// rückgängig vorwärts an. das sieht beschissen aus. … ungleiche abstände, unregelmäßige trenner. … (vorsicht wenn für alle
// seiten, kalender... einheitlich“). r13-gk3 neu gefasst nach Robin N187 („Also die Menüleiste oben ist Katastrophe … rückgängig
// machen, vorwärts. Dieses ganze Design ist hässlich“; docs/runde13/n187/SPEZ.md §2.1, §2.2, §9 A2, A5, A6): the tools on the right
// keep the gaps of the specification in every view – mouse ↶ 2 ↷ 12 Menü 12 ◐ 8 Konto, touch ↶ 2 ↷ 12 Menü 8 Konto, below 1024 px
// ↶ 12 Menü 8 Konto, phone ↶ 4 Menü 4 Konto – and stand on the same pixels in all views (six since r14-ph); every control of the bar on one
// centre line; toggling (done items and a column in the menu „Ansicht“, „Spalten bearbeiten“ with „Fertig“, Zeitbereiche ↔ Stunden,
// the pinboard as a list, a chosen card with its details) moves no tab and no tool – only „Fertig“ comes and goes, 12 px before ↶;
// every pure symbol has a tooltip (web `title`); the bar fits from 360 to 1600 px.
// Überholt durch N187 (L-78): „one divider right before ↶“, „the tab right beside the view track“ and the content gaps of the tab's
// buttons (r12fs/fs6, r13-kz1) – there is no tab, no divider and no page action in the bar any more.

import type { Page } from '@playwright/test';

import { type AnsichtName, ansicht, ansichtMenue, kalenderModus, kalenderModusJetzt, kopfzeile } from './ansicht';
import { expect, gotoReady, onScreen, test } from './fixtures';

interface Control {
  name: string;
  left: number;
  right: number;
  mid: number;
}

// the bar's order (r14-ro, Robin N262 „Tagesplan und Kalender tauschen, das ist logischer“; überholt: r14-gf7, N214-9's Tagesplan ·
// Wochenboard · Kalender). r14-ph (ME20, Robin N314; L-78, Nachbesserung R14-PH-B1): „Fotos“ the sixth view at the end – its tab is
// a view, no tool (before, the spec knew five views and counted „Fotos“ among the tools)
const VIEWS: readonly AnsichtName[] = ['Kalender', 'Wochenboard', 'Tagesplan', 'Pinnwand', 'Markdown', 'Fotos'];

const touchProject = (): boolean => !!test.info().project.use.hasTouch;

const norm = (name: string): string =>
  name
    .replace(/^(Rückgängig|Wiederholen)\b.*$/, '$1')
    .replace(/^Ansicht wechseln.*$/, 'Umschalter')
    .replace(/^Ansicht\b.*$/, 'Ansicht')
    .replace(/^(Helle|Dunkle) Darstellung$/, 'Darstellung')
    .replace(/^Konto und Einstellungen.*$/, 'Konto');

/** Every control of the bar: tabs and buttons (names normalised), their horizontal extent and their middle line. */
async function controls(page: Page): Promise<Control[]> {
  const raw = await kopfzeile(page).evaluate((toolbar) =>
    [...toolbar.querySelectorAll<HTMLElement>('[role="button"], [role="tab"]')]
      .filter((b) => b.getBoundingClientRect().width > 0)
      .map((b) => {
        const r = b.getBoundingClientRect();
        return { name: b.getAttribute('aria-label') ?? '', left: r.left, right: r.right, mid: r.top + r.height / 2 };
      }),
  );
  return raw.map((c) => ({ ...c, name: norm(c.name) }));
}

/** The gaps between the tools right of the views, as the specification names them (the account's 36/44 field counts). */
function toolGaps(cs: Control[]): Record<string, number> {
  const field = touchProject() ? 44 : 36;
  const tools = cs
    .filter((c) => ['Fertig', 'Rückgängig', 'Wiederholen', 'Ansicht', 'Darstellung', 'Konto'].includes(c.name))
    // the account's 32-px circle stands centred in the field of a button (SPEZ §2.2)
    .map((c) => (c.name === 'Konto' ? { ...c, left: (c.left + c.right) / 2 - field / 2, right: (c.left + c.right) / 2 + field / 2 } : c));
  const out: Record<string, number> = {};
  for (let i = 1; i < tools.length; i++) out[`${tools[i - 1].name} → ${tools[i].name}`] = Math.round((tools[i].left - tools[i - 1].right) * 10) / 10;
  return out;
}

function expectedGaps(width: number): Record<string, number> {
  if (width < 768) return { 'Rückgängig → Ansicht': 4, 'Ansicht → Konto': 4 };
  if (!touchProject()) return { 'Rückgängig → Wiederholen': 2, 'Wiederholen → Ansicht': 12, 'Ansicht → Darstellung': 12, 'Darstellung → Konto': 8 };
  return width >= 1024 ? { 'Rückgängig → Wiederholen': 2, 'Wiederholen → Ansicht': 12, 'Ansicht → Konto': 8 } : { 'Rückgängig → Ansicht': 12, 'Ansicht → Konto': 8 };
}

/** Pure symbols of the bar without a tooltip (web `title`). */
async function symbolsWithoutTooltip(page: Page): Promise<string[]> {
  return kopfzeile(page).evaluate((toolbar) =>
    [...toolbar.querySelectorAll<HTMLElement>('[role="button"], [role="tab"]')]
      .filter((b) => b.getBoundingClientRect().width > 0 && b.innerText.trim() === '' && !(b.getAttribute('title') ?? '').trim())
      .map((b) => b.getAttribute('aria-label') ?? '(ohne Namen)'),
  );
}

/** One measurement per view: the tools' gaps, their place, one centre line, tooltips, the bar inside the window. */
async function allViews(page: Page, width: number): Promise<Control[][]> {
  const all: Control[][] = [];
  for (const view of VIEWS) {
    await ansicht(page, view);
    await page.mouse.move(5, 600).catch(() => {});
    const cs = await controls(page);
    const label = `${width} px ${view}`;
    expect.soft(toolGaps(cs), `${label}: the tools' gaps`).toEqual(expectedGaps(width));
    const mids = cs.map((c) => c.mid);
    expect.soft(Math.max(...mids) - Math.min(...mids), `${label}: one centre line (A2)`).toBeLessThanOrEqual(1);
    expect.soft(Math.max(...cs.map((c) => c.right)), `${label}: inside the window`).toBeLessThanOrEqual(width + 0.5);
    expect.soft(await symbolsWithoutTooltip(page), `${label}: pure symbols without a tooltip`).toEqual([]);
    all.push(cs);
  }
  // the tools stand on the same pixels in all six views (A6)
  // (r14-ka2, requirement 2; L-78: the calendar's tray handle left of the switcher is the view's own, no tool of the bar)
  const toolsOf = (cs: Control[]) => cs.filter((c) => !VIEWS.includes(c.name as AnsichtName) && c.name !== 'Umschalter' && !c.name.startsWith('Ablage')).map((c) => [c.name, Math.round(c.left * 2) / 2]);
  for (const cs of all) expect.soft(toolsOf(cs), `${width} px: the tools on the same pixels in every view`).toEqual(toolsOf(all[0]));
  await ansicht(page, 'Wochenboard');
  return all;
}

/** No control moved (± 0.5 px) – „Fertig“ may come in addition. */
function expectSamePlaces(label: string, before: Control[], after: Control[]): void {
  const at = (cs: Control[]) => cs.filter((c) => c.name !== 'Fertig').map((c) => `${c.name} ${Math.round(c.left * 2) / 2}–${Math.round(c.right * 2) / 2}`);
  expect.soft(at(after), `${label}: no tab and no tool moved`).toEqual(at(before));
}

async function press(page: Page, target: ReturnType<Page['locator']>): Promise<void> {
  if (touchProject()) await target.tap();
  else await target.click();
  await page.mouse.move(5, 600).catch(() => {});
}

const WIDE = [
  { tag: '@desktop', width: 1440 },
  { tag: '@tablet', width: 1024 },
  { tag: '@ipad', width: 820 },
] as const;

test.describe('r12fs/fs6 Kopfzeile: alle sechs Ansichten', { tag: ['@kopfzeile'] }, () => {
  for (const c of WIDE) {
    test(`${c.width} px: the tools with the gaps of the specification on the same pixels in all six views, one centre line, tooltips`, { tag: c.tag }, async ({ page }) => {
      await gotoReady(page, '/');
      expect(page.viewportSize()!.width).toBe(c.width);
      await allViews(page, c.width);
    });

    test(`${c.width} px: toggling Erledigte and a column (menu „Ansicht“), „Spalten bearbeiten“, Zeitbereiche | Stunden and the list moves nothing`, { tag: c.tag }, async ({ page }) => {
      await gotoReady(page, '/');
      await page.mouse.move(5, 600);
      const rest = await controls(page);
      // done items in the menu „Ansicht“ – the dot shows, nothing moves
      const menu = await ansichtMenue(page);
      await press(page, menu.getByRole('menuitemcheckbox', { name: /^Erledigte anzeigen/ }));
      await expect(menu.getByRole('menuitemcheckbox', { name: /^Erledigte anzeigen/ })).toHaveAttribute('aria-checked', 'false');
      await page.keyboard.press('Escape');
      await expect(kopfzeile(page).getByRole('button', { name: 'Ansicht – Erledigte ausgeblendet' })).toBeVisible();
      await expect(kopfzeile(page).locator('[data-menudot]')).toHaveCount(1);
      expectSamePlaces(`${c.width} px Erledigte ausgeblendet`, rest, await controls(page));
      // „Spalten bearbeiten …“: „Fertig“ comes 12 px before ↶, no tool moves; the views keep their pixels where the stage fits
      // with „Fertig“ (1440 px, R13-GK3-B2) – narrower the stage depends on „Fertig“ (SPEZ §2.4) and comes back after the mode
      await ansichtMenue(page, 'Spalten bearbeiten');
      const fertig = kopfzeile(page).getByRole('button', { name: 'Fertig', exact: true });
      await expect(fertig).toBeVisible();
      const editing = await controls(page);
      const toolsOnly = (cs: Control[]) => cs.filter((x) => !VIEWS.includes(x.name as AnsichtName) && x.name !== 'Umschalter');
      if (c.width >= 1440) expectSamePlaces(`${c.width} px Spalten bearbeiten`, rest, editing);
      else expectSamePlaces(`${c.width} px Spalten bearbeiten (tools)`, toolsOnly(rest), toolsOnly(editing));
      expect.soft(toolGaps(editing)['Fertig → Rückgängig'], `${c.width} px: „Fertig“ 12 px before ↶`).toBe(12);
      await press(page, fertig);
      await expect(fertig).toHaveCount(0);
      await page.mouse.move(5, 600);
      expectSamePlaces(`${c.width} px after „Fertig“`, rest, await controls(page));
      // r13-gk2: Zeitbereiche | Stunden stands in the calendar's head – switching it there moves nothing in the bar
      await ansicht(page, 'Kalender');
      const ranges = await controls(page);
      const was = await kalenderModusJetzt(page);
      await kalenderModus(page, was === 'Zeitbereiche' ? 'Stunden' : 'Zeitbereiche');
      await page.mouse.move(5, 600);
      expectSamePlaces(`${c.width} px Zeitbereiche ↔ Stunden`, ranges, await controls(page));
      // the pinboard as a list (a switch of its menu „Ansicht“) – nothing moves in the bar
      await ansicht(page, 'Pinnwand');
      const surface = await controls(page);
      await ansichtMenue(page, 'Als Liste zeigen');
      await page.keyboard.press('Escape');
      await expect(page.locator('[data-tabscene="active"] [data-canvaslist]').first()).toBeVisible();
      await page.mouse.move(5, 600);
      expectSamePlaces(`${c.width} px Pinnwand Fläche ↔ Liste`, surface, await controls(page));
    });
  }

  test('1440 px: the pinboard with a chosen card and its details open – the same bar (W8, Z9)', { tag: '@desktop' }, async ({ page }) => {
    await gotoReady(page, '/');
    await ansicht(page, 'Pinnwand');
    await expect.poll(() => page.locator('[data-tabscene="active"] [data-canvascard]').count(), { timeout: 60_000 }).toBeGreaterThan(0);
    await page.mouse.move(5, 600);
    const before = await controls(page);
    const card = await onScreen(page.locator('[data-tabscene="active"] [data-canvascard]'), { inset: { top: 80, bottom: 40 } });
    await card.click();
    await expect(card).toHaveAttribute('data-chosen', '1');
    await page.keyboard.press('i');
    await expect(page).toHaveURL(/card=/);
    await page.mouse.move(5, 600);
    expectSamePlaces('Pinnwand mit gewählter Karte', before, await controls(page));
    expect.soft(await symbolsWithoutTooltip(page), 'pure symbols without a tooltip').toEqual([]);
  });

  test('768–1600 px with a mouse: the bar fits in all six views, the tools never move between them', { tag: '@desktop' }, async ({ page }) => {
    for (const width of [768, 1180, 1280, 1366, 1600]) {
      await page.setViewportSize({ width, height: 900 });
      await gotoReady(page, '/');
      await page.mouse.move(5, 600);
      await allViews(page, width);
    }
  });

  test('1180 px at the touch (iPad across): the bar fits in all six views, the tools on the same pixels', { tag: '@ipad' }, async ({ page }) => {
    await page.setViewportSize({ width: 1180, height: 820 });
    await gotoReady(page, '/');
    await allViews(page, 1180);
  });
});

test.describe('r12fs/fs6 Kopfzeile am Handy', { tag: ['@kopfzeile', '@mobile'] }, () => {
  test('360 and 390 px: ↶ 4 Menü 4 Konto, the bar fits in all six views, every pure symbol has a tooltip', async ({ page }) => {
    for (const width of [390, 360]) {
      await page.setViewportSize({ width, height: 800 });
      await gotoReady(page, '/');
      await allViews(page, width);
    }
  });
});
