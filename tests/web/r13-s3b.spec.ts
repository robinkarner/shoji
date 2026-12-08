// Paket r13-s3b – Google Drive im Browser mit dem Token-Modell (B2, B3, B4, B7, B10). Google-Anmeldung, Drive, userinfo und der
// Widerruf werden über die Route des ganzen Kontexts nachgestellt (tests/web/oauthDoubles.ts mit tests/fakes/gdriveFake.ts); der
// Netzwächter bricht jede andere Anfrage ab – kein Test erreicht Google. Die App läuft vollständig im Browser: Weiterleitung im
// selben Tab, das Zugriffstoken kommt im Fragment auf /oauth zurück (kein Code, kein Tausch, kein Refresh-Token), echtes
// AES-GCM, Schlüsselablage IndexedDB.
// Geprüft: zwei Browser-Kontexte über das Google-Doppel – A legt an, B tritt mit dem Wiederherstellungsschlüssel bei, die
// Änderungen beider Seiten kommen an, ein Abgleich ohne Neues lädt keinen Inhalt, kein Token und kein Wiederherstellungsschlüssel
// in Haupt-Datenbank, Sicherungen, Web-Storage, Konsole, einer Anfrage-Adresse oder im Doppel, nach der Rückkehr kein Token in
// der Adresse; nach einer Stunde „Aktion nötig“ ohne jede Anfrage, ein Tipp auf „Verbindung erneuern“ (Toast) leitet mit
// login_hint weiter und kehrt auf dieselbe Route zurück, weiter abgeglichen, die Basis bleibt; „Trennen“ widerruft ohne CORS
// (einfacher POST, Antwort nicht lesbar), bleibt nicht hängen und nennt, wo die versteckten App-Daten gelöscht werden können.
// Fehlerpolitik wie r13-s3.spec.ts (Seitenfehler und console.error scheitern, ausgenommen Chromes Netzwerkzeilen für erwartete
// Antworten der Doppel) – auch der Widerruf darf keine CORS-Fehlerzeile erzeugen.

import { expect, gotoReady, test } from './fixtures';
import { createDoubles } from './oauthDoubles';
import {
  columnName,
  connectionTimesAgo,
  connectOAuth,
  device,
  expectCleanAddresses,
  expectNoSecrets,
  gotoSync,
  join,
  renameColumn,
  storedConnection,
  takeKey,
  toastButton,
} from './oauthSpec';

const LABEL = 'Google Drive';
const EXPLAINS = /nur einen unsichtbaren App-Bereich in deinem Google Drive/;
const PLACE = 'Versteckter App-Bereich in deinem Google Drive';
const ACCOUNT = 'anna@gmail.com';
const HOURLY = 'Im Browser fragt Google etwa einmal pro Stunde Nutzung nach einer kurzen Bestätigung: ein Tipp auf „Verbindung erneuern“. In der App nicht.';

test.describe('r13-s3b Google Drive im Browser (Token-Modell)', { tag: ['@desktop', '@einstellungen'] }, () => {
  test('zwei Kontexte über das Google-Doppel: Anmeldung per Weiterleitung, Änderungen beider Seiten, kein Inhalt ohne Neues, kein Geheimnis', async ({ browser, baseURL }) => {
    // two browser contexts with a sign-in each (redirect, token from the fragment, first run) and four runs: like r13-s3's 300 s
    test.setTimeout(300_000);
    const d = createDoubles();
    const A = await device(browser, baseURL, d, { enabled: true });
    const B = await device(browser, baseURL, d, { enabled: true });

    await gotoReady(A.page, '/settings');
    await renameColumn(A.page, 0, 'Wolke A');
    await A.page.getByRole('button', { name: 'Sync & Geräte öffnen' }).click();
    await expect(A.page).toHaveURL(/\/sync$/);
    // the row and its explanation with the hourly note (B7)
    await A.page.getByRole('button', { name: LABEL, exact: true }).click();
    await expect(A.page.getByTestId('sync-oauth-note-gdrive')).toHaveText(HOURLY);
    await A.page.getByRole('button', { name: LABEL, exact: true }).click();
    await connectOAuth(A.page, LABEL, EXPLAINS);
    const code = await takeKey(A.page);
    expectCleanAddresses(A);
    expect(A.page.url()).not.toMatch(/access_token|#/);
    expect(await A.page.evaluate(() => sessionStorage.getItem('boardy-oauth'))).toBeNull();
    await expect(A.page.getByText(PLACE, { exact: true })).toBeVisible();
    await expect(A.page.getByText(ACCOUNT, { exact: true })).toBeVisible();
    // the token model: no code, no exchange, no refresh token kept
    expect(d.gLogin.log.filter((l) => l.startsWith('GET /authorize'))).toEqual(['GET /authorize token']);
    expect(d.gLogin.log.filter((l) => l.startsWith('POST'))).toEqual([]);
    const kept = await storedConnection(A.page);
    expect(kept).toMatchObject({ accountId: d.gLogin.account.permissionId, account: ACCOUNT, refreshToken: '' });
    expect(kept?.accessToken).toBeTruthy();
    expect([...d.gdrive.files.values()].map((f) => f.name)).toEqual(expect.arrayContaining(['manifest.json']));
    // a foreign file in the app data stays untouched by every later run
    d.gdrive.put('Notizen.txt', 'eigene Datei');

    await gotoSync(B.page);
    await connectOAuth(B.page, LABEL, EXPLAINS);
    expectCleanAddresses(B);
    await join(B.page, code);
    await gotoReady(B.page, '/settings');
    await expect(columnName(B.page, 0)).toHaveValue('Wolke A', { timeout: 15_000 });
    await renameColumn(B.page, 1, 'Wolke B');
    await B.page.getByRole('button', { name: 'Sync & Geräte öffnen' }).click();
    await B.page.getByRole('button', { name: 'Jetzt abgleichen' }).click();
    await expect(B.page.getByText(/hochgeladen/).first()).toBeVisible();

    await A.page.getByRole('button', { name: 'Jetzt abgleichen' }).click();
    await expect(A.page.getByTestId('sync-state-label')).toHaveText('Aktuell');
    await gotoReady(A.page, '/settings');
    await expect(columnName(A.page, 1)).toHaveValue('Wolke B', { timeout: 15_000 });

    // a run without news loads no content and writes nothing
    await A.page.getByRole('button', { name: 'Sync & Geräte öffnen' }).click();
    await A.page.getByRole('button', { name: 'Jetzt abgleichen' }).click();
    await expect(A.page.getByTestId('sync-state-label')).toHaveText('Aktuell');
    const from = d.gdrive.log.length;
    await A.page.getByRole('button', { name: 'Jetzt abgleichen' }).click();
    await expect.poll(() => d.gdrive.log.length).toBeGreaterThan(from);
    await expect(A.page.getByRole('button', { name: 'Jetzt abgleichen' })).toBeVisible();
    await expect(A.page.getByTestId('sync-state-label')).toHaveText('Aktuell');
    const run = d.gdrive.log.slice(from);
    expect(run.filter((l) => l === 'GET file media')).toEqual([]);
    expect(run.filter((l) => !l.startsWith('GET'))).toEqual([]);
    test.info().annotations.push({ type: 'Anfragen je Lauf ohne Änderung (Google Drive)', description: `${run.length}: ${run.join(', ')}` });

    const secrets = [...d.gLogin.issued, code, code.replace(/-/g, '')];
    expect(d.gLogin.issued.size).toBeGreaterThanOrEqual(2);
    await expectNoSecrets([A, B], secrets, JSON.stringify([...d.gdrive.files.values()]), ['Wolke A', 'Wolke B']);
    expect(d.gdrive.named('Notizen.txt')[0].text).toBe('eigene Datei');
    expect(d.gdrive.named('manifest.json')).toHaveLength(1);
    expect(d.blocked).toEqual([]);
    expect(A.errors).toEqual([]);
    expect(B.errors).toEqual([]);
    await A.close();
    await B.close();
  });

  test('nach einer Stunde: „Aktion nötig“ ohne Anfrage, ein Tipp auf „Verbindung erneuern“ mit login_hint, zurück auf dieselbe Route, weiter abgeglichen', async ({ browser, baseURL }) => {
    // one context, two sign-ins and four runs
    test.setTimeout(240_000);
    const d = createDoubles();
    const A = await device(browser, baseURL, d, { enabled: true });
    await gotoSync(A.page);
    await connectOAuth(A.page, LABEL, EXPLAINS);
    await takeKey(A.page);
    await gotoReady(A.page, '/settings');
    await renameColumn(A.page, 0, 'Vor der Stunde');
    await A.page.getByRole('button', { name: 'Sync & Geräte öffnen' }).click();
    await A.page.getByRole('button', { name: 'Jetzt abgleichen' }).click();
    await expect(A.page.getByTestId('sync-state-label')).toHaveText('Aktuell');
    const before = await storedConnection(A.page);
    const base = await A.page.evaluate(() => Object.keys(sessionStorage).length);

    // an hour later the app opens again: the access token ended (the app's clock is fixed – the kept end is moved back; Google
    // ends it too); the start run knows it from the key store
    await connectionTimesAgo(A.page, { accessExpiresAt: 1000 });
    d.gLogin.expireAccessTokens();
    const drive = d.gdrive.log.length;
    const login = d.gLogin.log.length;
    await A.page.reload();
    await expect(A.page.getByTestId('sync-state-label')).toHaveText('Aktion nötig', { timeout: 60_000 });
    await expect(A.page.getByTestId('sync-error')).toHaveText('Google Drive bittet um die stündliche Bestätigung – ein Tipp auf „Verbindung erneuern“.');
    // nothing to refresh in the token model: not a single request
    expect(d.gdrive.log.length).toBe(drive);
    expect(d.gLogin.log.length).toBe(login);
    await expect(A.page.getByTestId('sync-renew').getByRole('button', { name: 'Verbindung erneuern', exact: true })).toBeVisible();

    // one tap in the toast: the sign-in with the account as hint (no prompt=none at Google), back on the same route
    const from = d.gLogin.urls.length;
    await toastButton(A.page, 'Verbindung erneuern').click();
    await A.page.waitForURL(/\/sync$/, { timeout: 60_000 });
    await expect(A.page.getByTestId('sync-state-label')).toHaveText('Aktuell', { timeout: 30_000 });
    const authorize = d.gLogin.urls.slice(from).filter((u) => u.includes('/o/oauth2/v2/auth'));
    expect(authorize).toHaveLength(1);
    const q = new URL(authorize[0]).searchParams;
    expect(q.get('response_type')).toBe('token');
    expect(q.get('login_hint')).toBe(ACCOUNT);
    expect(q.get('include_granted_scopes')).toBe('true');
    expect(q.get('prompt')).toBeNull();
    // renewed: same account – the base stays (no key, no question), a new access token
    await expect(A.page.getByTestId('sync-recovery-key')).toHaveCount(0);
    await expect(A.page.getByTestId('sync-join')).toHaveCount(0);
    const after = await storedConnection(A.page);
    expect(after?.accessToken).toBeTruthy();
    expect(after?.accessToken).not.toBe(before?.accessToken);
    expect(after?.accountId).toBe(before?.accountId);
    // while the page knows the token's end only from memory, Google's 401 is answered the same way: one request, no refresh
    d.gLogin.expireAccessTokens();
    const once = d.gdrive.log.length;
    const loginOnce = d.gLogin.log.length;
    await A.page.getByRole('button', { name: 'Jetzt abgleichen' }).click();
    await expect(A.page.getByTestId('sync-state-label')).toHaveText('Aktion nötig');
    expect(d.gdrive.log.length - once).toBe(1);
    expect(d.gLogin.log.length).toBe(loginOnce);
    await A.page.getByTestId('sync-renew').getByRole('button', { name: 'Verbindung erneuern', exact: true }).click();
    await A.page.waitForURL(/\/sync$/, { timeout: 60_000 });
    await expect(A.page.getByTestId('sync-state-label')).toHaveText('Aktuell', { timeout: 30_000 });
    await gotoReady(A.page, '/settings');
    await renameColumn(A.page, 1, 'Nach der Stunde');
    await A.page.getByRole('button', { name: 'Sync & Geräte öffnen' }).click();
    await A.page.getByRole('button', { name: 'Jetzt abgleichen' }).click();
    await expect(A.page.getByText(/hochgeladen/).first()).toBeVisible();
    await expect(A.page.getByTestId('sync-state-label')).toHaveText('Aktuell');
    expectCleanAddresses(A);
    expect(await A.page.evaluate(() => Object.keys(sessionStorage).length)).toBe(base);
    expect(d.blocked).toEqual([]);
    expect(A.errors).toEqual([]);
    await A.close();
  });

  test('„Trennen“ widerruft ohne CORS: der Widerruf geht hinaus, nichts bleibt hängen, kein Konsolenfehler, Hinweis auf „Apps verwalten“', async ({ browser, baseURL }) => {
    // one sign-in, the first run, „Trennen“
    test.setTimeout(180_000);
    const d = createDoubles();
    const A = await device(browser, baseURL, d, { enabled: true });
    await gotoSync(A.page);
    await connectOAuth(A.page, LABEL, EXPLAINS);
    await takeKey(A.page);
    const token = (await storedConnection(A.page))!.accessToken!;
    await A.page.getByRole('button', { name: 'Trennen …' }).click();
    await A.page.getByRole('button', { name: 'Ja, trennen' }).click();
    await expect(A.page.getByTestId('sync-state-label')).toHaveText('Nicht verbunden', { timeout: 15_000 });
    await expect(A.page.getByRole('alert').filter({ hasText: 'Einstellungen › Apps verwalten' })).toBeVisible();
    // the request went out as a simple form POST with the token in the body – never in the address
    expect(d.gLogin.revoked.has(token)).toBe(true);
    expect(d.gLogin.revocations).toEqual([`token=${encodeURIComponent(token)}`]);
    expect(A.urls.filter((u) => u.includes('/revoke'))).toEqual(['https://oauth2.googleapis.com/revoke']);
    expect(await storedConnection(A.page)).toBeUndefined();
    // the cloud data stay
    expect(d.gdrive.named('manifest.json')).toHaveLength(1);
    expect(A.consoleLines.filter((l) => /CORS/i.test(l))).toEqual([]);
    expect(d.blocked).toEqual([]);
    expect(A.errors).toEqual([]);
    await A.close();
  });
});
