// Die Werbe-Version (r13-ad1, Auftrag runde13-los-m Paket AD1; Robin V479; AD-E4 bis AD-E10). Die Testfassung liefert
// public/werbung/ selbst aus; die Kennzeichnung, die sonst scripts/serve-werbung.mjs (8086) in index.html setzt, setzt hier
// page.addInitScript (wie __APP_STAND_JSON__ in r13-k4). Die Uhr der Fixture steht auf Fr 9. Oktober 2026 (KW 41): der
// Datensatz rückt in diese Woche.
// desktop (Maus 1440): ohne Kennzeichnung keine Anfrage an /werbung/ und kein Titel des Datensatzes (Start und F5); mit ihr die
// Spalten des Datensatzes in KW 41, „Heute“ mit 1 bis 4 Kasterln, Rückgängig deaktiviert, kein Toast; Kalender ohne
// „+ n weitere“ in beiden Ansichten; Pinnwand mit geladenem Bild, alle Karten im ersten Ausschnitt; Änderung und F5 mit gleichem
// Stempel bleibt, ein neuer Stempel lädt von vorn; eine ungültige daten.json gibt den Standardstart mit einem Fehler-Toast, danach
// lädt die gültige nach F5; „Sync & Geräte“ zeigt den Hinweis, Verbinden und Beitreten sind gesperrt. Zeitfest (r13-ad3): mit
// fester Uhr Do 12.11., Mo 16.11. und Do 19.11. kein Datumstitel und an Feiertagen nur, was für einen Feiertag geschrieben ist;
// am Mo 16.11. im Kalender KW 52 kein Kasterl an Do 24. bis Sa 26.
// mobile (Touch 390): der Datensatz im Handy-Board; „Sync & Geräte“ lesbar, die gesperrten Zeilen mindestens 44 px.
// ipad (Touch 820): der Hinweis in „Sync & Geräte“ lesbar (Lesbarkeit am Touch, r13-t4).

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { Page } from '@playwright/test';

import { isoWeekday, isoWeekOf } from '../../src/core/domain/isoWeek';
import { daysOffInAustria, FIXED_DATE_WORDS } from '../../src/core/exchange/demoData';
import { columnHeader, expect, fixClock, gotoReady, SEED_COLUMNS, test, waitReady } from './fixtures';
import { expectLesbar, expectTouchZiel } from './lesbarkeit';

interface Daten {
  columns: { id: string; name: string }[];
  items: { id: string; title: string; week: string; date?: string; note?: string }[];
  canvasCards: { id: string }[];
}
const DIR = join(__dirname, '..', '..', 'public', 'werbung');
const DATEN = JSON.parse(readFileSync(join(DIR, 'daten.json'), 'utf8')) as Daten;
const ANKER = (JSON.parse(readFileSync(join(DIR, 'kennung.json'), 'utf8')) as { anker: string }).anker;
const SCENE = '[data-tabscene="active"]';
const WEEK = '2026-W41';
const HEUTE_COLUMN = DATEN.columns[0].id;
/** Three titles of the data set (the same three the production export's JS must not contain, Nachweis r13-ad1). */
const TITLES = ['Konzept schreiben', 'Mittag mit Jonas', 'Wohnung putzen'];
const SYNC_TEXT = 'In der Werbe-Version gleicht Shoji nicht ab.';

/** The marker the demo server sets; a later call wins (init scripts run in the order they were added). */
async function marker(page: Page, neu: string | null): Promise<void> {
  await page.addInitScript((n) => {
    (globalThis as unknown as Record<string, unknown>).__APP_WERBUNG__ = { neu: n };
  }, neu);
}

/** Counts the requests for /werbung/. */
function werbungRequests(page: Page): () => number {
  let n = 0;
  page.on('request', (r) => {
    if (new URL(r.url()).pathname.startsWith('/werbung/')) n++;
  });
  return () => n;
}

const toasts = (page: Page) => page.getByRole('alert');
const undoButton = (page: Page) => page.locator(`${SCENE} [role="toolbar"][aria-label="Kopfzeile"]`).getByRole('button', { name: /^Rückgängig/ });

/** The cards in the frame „Heute“ of the current week (their boxes lie in the frame's). */
async function heuteCount(page: Page): Promise<number> {
  const frame = page.locator(`${SCENE} [data-slotframe="${WEEK}/${HEUTE_COLUMN}/fach-heute"]`);
  await expect(frame).toBeVisible();
  return frame.evaluate((f, scene) => {
    const r = f.getBoundingClientRect();
    return [...document.querySelectorAll(`${scene} [data-itemid][data-inline="1"]`)].filter((c) => {
      const b = c.getBoundingClientRect();
      return b.width > 0 && b.top >= r.top - 0.5 && b.bottom <= r.bottom + 0.5 && b.left >= r.left - 0.5 && b.right <= r.right + 0.5;
    }).length;
  }, SCENE);
}

/** Titles of the cards in the row of `week`. */
async function rowTitles(page: Page, week: string): Promise<string> {
  const row = page.locator(`${SCENE} [data-boardweek="${week}"]`);
  await expect(row).toBeVisible();
  return row.innerText();
}

/** No „+ n weitere“ anywhere in the calendar's visible page. */
async function expectNoMore(page: Page, what: string): Promise<void> {
  await expect(page.locator(`${SCENE} [aria-label*="weitere"]`), what).toHaveCount(0);
  await expect(page.locator(SCENE).getByText(/^\+ ?\d+ weitere/), what).toHaveCount(0);
}

test.describe('Werbe-Version mit Beispieldaten (Maus 1440)', { tag: ['@desktop', '@einstellungen'] }, () => {
  test('ohne Kennzeichnung: keine Anfrage an /werbung/ und kein Titel des Datensatzes, beim Start und nach F5', async ({ page }) => {
    const asked = werbungRequests(page);
    await gotoReady(page, '/');
    for (const t of TITLES) await expect(page.getByText(t, { exact: true })).toHaveCount(0);
    await page.reload();
    await waitReady(page);
    for (const t of TITLES) await expect(page.getByText(t, { exact: true })).toHaveCount(0);
    expect(asked()).toBe(0);
  });

  test('mit Kennzeichnung: die Spalten des Datensatzes in der Woche der Uhr, „Heute“ 1 bis 4, Rückgängig deaktiviert, kein Toast', async ({ page }) => {
    const asked = werbungRequests(page);
    await marker(page, null);
    await gotoReady(page, '/');
    for (const c of DATEN.columns) await expect(columnHeader(page, c.name).first()).toBeVisible();
    const titles = await rowTitles(page, WEEK);
    for (const it of DATEN.items.filter((i) => i.week === ANKER && !i.id.includes('~')).slice(0, 8)) expect(titles, it.title).toContain(it.title);
    const n = await heuteCount(page);
    expect(n).toBeGreaterThanOrEqual(1);
    expect(n).toBeLessThanOrEqual(4);
    await expect(undoButton(page)).toBeDisabled();
    await expect(toasts(page)).toHaveCount(0);
    expect(asked()).toBeGreaterThanOrEqual(3);
  });

  test('Kalender: kein „+ n weitere“ in den Zeitbereichen und in den Stunden', async ({ page }) => {
    await marker(page, null);
    await gotoReady(page, '/calendar');
    await expect(page.locator(SCENE).getByText('Kundentermin', { exact: true }).first()).toBeVisible();
    await expectNoMore(page, 'Zeitbereiche');
    await page.getByRole('button', { name: 'Stunden anzeigen' }).first().click();
    await expect(page.getByRole('button', { name: 'Zeitbereiche anzeigen' }).first()).toBeVisible();
    // R13-AD1-B6 (L-42): no fixed wait – the hour grid stands with its hour labels and a known block in it, then a 0 counts
    await expect(page.locator(SCENE).getByText('10:00', { exact: true }).first(), 'the hour grid').toBeVisible();
    await expect(page.locator(`${SCENE} [data-calpage="current"] [data-itemid="el-team-runde"]`).filter({ visible: true }).first(), '„Team-Runde“ 09:30 in the hour grid').toBeVisible();
    await expectNoMore(page, 'Stunden');
  });

  test('Pinnwand: das Bild ist geladen, jede Karte liegt im ersten Ausschnitt', async ({ page }) => {
    await marker(page, null);
    await page.goto('/pinnwand'); // no week label on the pinboard: waitReady would wait for one
    const cards = page.locator(`${SCENE} [data-canvascard]`);
    await expect(cards).toHaveCount(DATEN.canvasCards.length, { timeout: 60_000 });
    await page.evaluate(() => document.fonts.ready);
    const img = page.locator(`${SCENE} [data-canvascard] img`).first();
    await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);
    const view = page.viewportSize()!;
    for (const box of await cards.evaluateAll((els) => els.map((e) => e.getBoundingClientRect().toJSON() as DOMRect))) {
      expect(box.left).toBeGreaterThanOrEqual(0);
      expect(box.top).toBeGreaterThanOrEqual(0);
      expect(box.right).toBeLessThanOrEqual(view.width);
      expect(box.bottom).toBeLessThanOrEqual(view.height);
    }
  });

  test('Änderung und F5 mit gleichem Stempel bleibt, ein neuer Stempel lädt von vorn', async ({ page }) => {
    const asked = werbungRequests(page);
    await marker(page, '1760000000000');
    await gotoReady(page, '/');
    const box = page.locator(`${SCENE} [data-checkfor="el-angebot"]`);
    await expect(box).toHaveAttribute('aria-checked', 'false');
    await box.click();
    await expect(box).toHaveAttribute('aria-checked', 'true');
    const before = asked();
    await page.reload();
    await waitReady(page);
    await expect(page.locator(`${SCENE} [data-checkfor="el-angebot"]`)).toHaveAttribute('aria-checked', 'true');
    expect(asked(), 'gleicher Stempel: nichts geholt').toBe(before);
    await marker(page, '1760000099999');
    await page.reload();
    await waitReady(page);
    await expect(page.locator(`${SCENE} [data-checkfor="el-angebot"]`)).toHaveAttribute('aria-checked', 'false');
    expect(asked()).toBeGreaterThan(before);
    await expect(undoButton(page)).toBeDisabled();
  });

  test('ungültige daten.json: Standardstart mit einem Fehler-Toast; danach gültige Datei und F5: der Datensatz', async ({ page }) => {
    await marker(page, null);
    await page.route('**/werbung/daten.json', (route) => route.fulfill({ status: 200, contentType: 'application/json; charset=utf-8', body: '{"version":1,"columns":"kaputt"}' }));
    await gotoReady(page, '/');
    await expect(toasts(page)).toHaveCount(1);
    await expect(toasts(page)).toContainText('Beispieldaten nicht geladen:');
    for (const name of SEED_COLUMNS) await expect(columnHeader(page, name).first()).toBeVisible();
    for (const t of TITLES) await expect(page.getByText(t, { exact: true })).toHaveCount(0);
    await page.unroute('**/werbung/daten.json');
    await page.reload();
    await waitReady(page);
    for (const t of TITLES.slice(0, 1)) await expect(page.locator(SCENE).getByText(t, { exact: true }).first()).toBeVisible();
    await expect(toasts(page)).toHaveCount(0);
  });

  test('„Sync & Geräte“ mit Kennzeichnung: der Hinweis, Verbinden und Beitreten gesperrt', async ({ page }) => {
    await marker(page, null);
    await gotoReady(page, '/');
    await page.goto('/sync');
    const hint = page.getByTestId('sync-demo-hint');
    await expect(hint).toHaveText(SYNC_TEXT);
    const rows = page.locator('[data-testid^="sync-provider-"]');
    expect(await rows.count()).toBeGreaterThanOrEqual(3);
    for (const row of await rows.all()) await expect(row).toHaveAttribute('aria-disabled', 'true');
    await rows.first().click({ force: true });
    await expect(page.getByRole('button', { name: 'Verbinden', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Mit .* verbinden$/ })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Beitreten', exact: true })).toHaveCount(0);
    await expect(page.getByTestId('sync-state-label')).toHaveText('Nicht verbunden');
  });

  test('R13-AD1-B5: Avatar und Kontomenü zeigen mit Kennzeichnung den erfundenen Vornamen, ohne sie das lokale Profil', async ({ page }) => {
    await marker(page, null);
    await gotoReady(page, '/');
    const avatar = page.getByRole('button', { name: /^Konto und Einstellungen \(/ }).first();
    await expect(avatar).toHaveAccessibleName(/^Konto und Einstellungen \(Mia\)/);
    await expect(avatar.getByText('M', { exact: true })).toBeVisible();
    await avatar.click();
    await expect(page.getByText('Mia', { exact: true }).first()).toBeVisible();
    await expect(page.getByText('Robin', { exact: true })).toHaveCount(0);
  });
});

// r13-ad3 (R13-AD2-B1, B5; Auftrag AD3 requirements 1 and 4): the data set moves with the clock by whole weeks (AD-E6); no text
// is bound to a fixed date, and on a day off in Austria lies only what the data set wrote for one – checked on what the app
// stored and shows at three clock days: Do 12.11. (the anchor week), Mo 16.11. and Do 19.11. (one week on).
const CLOCK_DAYS = [
  ['Do 12.11.', '2026-11-12'],
  ['Mo 16.11.', '2026-11-16'],
  ['Do 19.11.', '2026-11-19'],
] as const;
/** 10:00 in Vienna (UTC+1 in November) of a day. */
const tenInVienna = (day: string) => new Date(`${day}T10:00:00+01:00`).getTime();
const isOff = (d: string) => daysOffInAustria(Number(d.slice(0, 4))).has(d) && isoWeekday(d) !== 7;
/** The ordinary items of the data set (their ids do not move) with the day they have at the anchor. */
const ANCHOR_DAY = new Map(DATEN.items.filter((i) => !i.id.includes('~')).map((i) => [i.id, i.date]));

interface Stored {
  id: string;
  title: string;
  week: string;
  date?: string;
  note?: string;
}

/** The items as the app stored them (IndexedDB „boardy“), once every ordinary item of the data set is there. */
async function storedItems(page: Page): Promise<Stored[]> {
  const read = () =>
    page.evaluate(
      () =>
        new Promise<Stored[]>((resolve, reject) => {
          const req = indexedDB.open('boardy');
          req.onerror = () => reject(req.error);
          req.onsuccess = () => {
            const db = req.result;
            const all = db.transaction('items').objectStore('items').getAll();
            all.onsuccess = () => {
              db.close();
              resolve((all.result as Stored[]).map((r) => ({ id: r.id, title: r.title, week: r.week, date: r.date, note: r.note })));
            };
            all.onerror = () => reject(all.error);
          };
        }),
    );
  await expect.poll(async () => (await read()).filter((i) => ANCHOR_DAY.has(i.id)).length, { timeout: 30_000 }).toBe(ANCHOR_DAY.size);
  return read();
}

test.describe('Werbe-Version zeitfest: feste Uhr an drei Tagen (Maus 1440)', { tag: ['@desktop', '@einstellungen'] }, () => {
  for (const [label, day] of CLOCK_DAYS) {
    test(`${label}: der Datensatz in der Woche der Uhr, kein Datumstitel, an Feiertagen nur, was für einen Feiertag geschrieben ist`, async ({ page }) => {
      await fixClock(page, tenInVienna(day));
      await marker(page, null);
      await gotoReady(page, '/');
      const titles = await rowTitles(page, isoWeekOf(day));
      for (const it of DATEN.items.filter((i) => i.week === ANKER && !i.id.includes('~')).slice(0, 8)) expect(titles, it.title).toContain(it.title);
      const items = await storedItems(page);
      expect(items.filter((i) => FIXED_DATE_WORDS.test(i.title) || FIXED_DATE_WORDS.test(i.note ?? '')).map((i) => i.title)).toEqual([]);
      // a routine's week item (id with its week) is never written for a day off; an ordinary item only where it lay on one
      const wrong = items.filter((i) => i.date !== undefined && isOff(i.date) && !(ANCHOR_DAY.has(i.id) && isOff(ANCHOR_DAY.get(i.id) ?? '')));
      expect(wrong.map((i) => `${i.date} ${i.title}`)).toEqual([]);
      // counter case: a day off of the season lies in the stored span with what the data set wrote for one (Brunch mit Oma)
      expect(items.filter((i) => i.date !== undefined && isOff(i.date)).length).toBeGreaterThanOrEqual(1);
    });
  }

  test('Mo 16.11.: im Kalender (KW 52) liegt „Übergabe vorbereiten“ am Dienstag, an Do 24. bis Sa 26. kein Kasterl', async ({ page }) => {
    await fixClock(page, tenInVienna('2026-11-16'));
    await marker(page, null);
    await gotoReady(page, '/calendar');
    await expect(page.getByText('KW 47', { exact: true }).first()).toBeVisible();
    for (let w = 48; w <= 52; w++) {
      await page.getByRole('button', { name: 'Woche vor', exact: true }).click();
      await expect(page.getByText(`KW ${w}`, { exact: true }).first()).toBeVisible();
    }
    const cur = `${SCENE} [data-calpage="current"]`;
    await expect(page.locator(cur).locator('[aria-label="Fr 25"]').first()).toBeVisible();
    // the data set's own items (no routine) by the day column their middle lies in – heads and items read in one go, polled
    // until the page has stopped gliding (a read during the glide put a card one column off)
    const placement = () =>
      page.evaluate(
        ({ cur, ids }) => {
          const heads = [...document.querySelectorAll<HTMLElement>(`${cur} [aria-label]`)]
            .filter((h) => /^(Mo|Di|Mi|Do|Fr|Sa|So) \d+$/.test(h.getAttribute('aria-label') ?? ''))
            .map((h) => ({ label: h.getAttribute('aria-label') ?? '', r: h.getBoundingClientRect() }));
          const out: string[] = [];
          for (const el of document.querySelectorAll<HTMLElement>(`${cur} [data-itemid]`)) {
            const id = el.dataset.itemid ?? '';
            const r = el.getBoundingClientRect();
            if (!ids.includes(id) || r.width === 0) continue;
            const x = r.left + r.width / 2;
            out.push(`${heads.find((h) => x >= h.r.left && x < h.r.right)?.label ?? '–'} ${id}`);
          }
          return [...new Set(out)].sort();
        },
        { cur, ids: [...ANCHOR_DAY.keys()] },
      );
    await expect.poll(placement, { timeout: 10_000 }).toContain('Di 22 el-a+5c');
    const placed = await placement();
    expect(placed.length, 'items of the data set in KW 52').toBeGreaterThanOrEqual(5);
    expect(placed.filter((p) => /^(Do 24|Fr 25|Sa 26) /.test(p))).toEqual([]);
  });
});

test.describe('Werbe-Version mit Beispieldaten (Handy 390)', { tag: ['@mobile', '@einstellungen'] }, () => {
  test('mit Kennzeichnung: das Handy-Board zeigt den Datensatz in der Woche der Uhr, kein Toast', async ({ page }) => {
    await marker(page, null);
    await gotoReady(page, '/');
    await expect(page.getByText('KW 41').first()).toBeVisible();
    await expect(page.getByText(DATEN.columns[0].name, { exact: true }).first()).toBeVisible();
    await expect(page.getByText('Reisekosten abrechnen', { exact: true }).first()).toBeVisible();
    await expect(toasts(page)).toHaveCount(0);
  });

  test('„Sync & Geräte“: Hinweis lesbar, gesperrte Zeilen mindestens 44 px', async ({ page }) => {
    await marker(page, null);
    await gotoReady(page, '/');
    await page.goto('/sync');
    const hint = page.getByTestId('sync-demo-hint');
    await expect(hint).toHaveText(SYNC_TEXT);
    await expectLesbar(hint);
    const rows = page.locator('[data-testid^="sync-provider-"]');
    for (const row of await rows.all()) {
      await expect(row).toHaveAttribute('aria-disabled', 'true');
      await expectTouchZiel(row);
    }
  });
});

test.describe('Werbe-Version: „Sync & Geräte“ (iPad 820, Finger)', { tag: ['@ipad', '@einstellungen'] }, () => {
  test('der Hinweis lesbar, die gesperrten Zeilen mindestens 44 px', async ({ page }) => {
    await marker(page, null);
    await gotoReady(page, '/');
    await page.goto('/sync');
    const hint = page.getByTestId('sync-demo-hint');
    await expect(hint).toHaveText(SYNC_TEXT);
    await expectLesbar(hint);
    for (const row of await page.locator('[data-testid^="sync-provider-"]').all()) await expectTouchZiel(row);
  });
});
