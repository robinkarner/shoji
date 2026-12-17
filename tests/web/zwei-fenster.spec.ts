// Zwei Fenster derselben App im selben Browser (r14-w1, Auftrag runde14-1.1-web-betrieb W1, Anforderung 9 (b); Befund MT-1;
// N395): two pages of one browser context share the database and the
// BroadcastChannel, as two tabs on localhost do.
// - W1-1: a title changed in A shows in B within 1 s without a reload; so does a column's new name, a setting (the light theme) and
//   a pinboard card moved in A;
// - W1-2: A and B change different fields of the same card one after another – both stay, also after a reload of both;
// - W1-3: B's open title field keeps what B typed while A changes the same card (A's other field shows in B), and B saves its title
//   without taking back A's field;
// - W1-4: B's undo never takes back A's change – after a reload B's stack holds only B's entry.
// Los 1.1-WN, Paket WN1 (RV-W1-7): a sync in A while B (A's second tab) ticks the same card and switches a setting – the other
// device's title, B's tick and B's setting all stay (a second browser context is the other device, its folder mirrored as in
// sync-austausch.spec.ts); back from the back-forward cache (`pageshow` with `persisted`) or after `resume`, A reads what B wrote
// meanwhile without a message (written here straight into the database, as a message lost while A was frozen). The race behind a
// lift or a message on the way is in tests/unit/zweiTabsStore.test.ts (red before WN1); run with --repeat-each=3.
// No fixed waits (L-42): every check polls with a 1-s bound (W1-1) or waits for a state.

import type { Browser, BrowserContext, Locator, Page } from '@playwright/test';

import { kopfzeile } from './ansicht';
import { boxOf, columnHeader, dailyBackupOff, expect, fixClock, freezeDevServer, gotoReady, mouseDrag, onScreen, test, waitReady, wheelSnapOff } from './fixtures';

const SCENE = '[data-tabscene="active"]';
/** W1-1: another tab's change shows within this bound. */
const SOON = { timeout: 1000 };

type Stored = { id: string; title: string; doneAt?: number };

/** The second window: a page in the same context (same IndexedDB, same BroadcastChannel) with the fixture's switches and checks. */
async function secondWindow(page: Page): Promise<{ b: Page; errors: string[] }> {
  const b = await page.context().newPage();
  await dailyBackupOff(b);
  await wheelSnapOff(b);
  await freezeDevServer(b);
  await fixClock(b);
  const errors: string[] = [];
  b.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
  });
  b.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  await gotoReady(b, '/');
  return { b, errors };
}

/** One item as the database holds it (the app's IndexedDB „boardy“). */
async function storedItem(page: Page, id: string): Promise<Stored | undefined> {
  return page.evaluate(
    (itemId) =>
      new Promise<Stored | undefined>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const get = db.transaction('items').objectStore('items').get(itemId);
          get.onsuccess = () => {
            db.close();
            resolve(get.result as Stored | undefined);
          };
          get.onerror = () => reject(get.error);
        };
      }),
    id,
  );
}

/** Open tasks of the seed on screen (no routine: its title belongs to the series), the n-th one, with room around it. */
async function seedTask(page: Page, n = 0): Promise<{ id: string; title: string }> {
  const boxes = page.locator(`${SCENE} [data-checkfor^="it-"][role="checkbox"][aria-checked="false"]`);
  const first = await onScreen(boxes, { inset: { top: 200, bottom: 220 } });
  let id = (await first.getAttribute('data-checkfor'))!;
  if (n > 0) {
    const ids = await boxes.evaluateAll((els) => els.map((e) => e.getAttribute('data-checkfor')!));
    const others = ids.filter((x) => x !== id);
    id = others[n - 1];
  }
  const title = (await cardOf(page, id).getAttribute('aria-label'))!.split(',')[0];
  return { id, title };
}

const cardOf = (page: Page, id: string): Locator => page.locator(`${SCENE} [data-itemid="${id}"]`).first();
const boxOf2 = (page: Page, id: string): Locator => page.locator(`${SCENE} [data-checkfor="${id}"][role="checkbox"]`).first();
const titleField = (page: Page): Locator => page.getByRole('textbox', { name: 'Titel bearbeiten' });
const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const labelled = (title: string) => new RegExp(`^${escaped(title)},`);

/** Renames the card in the window's board: a click opens its title, the new text replaces it, Enter saves. */
async function rename(page: Page, id: string, text: string): Promise<void> {
  await cardOf(page, id).click();
  await expect(titleField(page)).toBeFocused();
  await page.keyboard.press('Control+a');
  await page.keyboard.type(text);
  await page.keyboard.press('Enter');
  await expect(titleField(page)).toHaveCount(0);
}

test.describe('Zwei Fenster: Änderungen kommen an, nichts geht verloren (W1)', { tag: ['@desktop', '@board', '@spalten', '@pinnwand', '@einstellungen'] }, () => {
  test('Titel in A steht binnen 1 s in B, ohne Neuladen', async ({ page }) => {
    await gotoReady(page, '/');
    const { b, errors } = await secondWindow(page);
    const { id } = await seedTask(page);
    await expect(cardOf(b, id)).toBeVisible();
    await rename(page, id, 'Neu aus Fenster A');
    await expect(cardOf(b, id)).toHaveAttribute('aria-label', labelled('Neu aus Fenster A'), SOON);
    expect((await storedItem(b, id))?.title).toBe('Neu aus Fenster A');
    expect(errors).toEqual([]);
  });

  test('A und B ändern nacheinander verschiedene Felder derselben Karte – beide bleiben, auch nach dem Neuladen', async ({ page }) => {
    await gotoReady(page, '/');
    const { b, errors } = await secondWindow(page);
    const { id } = await seedTask(page);
    await rename(page, id, 'Titel von A');
    // B ticks the card right away, from what it showed before A's title came
    await boxOf2(b, id).click();
    await expect.poll(async () => {
      const s = await storedItem(page, id);
      return [s?.title, typeof s?.doneAt];
    }).toEqual(['Titel von A', 'number']);
    await expect(cardOf(b, id)).toHaveAttribute('aria-label', labelled('Titel von A'), SOON);
    await expect(boxOf2(page, id)).toHaveAttribute('aria-checked', 'true', SOON);
    for (const w of [page, b]) {
      await w.reload();
      await waitReady(w);
      await expect(cardOf(w, id)).toHaveAttribute('aria-label', labelled('Titel von A'));
      await expect(boxOf2(w, id)).toHaveAttribute('aria-checked', 'true');
    }
    expect(errors).toEqual([]);
  });

  test('ein offenes Titelfeld in B behält das Getippte, während A dieselbe Karte ändert; B speichert nur seinen Titel', async ({ page }) => {
    await gotoReady(page, '/');
    const { b, errors } = await secondWindow(page);
    const { id, title } = await seedTask(page);
    await cardOf(b, id).click();
    await expect(titleField(b)).toBeFocused();
    await b.keyboard.press('End');
    await b.keyboard.type(' von B');
    // A renames the same card and ticks it
    await rename(page, id, 'Titel von A');
    await boxOf2(page, id).click();
    // A's other field reaches B's card …
    await expect(boxOf2(b, id)).toHaveAttribute('aria-checked', 'true', SOON);
    // … B's field keeps what B typed
    await expect(titleField(b)).toHaveValue(`${title} von B`);
    await expect(titleField(b)).toBeFocused();
    await b.keyboard.press('Enter');
    await expect.poll(async () => {
      const s = await storedItem(b, id);
      return [s?.title, typeof s?.doneAt];
    }).toEqual([`${title} von B`, 'number']);
    await expect(cardOf(page, id)).toHaveAttribute('aria-label', labelled(`${title} von B`), SOON);
    await expect(boxOf2(page, id)).toHaveAttribute('aria-checked', 'true');
    expect(errors).toEqual([]);
  });

  test('Rückgängig in B nimmt die Änderung von A nicht zurück – auch nicht nach dem Neuladen von B', async ({ page }) => {
    await gotoReady(page, '/');
    const { b, errors } = await secondWindow(page);
    const one = await seedTask(page, 0);
    const two = await seedTask(page, 1);
    await rename(page, one.id, 'Von A');
    await expect(cardOf(b, one.id)).toHaveAttribute('aria-label', labelled('Von A'), SOON);
    await rename(b, two.id, 'Von B');
    await expect(cardOf(page, two.id)).toHaveAttribute('aria-label', labelled('Von B'), SOON);
    // B's stack comes from the undo log after a reload: only B's entry
    await b.reload();
    await waitReady(b);
    const undoB = kopfzeile(b).getByRole('button', { name: /^Rückgängig/ });
    await expect(undoB).toBeEnabled();
    await b.keyboard.press('Control+z');
    await expect(cardOf(b, two.id)).toHaveAttribute('aria-label', labelled(two.title));
    // nothing of A's is offered in B
    await expect(undoB).toBeDisabled();
    await expect(cardOf(page, two.id)).toHaveAttribute('aria-label', labelled(two.title), SOON);
    await expect(cardOf(b, one.id)).toHaveAttribute('aria-label', labelled('Von A'));
    expect((await storedItem(page, one.id))?.title).toBe('Von A');
    // A still undoes its own change
    await expect(kopfzeile(page).getByRole('button', { name: /^Rückgängig/ })).toBeEnabled();
    expect(errors).toEqual([]);
  });

  test('Spalte in A umbenannt: B zeigt den neuen Namen binnen 1 s', async ({ page }) => {
    await gotoReady(page, '/');
    const { b, errors } = await secondWindow(page);
    await columnHeader(page, 'Medizin').dblclick({ position: { x: 60, y: 20 } });
    const input = page.getByRole('textbox', { name: /umbenennen$/ });
    await expect(input).toBeFocused();
    await page.keyboard.press('Control+a');
    await page.keyboard.type('Gesundheit');
    await page.keyboard.press('Enter');
    await expect(columnHeader(page, 'Gesundheit')).toBeVisible();
    await expect(columnHeader(b, 'Gesundheit')).toBeVisible(SOON);
    await expect(columnHeader(b, 'Medizin')).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('Einstellung in A (helle Darstellung): B übernimmt sie binnen 1 s', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await gotoReady(page, '/');
    const { b, errors } = await secondWindow(page);
    await b.emulateMedia({ colorScheme: 'dark' });
    const scheme = (w: Page) => w.evaluate(() => document.documentElement.style.colorScheme);
    await expect.poll(() => scheme(b)).toBe('dark');
    await kopfzeile(page).getByRole('button', { name: 'Helle Darstellung' }).click();
    await expect.poll(() => scheme(page)).toBe('light');
    await expect.poll(() => scheme(b), SOON).toBe('light');
    expect(errors).toEqual([]);
  });

  test('Pinnwand-Karte in A verschoben: B zeigt sie binnen 1 s an der neuen Stelle', async ({ page }) => {
    await gotoReady(page, '/');
    const { b, errors } = await secondWindow(page);
    const cards = (w: Page) => w.locator(`${SCENE} [data-canvascard]`);
    for (const w of [page, b]) {
      await w.goto('/pinnwand');
      await expect.poll(() => cards(w).count(), { timeout: 60_000 }).toBeGreaterThan(0);
    }
    type Rect = { id: string; x: number; y: number };
    const rectOf = (w: Page, id: string) =>
      w.evaluate((cardId) => {
        const hook = (window as unknown as { __appCanvas?: { rects(): Rect[] } }).__appCanvas;
        const r = hook?.rects().find((x) => x.id === cardId);
        return r ? { x: Math.round(r.x), y: Math.round(r.y) } : null;
      }, id);
    const card = await onScreen(cards(page), { inset: { top: 200, bottom: 200, left: 200, right: 300 } });
    const id = (await card.getAttribute('data-canvascard'))!;
    const before = await rectOf(page, id);
    expect(before).not.toBeNull();
    await expect.poll(() => rectOf(b, id)).toEqual(before);
    const box = await boxOf(card);
    const from = { x: box.x + Math.min(40, box.width / 2), y: box.y + Math.min(20, box.height / 2) };
    await mouseDrag(page, from, { x: from.x + 120, y: from.y + 80 });
    await expect.poll(() => rectOf(page, id)).not.toEqual(before);
    const moved = await rectOf(page, id);
    await expect.poll(() => rectOf(b, id), SOON).toEqual(moved);
    expect(errors).toEqual([]);
  });
});

// ── WN1: a sync in one tab, the other tab's changes; back from the back-forward cache ──

/** The sync folder of a browser context: the folder dialog hands out an OPFS folder (as in sync-austausch.spec.ts). */
const FOLDER = 'shoji-zwei-fenster';

/** Every window of `context` picks the OPFS folder FOLDER (before its first page loads). */
async function folderPicker(context: BrowserContext): Promise<void> {
  await context.addInitScript((name: string) => {
    (window as unknown as { showDirectoryPicker: () => Promise<FileSystemDirectoryHandle> }).showDirectoryPicker = async () =>
      (await navigator.storage.getDirectory()).getDirectoryHandle(name, { create: true });
  }, FOLDER);
}

/** The other device: its own context (own database, own OPFS folder), with the fixture's clock and checks. */
async function otherDevice(browser: Browser, baseURL: string | undefined): Promise<{ d: Page; errors: string[]; close: () => Promise<void> }> {
  const context = await browser.newContext({ baseURL, viewport: { width: 1440, height: 900 }, locale: 'de-AT', timezoneId: 'Europe/Vienna' });
  await folderPicker(context);
  const d = await context.newPage();
  await dailyBackupOff(d);
  await wheelSnapOff(d);
  await freezeDevServer(d);
  await fixClock(d);
  const errors: string[] = [];
  d.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
  });
  d.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  return { d, errors, close: () => context.close() };
}

/** All files of a context's folder as { path: text }. */
function readFolder(page: Page): Promise<Record<string, string>> {
  return page.evaluate(async (name: string) => {
    const out: Record<string, string> = {};
    type Dir = FileSystemDirectoryHandle & { entries(): AsyncIterable<[string, FileSystemHandle]> };
    const walk = async (dir: Dir, prefix: string): Promise<void> => {
      for await (const [n, h] of dir.entries()) {
        if (h.kind === 'file') out[prefix + n] = await (await (h as FileSystemFileHandle).getFile()).text();
        else await walk(h as Dir, `${prefix}${n}/`);
      }
    };
    await walk((await (await navigator.storage.getDirectory()).getDirectoryHandle(name, { create: true })) as Dir, '');
    return out;
  }, FOLDER);
}

/** The cloud client: every file of `from`'s folder into `to`'s. */
async function mirror(from: Page, to: Page): Promise<void> {
  const files = await readFolder(from);
  await to.evaluate(
    async ({ name, entries }: { name: string; entries: [string, string][] }) => {
      const root = await (await navigator.storage.getDirectory()).getDirectoryHandle(name, { create: true });
      for (const [path, text] of entries) {
        const parts = path.split('/');
        let dir = root;
        for (const part of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(part, { create: true });
        const w = await (await dir.getFileHandle(parts[parts.length - 1], { create: true })).createWritable();
        await w.write(text);
        await w.close();
      }
    },
    { name: FOLDER, entries: Object.entries(files) },
  );
}

/** From the settings to „Sync & Geräte“. */
async function openSync(page: Page): Promise<void> {
  await gotoReady(page, '/settings');
  await page.getByRole('button', { name: 'Sync & Geräte öffnen' }).click();
  await expect(page).toHaveURL(/\/sync$/);
}

/** A new encrypted workspace in the (empty) folder; returns its recovery key. */
async function createWorkspace(page: Page): Promise<string> {
  await openSync(page);
  await page.getByRole('button', { name: 'Ordner', exact: true }).click();
  const create = page.getByTestId('sync-create');
  await expect(create).toBeVisible({ timeout: 30_000 });
  await create.getByRole('button', { name: 'Neu anlegen', exact: true }).click();
  const keyBlock = page.getByTestId('sync-recovery-key');
  await expect(keyBlock).toBeVisible();
  const code = (await page.getByTestId('sync-recovery-code').innerText()).trim();
  await keyBlock.getByRole('button', { name: 'Ich habe ihn sicher aufbewahrt' }).click();
  await expect(page.getByText(/^Zuletzt /)).toBeVisible();
  return code;
}

/** A fresh device (everything deleted) joins with the key and takes the workspace's state without a question. */
async function joinFresh(d: Page, from: Page, code: string): Promise<void> {
  await gotoReady(d, '/settings');
  await d.getByRole('button', { name: 'Alles löschen' }).click();
  await d.getByRole('button', { name: 'Ja, löschen' }).click();
  await expect(d.getByText('Alle Daten gelöscht')).toBeVisible();
  await mirror(from, d);
  await d.getByRole('button', { name: 'Sync & Geräte öffnen' }).click();
  await d.getByRole('button', { name: 'Ordner', exact: true }).click();
  const join = d.getByTestId('sync-join');
  await expect(join).toBeVisible();
  await d.getByTestId('sync-join-input').fill(code);
  await join.getByRole('button', { name: 'Beitreten' }).click();
  await expect(join).toHaveCount(0);
  await expect(d.getByText(/^Zuletzt /)).toBeVisible({ timeout: 30_000 });
  await expect(d.getByTestId('sync-choice')).toHaveCount(0);
}

/** „Jetzt abgleichen“ on the open sync page, until „Aktuell“. */
async function syncNow(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Jetzt abgleichen' }).click();
  await expect(page.getByTestId('sync-state-label')).toHaveText('Aktuell', { timeout: 30_000 });
}

/** The settings as the database holds them. */
function storedSettings(page: Page): Promise<{ theme?: string }> {
  return page.evaluate(
    () =>
      new Promise<{ theme?: string }>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const get = db.transaction('settings').objectStore('settings').get('settings');
          get.onsuccess = () => {
            db.close();
            resolve(JSON.parse((get.result as { value?: string } | undefined)?.value ?? '{}') as { theme?: string });
          };
          get.onerror = () => reject(get.error);
        };
      }),
  );
}

/** A title written straight into the database – no write of the app, no message to the other tabs (one lost while frozen). */
function writeTitleUnseen(page: Page, id: string, title: string): Promise<void> {
  return page.evaluate(
    ({ itemId, text }) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction('items', 'readwrite');
          const store = tx.objectStore('items');
          const get = store.get(itemId);
          get.onsuccess = () => store.put({ ...(get.result as object), title: text, updatedAt: Date.now() + 1000 });
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    { itemId: id, text: title },
  );
}

test.describe('Zwei Fenster: Abgleich und Rückkehr (WN1)', { tag: ['@desktop', '@board', '@einstellungen'] }, () => {
  test('Abgleich in A, während B dieselbe Karte abhakt und die Darstellung wechselt: Titel vom anderen Gerät, Haken und Einstellung bleiben', async ({ page, browser, baseURL }) => {
    test.setTimeout(240_000);
    await page.emulateMedia({ colorScheme: 'dark' });
    await folderPicker(page.context());
    await gotoReady(page, '/');
    const { b, errors } = await secondWindow(page);
    await b.emulateMedia({ colorScheme: 'dark' });
    const { id } = await seedTask(page);
    const other = await otherDevice(browser, baseURL);
    try {
      const code = await createWorkspace(page);
      await joinFresh(other.d, page, code);
      // the other device renames the card and syncs; its files come over
      await gotoReady(other.d, '/');
      await rename(other.d, id, 'Vom anderen Gerät');
      await openSync(other.d);
      await syncNow(other.d);
      await mirror(other.d, page);
      // B (A's second tab) ticks the same card and switches the theme
      await boxOf2(b, id).click();
      await kopfzeile(b).getByRole('button', { name: 'Helle Darstellung' }).click();
      await expect.poll(async () => typeof (await storedItem(b, id))?.doneAt).toBe('number');
      // A syncs: the other device's title arrives, B's tick and B's setting stay
      await syncNow(page);
      await expect.poll(async () => {
        const s = await storedItem(page, id);
        return [s?.title, typeof s?.doneAt];
      }).toEqual(['Vom anderen Gerät', 'number']);
      expect((await storedSettings(page)).theme).toBe('lite');
      await expect(cardOf(b, id)).toHaveAttribute('aria-label', labelled('Vom anderen Gerät'), SOON);
      await expect(boxOf2(b, id)).toHaveAttribute('aria-checked', 'true');
      await expect.poll(() => b.evaluate(() => document.documentElement.style.colorScheme)).toBe('light');
      expect(errors).toEqual([]);
      expect(other.errors).toEqual([]);
    } finally {
      await other.close();
    }
  });

  for (const [way, back] of [
    ['aus dem Zurück-Cache (pageshow)', () => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }))],
    ['nach dem Einfrieren (resume)', () => document.dispatchEvent(new Event('resume'))],
  ] as const) {
    test(`zurück ${way}: A liest, was B inzwischen schrieb, auch ohne Nachricht`, async ({ page }) => {
      await gotoReady(page, '/');
      const { b, errors } = await secondWindow(page);
      const { id, title } = await seedTask(page);
      await writeTitleUnseen(b, id, 'Während A schlief');
      // no message: A still shows its title
      await expect(cardOf(page, id)).toHaveAttribute('aria-label', labelled(title));
      await page.evaluate(back);
      await expect(cardOf(page, id)).toHaveAttribute('aria-label', labelled('Während A schlief'), { timeout: 5000 });
      expect(errors).toEqual([]);
    });
  }
});
