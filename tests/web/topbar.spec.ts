// Kopfzeile (Design-Runde 7; r13-gk3 neu gefasst nach Robin N187 „Also die Menüleiste oben ist Katastrophe“ und N197 K1;
// docs/runde13/n187/SPEZ.md §2, §9 A1, A2, A11): links die Marke (Zeichen und gezeichneter Schriftzug, 78 px), in der Mitte die fünf
// Ansichten auf ihrer Spur, rechts Rückgängig, Wiederholen, das Menü „Ansicht“, Hell/Dunkel (Maus) und das Konto. Bei keiner Breite
// läuft die Leiste über das Fenster hinaus, keine Gruppe überdeckt die nächste – auch nicht mit einer ausgeblendeten Spalte (der
// Punkt am Menüknopf). Akzent in Ruhe an zwei Stellen (Marke, Konto; seit r14-kz E39 ohne das Symbol der gewählten Ansicht), im
// Modus „Spalten bearbeiten“ eine mehr („Fertig“).
// Überholt durch N187 (L-78, je Fall neu gefasst): „der Reiter direkt neben den Ansichten“ (r13-kz1), der Schriftzug als Text in
// Space Grotesk (r13-sn1, jetzt gezeichnet: N193) und am Handy-Kalender „Zeitbereiche bearbeiten“ in der Leiste (r13-gk2).

import type { Page } from '@playwright/test';

import { BRAND_MARK_W, BRAND_TEXT_W } from '../../src/core/layout/topbarFit';
import { WORDMARK_H, WORDMARK_W } from '../../src/core/layout/wordmark';
import { ansicht, ansichtMenue, kopfzeile } from './ansicht';
import { expect, expectAddress, gotoReady, test } from './fixtures';

interface Span {
  name: string;
  left: number;
  right: number;
}

/** Lage der Gruppen in der Leiste von links nach rechts; fehlende Gruppen (Marke und Hell/Dunkel am Handy) fallen weg. */
async function barGroups(page: Page): Promise<Span[]> {
  const bar = kopfzeile(page);
  const boxOf = async (name: string, loc: ReturnType<typeof bar.locator>): Promise<Span | null> => {
    if ((await loc.count()) === 0) return null;
    const b = await loc.first().boundingBox();
    return b && b.width > 0 ? { name, left: b.x, right: b.x + b.width } : null;
  };
  const views = (await bar.getByRole('tablist').count()) > 0 ? bar.getByRole('tablist') : bar.getByRole('button', { name: /^Ansicht wechseln/ });
  const undo = await boxOf('Verlauf', bar.getByRole('button', { name: /^Rückgängig/ }));
  const menu = await boxOf('Menü', bar.locator('[data-viewmenu]'));
  return [
    await boxOf('Marke', bar.getByRole('heading', { name: 'Shoji' })),
    await boxOf('Ansichten', views),
    undo && menu ? { name: 'Werkzeuge', left: undo.left, right: menu.right } : null,
    await boxOf('Hell/Dunkel', bar.getByRole('button', { name: /Darstellung$/ })),
    await boxOf('Konto', bar.getByRole('button', { name: /^Konto und Einstellungen/ })),
  ].filter((s): s is Span => s !== null);
}

async function expectBarFits(page: Page, label: string, minGroups = 4): Promise<void> {
  const groups = await barGroups(page);
  const width = page.viewportSize()!.width;
  expect(groups.length, `${label}: Gruppen gefunden ${JSON.stringify(groups)}`).toBeGreaterThanOrEqual(minGroups);
  for (let i = 1; i < groups.length; i++) {
    expect(groups[i].left, `${label}: ${groups[i - 1].name} überdeckt ${groups[i].name}`).toBeGreaterThanOrEqual(groups[i - 1].right);
  }
  expect(groups[groups.length - 1].right, `${label}: ${groups[groups.length - 1].name} ragt aus dem Fenster`).toBeLessThanOrEqual(width);
}

/**
 * A11: the places of the bar drawn in `accent` – a symbol's stroke or fill or a surface's background in the accent's colour,
 * counted once per control (the tab, the button, the brand, the account).
 */
async function accentPlaces(page: Page): Promise<string[]> {
  return kopfzeile(page).evaluate((bar) => {
    // the accent as the account's circle shows it. r14-ze (ME8, Robin N291; L-78): before, the brand's mark was read here – it is
    // the folded sheet in its own tones now and carries no accent
    const account = bar.querySelector('[aria-label^="Konto und Einstellungen"]');
    const face = account ? [account, ...account.querySelectorAll('*')].map((e) => getComputedStyle(e).backgroundColor).find((c) => c && c !== 'rgba(0, 0, 0, 0)' && c !== 'transparent') : undefined;
    const accent = face ?? 'kein Akzent gefunden';
    const places = new Set<string>();
    for (const el of bar.querySelectorAll('*')) {
      const s = getComputedStyle(el);
      const hit = [s.stroke, s.fill, s.backgroundColor].some((c) => c === accent) || (el.getAttribute('stroke') ?? '') === accent || (el.getAttribute('fill') ?? '') === accent;
      if (!hit) continue;
      const owner = el.closest('[role="tab"], [role="button"], [role="heading"]');
      // the account's name carries the profile („Konto und Einstellungen (Robin)“)
      if (owner) places.add(`${owner.getAttribute('role')}: ${(owner.getAttribute('aria-label') ?? '').replace(/ \(.*\)$/, '')}`);
    }
    return [...places].sort();
  });
}

const WIDTHS = [1600, 1440, 1366, 1280, 1200, 1100, 1024, 1000, 900, 820, 768];

test.describe('Kopfzeile am Desktop und Tablet', { tag: ['@desktop', '@kopfzeile'] }, () => {
  for (const hidden of [false, true]) {
    test(`passt bei 768–1600 px auf Board und Kalender${hidden ? ' (eine Spalte ausgeblendet)' : ''}`, async ({ page }) => {
      await gotoReady(page, '/');
      if (hidden) {
        // r12s/p12: the edit mode has no eye any more (an X removes) – hidden through the column menu (right click)
        await page.locator('[aria-label^="Spalte Medizin,"]').click({ button: 'right' });
        await page.getByRole('menuitem', { name: 'Spalte ausblenden' }).click();
        await expect(kopfzeile(page).getByRole('button', { name: 'Ansicht – 1 Spalte ausgeblendet' })).toBeVisible();
      }
      for (const url of ['/', '/calendar']) {
        if (url !== '/') await ansicht(page, 'Kalender');
        for (const w of WIDTHS) {
          await page.setViewportSize({ width: w, height: 900 });
          await expect.poll(async () => Math.round((await kopfzeile(page).boundingBox())?.width ?? 0)).toBe(w);
          await expectBarFits(page, `${url} bei ${w} px`);
        }
        await page.setViewportSize({ width: 1440, height: 900 });
      }
    });
  }

  // r13-sn1 (Robin N177): the brand reads „Shoji“; r13-gk3 (N193, Nachtrag requirement 11): the wordmark is drawn, 47 × 22, and the
  // brand is exactly BRAND_TEXT_W wide – the bar's room plan and the drawn brand cannot drift apart
  test('r13-sn1/gk3: die Marke „Shoji“ – Zeichen und gezeichneter Schriftzug – ist so breit, wie die Kopfzeile sie einplant (78 px)', async ({ page }) => {
    await gotoReady(page, '/');
    const bar = kopfzeile(page);
    const brand = bar.getByRole('heading', { name: 'Shoji', exact: true });
    await expect(brand).toBeVisible();
    await expect(bar.getByText('boardy', { exact: true })).toHaveCount(0);
    const measured = await brand.evaluate((el) => {
      const svgs = [...el.querySelectorAll('svg')].map((s) => s.getBoundingClientRect());
      return { brand: el.getBoundingClientRect().width, svgs: svgs.map((r) => [r.width, r.height]), text: (el.textContent ?? '').trim() };
    });
    expect(measured.svgs, JSON.stringify(measured)).toEqual([
      [BRAND_MARK_W, BRAND_MARK_W],
      [WORDMARK_W, WORDMARK_H],
    ]);
    expect(measured.text, 'der Schriftzug ist eine Zeichnung, sein Name bleibt der Barrierename').toBe('');
    expect(Math.abs(measured.brand - BRAND_TEXT_W), JSON.stringify(measured)).toBeLessThanOrEqual(0.5);
  });

  test('bei 1440 px: Marke, die fünf Ansichten mittig, Werkzeuge, Hell/Dunkel und Konto in dieser Reihenfolge, Ränder 16 px', async ({ page }) => {
    await gotoReady(page, '/');
    const groups = await barGroups(page);
    expect(groups.map((g) => g.name)).toEqual(['Marke', 'Ansichten', 'Werkzeuge', 'Hell/Dunkel', 'Konto']);
    await expect(kopfzeile(page).getByRole('tab', { name: 'Wochenboard' })).toContainText('Wochenboard');
    expect(groups[0].left).toBe(16);
    expect(Math.abs(1440 - groups[4].right - 16), 'das Konto 16 px vor dem Rand (sein 36er-Feld)').toBeLessThanOrEqual(2);
    const views = groups[1];
    expect(Math.abs((views.left + views.right) / 2 - 720), 'A4: die Ansichten mittig ± 1').toBeLessThanOrEqual(1);
  });

  // SPEZ §2.2, A11: the brand and the account; „Fertig“ in the mode. Robin N208 (2026-11-15, R13-N208-1; überholt: N197 H1, the
  // week board's symbol in accent in every state): the week board like the other tabs. r14-kz (E39 after Robin N289 „ich finde
  // ehrlich C am besten“, L-78; überholt: the chosen view's symbol in accent, SPEZ §2.2): the chosen view is the card on the
  // hollow, its symbol in ink – no accent in the view choice
  // r14-ze (ME8, Robin N291 „natürlich auch das Logo ist noch alt“; L-78): the mark has its own tones (BRAND_MARK), so the accent
  // rests at one place only – überholt: „an zwei Stellen (Marke, Konto)“
  // Nachbesserung r14-ph (R14-PH-B2; L-78 with N314): „Fertig“ is the word alone (its check in the full accent is gone, so at
  // 1440 px the six views keep their place in the mode) – it marks the mode in the accent's soft tones (surface accentSoft, edge
  // accentLine; ME5 „ruhiger Umriss“), so in the mode too the full accent rests on the account alone. Überholt: „im Modus
  // „Spalten bearbeiten“ eine mehr“ (the check of „Fertig“)
  test('A11 (N208, E39, ME8, N314): Akzent nur am Konto – in Ruhe, ob Kalender oder Wochenboard gewählt, und im Modus „Spalten bearbeiten“; „Fertig“ in den weichen Tönen des Akzents', async ({ page }) => {
    await gotoReady(page, '/calendar');
    const rest = await accentPlaces(page);
    expect(rest, JSON.stringify(rest)).toEqual(['button: Konto und Einstellungen']);
    await ansicht(page, 'Wochenboard');
    const board = await accentPlaces(page);
    expect(board, JSON.stringify(board)).toEqual(['button: Konto und Einstellungen']);
    await ansichtMenue(page, 'Spalten bearbeiten');
    const fertig = kopfzeile(page).getByRole('button', { name: 'Fertig', exact: true });
    await expect(fertig).toBeVisible();
    await page.mouse.move(5, 600);
    const mode = await accentPlaces(page);
    expect(mode, JSON.stringify(mode)).toEqual(['button: Konto und Einstellungen']);
    // „Fertig“ still stands out: a surface of its own (not the bar's) and an edge of its own (not the bar's hairline)
    const look = await fertig.evaluate((el) => {
      const s = getComputedStyle(el);
      const bar = getComputedStyle(el.closest('[role="toolbar"]')!);
      return { surface: s.backgroundColor, edge: s.borderTopColor, barSurface: bar.backgroundColor, barEdge: bar.borderBottomColor, edgeWidth: s.borderTopWidth };
    });
    expect(look.surface, JSON.stringify(look)).not.toMatch(/^(transparent|rgba\(0, 0, 0, 0\))$/);
    expect(look.surface, JSON.stringify(look)).not.toBe(look.barSurface);
    expect(look.edge, JSON.stringify(look)).not.toBe(look.barEdge);
    expect(look.edgeWidth).toBe('1px');
    await expect(fertig, 'the word alone, no symbol').toHaveText('Fertig');
    await expect(fertig.locator('svg')).toHaveCount(0);
  });

  // r14-fs (requirement 2, L-78): „System“ became „Wie das Gerät“, its accessibility name „Darstellung: wie das Gerät“
  test('Hell/Dunkel: ein Knopf wechselt zur anderen Darstellung, „Wie das Gerät“ steht im Konto-Menü', async ({ page }) => {
    await gotoReady(page, '/');
    await page.getByRole('button', { name: 'Dunkle Darstellung' }).click();
    await expect(page.getByRole('button', { name: 'Helle Darstellung' })).toBeVisible();
    await page.getByRole('button', { name: /^Konto und Einstellungen/ }).click();
    await expect(page.getByRole('button', { name: 'Darstellung: Dunkel' })).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: 'Darstellung: wie das Gerät' }).click();
    await expect(page.getByRole('button', { name: 'Darstellung: wie das Gerät' })).toHaveAttribute('aria-pressed', 'true');
  });

  test('Konto-Menü: öffnet unter dem Avatar, Tastenkürzel als Dialog, Einstellungen führt auf /settings', async ({ page }) => {
    await gotoReady(page, '/');
    const button = page.getByRole('button', { name: /^Konto und Einstellungen/ });
    await expect(button).toHaveAttribute('aria-expanded', 'false');
    await button.click();
    await expect(button).toHaveAttribute('aria-expanded', 'true');
    const menu = page.getByRole('menu', { name: 'Konto' });
    await expect(menu).toBeVisible();
    await expect(menu.getByText('Robin', { exact: true })).toBeVisible();
    await expect(menu.getByText('Lokales Profil', { exact: true })).toBeVisible();
    // r13-s2 (Anf. 6): „Konto und Sync – bald“ ist der wählbare Eintrag „Sync & Geräte“ mit dem Zustand
    await expect(page.getByRole('menuitem', { name: 'Sync & Geräte – Nicht verbunden' })).not.toHaveAttribute('aria-disabled', 'true');
    // rechtsbündig unter dem Knopf, ganz im Fenster
    const [b, m] = [await button.boundingBox(), await menu.boundingBox()];
    expect(m!.y).toBeGreaterThanOrEqual(b!.y + b!.height);
    expect(m!.x + m!.width).toBeLessThanOrEqual(page.viewportSize()!.width);
    await page.getByRole('menuitem', { name: 'Tastenkürzel' }).click();
    const dialog = page.getByRole('dialog', { name: 'Tastenkürzel' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText('Erledigt umschalten', { exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await button.click();
    await page.getByRole('menuitem', { name: 'Einstellungen' }).click();
    await expectAddress(page, '/settings');
  });
});

test.describe('Kopfzeile am Handy', { tag: ['@mobile', '@kopfzeile', '@handy'] }, () => {
  for (const width of [390, 360]) {
    test(`passt bei ${width} px; Darstellung steht im Konto-Menü`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await gotoReady(page, '/');
      // the phone (SPEZ §2.6): the view switcher, ↶ and the menu, the account – no brand, no light/dark
      await expectBarFits(page, `Handy ${width} px`, 3);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.getByRole('button', { name: /^Konto und Einstellungen/ }).click();
      await expect(page.getByRole('button', { name: 'Darstellung: Dunkel' })).toBeVisible();
      await page.getByRole('button', { name: 'Darstellung: Dunkel' }).click();
      await expect(page.getByRole('button', { name: 'Darstellung: Dunkel' })).toHaveAttribute('aria-pressed', 'true');
      await page.keyboard.press('Escape');
      await expect(page.getByRole('menu', { name: 'Konto' })).toHaveCount(0);
      await expectBarFits(page, `Handy ${width} px, Deep`, 3);
      await ansicht(page, 'Kalender');
      await expectBarFits(page, `Handy-Kalender ${width} px`, 3);
      await ansicht(page, 'Markdown');
      await expectBarFits(page, `Handy-Markdown ${width} px`, 3);
    });
  }
});
