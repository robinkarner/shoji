// Paket r13-s2 – „Sync & Geräte“ mit GitHub im Browser (Anforderungen 1, 2, 4 bis 6, 9; grobe Kriterien a bis c). GitHub wird
// über page.route nachgestellt (tests/fakes/githubFake.ts: Contents-API nach der Doku, ETags, bedingtes Schreiben, CORS). Die
// App läuft dabei vollständig im Browser: echter fetch, echtes AES-GCM über expo-crypto/WebCrypto, Schlüsselablage IndexedDB.
// Geprüft: (1) Gerät A verbindet GitHub (Seite statt Abschnitt, Formular mit Hilfe), legt verschlüsselt an, zeigt den
// Wiederherstellungsschlüssel; Gerät B (eigener Browser-Kontext) verbindet dasselbe Repo, tritt mit dem Schlüssel bei; die
// Änderungen beider Seiten kommen an; ein Abgleich ohne Neues lädt keine Datei neu (nur Auflistungen, beantwortet mit 304);
// im Repo kein Klartext, kein Zugriffsschlüssel, kein Wiederherstellungsschlüssel; das Wolken-Zeichen am Avatar. (2) Trennen
// (Daten im Repo bleiben) und eine abgelaufene Anmeldung („Aktion nötig“, „Verbindung erneuern“). (3) Handy 390 px: Seite
// bedienbar, nichts ragt über den Rand, Tasten ≥ 44 px. (4) r13-su2: offline geändert → „Offline · 1 Änderung noch nicht
// hochgeladen“, wieder online sofort „Aktuell“ (desktop, 390 px, 820 px; am Touch ganz lesbar). (5) R13-SU2-B2: der eigene
// Snapshot im verschlüsselten Arbeitsbereich abgerissen – der Abgleich läuft weiter, der Hinweis steht in Worten da (ebenso).
// Fehlerpolitik: Seitenfehler und console.error lassen den Test scheitern wie in fixtures.ts – ausgenommen allein Chromes
// Netzwerkzeilen „Failed to load resource“ für Antworten des nachgestellten GitHub (404 für einen noch fehlenden Ordner, 401
// der abgelaufenen Anmeldung, 409/422 eines bedingten Schreibens): Das sind erwartete Antworten der API, keine Fehler der App.
// Darum erzeugt der Test seine Seiten selbst (wie das zweite Gerät in r13-s1.spec.ts) statt über die page-Fixture.

import type { Browser, Page } from '@playwright/test';

import { FakeGitHub } from '../fakes/githubFake';
import { expect, fixClock, freezeDevServer, gotoReady, test } from './fixtures';
import { expectLesbar } from './lesbarkeit';

const API = 'https://api.github.com/';

interface Device {
  page: Page;
  errors: string[];
  close(): Promise<void>;
}

/** A device: own context (own IndexedDB), the GitHub stand-in behind page.route, clock and dev server as in fixtures.ts. */
async function device(browser: Browser, baseURL: string | undefined, gh: FakeGitHub, viewport: { width: number; height: number }, touch = false, net?: { down: boolean }): Promise<Device> {
  const context = await browser.newContext({ baseURL, viewport, hasTouch: touch, isMobile: touch, locale: 'de-AT', timezoneId: 'Europe/Vienna' });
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
  await page.route(`${API}**`, async (route) => {
    // r13-su2: no network – a routed request does not care for setOffline, so it fails here
    if (net?.down) return route.abort('internetdisconnected');
    const req = route.request();
    const r = gh.handle({ method: req.method(), url: req.url(), headers: req.headers(), body: req.postData() ?? undefined });
    await route.fulfill({ status: r.status, headers: r.headers, body: r.body });
  });
  return { page, errors, close: () => context.close() };
}

/** Opens „Sync & Geräte“ directly (waitReady of fixtures.ts looks for texts of the views and the settings). */
async function gotoSync(page: Page): Promise<void> {
  await page.goto('/sync');
  await expect(page.getByTestId('sync-state-label')).toBeVisible({ timeout: 60_000 });
}

/** „Sync & Geräte“ → GitHub → Repo und Schlüssel → Verbinden. */
async function connectGitHub(page: Page, token: string): Promise<void> {
  await expect(page.getByTestId('sync-state-label')).toHaveText('Nicht verbunden');
  await page.getByRole('button', { name: 'GitHub', exact: true }).click();
  await expect(page.getByText(/Fine-grained tokens/)).toBeVisible();
  await page.getByLabel('Repo', { exact: true }).fill('anna/kalender-sync');
  await page.getByLabel('Zugriffsschlüssel', { exact: true }).fill(token);
  await page.getByRole('button', { name: 'Verbinden', exact: true }).click();
}

const columnName = (page: Page, i: number) => page.getByRole('textbox', { name: 'Spaltenname' }).nth(i);

async function renameColumn(page: Page, i: number, name: string): Promise<void> {
  await columnName(page, i).fill(name);
  await columnName(page, i).press('Enter');
}

test.describe('r13-s2 Sync & Geräte über GitHub', { tag: ['@desktop', '@einstellungen'] }, () => {
  test('zwei Kontexte gleichen über das nachgestellte GitHub ab; unveränderte Dateien werden nicht neu geladen; kein Geheimnis im Repo', async ({ browser, baseURL }) => {
    test.setTimeout(240_000);
    const gh = new FakeGitHub();
    gh.put('README.md', 'Mein Repo'); // a foreign file stays untouched
    const A = await device(browser, baseURL, gh, { width: 1440, height: 900 });
    const B = await device(browser, baseURL, gh, { width: 1440, height: 900 });

    // A: a recognizable change, then from the settings row to the page and connect
    await gotoReady(A.page, '/settings');
    await renameColumn(A.page, 0, 'Probe A');
    await A.page.getByRole('button', { name: 'Sync & Geräte öffnen' }).click();
    await expect(A.page).toHaveURL(/\/sync$/);
    // r13-s3a (A12, Robin's order „OneDrive und Dropbox vor Google“): iCloud stays „bald“; OneDrive, Dropbox and Google Drive are
    // rows of their own – without a client id (no init hook here) „noch nicht freigeschaltet“
    await expect(A.page.getByRole('button', { name: 'iCloud – bald' })).toHaveAttribute('aria-disabled', 'true');
    for (const off of ['OneDrive', 'Dropbox', 'Google Drive']) await expect(A.page.getByRole('button', { name: `${off} – noch nicht freigeschaltet` })).toBeVisible();
    await connectGitHub(A.page, gh.token);
    const keyBlock = A.page.getByTestId('sync-recovery-key');
    await expect(keyBlock).toBeVisible();
    const code = (await A.page.getByTestId('sync-recovery-code').innerText()).trim();
    expect(code).toMatch(/^([0-9A-HJKMNP-TV-Z]{4}-){8}[0-9A-HJKMNP-TV-Z]{4}$/);
    await keyBlock.getByRole('button', { name: 'Ich habe ihn sicher aufbewahrt' }).click();
    await expect(A.page.getByTestId('sync-state-label')).toHaveText('Aktuell');
    // r13-sic2 requirement 7 (L-78: was the old name): a new connection's default folder is „shoji“
    await expect(A.page.getByText('anna/kalender-sync › shoji', { exact: true })).toBeVisible();
    await expect(A.page.getByText(/^Chrome · (Windows|macOS|Linux) · Web · zuletzt .* · dieses Gerät$/)).toBeVisible();

    // the repo: workspace files under shoji/ (the form's default folder), the foreign file untouched, one commit per write with the device name
    expect([...gh.files.keys()].sort()).toEqual(expect.arrayContaining(['README.md', 'shoji/manifest.json']));
    expect([...gh.files.keys()].some((p) => p.startsWith('shoji/log/'))).toBe(true);
    // r13-sic2 requirement 5: the page shows the workspace shortened (the manifest's id) and the number of items
    const workspaceId = (JSON.parse(gh.files.get('shoji/manifest.json')!.text) as { workspaceId: string }).workspaceId;
    await expect(A.page.getByTestId('sync-workspace')).toContainText(new RegExp(`${workspaceId.slice(0, 8)}… · \\d+ Elemente?`));
    await expect(A.page.getByTestId('sync-workspace')).not.toContainText(workspaceId);
    expect(gh.files.get('README.md')!.text).toBe('Mein Repo');
    expect(new Set(gh.commits).size).toBe(1); // the device name depends on the test machine (Windows locally, Linux in CI)
    expect(gh.commits[0]).toMatch(/^Shoji: Chrome · (Windows|macOS|Linux)$/);

    // B: own context, same repo, joins with the key; same seed on both → maybe the choice, then adopt
    await gotoSync(B.page);
    await connectGitHub(B.page, gh.token);
    const join = B.page.getByTestId('sync-join');
    await expect(join).toBeVisible();
    await B.page.getByTestId('sync-join-input').fill(code.toLowerCase().replace(/-/g, ' '));
    await join.getByRole('button', { name: 'Beitreten' }).click();
    const adopt = B.page.getByRole('button', { name: 'Stand aus dem Ordner übernehmen' });
    await expect(adopt.or(B.page.getByTestId('sync-state-label').filter({ hasText: 'Aktuell' })).first()).toBeVisible();
    if (await adopt.isVisible()) {
      await adopt.click();
      await B.page.getByRole('button', { name: 'Ja, übernehmen' }).click();
    }
    await expect(B.page.getByTestId('sync-state-label')).toHaveText('Aktuell');
    await expect(B.page.getByText(/^Chrome · (Windows|macOS|Linux) · Web · zuletzt .*$/)).toHaveCount(2); // both devices listed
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

    // grobes Kriterium (a): a run without news loads no file again – only listings, answered with 304
    await A.page.getByRole('button', { name: 'Sync & Geräte öffnen' }).click();
    await A.page.getByRole('button', { name: 'Jetzt abgleichen' }).click();
    await expect(A.page.getByTestId('sync-state-label')).toHaveText('Aktuell');
    const from = gh.log.length;
    await A.page.getByRole('button', { name: 'Jetzt abgleichen' }).click();
    await expect(A.page.getByText(/alles aktuell/).first()).toBeVisible();
    const after = gh.log.slice(from);
    expect(after.filter((l) => /\/shoji\/(log|snapshot|devices)\/.+\.(json|jsonl)$/.test(l))).toEqual([]);
    expect(after.filter((l) => !l.startsWith('GET'))).toEqual([]);

    // grobes Kriterium (b): no plain text, no access token, no recovery key in the repo
    const repo = JSON.stringify([...gh.files]);
    for (const secret of ['Probe A', 'Probe B', gh.token, code, code.replace(/-/g, '')]) expect(repo).not.toContain(secret);

    // the cloud at the avatar shows the state in every view
    await gotoReady(A.page, '/');
    await expect(A.page.getByRole('button', { name: /^Konto und Einstellungen \(Robin\) · Sync: Aktuell$/ })).toBeVisible();
    await expect(A.page.getByTestId('sync-badge')).toHaveAttribute('data-syncstate', 'current');
    await A.page.getByRole('button', { name: /^Konto und Einstellungen/ }).click();
    await A.page.getByRole('menuitem', { name: 'Sync & Geräte – Aktuell' }).click();
    await expect(A.page).toHaveURL(/\/sync$/);

    expect(A.errors).toEqual([]);
    expect(B.errors).toEqual([]);
    await A.close();
    await B.close();
  });

  test('Trennen lässt die Daten im Repo; eine abgelaufene Anmeldung heißt „Aktion nötig“ und wird mit neuem Schlüssel erneuert', async ({ browser, baseURL }) => {
    test.setTimeout(180_000);
    const gh = new FakeGitHub();
    const A = await device(browser, baseURL, gh, { width: 1440, height: 900 });
    await gotoSync(A.page);
    await connectGitHub(A.page, gh.token);
    await A.page.getByRole('button', { name: 'Ich habe ihn sicher aufbewahrt' }).click();
    await expect(A.page.getByTestId('sync-state-label')).toHaveText('Aktuell');

    // the login expires (token revoked or replaced at GitHub)
    gh.token = 'github_pat_neu';
    await A.page.getByRole('button', { name: 'Jetzt abgleichen' }).click();
    await expect(A.page.getByTestId('sync-state-label')).toHaveText('Aktion nötig');
    await expect(A.page.getByTestId('sync-error')).toHaveText('Die Anmeldung bei GitHub ist abgelaufen oder ungültig. Bitte die Verbindung erneuern.');
    await A.page.getByRole('button', { name: 'Verbindung erneuern' }).click();
    await expect(A.page.getByLabel('Repo', { exact: true })).toHaveCount(0); // place fixed, only the token
    await A.page.getByLabel('Zugriffsschlüssel', { exact: true }).fill('github_pat_neu');
    await A.page.getByRole('button', { name: 'Erneuern', exact: true }).click();
    await expect(A.page.getByTestId('sync-state-label')).toHaveText('Aktuell');
    await expect(A.page.getByTestId('sync-choice')).toHaveCount(0);

    // Trennen: one question, the data in the repo stay, the page offers the providers again
    const files = [...gh.files.keys()].sort();
    await A.page.getByRole('button', { name: 'Trennen …' }).click();
    await expect(A.page.getByText(/Die Daten in der Cloud bleiben/)).toBeVisible();
    await A.page.keyboard.press('Escape'); // Esc closes the question, the page stays
    await expect(A.page.getByTestId('sync-disconnect')).toHaveCount(0);
    await expect(A.page).toHaveURL(/\/sync$/);
    await A.page.getByRole('button', { name: 'Trennen …' }).click();
    await A.page.getByRole('button', { name: 'Ja, trennen' }).click();
    await expect(A.page.getByTestId('sync-state-label')).toHaveText('Nicht verbunden');
    await expect(A.page.getByRole('button', { name: 'GitHub', exact: true })).toBeVisible();
    expect([...gh.files.keys()].sort()).toEqual(files);
    // the access token is gone from this device: the key store holds no connection any more
    const stored = await A.page.evaluate(
      () =>
        new Promise<string>((resolve) => {
          const req = indexedDB.open('boardy-keys');
          req.onsuccess = () => {
            const all = req.result.transaction('keys').objectStore('keys').getAllKeys();
            all.onsuccess = () => resolve(JSON.stringify(all.result));
          };
        }),
    );
    expect(stored).not.toContain('secret:connection');
    expect(A.errors).toEqual([]);
    await A.close();
  });
});

/**
 * r13-su2 (requirement 2, 3): a change made offline – its run (5 s later) cannot send it: „Offline · 1 Änderung noch nicht
 * hochgeladen“ (calm before: a change on its way shows nothing); back online the event `online` sends it at once, „Aktuell“
 * without a click. On touch the state line is fully readable (lesbarkeit.ts).
 */
async function unsentCase(browser: Browser, baseURL: string | undefined, viewport: { width: number; height: number }, touch: boolean): Promise<void> {
  const gh = new FakeGitHub();
  const net = { down: false };
  const A = await device(browser, baseURL, gh, viewport, touch, net);
  await gotoSync(A.page);
  await connectGitHub(A.page, gh.token);
  await A.page.getByRole('button', { name: 'Ich habe ihn sicher aufbewahrt' }).click();
  const label = A.page.getByTestId('sync-state-label');
  await expect(label).toHaveText('Aktuell');
  await gotoReady(A.page, '/settings');
  // offline (no network, navigator.onLine false): a change, then back to the page in the app (no page load)
  net.down = true;
  await A.page.context().setOffline(true);
  await renameColumn(A.page, 0, 'Offline geändert');
  await A.page.getByRole('button', { name: 'Sync & Geräte öffnen' }).click();
  await expect(label).toHaveText('Offline · 1 Änderung noch nicht hochgeladen', { timeout: 20_000 });
  if (touch) {
    await expectLesbar(label, { name: 'Zustand „noch nicht hochgeladen“' });
    // the changed place for the evidence (the head of the page with the state line)
    const box = (await label.boundingBox())!;
    await A.page.screenshot({ path: test.info().outputPath(`noch-nicht-hochgeladen-${viewport.width}.png`), clip: { x: 0, y: Math.max(0, box.y - 80), width: viewport.width, height: 180 } });
  }
  // back online: sent at once, without „Jetzt abgleichen“
  net.down = false;
  await A.page.context().setOffline(false);
  await expect(label).toHaveText('Aktuell', { timeout: 20_000 });
  expect([...gh.files.keys()].some((p) => p.startsWith('shoji/log/'))).toBe(true);
  expect(A.errors.filter((e) => !/ERR_INTERNET_DISCONNECTED|Failed to fetch/.test(e))).toEqual([]);
  await A.close();
}

test.describe('r13-su2 Zustand „noch nicht hochgeladen“', { tag: ['@desktop', '@einstellungen'] }, () => {
  test('offline geändert: „Offline · 1 Änderung noch nicht hochgeladen“, wieder online sofort „Aktuell“', async ({ browser, baseURL }) => {
    test.setTimeout(150_000);
    await unsentCase(browser, baseURL, { width: 1440, height: 900 }, false);
  });

  test('R13-SU2-B2: eigener Snapshot im verschlüsselten Arbeitsbereich abgerissen – Hinweis in Worten, kein „Aktion nötig“', async ({ browser, baseURL }) => {
    test.setTimeout(150_000);
    await brokenSnapshotCase(browser, baseURL, { width: 1440, height: 900 }, false);
  });
});

/**
 * R13-SU2-B2 (P-SU2-1): the own snapshot in the encrypted workspace (as every real one) is cut short – the next session reads it
 * as unreadable, not as plaintext: the run goes on (no „Aktion nötig“, no „bitte einen leeren Ordner wählen“), the hint says it
 * in words, the snapshot is not written again before 24 hours. On touch the hint is fully readable (lesbarkeit.ts).
 */
async function brokenSnapshotCase(browser: Browser, baseURL: string | undefined, viewport: { width: number; height: number }, touch: boolean): Promise<void> {
  const gh = new FakeGitHub();
  const A = await device(browser, baseURL, gh, viewport, touch);
  await gotoSync(A.page);
  await connectGitHub(A.page, gh.token);
  await A.page.getByRole('button', { name: 'Ich habe ihn sicher aufbewahrt' }).click();
  const label = A.page.getByTestId('sync-state-label');
  await expect(label).toHaveText('Aktuell');
  const own = [...gh.files.keys()].find((p) => /\/snapshot\/[^/]+\.json$/.test(p))!;
  const text = gh.files.get(own)!.text;
  expect(text).toContain('"enc":');
  const cut = text.slice(0, Math.floor(text.length / 2));
  gh.put(own, cut);
  // the next session (a reload) reads the cut file
  await gotoSync(A.page);
  const hint = A.page.getByText('Der eigene Snapshot im Sync-Ordner ist nicht lesbar', { exact: false });
  await A.page.getByRole('button', { name: 'Jetzt abgleichen' }).click();
  await expect(hint).toBeVisible({ timeout: 20_000 });
  await expect(label).not.toHaveText(/Aktion nötig|Gleicht ab/);
  await expect(A.page.getByTestId('sync-error')).toHaveCount(0);
  expect(gh.files.get(own)!.text).toBe(cut);
  if (touch) {
    await expectLesbar(hint, { name: 'Hinweis „eigener Snapshot nicht lesbar“' });
    await hint.scrollIntoViewIfNeeded();
    const box = (await hint.boundingBox())!;
    await A.page.screenshot({ path: test.info().outputPath(`snapshot-nicht-lesbar-${viewport.width}.png`), clip: { x: 0, y: Math.max(0, box.y - 60), width: viewport.width, height: Math.min(260, box.height + 120) } });
  }
  expect(A.errors).toEqual([]);
  await A.close();
}

test.describe('r13-su2 eigener Snapshot nicht lesbar am Handy', { tag: ['@mobile', '@einstellungen'] }, () => {
  test('R13-SU2-B2 390 px: der Hinweis ist ganz lesbar', async ({ browser, baseURL }) => {
    test.setTimeout(150_000);
    await brokenSnapshotCase(browser, baseURL, { width: 390, height: 844 }, true);
  });
});

test.describe('r13-su2 eigener Snapshot nicht lesbar am iPad', { tag: ['@ipad', '@einstellungen'] }, () => {
  test('R13-SU2-B2 820 px: der Hinweis ist ganz lesbar', async ({ browser, baseURL }) => {
    test.setTimeout(150_000);
    await brokenSnapshotCase(browser, baseURL, { width: 820, height: 1180 }, true);
  });
});

test.describe('r13-su2 Zustand „noch nicht hochgeladen“ am Handy', { tag: ['@mobile', '@einstellungen'] }, () => {
  test('390 px: die Zeile ist ganz lesbar', async ({ browser, baseURL }) => {
    test.setTimeout(150_000);
    await unsentCase(browser, baseURL, { width: 390, height: 844 }, true);
  });
});

test.describe('r13-su2 Zustand „noch nicht hochgeladen“ am iPad', { tag: ['@ipad', '@einstellungen'] }, () => {
  test('820 px: die Zeile ist ganz lesbar', async ({ browser, baseURL }) => {
    test.setTimeout(150_000);
    await unsentCase(browser, baseURL, { width: 820, height: 1180 }, true);
  });
});

test.describe('r13-s2 Sync & Geräte am Handy', { tag: ['@mobile', '@einstellungen'] }, () => {
  test('390 px: verbinden, Seite ohne Überstand, Tasten mindestens 44 px', async ({ browser, baseURL }) => {
    test.setTimeout(150_000);
    const gh = new FakeGitHub();
    const A = await device(browser, baseURL, gh, { width: 390, height: 844 }, true);
    await gotoSync(A.page);
    const overflow = () => A.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(await overflow()).toBeLessThanOrEqual(0);
    for (const name of ['GitHub', 'Nextcloud / WebDAV', 'iCloud – bald']) {
      const box = await A.page.getByRole('button', { name, exact: true }).boundingBox();
      expect(box!.height, name).toBeGreaterThanOrEqual(44);
      expect(box!.x + box!.width, name).toBeLessThanOrEqual(390);
    }
    await A.page.getByRole('button', { name: 'GitHub', exact: true }).tap();
    await A.page.getByLabel('Repo', { exact: true }).fill('anna/kalender-sync');
    await A.page.getByLabel('Zugriffsschlüssel', { exact: true }).fill(gh.token);
    expect(await overflow()).toBeLessThanOrEqual(0);
    const connect = A.page.getByRole('button', { name: 'Verbinden', exact: true });
    expect((await connect.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await connect.tap();
    await A.page.getByRole('button', { name: 'Ich habe ihn sicher aufbewahrt' }).tap();
    await expect(A.page.getByTestId('sync-state-label')).toHaveText('Aktuell');
    expect(await overflow()).toBeLessThanOrEqual(0);
    for (const name of ['Jetzt abgleichen', 'Trennen …', 'Gerät hinzufügen', 'Schließen']) {
      const box = await A.page.getByRole('button', { name, exact: true }).boundingBox();
      expect(box!.height, name).toBeGreaterThanOrEqual(44);
      expect(box!.width, name).toBeGreaterThanOrEqual(44);
    }
    await A.page.getByRole('button', { name: 'Gerät hinzufügen', exact: true }).tap();
    await expect(A.page.getByTestId('sync-add-device-code')).toHaveText(/^([0-9A-Z]{4}-){8}[0-9A-Z]{4}$/);
    expect(await overflow()).toBeLessThanOrEqual(0);
    expect(A.errors).toEqual([]);
    await A.close();
  });
});
