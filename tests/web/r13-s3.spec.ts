// Paket r13-s3a – OneDrive und Dropbox über OAuth im Browser (A4, A5, A7, A8, A9, A12, A13, A15). Microsoft-Anmeldung, Graph,
// Dropbox-Anmeldung und Dropbox-API werden über eine Route für den ganzen Kontext nachgestellt (tests/web/oauthDoubles.ts mit
// tests/fakes/oauthFake.ts, onedriveFake.ts, dropboxFake.ts); der Netzwächter bricht jede andere Anfrage ab und lässt den Test
// scheitern – kein Test erreicht einen echten Anbieter. Die App läuft vollständig im Browser: Weiterleitung im selben Tab,
// Rückkehr auf /oauth, Tausch über fetch, echtes AES-GCM, Schlüsselablage IndexedDB.
// Geprüft: je Anbieter zwei Browser-Kontexte (Anmeldung per Weiterleitung, verbinden nur über syncStore.connect), A legt an, B
// tritt mit dem Wiederherstellungsschlüssel bei, die Änderungen beider Seiten kommen an, ein Abgleich ohne Neues lädt keinen
// Inhalt, kein Token, Code, Prüfwert oder Wiederherstellungsschlüssel in Haupt-Datenbank, Sicherungen, Web-Storage, Konsole,
// einer Anfrage-Adresse oder im Doppel, nach der Rückkehr kein Code in der Adresse (jede Adresse aus pushState/replaceState
// mitgeschrieben, R13-S3A-B1, auch bei einer Fehler-Rückkehr); OneDrive: stilles Erneuern, nach 24 h „Aktion nötig“, ein Tipp
// auf „Verbindung erneuern“ (Seite und Toast) leitet mit prompt=none weiter und kehrt auf dieselbe Route zurück, weiter
// abgeglichen; prompt=none mit login_required führt zu genau einer weiteren Weiterleitung; ohne Init-Hook alle drei „noch
// nicht freigeschaltet“ ohne Anfrage; ein Bild über das OneDrive-Doppel; Handy 390 px: verbinden, kein Überstand, Tasten ≥ 44 px.
// Fehlerpolitik wie r13-s2.spec.ts: Seitenfehler und console.error lassen den Test scheitern – ausgenommen allein Chromes
// Netzwerkzeilen „Failed to load resource“ für Antworten der Doppel (401 eines abgelaufenen Tokens, 404/409 eines fehlenden
// Ordners). Die Seiten erzeugt der Test darum selbst.

import type { Locator, Page } from '@playwright/test';

import { dateiNeu } from './ansicht';
import { expect, expectAddress, gotoReady, test } from './fixtures';
import { createDoubles } from './oauthDoubles';
import { expectFieldValue, fieldValue } from './markdownField';
import {
  columnName,
  connectionTimesAgo,
  connectOAuth,
  device,
  expectCleanAddresses,
  expectNoSecrets,
  gotoSync,
  join,
  MOBILE,
  renameColumn,
  storedConnection,
  takeKey,
  toastButton,
} from './oauthSpec';

const LABEL = { onedrive: 'OneDrive', dropbox: 'Dropbox' } as const;
// r13-sn1 (N177): the app folder carries the product name Shoji (the OneDrive stand-in names its app folder so too)
const FOLDER = { onedrive: /nur den Ordner „Apps\/Shoji“ in deinem OneDrive/, dropbox: /nur den Ordner „Apps\/Shoji“ in deiner Dropbox/ } as const;
const PLACE = { onedrive: 'Apps/Shoji in deinem OneDrive', dropbox: 'App-Ordner in deiner Dropbox' } as const;
const ACCOUNT = { onedrive: 'anna@outlook.com', dropbox: 'anna@example.org' } as const;

/** „Sync & Geräte“ → Anbieter → „Mit … verbinden“ → Anmeldung (Doppel) → /oauth → zurück auf /sync. */
async function connect(page: Page, p: 'onedrive' | 'dropbox'): Promise<void> {
  await connectOAuth(page, LABEL[p], FOLDER[p]);
}

test.describe('r13-s3a OneDrive und Dropbox über OAuth im Browser', { tag: ['@desktop', '@einstellungen'] }, () => {
  test('OneDrive: zwei Kontexte per Weiterleitung, stilles Erneuern, kein Code in einer Adresse, kein Geheimnis außerhalb des Schlüsselspeichers', async ({ browser, baseURL }) => {
    // two browser contexts with a full sign-in each (redirect, exchange, first run) and five runs: like r13-s2's 240 s plus the sign-in
    test.setTimeout(300_000);
    const d = createDoubles();
    const A = await device(browser, baseURL, d, { enabled: true });
    const B = await device(browser, baseURL, d, { enabled: true });

    await gotoReady(A.page, '/settings');
    await renameColumn(A.page, 0, 'Probe A');
    await A.page.getByRole('button', { name: 'Sync & Geräte öffnen' }).click();
    await expect(A.page).toHaveURL(/\/sync$/);
    await expect(A.page.getByRole('button', { name: 'iCloud – bald' })).toHaveAttribute('aria-disabled', 'true');
    // r13-s3b: with the test switch Google Drive is a real row now (S3a: „noch nicht freigeschaltet“)
    await expect(A.page.getByRole('button', { name: 'Google Drive', exact: true })).toBeVisible();
    await expect(A.page.getByRole('button', { name: 'Dropbox', exact: true })).toBeVisible();
    await connect(A.page, 'onedrive');

    // back on /sync without a reload: no code in the address – not even for a moment (R13-S3A-B1) –, the entry gone
    const code = await takeKey(A.page);
    expect(A.page.url()).not.toMatch(/code=|#/);
    expectCleanAddresses(A);
    expect(A.addresses.at(-1)).toMatch(/\/sync$/);
    expect(await A.page.evaluate(() => sessionStorage.getItem('boardy-oauth'))).toBeNull();
    await expect(A.page.getByText(PLACE.onedrive, { exact: true })).toBeVisible();
    await expect(A.page.getByText(ACCOUNT.onedrive, { exact: true })).toBeVisible();
    expect(d.ms.log.filter((l) => l.startsWith('GET /authorize'))).toEqual(['GET /authorize']);
    // a foreign file in the app folder stays untouched by every later run
    d.onedrive.put('Notizen.txt', 'eigene Datei');

    await gotoSync(B.page);
    await connect(B.page, 'onedrive');
    await join(B.page, code);
    await gotoReady(B.page, '/settings');
    await expect(columnName(B.page, 0)).toHaveValue('Probe A', { timeout: 15_000 });
    await renameColumn(B.page, 1, 'Probe B');
    await B.page.getByRole('button', { name: 'Sync & Geräte öffnen' }).click();
    await B.page.getByRole('button', { name: 'Jetzt abgleichen' }).click();
    await expect(B.page.getByText(/hochgeladen/).first()).toBeVisible();

    // silent refresh: every access token ends; A's next run refreshes exactly once and stays „Aktuell“
    const before = await storedConnection(A.page);
    d.ms.expireAccessTokens();
    const refreshFrom = d.ms.log.length;
    await A.page.getByRole('button', { name: 'Jetzt abgleichen' }).click();
    await expect(A.page.getByTestId('sync-state-label')).toHaveText('Aktuell');
    await expect(A.page.getByTestId('sync-error')).toHaveCount(0);
    expect(d.ms.refreshCount(refreshFrom)).toBe(1);
    const after = await storedConnection(A.page);
    expect(after?.refreshToken).toBeTruthy();
    expect(after?.refreshToken).not.toBe(before?.refreshToken); // rotated and kept
    expect(after?.signedInAt).toBe(before?.signedInAt); // the sign-in time stays through rotation
    await gotoReady(A.page, '/settings');
    await expect(columnName(A.page, 1)).toHaveValue('Probe B', { timeout: 15_000 });

    // a run without news loads no content: listings and the manifest's metadata only, nothing written
    await A.page.getByRole('button', { name: 'Sync & Geräte öffnen' }).click();
    await A.page.getByRole('button', { name: 'Jetzt abgleichen' }).click();
    await expect(A.page.getByTestId('sync-state-label')).toHaveText('Aktuell');
    const from = d.onedrive.log.length;
    await A.page.getByRole('button', { name: 'Jetzt abgleichen' }).click();
    await expect.poll(() => d.onedrive.log.length).toBeGreaterThan(from);
    await expect(A.page.getByRole('button', { name: 'Jetzt abgleichen' })).toBeVisible();
    await expect(A.page.getByTestId('sync-state-label')).toHaveText('Aktuell');
    const run = d.onedrive.log.slice(from);
    expect(run.filter((l) => l === 'GET download')).toEqual([]);
    expect(run.filter((l) => !l.startsWith('GET'))).toEqual([]);
    test.info().annotations.push({ type: 'Anfragen je Lauf ohne Änderung (OneDrive)', description: String(run.length) });

    const secrets = [...d.ms.issued, code, code.replace(/-/g, '')];
    expect(d.ms.issued.size).toBeGreaterThanOrEqual(8);
    await expectNoSecrets([A, B], secrets, JSON.stringify([...d.onedrive.files]), ['Probe A', 'Probe B']);
    expect(after && secrets.includes(after.refreshToken!)).toBe(true);
    expect(d.onedrive.files.get('Notizen.txt')!.text).toBe('eigene Datei');
    expect(d.blocked).toEqual([]);
    expect(A.errors).toEqual([]);
    expect(B.errors).toEqual([]);
    await A.close();
    await B.close();
  });

  test('Dropbox: zwei Kontexte per Weiterleitung (Code in der Abfrage), Änderungen beider Seiten, kein Inhalt ohne Neues, kein Geheimnis', async ({ browser, baseURL }) => {
    // two browser contexts with a full sign-in each and four runs (see above)
    test.setTimeout(300_000);
    const d = createDoubles();
    const A = await device(browser, baseURL, d, { enabled: true });
    const B = await device(browser, baseURL, d, { enabled: true });
    await gotoReady(A.page, '/settings');
    await renameColumn(A.page, 0, 'Kiste A');
    await A.page.getByRole('button', { name: 'Sync & Geräte öffnen' }).click();
    await connect(A.page, 'dropbox');
    const code = await takeKey(A.page);
    expectCleanAddresses(A);
    await expect(A.page.getByText(PLACE.dropbox, { exact: true })).toBeVisible();
    await expect(A.page.getByText(ACCOUNT.dropbox, { exact: true })).toBeVisible();
    expect([...d.dropbox.files.keys()]).toEqual(expect.arrayContaining(['/manifest.json']));

    await gotoSync(B.page);
    await connect(B.page, 'dropbox');
    expectCleanAddresses(B);
    await join(B.page, code);
    await gotoReady(B.page, '/settings');
    await expect(columnName(B.page, 0)).toHaveValue('Kiste A', { timeout: 15_000 });
    await renameColumn(B.page, 1, 'Kiste B');
    await B.page.getByRole('button', { name: 'Sync & Geräte öffnen' }).click();
    await B.page.getByRole('button', { name: 'Jetzt abgleichen' }).click();
    await expect(B.page.getByText(/hochgeladen/).first()).toBeVisible();

    await A.page.getByRole('button', { name: 'Jetzt abgleichen' }).click();
    await expect(A.page.getByTestId('sync-state-label')).toHaveText('Aktuell');
    await gotoReady(A.page, '/settings');
    await expect(columnName(A.page, 1)).toHaveValue('Kiste B', { timeout: 15_000 });

    // a run without news: no download, nothing written
    await A.page.getByRole('button', { name: 'Sync & Geräte öffnen' }).click();
    await A.page.getByRole('button', { name: 'Jetzt abgleichen' }).click();
    await expect(A.page.getByTestId('sync-state-label')).toHaveText('Aktuell');
    const from = d.dropbox.log.length;
    await A.page.getByRole('button', { name: 'Jetzt abgleichen' }).click();
    await expect.poll(() => d.dropbox.log.length).toBeGreaterThan(from);
    await expect(A.page.getByRole('button', { name: 'Jetzt abgleichen' })).toBeVisible();
    await expect(A.page.getByTestId('sync-state-label')).toHaveText('Aktuell');
    const run = d.dropbox.log.slice(from);
    expect(run.filter((l) => /download|upload|delete/.test(l))).toEqual([]);
    test.info().annotations.push({ type: 'Anfragen je Lauf ohne Änderung (Dropbox)', description: String(run.length) });

    const secrets = [...d.dbxLogin.issued, code, code.replace(/-/g, '')];
    expect(d.dbxLogin.issued.size).toBeGreaterThanOrEqual(6);
    await expectNoSecrets([A, B], secrets, JSON.stringify([...d.dropbox.files]), ['Kiste A', 'Kiste B']);

    // „Trennen“ revokes at Dropbox and keeps the cloud data
    const refresh = (await storedConnection(A.page))!.refreshToken!;
    await A.page.getByRole('button', { name: 'Trennen …' }).click();
    await A.page.getByRole('button', { name: 'Ja, trennen' }).click();
    await expect(A.page.getByTestId('sync-state-label')).toHaveText('Nicht verbunden');
    expect(d.dbxLogin.revoked.has(refresh)).toBe(true);
    expect(await storedConnection(A.page)).toBeUndefined();
    expect(d.dropbox.files.has('/manifest.json')).toBe(true);
    expect(d.blocked).toEqual([]);
    expect(A.errors).toEqual([]);
    expect(B.errors).toEqual([]);
    await A.close();
    await B.close();
  });

  test('OneDrive nach 24 h: „Aktion nötig“, „Verbindung erneuern“ (Toast und Seite) mit prompt=none, zurück auf dieselbe Route; login_required → genau eine weitere Weiterleitung', async ({ browser, baseURL }) => {
    // one context, three sign-ins and five runs
    test.setTimeout(240_000);
    const d = createDoubles();
    const A = await device(browser, baseURL, d, { enabled: true });
    await gotoSync(A.page);
    await connect(A.page, 'onedrive');
    await takeKey(A.page);
    await gotoReady(A.page, '/settings');
    await renameColumn(A.page, 0, 'Vor dem Erneuern');
    await A.page.getByRole('button', { name: 'Sync & Geräte öffnen' }).click();
    await A.page.getByRole('button', { name: 'Jetzt abgleichen' }).click();
    await expect(A.page.getByTestId('sync-state-label')).toHaveText('Aktuell');
    const base = await A.page.evaluate(() => Object.keys(sessionStorage).length);

    // a day later: the access token ended, the refresh token too (no request to the token endpoint)
    await connectionTimesAgo(A.page, { signedInAt: 25 * 3600_000 });
    d.ms.expireAccessTokens();
    const tokenCalls = d.ms.log.length;
    await A.page.getByRole('button', { name: 'Jetzt abgleichen' }).click();
    await expect(A.page.getByTestId('sync-state-label')).toHaveText('Aktion nötig');
    await expect(A.page.getByTestId('sync-error')).toHaveText('Die Anmeldung bei OneDrive ist abgelaufen oder ungültig. Bitte die Verbindung erneuern.');
    expect(d.ms.log.slice(tokenCalls).filter((l) => l.startsWith('POST /token'))).toEqual([]);
    // the toast's button: a sign-in without input with the account as hint, back on the same route
    const authorizeFrom = d.ms.urls.length;
    await toastButton(A.page, 'Verbindung erneuern').click();
    await A.page.waitForURL(/\/sync$/, { timeout: 60_000 });
    await expect(A.page.getByTestId('sync-state-label')).toHaveText('Aktuell', { timeout: 30_000 });
    const authorize = d.ms.urls.slice(authorizeFrom).filter((u) => u.includes('/authorize'));
    expect(authorize).toHaveLength(1);
    expect(new URL(authorize[0]).searchParams.get('prompt')).toBe('none');
    expect(new URL(authorize[0]).searchParams.get('login_hint')).toBe(ACCOUNT.onedrive);
    // renewed: same account, the base kept (no key, no question), a new sign-in time
    await expect(A.page.getByTestId('sync-recovery-key')).toHaveCount(0);
    await expect(A.page.getByTestId('sync-join')).toHaveCount(0);
    const renewed = await storedConnection(A.page);
    expect(await A.page.evaluate((t) => Date.now() - t, renewed!.signedInAt!)).toBeLessThan(120_000);
    await gotoReady(A.page, '/settings');
    await renameColumn(A.page, 1, 'Nach dem Erneuern');
    await A.page.getByRole('button', { name: 'Sync & Geräte öffnen' }).click();
    await A.page.getByRole('button', { name: 'Jetzt abgleichen' }).click();
    await expect(A.page.getByText(/hochgeladen/).first()).toBeVisible();
    await expect(A.page.getByTestId('sync-state-label')).toHaveText('Aktuell');

    // again a day later, and Microsoft wants input: the page's button, prompt=none → login_required → exactly one normal sign-in
    await connectionTimesAgo(A.page, { signedInAt: 25 * 3600_000 });
    d.ms.expireAccessTokens();
    d.ms.promptNoneError = 'login_required';
    await A.page.getByRole('button', { name: 'Jetzt abgleichen' }).click();
    await expect(A.page.getByTestId('sync-state-label')).toHaveText('Aktion nötig');
    const from = d.ms.log.length;
    await A.page.getByTestId('sync-renew').getByRole('button', { name: 'Verbindung erneuern', exact: true }).click();
    await A.page.waitForURL(/\/sync$/, { timeout: 60_000 });
    await expect(A.page.getByTestId('sync-state-label')).toHaveText('Aktuell', { timeout: 30_000 });
    expect(d.ms.log.slice(from).filter((l) => l.startsWith('GET /authorize'))).toEqual(['GET /authorize prompt=none', 'GET /authorize']);
    expectCleanAddresses(A);
    expect(await A.page.evaluate(() => Object.keys(sessionStorage).length)).toBe(base);
    expect(d.blocked).toEqual([]);
    expect(A.errors).toEqual([]);
    await A.close();
  });

  test('Fehler-Rückkehr: fremder state und Abbruch – deutsche Meldung mit Weg zurück, der Code nie in der Adresse', async ({ browser, baseURL }) => {
    const d = createDoubles();
    const A = await device(browser, baseURL, d, { enabled: true });
    await gotoSync(A.page);
    // a return nobody started here (foreign state): expired, the code gone from the address before the app ran
    await A.page.goto('/oauth#code=M.C-echt&state=fremd');
    await expect(A.page.getByTestId('oauth-error')).toHaveText('Anmeldung abgelaufen – bitte erneut verbinden.', { timeout: 60_000 });
    expect(A.page.url()).toMatch(/\/oauth$/);
    expectCleanAddresses(A);
    await A.page.getByRole('button', { name: 'Zurück zu Sync & Geräte' }).click();
    await expectAddress(A.page, '/sync');
    // the person cancels at Dropbox
    d.dbxLogin.deny = true;
    await A.page.getByRole('button', { name: 'Dropbox', exact: true }).click();
    await A.page.getByRole('button', { name: 'Mit Dropbox verbinden', exact: true }).click();
    await expect(A.page.getByTestId('oauth-error')).toHaveText('Anmeldung abgebrochen.', { timeout: 60_000 });
    expect(A.page.url()).toMatch(/\/oauth$/);
    expectCleanAddresses(A);
    await A.page.getByRole('button', { name: 'Zurück zu Sync & Geräte' }).click();
    await expect(A.page.getByTestId('sync-state-label')).toHaveText('Nicht verbunden');
    expect(await storedConnection(A.page)).toBeUndefined();
    // R13-S3A-B8: the browser's „Zurück“ on the provider's page (no return) – the entry with the verifier does not stay
    d.dbxLogin.deny = false;
    await A.page.route('https://www.dropbox.com/oauth2/authorize**', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>Dropbox</title><p>Anmelden</p>' }));
    await A.page.getByRole('button', { name: 'Dropbox', exact: true }).click();
    await A.page.getByRole('button', { name: 'Mit Dropbox verbinden', exact: true }).click();
    await A.page.waitForURL(/www\.dropbox\.com\/oauth2\/authorize/, { timeout: 60_000 });
    await A.page.goBack();
    await expectAddress(A.page, '/sync');
    await expect(A.page.getByTestId('sync-state-label')).toHaveText('Nicht verbunden', { timeout: 60_000 });
    await expect.poll(() => A.page.evaluate(() => sessionStorage.getItem('boardy-oauth'))).toBeNull();
    expect(d.blocked).toEqual([]);
    expect(A.errors).toEqual([]);
    await A.close();
  });

  test('ohne Freischaltung: OneDrive, Dropbox und Google Drive „noch nicht freigeschaltet“ mit klarer Meldung, ohne Anfrage', async ({ browser, baseURL }) => {
    const d = createDoubles();
    const A = await device(browser, baseURL, d);
    await gotoSync(A.page);
    await expect(A.page.getByRole('button', { name: 'iCloud – bald' })).toHaveAttribute('aria-disabled', 'true');
    for (const name of ['OneDrive', 'Dropbox', 'Google Drive']) {
      const row = A.page.getByRole('button', { name: `${name} – noch nicht freigeschaltet`, exact: true });
      await expect(row).toBeVisible();
      await row.click();
      await expect(A.page.getByText(`${name} ist in dieser Version noch nicht freigeschaltet. Bis dahin gehen GitHub, Nextcloud oder ein Ordner.`)).toBeVisible();
      await expect(A.page.getByRole('button', { name: `Mit ${name} verbinden` })).toHaveCount(0);
      await row.click(); // the row closes its explanation again
      await expect(A.page.getByText(`${name} ist in dieser Version noch nicht freigeschaltet.`, { exact: false })).toHaveCount(0);
    }
    await A.page.getByRole('button', { name: 'GitHub', exact: true }).click();
    await expect(A.page.getByText(/Fine-grained tokens/)).toBeVisible();
    expect(A.urls.filter((u) => !u.startsWith(new URL(baseURL ?? 'http://localhost:8087').origin))).toEqual([]);
    expect(d.ms.log).toEqual([]);
    expect(d.onedrive.log).toEqual([]);
    expect(d.dbxLogin.log).toEqual([]);
    expect(d.dropbox.log).toEqual([]);
    expect(d.blocked).toEqual([]);
    expect(A.errors).toEqual([]);
    await A.close();
  });
});

// --- Media over OneDrive (A13) -------------------------------------------------------------------------------------------

const SCENE = '[data-tabscene="active"]';
const library = (page: Page): Locator => page.locator(`${SCENE} [data-library]`);
const pane = (page: Page): Locator => page.locator(`${SCENE} [data-pane]`);
const field = (page: Page): Locator => pane(page).getByRole('textbox', { name: 'Dokument' });
const LINK = /!\[([^\]]*)\]\(assets\/(sha256-[0-9a-f]{64})\.(jpg|png)\)/;

/** A photo made in the page (canvas), pasted into the writing field as the browser does. */
async function pastePhoto(page: Page): Promise<void> {
  await field(page).evaluate(async (el) => {
    const c = document.createElement('canvas');
    c.width = 1600;
    c.height = 1000;
    const ctx = c.getContext('2d')!;
    const g = ctx.createLinearGradient(0, 0, 1600, 1000);
    g.addColorStop(0, 'navy');
    g.addColorStop(1, 'gold');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 1600, 1000);
    const blob = await new Promise<Blob>((r) => c.toBlob((b) => r(b!), 'image/jpeg', 0.9));
    const data = new DataTransfer();
    data.items.add(new File([blob], 'See.jpg', { type: 'image/jpeg' }));
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  });
}

/** Whether `boardy-assets` holds a variant of a medium. */
async function hasBytes(page: Page, id: string, variant: 'full' | 'preview'): Promise<boolean> {
  return page.evaluate(
    ([assetId, v]) =>
      new Promise<boolean>((resolve) => {
        const req = indexedDB.open('boardy-assets');
        req.onerror = () => resolve(false);
        req.onsuccess = () => {
          const d = req.result;
          if (![...d.objectStoreNames].includes('bytes')) return resolve(false);
          const get = d.transaction('bytes', 'readonly').objectStore('bytes').get(`${assetId}|${v}`);
          get.onsuccess = () => {
            d.close();
            resolve(!!get.result);
          };
          get.onerror = () => resolve(false);
        };
      }),
    [id, variant] as const,
  );
}

test.describe('r13-s3a Medien über OneDrive', { tag: ['@desktop', '@einstellungen'] }, () => {
  test('ein Bild erreicht den zweiten Browser-Kontext über das OneDrive-Doppel; im App-Ordner nur versiegelte Dateien', async ({ browser, baseURL }) => {
    // two contexts, two sign-ins, an image through the media phase
    test.setTimeout(300_000);
    const d = createDoubles();
    const A = await device(browser, baseURL, d, { enabled: true });
    const B = await device(browser, baseURL, d, { enabled: true });
    await A.page.goto('/dateien');
    await expect(library(A.page)).toBeVisible({ timeout: 60_000 });
    // r13-gk2 (N187, SPEZ §7): „Neues Dokument“ is a row of „+ Neu ▾“ in the head of the file list
    await dateiNeu(A.page, 'Dokument');
    await expectAddress(A.page, /^\/dateien\?doc=/);
    await A.page.keyboard.type('Ausflug');
    await A.page.keyboard.press('Enter');
    await A.page.keyboard.type('Am See.');
    await pastePhoto(A.page);
    await expectFieldValue(field(A.page), LINK, { timeout: 20_000 });
    const assetId = LINK.exec(await fieldValue(field(A.page)))![2];
    await A.page.keyboard.press('Escape');
    await gotoSync(A.page);
    await connect(A.page, 'onedrive');
    const code = await takeKey(A.page);
    const media = () => [...d.onedrive.files.keys()].filter((p) => p.startsWith('assets/'));
    await expect.poll(() => media().length, { timeout: 30_000 }).toBe(2);
    for (const p of media()) expect(p).toMatch(/^assets\/[0-9a-f]{2}\/[0-9a-f]{64}\.json$/);
    const files = JSON.stringify([...d.onedrive.files]);
    expect(files).not.toContain(assetId);
    expect(files).not.toContain('Am See');
    await gotoSync(B.page);
    await connect(B.page, 'onedrive');
    await join(B.page, code);
    await expect.poll(() => hasBytes(B.page, assetId, 'preview'), { timeout: 30_000 }).toBe(true);
    expect(d.blocked).toEqual([]);
    expect(A.errors).toEqual([]);
    expect(B.errors).toEqual([]);
    await A.close();
    await B.close();
  });
});

test.describe('r13-s3a OneDrive am Handy', { tag: ['@mobile', '@einstellungen'] }, () => {
  test('390 px: OneDrive verbinden, Seite ohne Überstand, Tasten mindestens 44 px', async ({ browser, baseURL }) => {
    // one sign-in and the first run
    test.setTimeout(180_000);
    const d = createDoubles();
    const A = await device(browser, baseURL, d, { enabled: true, mobile: true });
    await gotoSync(A.page);
    await A.page.getByRole('button', { name: 'OneDrive', exact: true }).click();
    const go = A.page.getByRole('button', { name: 'Mit OneDrive verbinden', exact: true });
    await expect(go).toBeVisible();
    for (const b of [go, A.page.getByRole('button', { name: 'OneDrive', exact: true })]) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    expect(await A.page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(MOBILE.width);
    await go.click();
    await A.page.waitForURL(/\/sync$/, { timeout: 60_000 });
    await takeKey(A.page);
    await expect(A.page.getByText(PLACE.onedrive, { exact: true })).toBeVisible();
    expect(await A.page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(MOBILE.width);
    for (const name of ['Jetzt abgleichen', 'Trennen …']) expect((await A.page.getByRole('button', { name, exact: true }).boundingBox())!.height).toBeGreaterThanOrEqual(44);
    expectCleanAddresses(A);
    expect(d.blocked).toEqual([]);
    expect(A.errors).toEqual([]);
    await A.close();
  });
});
