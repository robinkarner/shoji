// Paket r13-k4 – Versionsanzeige (Auftrag runde13-kleinpaket, Paket K4, Anforderungen 1, 2 und 7; K-E4; Robin N080, N098).
// desktop (Maus 1440): die Fußzeile des Konto-Menüs zeigt ohne stand.json „Shoji <Version> · Entwicklungsstand (nicht geprüft)“
// und darunter den Sync-Teil – die Testfassung (Dev-Export) fragt nie nach /stand.json (Chrome meldet jede 404 als
// Konsolenfehler); mit eingeschalteter Abfrage (`__APP_STAND_JSON__`, Antwort aus page.route) Version (Bau) · Stand · Datum,
// „(geändert, nicht geprüft)“ bei `sauber: false`, eine HTML-Seite oder JSON ohne `commit` als Entwicklungsstand, gefragt nur
// beim ersten Öffnen; Tippen und Enter kopieren die Zeile, die zweite Zeile antwortet, ein verweigertes Kopieren sagt es.
// mobile (Touch 390): zwei Zeilen ganz im Menü, mindestens 44 px hoch, Tippen kopiert; quer (844 × 390, R13-K4-B1) ganz im
// Fenster und ohne Wachsen, wenn der Stand ankommt. Die echte stand.json (Messfassung) prüft
// das Werkzeug im Nachweis (docs/nachweise/runde13/r13-k4/).

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { Page } from '@playwright/test';

import { expect, gotoReady, test } from './fixtures';

const VERSION = (JSON.parse(readFileSync(join(__dirname, '..', '..', 'app.json'), 'utf8')) as { expo: { version: string } }).expo.version;
const DEV_LINE = `Shoji ${VERSION} · Entwicklungsstand (nicht geprüft)`;

const avatar = (page: Page) => page.getByRole('button', { name: /^Konto und Einstellungen/ });
const menu = (page: Page) => page.getByRole('menu', { name: 'Konto' });
const foot = (page: Page) => menu(page).getByRole('menuitem', { name: /^Versionszeile kopieren: / });

/** Counts the requests for /stand.json; with `body` the test build asks for it and gets this answer. */
async function standJson(page: Page, body?: { status?: number; contentType?: string; text: string }): Promise<() => number> {
  let asked = 0;
  page.on('request', (r) => {
    if (new URL(r.url()).pathname === '/stand.json') asked++;
  });
  if (body) {
    await page.addInitScript(() => {
      (globalThis as unknown as Record<string, unknown>).__APP_STAND_JSON__ = true;
    });
    await page.route('**/stand.json', (route) => route.fulfill({ status: body.status ?? 200, contentType: body.contentType ?? 'application/json; charset=utf-8', body: body.text }));
  }
  return () => asked;
}

const STAND = { commit: '1746014abcdef0123456789abcdef01234567890', titel: 'Runde 13', datum: '2026-10-31 18:05', sauber: true, version: VERSION, bau: '7' };

test.describe('r13-k4 Versionszeile im Konto-Menü', { tag: ['@desktop', '@kopfzeile'] }, () => {
  test('ohne stand.json: Entwicklungsstand, darunter der Sync-Teil; die Testfassung fragt nicht nach stand.json', async ({ page }) => {
    const asked = await standJson(page);
    await gotoReady(page, '/');
    await avatar(page).click();
    await expect(foot(page)).toHaveAccessibleName(`Versionszeile kopieren: ${DEV_LINE}`);
    await expect(foot(page).getByText(DEV_LINE, { exact: true })).toBeVisible();
    await expect(foot(page).getByText('Daten nur auf diesem Gerät', { exact: true })).toBeVisible();
    expect(asked()).toBe(0);
  });

  test('mit stand.json: Version (Bau) · Stand · Datum; gefragt erst beim ersten Öffnen und nur einmal', async ({ page }) => {
    const asked = await standJson(page, { text: JSON.stringify(STAND) });
    await gotoReady(page, '/');
    expect(asked(), 'vor dem Öffnen').toBe(0);
    await avatar(page).click();
    const line = `Shoji ${VERSION} (7) · Stand 1746014 · 31.10.2026`;
    await expect(foot(page).getByText(line, { exact: true })).toBeVisible();
    await expect(foot(page)).toHaveAccessibleName(`Versionszeile kopieren: ${line}`);
    await page.keyboard.press('Escape');
    await expect(menu(page)).toHaveCount(0);
    await avatar(page).click();
    await expect(foot(page).getByText(line, { exact: true })).toBeVisible();
    expect(asked(), 'nach dem zweiten Öffnen').toBe(1);
  });

  const variants: [string, { status?: number; contentType?: string; text: string }, string][] = [
    ['sauber: false', { text: JSON.stringify({ ...STAND, sauber: false, bau: undefined }) }, `Shoji ${VERSION} · Stand 1746014 (geändert, nicht geprüft) · 31.10.2026`],
    ['eine HTML-Seite (Rückfall eines Servers)', { contentType: 'text/html', text: '<!DOCTYPE html><html><body></body></html>' }, DEV_LINE],
    ['JSON ohne commit', { text: JSON.stringify({ titel: 'x', datum: '2026-10-31 18:05' }) }, DEV_LINE],
  ];
  for (const [name, body, line] of variants) {
    test(`stand.json als ${name}: „${line.replace(`Shoji ${VERSION} · `, '')}“`, async ({ page }) => {
      await standJson(page, body);
      await gotoReady(page, '/');
      await avatar(page).click();
      await expect(foot(page).getByText(line, { exact: true })).toBeVisible();
    });
  }

  test('Klick kopiert die Zeile; das Menü bleibt offen, die zweite Zeile sagt es und kommt dann zurück', async ({ page }) => {
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await gotoReady(page, '/');
    await avatar(page).click();
    await foot(page).click();
    await expect(foot(page).getByText('Versionszeile kopiert', { exact: true })).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(DEV_LINE);
    await expect(menu(page)).toBeVisible();
    await expect(foot(page).getByText('Daten nur auf diesem Gerät', { exact: true })).toBeVisible({ timeout: 5000 });
  });

  test('verweigert der Browser das Kopieren, sagt die zweite Zeile es', async ({ page }) => {
    await page.addInitScript(() => {
      if (navigator.clipboard) Object.defineProperty(navigator.clipboard, 'writeText', { value: () => Promise.reject(new Error('verweigert')) });
    });
    await gotoReady(page, '/');
    await avatar(page).click();
    await foot(page).click();
    await expect(foot(page).getByText('Kopieren ging nicht – bitte abschreiben', { exact: true })).toBeVisible();
  });

  test('Tastatur: Pfeil hoch vom ersten Eintrag führt auf die Versionszeile, Enter kopiert, Esc schließt', async ({ page }) => {
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await gotoReady(page, '/');
    await avatar(page).focus();
    await page.keyboard.press('Enter');
    await expect(menu(page).getByRole('menuitem', { name: 'Einstellungen' })).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(foot(page)).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(foot(page).getByText('Versionszeile kopiert', { exact: true })).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(DEV_LINE);
    await page.keyboard.press('Escape');
    await expect(menu(page)).toHaveCount(0);
    await expect(avatar(page)).toBeFocused();
  });
});

test.describe('r13-k4 Versionszeile am Handy', { tag: ['@mobile', '@kopfzeile'] }, () => {
  test('zwei Zeilen ganz im Menü, mindestens 44 px hoch, nichts abgeschnitten; Tippen kopiert', async ({ page }) => {
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await standJson(page, { text: JSON.stringify({ ...STAND, sauber: false }) });
    await gotoReady(page, '/');
    await avatar(page).tap();
    const line = `Shoji ${VERSION} (7) · Stand 1746014 (geändert, nicht geprüft) · 31.10.2026`;
    await expect(foot(page).getByText(line, { exact: true })).toBeVisible();
    const [m, f] = [(await menu(page).boundingBox())!, (await foot(page).boundingBox())!];
    expect(f.height).toBeGreaterThanOrEqual(44);
    expect(f.x).toBeGreaterThanOrEqual(m.x);
    expect(f.x + f.width).toBeLessThanOrEqual(m.x + m.width + 0.5);
    expect(f.y + f.height).toBeLessThanOrEqual(m.y + m.height + 0.5);
    // the long line wraps inside the foot; neither text is cut off or scrolls sideways
    const cut = await foot(page).evaluate((el) =>
      [...el.querySelectorAll('div[dir="auto"]')].filter((t) => t.scrollWidth > t.clientWidth + 1 || t.getBoundingClientRect().right > el.getBoundingClientRect().right + 0.5).map((t) => t.textContent),
    );
    expect(cut).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await foot(page).tap();
    await expect(foot(page).getByText('Versionszeile kopiert', { exact: true })).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(line);
  });
});

// R13-K4-B1: the version line wraps to two lines at the menu's width (the clean one too), so the foot is three lines high; the
// placement reckoned with two – the menu grew by 16 px once the state arrived and, on a phone held sideways, stuck out 6 px at
// the bottom. The answer to /stand.json is held back here, so the menu stands open with the bare „Shoji <Version>“ first.
test.describe('r13-k4 Versionszeile am Handy quer', { tag: ['@mobile', '@kopfzeile'] }, () => {
  test.use({ viewport: { width: 844, height: 390 } });

  test('das Menü steht ganz im Fenster und wächst nicht, wenn der Stand ankommt', async ({ page }) => {
    let answer!: () => void;
    const answered = new Promise<void>((resolve) => (answer = resolve));
    await page.addInitScript(() => {
      (globalThis as unknown as Record<string, unknown>).__APP_STAND_JSON__ = true;
    });
    await page.route('**/stand.json', async (route) => {
      await answered;
      await route.fulfill({ status: 200, contentType: 'application/json; charset=utf-8', body: JSON.stringify({ ...STAND, sauber: false }) });
    });
    await gotoReady(page, '/');
    await avatar(page).tap();
    await expect(foot(page).getByText(`Shoji ${VERSION}`, { exact: true })).toBeVisible();
    const [m1, f1] = [(await menu(page).boundingBox())!, (await foot(page).boundingBox())!];
    answer();
    const line = `Shoji ${VERSION} (7) · Stand 1746014 (geändert, nicht geprüft) · 31.10.2026`;
    await expect(foot(page).getByText(line, { exact: true })).toBeVisible();
    const [m2, f2] = [(await menu(page).boundingBox())!, (await foot(page).boundingBox())!];
    expect(f2.height, 'the foot keeps its height').toBeCloseTo(f1.height, 0);
    expect(m2.height, 'the menu keeps its height').toBeCloseTo(m1.height, 0);
    expect(m2.y, 'the menu stays where it opened').toBeCloseTo(m1.y, 0);
    expect(m2.y).toBeGreaterThanOrEqual(0);
    expect(m2.y + m2.height, 'the whole menu inside the window').toBeLessThanOrEqual(390 + 0.5);
    expect(f2.y + f2.height).toBeLessThanOrEqual(m2.y + m2.height + 0.5);
  });
});
