// What the OAuth specs share (r13-s3a, r13-s3b): a browser context per device with the stand-ins and the net guard
// (oauthDoubles.ts), every address the page sets through pushState/replaceState noted (R13-S3A-B1), console and page errors
// collected (Chrome's network lines for expected answers of a stand-in excepted); the flows on „Sync & Geräte“ (connect over a
// provider's row, take the recovery key, join), and the checks that nothing secret leaves the key store (main database,
// backups, web storage, console, request addresses – the provider's return navigation excepted, G5 – and the cloud).

import type { Browser, Locator, Page } from '@playwright/test';

import { expect, fixClock, freezeDevServer } from './fixtures';
import { type Doubles, enableProviders, isDoubleNetworkLine, routeDoubles } from './oauthDoubles';

export interface Device {
  page: Page;
  errors: string[];
  /** Every console line (all types), for the „no secret in the console“ check. */
  consoleLines: string[];
  /** Every request address of the context. */
  urls: string[];
  /** Every address the page set through pushState/replaceState (R13-S3A-B1). */
  addresses: string[];
  close(): Promise<void>;
}

export const MOBILE = { width: 390, height: 844 };

export async function device(browser: Browser, baseURL: string | undefined, d: Doubles, opts: { enabled?: boolean; mobile?: boolean } = {}): Promise<Device> {
  const context = await browser.newContext({
    baseURL,
    viewport: opts.mobile ? MOBILE : { width: 1440, height: 900 },
    ...(opts.mobile ? { hasTouch: true, isMobile: true } : {}),
    locale: 'de-AT',
    timezoneId: 'Europe/Vienna',
  });
  await routeDoubles(context, d, baseURL ?? 'http://localhost:8087');
  // OneDrive, Dropbox and Google Drive switched on through the development builds' test switch
  if (opts.enabled) await enableProviders(context);
  const addresses: string[] = [];
  await context.exposeBinding('__appAddress', (_src, url: string) => void addresses.push(url));
  await context.addInitScript(() => {
    const note = (url: unknown) => (window as unknown as { __appAddress?: (u: string) => void }).__appAddress?.(new URL(String(url ?? ''), location.href).href);
    for (const name of ['pushState', 'replaceState'] as const) {
      const original = history[name].bind(history);
      history[name] = (state: unknown, title: string, url?: string | URL | null) => {
        original(state, title, url);
        if (url !== undefined && url !== null) note(url);
      };
    }
  });
  const urls: string[] = [];
  context.on('request', (r) => urls.push(r.url()));
  const page = await context.newPage();
  const errors: string[] = [];
  const consoleLines: string[] = [];
  page.on('console', (msg) => {
    consoleLines.push(msg.text());
    if (msg.type() !== 'error' || isDoubleNetworkLine(msg.text(), msg.location().url)) return;
    errors.push(`console.error: ${msg.text()}`);
  });
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  await freezeDevServer(page);
  await fixClock(page);
  return { page, errors, consoleLines, urls, addresses, close: () => context.close() };
}

export async function gotoSync(page: Page): Promise<void> {
  await page.goto('/sync');
  await expect(page.getByTestId('sync-state-label')).toBeVisible({ timeout: 60_000 });
}

/** „Sync & Geräte“ → the provider's row → its explanation (`explains`) → „Mit <label> verbinden“ → sign-in (stand-in) → /oauth → back on /sync. */
export async function connectOAuth(page: Page, label: string, explains: RegExp): Promise<void> {
  await expect(page.getByTestId('sync-state-label')).toHaveText('Nicht verbunden');
  await page.getByRole('button', { name: label, exact: true }).click();
  await expect(page.getByText(explains)).toBeVisible();
  await page.getByRole('button', { name: `Mit ${label} verbinden`, exact: true }).click();
  await page.waitForURL(/\/sync$/, { timeout: 60_000 });
}

/** A takes the key shown once; B joins with it (and takes the folder's state if asked). */
export async function takeKey(page: Page): Promise<string> {
  const keyBlock = page.getByTestId('sync-recovery-key');
  await expect(keyBlock).toBeVisible({ timeout: 30_000 });
  const code = (await page.getByTestId('sync-recovery-code').innerText()).trim();
  expect(code).toMatch(/^([0-9A-HJKMNP-TV-Z]{4}-){8}[0-9A-HJKMNP-TV-Z]{4}$/);
  await keyBlock.getByRole('button', { name: 'Ich habe ihn sicher aufbewahrt' }).click();
  await expect(page.getByTestId('sync-state-label')).toHaveText('Aktuell');
  return code;
}

export async function join(page: Page, code: string): Promise<void> {
  const box = page.getByTestId('sync-join');
  await expect(box).toBeVisible({ timeout: 30_000 });
  await page.getByTestId('sync-join-input').fill(code);
  await box.getByRole('button', { name: 'Beitreten' }).click();
  const adopt = page.getByRole('button', { name: 'Stand aus dem Ordner übernehmen' });
  await expect(adopt.or(page.getByTestId('sync-state-label').filter({ hasText: 'Aktuell' })).first()).toBeVisible();
  if (await adopt.isVisible()) {
    await adopt.click();
    await page.getByRole('button', { name: 'Ja, übernehmen' }).click();
  }
  await expect(page.getByTestId('sync-state-label')).toHaveText('Aktuell');
}

/** Text of every object store of an IndexedDB database ('' when it does not exist). */
export async function dumpDb(page: Page, name: string): Promise<string> {
  return page.evaluate(async (db) => {
    const names = (await indexedDB.databases()).map((d) => d.name);
    if (!names.includes(db)) return '';
    const open = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open(db);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const out: unknown[] = [];
    for (const store of [...open.objectStoreNames]) {
      out.push(
        await new Promise((resolve) => {
          const req = open.transaction(store).objectStore(store).getAll();
          req.onsuccess = () => resolve([store, req.result]);
          req.onerror = () => resolve([store, 'unlesbar']);
        }),
      );
    }
    open.close();
    return JSON.stringify(out);
  }, name);
}

export type StoredConnection = { refreshToken?: string; accessToken?: string; accessExpiresAt?: number; account?: string; accountId?: string; signedInAt?: number };

export async function storedConnection(page: Page): Promise<StoredConnection | undefined> {
  const raw = await page.evaluate(
    () =>
      new Promise<string | undefined>((resolve) => {
        const req = indexedDB.open('boardy-keys');
        req.onsuccess = () => {
          const get = req.result.transaction('keys').objectStore('keys').get('secret:connection');
          get.onsuccess = () => resolve(typeof get.result === 'string' ? get.result : undefined);
          get.onerror = () => resolve(undefined);
        };
        req.onerror = () => resolve(undefined);
      }),
  );
  return raw ? (JSON.parse(raw) as StoredConnection) : undefined;
}

/** Sets times of the kept connection to „ms ago“ by the page's clock (the app's clock is fixed: hours cannot pass otherwise). */
export async function connectionTimesAgo(page: Page, ago: Record<string, number>): Promise<void> {
  await page.evaluate(
    (fields) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('boardy-keys');
        req.onsuccess = () => {
          const store = req.result.transaction('keys', 'readwrite').objectStore('keys');
          const get = store.get('secret:connection');
          get.onsuccess = () => {
            const v = JSON.parse(get.result as string) as Record<string, unknown>;
            for (const [k, ms] of Object.entries(fields)) v[k] = Date.now() - ms;
            const put = store.put(JSON.stringify(v), 'secret:connection');
            put.onsuccess = () => resolve();
            put.onerror = () => reject(put.error);
          };
        };
        req.onerror = () => reject(req.error);
      }),
    ago,
  );
}

export const columnName = (page: Page, i: number) => page.getByRole('textbox', { name: 'Spaltenname' }).nth(i);

export async function renameColumn(page: Page, i: number, name: string): Promise<void> {
  await columnName(page, i).fill(name);
  await columnName(page, i).press('Enter');
}

/** No address the page set ever carried a code, a token, a state or a fragment (R13-S3A-B1). */
export function expectCleanAddresses(dev: Device): void {
  for (const a of dev.addresses) expect(a, `Adresse ${a}`).not.toMatch(/code=|access_token=|state=|error=|#/);
}

/** The navigation back from the provider's sign-in page to `<test origin>/oauth?…` (G5: exempt from „no code in an address“). */
export function isReturnNavigation(url: string): boolean {
  const u = new URL(url);
  return u.pathname === '/oauth' && !/(dropbox|microsoft|google)/.test(u.host);
}

/** G5 and grobes Kriterium (b): nothing secret outside the key store. */
export async function expectNoSecrets(devs: Device[], secrets: string[], cloud: string, plain: string[]): Promise<void> {
  for (const text of plain) expect(cloud).not.toContain(text);
  for (const dev of devs) {
    const places = {
      mainDb: await dumpDb(dev.page, 'boardy'),
      backups: await dumpDb(dev.page, 'boardy-backups'),
      webStorage: await dev.page.evaluate(() => JSON.stringify([{ ...sessionStorage }, { ...localStorage }])),
      console: dev.consoleLines.join('\n'),
      // G5: the return navigation the provider starts (Dropbox: code in the query of /oauth) is exempt – nothing else
      addresses: [...dev.urls.filter((u) => !isReturnNavigation(u)), ...dev.addresses, dev.page.url()].join('\n'),
      cloud,
    };
    expect(places.mainDb.length).toBeGreaterThan(100);
    for (const [where, text] of Object.entries(places)) for (const secret of secrets) expect(text.includes(secret), `${where} enthält ein Geheimnis`).toBe(false);
  }
}

export const toastButton = (page: Page, name: string): Locator => page.getByRole('alert').getByRole('button', { name });
