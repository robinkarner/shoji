// Los 1.1-W Paket W2 – „Ordner auf diesem Server“ (Anforderungen 3, 4, 7c, 8). Der Test startet den echten Pi-Server
// (scripts/pi-server.mjs) selbst: mit der Testfassung (.werkstatt/export-test/<ordner>, gebaut vom Global-Setup) als App und
// einem frischen Datenordner unter .werkstatt/pi-test/ (je Lauf und Worker eigen, nie außerhalb des Repos, CLAUDE.md §8; stop()
// entfernt ihn), auf Port 8112 + parallelIndex (so stört ein zweiter Worker nicht).
// Geprüft: (1) zwei Browser-Kontexte wählen „Ordner auf diesem Server“ (kein Formular, keine Adresse, kein Login): A legt an
// und zeigt den Wiederherstellungsschlüssel, B tritt bei und sieht A's Änderung, B ändert, A sieht es; jede Anfrage an /sync/
// geht an dieselbe Adresse und ohne Authorization; im Datenordner nur Verschlüsseltes (kein Klartext, kein Schlüssel); SIGTERM
// beendet den Server sauber. (2) Auf der Testfassung 8087 (kein Ordner: die Probe PROPFIND /sync/ bekommt kein 207) fehlt die
// Zeile. (3) 820 px (ipad) und 390 px (mobile): Zeile, Erklärung und Knöpfe lesbar, Touch-Ziele ≥ 44 px, nichts ragt über den Rand.
// Fehlerpolitik wie r13-s2.spec.ts: Seitenfehler und console.error lassen den Test scheitern – ausgenommen allein Chromes
// Netzwerkzeilen „Failed to load resource“ für Antworten des Ordners unter /sync/ (404 für einen noch fehlenden Ordner, 409 vor
// dem Anlegen eines Unterordners, 412 eines bedingten Schreibens): erwartete Antworten des Protokolls, keine Fehler der App.

import { type ChildProcess, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';

import type { Browser, Page } from '@playwright/test';

import { expect, fixClock, freezeDevServer, gotoReady, test } from './fixtures';
import { expectLesbar, expectTouchZiel } from './lesbarkeit';

const REPO = join(__dirname, '..', '..');
const ROW = 'Ordner auf diesem Server';
const ROW_HINT = 'Ohne Konto, direkt auf dem Server dieser Seite';
const PANEL_BODY = 'Der Abgleich-Ordner liegt auf dem Server, von dem diese Seite kommt – kein Konto, kein Passwort.';
const PANEL_HINT = /^Shoji legt dort nur Verschlüsseltes ab\./;

interface PiServer {
  url: string;
  daten: string;
  stop(): Promise<void>;
}

/** The test build the global setup made (pointer .werkstatt/export-test/aktuell.json). */
function testBuild(): string {
  const base = join(REPO, '.werkstatt', 'export-test');
  const pointer = JSON.parse(readFileSync(join(base, 'aktuell.json'), 'utf8')) as { ordner: string };
  return join(base, pointer.ordner);
}

/** Starts scripts/pi-server.mjs as on the Pi; resolves once it printed its start lines. stop() sends SIGTERM and checks the clean end. */
async function startPiServer(extra: string[] = []): Promise<PiServer> {
  const port = 8112 + test.info().parallelIndex;
  const runs = join(REPO, '.werkstatt', 'pi-test');
  mkdirSync(runs, { recursive: true });
  const daten = mkdtempSync(join(runs, `daten-w${test.info().parallelIndex}-`));
  const child: ChildProcess = spawn(process.execPath, [join(REPO, 'scripts', 'pi-server.mjs'), '--app', testBuild(), '--daten', daten, '--port', String(port), ...extra], { stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  child.stdout!.on('data', (c: Buffer) => (out += c.toString('utf8')));
  child.stderr!.on('data', (c: Buffer) => (out += c.toString('utf8')));
  const exit = new Promise<number | null>((ok) => child.on('exit', (code) => ok(code)));
  const started = await Promise.race([
    new Promise<boolean>((ok) => child.stdout!.on('data', () => out.includes('Beenden:') && ok(true))),
    exit.then(() => false),
    new Promise<boolean>((ok) => setTimeout(() => ok(false), 15_000)),
  ]);
  if (!started) {
    child.kill('SIGKILL');
    rmSync(daten, { recursive: true, force: true });
    throw new Error(`Pi-Server startete nicht: ${out}`);
  }
  expect(out).toContain(`Shoji-Server läuft auf http://127.0.0.1:${port}`);
  return {
    url: `http://127.0.0.1:${port}`,
    daten,
    stop: async () => {
      child.kill('SIGTERM');
      const code = await exit;
      rmSync(daten, { recursive: true, force: true });
      // the server's own lines (start, „WebDAV: … → <code>“ of a failed request) next to the trace of a red case
      await test.info().attach('pi-server.log', { body: out, contentType: 'text/plain' });
      // Windows has no SIGTERM for a child: kill() ends it at once (no handler, no exit code)
      if (process.platform !== 'win32') {
        expect(code, out).toBe(0);
        expect(out).toContain('Shoji-Server beendet.');
      }
    },
  };
}

interface FolderRequest {
  method: string;
  origin: string;
  auth: boolean;
}

interface Device {
  page: Page;
  errors: string[];
  /** Every request to /sync/ so far: method, origin and whether it carried an Authorization header (allHeaders: headers() leaves it out). */
  folder(): Promise<FolderRequest[]>;
  close(): Promise<void>;
}

/** A device: own context (own IndexedDB) on the server's address, clock and dev client as in fixtures.ts. */
async function device(browser: Browser, baseURL: string, viewport: { width: number; height: number }, touch = false, dark = false): Promise<Device> {
  const context = await browser.newContext({ baseURL, viewport, hasTouch: touch, isMobile: touch, locale: 'de-AT', timezoneId: 'Europe/Vienna', colorScheme: dark ? 'dark' : 'light' });
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const page = await context.newPage();
  const errors: string[] = [];
  const folder: Promise<FolderRequest>[] = [];
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    if (/^Failed to load resource/.test(msg.text()) && new URL(msg.location().url, baseURL).pathname.startsWith('/sync/')) return; // expected answers of the folder
    errors.push(`console.error: ${msg.text()}`);
  });
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('request', (req) => {
    const url = new URL(req.url());
    if (url.pathname.startsWith('/sync/')) folder.push(req.allHeaders().then((h) => ({ method: req.method(), origin: url.origin, auth: 'authorization' in h })));
  });
  await freezeDevServer(page);
  await fixClock(page);
  return { page, errors, folder: () => Promise.all(folder), close: () => context.close() };
}

async function gotoSync(page: Page): Promise<void> {
  await page.goto('/sync');
  await expect(page.getByTestId('sync-state-label')).toBeVisible({ timeout: 60_000 });
}

/** The row → its explanation → „Verbinden“. */
async function connectServerFolder(page: Page, touch = false): Promise<void> {
  await expect(page.getByTestId('sync-state-label')).toHaveText('Nicht verbunden');
  const row = page.getByRole('button', { name: ROW, exact: true });
  await (touch ? row.tap() : row.click());
  const panel = page.getByTestId('sync-server');
  await expect(panel.getByText(PANEL_BODY)).toBeVisible();
  const connect = panel.getByRole('button', { name: 'Verbinden', exact: true });
  await (touch ? connect.tap() : connect.click());
}

const columnName = (page: Page, i: number) => page.getByRole('textbox', { name: 'Spaltenname' }).nth(i);

async function renameColumn(page: Page, i: number, name: string): Promise<void> {
  await columnName(page, i).fill(name);
  await columnName(page, i).press('Enter');
}

/** Every file under the data folder (without the server's own .shoji-server), relative path → content. */
function filesOf(root: string, dir = ''): Map<string, string> {
  const out = new Map<string, string>();
  for (const name of readdirSync(join(root, dir))) {
    if (!dir && name === '.shoji-server') continue;
    const rel = dir ? `${dir}/${name}` : name;
    if (statSync(join(root, rel)).isDirectory()) for (const [k, v] of filesOf(root, rel)) out.set(k, v);
    else out.set(rel, readFileSync(join(root, rel), 'utf8'));
  }
  return out;
}

const overflowOf = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test.describe('W2 Ordner auf diesem Server', { tag: ['@desktop', '@einstellungen'] }, () => {
  test('zwei Kontexte gleichen über den Ordner des Pi-Servers ab; gleiche Adresse, kein Login, nur Verschlüsseltes im Datenordner', async ({ browser }) => {
    test.setTimeout(240_000);
    const pi = await startPiServer();
    const A = await device(browser, pi.url, { width: 1440, height: 900 });
    const B = await device(browser, pi.url, { width: 1440, height: 900 });
    try {
      // A: a recognizable change, then the page, the row first in the list, connect without a form
      await gotoReady(A.page, '/settings');
      await renameColumn(A.page, 0, 'Probe A');
      await A.page.getByRole('button', { name: 'Sync & Geräte öffnen' }).click();
      await expect(A.page).toHaveURL(/\/sync$/);
      const rows = A.page.getByRole('list', { name: 'Speicherorte' }).getByRole('button');
      await expect(rows.first()).toHaveAccessibleName(ROW);
      await expect(A.page.getByText(ROW_HINT)).toBeVisible();
      await connectServerFolder(A.page);
      await expect(A.page.getByTestId('sync-server').getByRole('textbox')).toHaveCount(0); // nothing to type
      const keyBlock = A.page.getByTestId('sync-recovery-key');
      await expect(keyBlock).toBeVisible();
      const code = (await A.page.getByTestId('sync-recovery-code').innerText()).trim();
      await keyBlock.getByRole('button', { name: 'Ich habe ihn sicher aufbewahrt' }).click();
      await expect(A.page.getByTestId('sync-state-label')).toHaveText('Aktuell');
      await expect(A.page.getByText(ROW, { exact: true })).toBeVisible(); // „Anbieter“
      await expect(A.page.getByText('/sync/shoji', { exact: true })).toBeVisible(); // „Ort“
      expect([...filesOf(pi.daten).keys()]).toEqual(expect.arrayContaining(['shoji/manifest.json']));

      // B: own context, same address, the same row, joins with the key
      await gotoSync(B.page);
      await connectServerFolder(B.page);
      const join = B.page.getByTestId('sync-join');
      await expect(join).toBeVisible();
      await B.page.getByTestId('sync-join-input').fill(code);
      await join.getByRole('button', { name: 'Beitreten' }).click();
      const adopt = B.page.getByRole('button', { name: 'Stand aus dem Ordner übernehmen' });
      await expect(adopt.or(B.page.getByTestId('sync-state-label').filter({ hasText: 'Aktuell' })).first()).toBeVisible();
      if (await adopt.isVisible()) {
        await adopt.click();
        await B.page.getByRole('button', { name: 'Ja, übernehmen' }).click();
      }
      await expect(B.page.getByTestId('sync-state-label')).toHaveText('Aktuell');
      await gotoReady(B.page, '/settings');
      await expect(columnName(B.page, 0)).toHaveValue('Probe A', { timeout: 15_000 });

      // B changes, A gets it with „Jetzt abgleichen“
      await renameColumn(B.page, 1, 'Probe B');
      await B.page.getByRole('button', { name: 'Sync & Geräte öffnen' }).click();
      await B.page.getByRole('button', { name: 'Jetzt abgleichen' }).click();
      await expect(B.page.getByText(/hochgeladen/).first()).toBeVisible();
      await A.page.getByRole('button', { name: 'Jetzt abgleichen' }).click();
      await expect(A.page.getByTestId('sync-state-label')).toHaveText('Aktuell');
      await gotoReady(A.page, '/settings');
      await expect(columnName(A.page, 1)).toHaveValue('Probe B', { timeout: 15_000 });

      // the folder: same address, never a login; written with PUT, only encrypted in the data folder
      for (const d of [A, B]) {
        const sent = await d.folder();
        expect(sent.length).toBeGreaterThan(0);
        expect(sent.filter((r) => r.origin !== pi.url || r.auth)).toEqual([]);
        expect(sent.some((r) => r.method === 'PUT')).toBe(true);
      }
      const files = filesOf(pi.daten);
      expect([...files.keys()].some((p) => p.startsWith('shoji/log/'))).toBe(true);
      const all = JSON.stringify([...files]);
      for (const secret of ['Probe A', 'Probe B', code, code.replace(/-/g, '')]) expect(all).not.toContain(secret);
      expect(A.errors).toEqual([]);
      expect(B.errors).toEqual([]);
    } finally {
      await A.close();
      await B.close();
      await pi.stop();
    }
  });

  test('Anforderung 4: eine Seite anderer Herkunft (wie 1.0.10 auf 8082) nutzt denselben Ordner mit voller Adresse und beliebigem Login über --cors', async ({ browser, baseURL }) => {
    // the WebDAV client of 1.0.10 (webdav.ts, fileStore.ts, connections.ts, http.web.ts) is the one of the base commit; the test
    // build at 8087 takes the same path for a full address with a login
    test.setTimeout(240_000);
    const origin = new URL(baseURL!).origin;
    const pi = await startPiServer(['--cors', origin]);
    const old = await device(browser, origin, { width: 1440, height: 900 });
    const pi1 = await device(browser, pi.url, { width: 1440, height: 900 });
    try {
      await gotoReady(old.page, '/settings');
      await renameColumn(old.page, 0, 'Probe alt');
      await old.page.getByRole('button', { name: 'Sync & Geräte öffnen' }).click();
      await expect(old.page.getByTestId('sync-state-label')).toHaveText('Nicht verbunden');
      await expect(old.page.getByRole('button', { name: ROW, exact: true })).toHaveCount(0);
      await old.page.getByRole('button', { name: 'Nextcloud / WebDAV', exact: true }).click();
      await old.page.getByLabel('WebDAV-Adresse', { exact: true }).fill(`${pi.url}/sync/`);
      await old.page.getByLabel('Benutzer', { exact: true }).fill('egal');
      await old.page.getByLabel('App-Passwort', { exact: true }).fill('egal');
      await old.page.getByRole('button', { name: 'Verbinden', exact: true }).click();
      const keyBlock = old.page.getByTestId('sync-recovery-key');
      await expect(keyBlock).toBeVisible();
      const code = (await old.page.getByTestId('sync-recovery-code').innerText()).trim();
      await keyBlock.getByRole('button', { name: 'Ich habe ihn sicher aufbewahrt' }).click();
      await expect(old.page.getByTestId('sync-state-label')).toHaveText('Aktuell');
      // to the Pi: always with the login (the server ignores it); a CORS preflight (OPTIONS) carries none by its rules
      const toPi = (await old.folder()).filter((r) => r.origin === pi.url && r.method !== 'OPTIONS');
      expect(toPi.length).toBeGreaterThan(0);
      expect(toPi.filter((r) => !r.auth)).toEqual([]);

      // the new version on the Pi's own address joins the same folder through its row
      await gotoSync(pi1.page);
      await connectServerFolder(pi1.page);
      await pi1.page.getByTestId('sync-join-input').fill(code);
      await pi1.page.getByTestId('sync-join').getByRole('button', { name: 'Beitreten' }).click();
      const adopt = pi1.page.getByRole('button', { name: 'Stand aus dem Ordner übernehmen' });
      await expect(adopt.or(pi1.page.getByTestId('sync-state-label').filter({ hasText: 'Aktuell' })).first()).toBeVisible();
      if (await adopt.isVisible()) {
        await adopt.click();
        await pi1.page.getByRole('button', { name: 'Ja, übernehmen' }).click();
      }
      await expect(pi1.page.getByTestId('sync-state-label')).toHaveText('Aktuell');
      await gotoReady(pi1.page, '/settings');
      await expect(columnName(pi1.page, 0)).toHaveValue('Probe alt', { timeout: 15_000 });
      expect(old.errors).toEqual([]);
      expect(pi1.errors).toEqual([]);
    } finally {
      await old.close();
      await pi1.close();
      await pi.stop();
    }
  });

  test('Testfassung ohne Ordner (8087): die Probe bekommt kein 207, die Zeile fehlt', async ({ page }) => {
    const probe = page.waitForResponse((r) => r.request().method() === 'PROPFIND' && new URL(r.url()).pathname === '/sync/');
    await page.goto('/sync');
    expect((await probe).status()).not.toBe(207);
    await expect(page.getByTestId('sync-state-label')).toHaveText('Nicht verbunden', { timeout: 60_000 });
    await expect(page.getByRole('button', { name: 'GitHub', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: ROW, exact: true })).toHaveCount(0);
  });
});

/** 820 px and 390 px at the touch: the row, the explanation and its buttons readable, touch targets ≥ 44 px, nothing over the edge. */
async function touchCase(browser: Browser, viewport: { width: number; height: number }): Promise<void> {
  test.setTimeout(150_000);
  const pi = await startPiServer();
  const A = await device(browser, pi.url, viewport, true);
  try {
    await gotoSync(A.page);
    const row = A.page.getByRole('button', { name: ROW, exact: true });
    await expect(row).toBeVisible();
    await expectTouchZiel(row, 44, { name: 'Zeile „Ordner auf diesem Server“' });
    await expectLesbar(A.page.getByText(ROW_HINT, { exact: true }), { name: 'Hinweis der Zeile' });
    expect(await overflowOf(A.page)).toBeLessThanOrEqual(0);
    await row.tap();
    const panel = A.page.getByTestId('sync-server');
    await expectLesbar(panel.getByText(PANEL_BODY, { exact: true }), { name: 'Erklärung' });
    await expectLesbar(panel.getByText(PANEL_HINT), { name: 'Hinweis der Erklärung' });
    for (const name of ['Verbinden', 'Abbrechen']) await expectTouchZiel(panel.getByRole('button', { name, exact: true }), 44, { name });
    expect(await overflowOf(A.page)).toBeLessThanOrEqual(0);
    await panel.getByRole('button', { name: 'Verbinden', exact: true }).tap();
    await A.page.getByRole('button', { name: 'Ich habe ihn sicher aufbewahrt' }).tap();
    await expect(A.page.getByTestId('sync-state-label')).toHaveText('Aktuell');
    await expectLesbar(A.page.getByText(ROW, { exact: true }), { name: 'Anbieter' });
    expect(await overflowOf(A.page)).toBeLessThanOrEqual(0);
    expect(A.errors).toEqual([]);
  } finally {
    await A.close();
    await pi.stop();
  }
}

test.describe('W2 Ordner auf diesem Server am iPad', { tag: ['@ipad', '@einstellungen'] }, () => {
  test('820 px: Zeile und Erklärung lesbar, Tasten mindestens 44 px', async ({ browser }) => {
    await touchCase(browser, { width: 820, height: 1180 });
  });
});

test.describe('W2 Ordner auf diesem Server am Handy', { tag: ['@mobile', '@einstellungen'] }, () => {
  test('390 px: Zeile und Erklärung lesbar, Tasten mindestens 44 px', async ({ browser }) => {
    await touchCase(browser, { width: 390, height: 844 });
  });
});
