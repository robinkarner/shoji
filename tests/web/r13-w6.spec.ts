// r13-w6 (Auftrag runde13-wiederholungen, Paket W6, requirement 4; rough criteria a and b): a routine on two devices and in the
// package. (1) Two browser contexts over the GitHub stand-in (tests/fakes/githubFake.ts behind page.route, like r13-s2.spec.ts):
// A loads a daily routine, connects and B joins; a check of today on A appears as a point on B's board; both devices check the
// same day while their connection is down → after the sync one day entry with the same state on both, the point checked on both
// boards. (2) „Alles exportieren (ZIP)“: kalender.ics holds the routine as a real series (RRULE, its week items not one by one);
// importing the package „Als Kopie“ gives two independent routines without a shared id – checking one leaves the other alone.
// Test data: `?routines=1` – rt-1 daily since Monday 2026-09-14 (KW 38), past days checked by chance, today (Friday 2026-10-09,
// KW 41) open. Errors: as in r13-s2.spec.ts, Chrome's „Failed to load resource“ lines for answers of the GitHub stand-in (and for
// requests aborted while „offline“) are expected; every other console error fails the test.

import type { Browser, Download, Page } from '@playwright/test';
import { strFromU8, unzipSync } from 'fflate';
import { readFileSync } from 'node:fs';

import { FakeGitHub } from '../fakes/githubFake';
import { expect, fixClock, freezeDevServer, gotoReady, test } from './fixtures';

const API = 'https://api.github.com/';
const SEED = '/?seed=42&weeks=6&cols=2&perCell=3&routines=1';
const TODAY = '2026-10-09';
const THURSDAY = '2026-10-08';
const W41 = '2026-W41';

interface Device {
  page: Page;
  errors: string[];
  /** While true, every request to the GitHub stand-in fails like a lost connection. */
  offline: boolean;
  /** Connection down (the browser says offline, the stand-in answers nothing) or back. No page loads while it is down. */
  setOffline(down: boolean): Promise<void>;
  close(): Promise<void>;
}

async function device(browser: Browser, baseURL: string | undefined, gh: FakeGitHub): Promise<Device> {
  const context = await browser.newContext({ baseURL, viewport: { width: 1440, height: 900 }, locale: 'de-AT', timezoneId: 'Europe/Vienna' });
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    if (/^Failed to load resource/.test(msg.text()) && msg.location().url.startsWith(API)) return; // expected API answers
    errors.push(`console.error: ${msg.text()}`);
  });
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  await freezeDevServer(page);
  await fixClock(page);
  const dev: Device = {
    page,
    errors,
    offline: false,
    setOffline: async (down) => {
      dev.offline = down;
      await context.setOffline(down);
    },
    close: () => context.close(),
  };
  await page.route(`${API}**`, async (route) => {
    if (dev.offline) return route.abort('internetdisconnected');
    const req = route.request();
    const r = gh.handle({ method: req.method(), url: req.url(), headers: req.headers(), body: req.postData() ?? undefined });
    await route.fulfill({ status: r.status, headers: r.headers, body: r.body });
  });
  return dev;
}

const rows = (page: Page, sid: string, week: string) => page.locator(`[data-tabscene="active"] [data-routinerows="${sid}|${week}"]`);
const dot = (page: Page, sid: string, date: string) => rows(page, sid, W41).locator(`[data-dot="${date}"]`);
const todayCheck = (page: Page, sid: string) => page.locator(`[data-tabscene="active"] [data-routinecheck="${sid}"]`);

/** All rows of an IndexedDB table of the app. */
async function stored<T>(page: Page, table: string): Promise<T[]> {
  return page.evaluate(async (name) => {
    const db = await new Promise<IDBDatabase>((ok, bad) => {
      const req = indexedDB.open('boardy');
      req.onsuccess = () => ok(req.result);
      req.onerror = () => bad(req.error);
    });
    const all = await new Promise<unknown[]>((ok) => {
      const r = db.transaction([name], 'readonly').objectStore(name).getAll();
      r.onsuccess = () => ok(r.result as unknown[]);
    });
    db.close();
    return all;
  }, table) as Promise<T[]>;
}

interface DayRow {
  id: string;
  seriesId: string;
  key: string;
  doneAt?: number;
}

interface ItemRow {
  id: string;
  week: string;
  recurrenceId?: string;
}

/** The routine's week items exist (created after the first render, in an idle moment): KW 38 to KW 49. */
async function routineReady(page: Page, sid = 'rt-1'): Promise<void> {
  await expect(todayCheck(page, sid)).toHaveCount(1);
  await expect.poll(async () => (await stored<ItemRow>(page, 'items')).filter((i) => i.recurrenceId === sid).length).toBe(12);
}

async function gotoSync(page: Page): Promise<void> {
  await page.goto('/sync');
  await expect(page.getByTestId('sync-state-label')).toBeVisible({ timeout: 60_000 });
}

async function connectGitHub(page: Page, token: string): Promise<void> {
  await expect(page.getByTestId('sync-state-label')).toHaveText('Nicht verbunden');
  await page.getByRole('button', { name: 'GitHub', exact: true }).click();
  await page.getByLabel('Repo', { exact: true }).fill('anna/kalender-sync');
  await page.getByLabel('Zugriffsschlüssel', { exact: true }).fill(token);
  await page.getByRole('button', { name: 'Verbinden', exact: true }).click();
}

/** „Jetzt abgleichen“ on the page „Sync & Geräte“, until the run reports back. */
async function syncNow(page: Page): Promise<void> {
  if (!/\/sync$/.test(page.url())) await gotoSync(page);
  await expect(page.getByTestId('sync-state-label')).toHaveText('Aktuell', { timeout: 30_000 });
  await page.getByRole('button', { name: 'Jetzt abgleichen' }).click();
  await expect(page.getByText(/^Abgeglichen · /).first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('sync-state-label')).toHaveText('Aktuell', { timeout: 30_000 });
}

/** Both devices sync (A, B, A) until `check` holds on both – a run can follow the week items a sync created. */
async function syncUntil(A: Device, B: Device, check: (page: Page) => Promise<boolean>): Promise<void> {
  await expect
    .poll(
      async () => {
        await syncNow(A.page);
        await syncNow(B.page);
        await syncNow(A.page);
        return (await check(A.page)) && (await check(B.page));
      },
      { timeout: 120_000, intervals: [500, 2_000, 5_000] },
    )
    .toBe(true);
}

test.describe('r13-w6 Routine auf zwei Geräten und im Paket', { tag: ['@desktop', '@einstellungen', '@board'] }, () => {
  test('ein Haken auf A erscheint als Punkt bei B; gleichzeitiges Abhaken desselben Tags ergibt einen Eintrag', async ({ browser, baseURL }) => {
    test.setTimeout(300_000);
    const gh = new FakeGitHub();
    const A = await device(browser, baseURL, gh);
    const B = await device(browser, baseURL, gh);

    // A: the routine on the board; Thursday open (the seed may have checked it: then take the check back)
    await gotoReady(A.page, SEED);
    await routineReady(A.page);
    if ((await dot(A.page, 'rt-1', THURSDAY).getAttribute('data-dotstate')) === 'done') await dot(A.page, 'rt-1', THURSDAY).click();
    await expect(dot(A.page, 'rt-1', THURSDAY)).toHaveAttribute('data-dotstate', 'missed');
    await expect(dot(A.page, 'rt-1', TODAY)).not.toHaveAttribute('data-dotstate', 'done');

    // A connects GitHub, B joins with the recovery key and takes the folder's state
    await gotoSync(A.page);
    await connectGitHub(A.page, gh.token);
    const code = (await A.page.getByTestId('sync-recovery-code').innerText()).trim();
    await A.page.getByRole('button', { name: 'Ich habe ihn sicher aufbewahrt' }).click();
    await expect(A.page.getByTestId('sync-state-label')).toHaveText('Aktuell');
    await gotoSync(B.page);
    await connectGitHub(B.page, gh.token);
    await B.page.getByTestId('sync-join-input').fill(code);
    await B.page.getByTestId('sync-join').getByRole('button', { name: 'Beitreten' }).click();
    const adopt = B.page.getByRole('button', { name: 'Stand aus dem Ordner übernehmen' });
    await expect(adopt.or(B.page.getByTestId('sync-state-label').filter({ hasText: 'Aktuell' })).first()).toBeVisible();
    if (await adopt.isVisible()) {
      await adopt.click();
      await B.page.getByRole('button', { name: 'Ja, übernehmen' }).click();
    }
    await expect(B.page.getByTestId('sync-state-label')).toHaveText('Aktuell');
    await gotoReady(B.page, '/');
    await routineReady(B.page);
    await expect(dot(B.page, 'rt-1', THURSDAY)).toHaveAttribute('data-dotstate', 'missed');

    // (1) A checks today → after the sync the point of today is checked on B's board
    await gotoReady(A.page, '/');
    await todayCheck(A.page, 'rt-1').click();
    await expect(dot(A.page, 'rt-1', TODAY)).toHaveAttribute('data-dotstate', 'done');
    const todayDone = async (page: Page) => (await stored<DayRow>(page, 'recurrence_days')).some((d) => d.id === `rt-1~${TODAY}` && d.doneAt !== undefined);
    await syncUntil(A, B, todayDone);
    await gotoReady(B.page, '/');
    await expect(dot(B.page, 'rt-1', TODAY)).toHaveAttribute('data-dotstate', 'done');

    // (2) the connection is down on both: both catch up Thursday at nearly the same time
    await gotoReady(A.page, '/');
    await gotoReady(B.page, '/');
    await A.setOffline(true);
    await B.setOffline(true);
    await dot(A.page, 'rt-1', THURSDAY).click();
    await dot(B.page, 'rt-1', THURSDAY).click();
    for (const page of [A.page, B.page]) await expect(dot(page, 'rt-1', THURSDAY)).toHaveAttribute('data-dotstate', 'done');
    const localA = (await stored<DayRow>(A.page, 'recurrence_days')).find((d) => d.key === THURSDAY);
    const localB = (await stored<DayRow>(B.page, 'recurrence_days')).find((d) => d.key === THURSDAY);
    expect(localA?.doneAt).toBeDefined();
    expect(localB?.doneAt).toBeDefined();
    await A.setOffline(false);
    await B.setOffline(false);
    const thursdayOf = async (page: Page) => (await stored<DayRow>(page, 'recurrence_days')).filter((d) => d.seriesId === 'rt-1' && d.key === THURSDAY);
    await syncUntil(A, B, async () => {
      const [a, b] = [await thursdayOf(A.page), await thursdayOf(B.page)];
      return a.length === 1 && b.length === 1 && a[0].doneAt !== undefined && a[0].doneAt === b[0].doneAt;
    });
    // one entry, the same on both; one week item per week on both
    const [a, b] = [await thursdayOf(A.page), await thursdayOf(B.page)];
    expect(a).toEqual(b);
    expect(a.map((d) => d.id)).toEqual([`rt-1~${THURSDAY}`]);
    for (const page of [A.page, B.page]) {
      const weeks = (await stored<ItemRow>(page, 'items')).filter((i) => i.recurrenceId === 'rt-1').map((i) => i.week);
      expect(new Set(weeks).size).toBe(weeks.length);
      await gotoReady(page, '/');
      await expect(dot(page, 'rt-1', THURSDAY)).toHaveAttribute('data-dotstate', 'done');
    }

    expect(A.errors).toEqual([]);
    expect(B.errors).toEqual([]);
    await A.close();
    await B.close();
  });

  test('Paket: kalender.ics mit echter Serie; Import „Als Kopie“ ergibt zwei unabhängige Routinen ohne gemeinsame Id', async ({ page }) => {
    test.setTimeout(150_000);
    await gotoReady(page, SEED);
    await routineReady(page);
    await gotoReady(page, '/settings');
    const [download] = (await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Alles als ZIP exportieren: Herunterladen' }).click()])) as [Download, unknown];
    const bytes = new Uint8Array(readFileSync(await download.path()));
    const ics = strFromU8(unzipSync(bytes)['kalender.ics']);
    expect(ics).toContain('\r\nUID:rt-1@boardy\r\n');
    expect(ics).toContain('\r\nRRULE:FREQ=DAILY\r\n');
    expect(ics).toContain('\r\nDTSTART;VALUE=DATE:20260914\r\n');
    expect(ics).not.toContain('UID:rt-1~'); // the week items are not single events

    // import the same package „Als Kopie“
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Importieren: ZIP, JSON oder Markdown' }).click()]);
    await chooser.setFiles({ name: 'paket-2026-10-09.zip', mimeType: 'application/zip', buffer: Buffer.from(bytes) });
    const block = page.getByTestId('import-summary');
    await block.getByRole('button', { name: 'Art des Imports: Als Kopie' }).click();
    await expect(block.getByRole('button', { name: 'Art des Imports: Als Kopie' })).toHaveAttribute('aria-pressed', 'true');
    await block.getByRole('button', { name: 'Importieren', exact: true }).click();
    await expect(block).toHaveCount(0);

    // two routines, no id in common: rules, day entries, week items
    const rules = await stored<{ id: string; seriesId: string }>(page, 'recurrences');
    expect(rules).toHaveLength(2);
    const copy = rules.find((r) => r.seriesId !== 'rt-1')!.seriesId;
    expect(new Set(rules.map((r) => r.id)).size).toBe(2);
    const days = await stored<DayRow>(page, 'recurrence_days');
    const own = days.filter((d) => d.seriesId === 'rt-1');
    const copied = days.filter((d) => d.seriesId === copy);
    expect(copied.length).toBe(own.length);
    expect(copied.every((d) => d.id === `${copy}~${d.key}`)).toBe(true);
    expect(own.some((d) => copied.some((c) => c.id === d.id))).toBe(false);
    await gotoReady(page, '/');
    await routineReady(page, copy);
    const items = await stored<ItemRow>(page, 'items');
    const ownItems = items.filter((i) => i.recurrenceId === 'rt-1').map((i) => i.id);
    const copyItems = items.filter((i) => i.recurrenceId === copy).map((i) => i.id);
    expect(copyItems).toHaveLength(ownItems.length);
    expect(copyItems.filter((id) => ownItems.includes(id))).toEqual([]);

    // independent: today checked on the copy, the original stays open
    await todayCheck(page, copy).click();
    await expect.poll(async () => (await stored<DayRow>(page, 'recurrence_days')).find((d) => d.id === `${copy}~${TODAY}`)?.doneAt).toBeDefined();
    expect((await stored<DayRow>(page, 'recurrence_days')).find((d) => d.id === `rt-1~${TODAY}`)?.doneAt).toBeUndefined();
    await expect(rows(page, copy, W41).locator(`[data-dot="${TODAY}"]`)).toHaveAttribute('data-dotstate', 'done');
    await expect(dot(page, 'rt-1', TODAY)).not.toHaveAttribute('data-dotstate', 'done');
  });
});
