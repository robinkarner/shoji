// Paket r13-u10 – Einführung „Möchtest du Fächer-Arten ansehen?“ (Auftrag runde13-oberflaeche, Paket U10; Robin N061 V355:
// „standard mit kleiner schönen animation beim ersten mal wie es eingestellt ist. Angefangen mit "Möchtest du Buckettypen
// ansehnen"“; FT §7). Geprüft im Board, Maus 1440 × 900, dazu das Handy (390 × 844, Touch) im Spalten-Manager:
// - Frage einmal: nie beim Start der App; beim ersten Öffnen des Fächer-Fensters einer Spalte ohne Fächer oben die Frage mit
//   „Später“ und „Ansehen“, der erste Fokus bleibt auf der ersten Karte; danach (auch nach „Später“, auch nach dem Neuladen) nie
//   wieder auf diesem Gerät; der Merker liegt in der Flag-Ablage (`intro.slotKinds`).
// - Ansehen: dieselben drei Karten gestapelt mit je einer Schleife (Projekt, Wochentage mit „Mi 7.“, Eigene), nichts gewählt; eine
//   Wahl ist die Wahl wie bisher und klappt die Bilder weg; der Link „Fächer-Arten ansehen“ zeigt sie jederzeit wieder.
// - Keine Frage, wenn eine Spalte schon eine andere Art als „Eigene“ hat (Wissen wandert mit den Daten, kein Sync-Wert).
// - Render-Probe: die Schleife läuft (Lage ändert sich je Bild) ohne einen React-Commit; Gegenfall: „Bewegung reduzieren“ zur
//   Laufzeit rendert die Bilder neu, danach stehen sie still. „Bewegung reduzieren“ beim Laden: stehende Bilder, Kasterl am Ziel.
// - Fenster im Bild (R13-U10-B1): in niedrigen Fenstern (Maus 1440 × 760, iPad quer 1024 × 768 Touch) rückt das Fenster nach
//   „Ansehen“ und nach dem Link so weit hoch wie nötig; „Fertig“ und „+ Etikett“ bleiben erreichbar.
// - r13-fk1 (FK1-E2, FK1-E5; Robin N161 V525): the compartments and the categories have a window each – the button of a column's half
//   says „Fächer von „Sport“ bearbeiten“, the window „Fächer · Sport“; R13-U10-B1 is strict again: „+ Fach“ and, in the window
//   „Kategorien“ with its picture, „+ Kategorie“ stand in view without scrolling (their fixed head) – the relaxed case of r13-g22
//   („+ Kategorie“ over the list) is replaced by it (L-78).

import type { Locator, Page } from '@playwright/test';

import { spaltenBearbeitenUmschalten } from './ansicht';
import { boxOf, expect, gotoReady, installRenderCounter, readRenderCount, startRenderCount, test } from './fixtures';

const SCENE = '[data-tabscene="active"]';
const QUESTION = 'Möchtest du sehen, wie Fächer funktionieren?';
const FLAG = 'intro.slotKinds';
// r13-fk1 (FK1-E1, FK1-E2): the half „Fächer“ of a column's cell in the row, its window „Fächer · <Spalte>“ (until r13-fk1 one
// button and window „Fächer und Kategorien“)
const slotsButton = (page: Page, name: string) => page.locator(SCENE).getByRole('button', { name: `Fächer von „${name}“ bearbeiten`, exact: true });
const dialogOf = (page: Page) => page.getByRole('dialog', { name: /^Fächer · / });
const intro = (page: Page) => page.getByRole('group', { name: QUESTION });
const scenes = (page: Page) => page.locator('[data-kindloop]');
// r13-g23 (G23-E3): „Heute“ has its loop too (a still image until then)
const KINDS = ['stages', 'weekdays', 'free', 'today'] as const;

async function storedFlag(page: Page): Promise<string | undefined> {
  return page.evaluate(
    (key) =>
      new Promise<string | undefined>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const get = db.transaction('settings', 'readonly').objectStore('settings').get(key);
          get.onsuccess = () => {
            resolve((get.result as { value?: string } | undefined)?.value);
            db.close();
          };
          get.onerror = () => reject(get.error);
        };
      }),
    FLAG,
  );
}

async function readColumns(page: Page): Promise<{ id: string; name: string; slots?: { id: string; label: string; weekday?: number }[]; slotMode?: string }[]> {
  return page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const all = db.transaction('columns', 'readonly').objectStore('columns').getAll();
          all.onsuccess = () => {
            resolve(all.result);
            db.close();
          };
          all.onerror = () => reject(all.error);
        };
      }),
  );
}

async function putColumn(page: Page, record: object): Promise<void> {
  await page.evaluate(
    (row) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction('columns', 'readwrite');
          tx.objectStore('columns').put(row);
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    record,
  );
}

/** The compartments window of `name` open; `enter`: switch the board's edit mode on first (it stays on after the window's „Fertig“). */
async function openWindow(page: Page, name: string, enter = true) {
  if (enter) {
    await spaltenBearbeitenUmschalten(page);
    await page.waitForTimeout(300);
  }
  await slotsButton(page, name).click();
  const dialog = dialogOf(page);
  await expect(dialog).toBeVisible();
  return dialog;
}

/** Per scene: the moving card's computed transform and opacity in each of `frames` painted frames (rAF, no timer). */
async function sampleCards(page: Page, frames: number): Promise<Record<string, string[]>> {
  return page.evaluate(
    ({ n, kinds }) =>
      new Promise<Record<string, string[]>>((resolve) => {
        const out: Record<string, string[]> = Object.fromEntries(kinds.map((k) => [k, [] as string[]]));
        let i = 0;
        const step = () => {
          for (const k of kinds) {
            const el = document.querySelector<HTMLElement>(`[data-kindloopcard="${k}"]`);
            const cs = el ? getComputedStyle(el) : null;
            out[k].push(cs ? `${cs.transform}|${cs.opacity}` : 'none');
          }
          if (++i >= n) resolve(out);
          else requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      }),
    { n: frames, kinds: [...KINDS] },
  );
}

const distinct = (xs: readonly string[]) => new Set(xs).size;
/** A whole loop and a bit (3.2 s at 60 Hz ≈ 192 frames): every phase of every scene – the holds too – lies in the window. */
const LOOP_FRAMES = 210;

/** The card's box inside its scene relative to the scene, and the rows' boxes. */
async function sceneLayout(page: Page, kind: string) {
  return page.evaluate((k) => {
    const scene = document.querySelector<HTMLElement>(`[data-kindloop="${k}"]`)!;
    const s = scene.getBoundingClientRect();
    const rel = (r: DOMRect) => ({ x: r.left - s.left, y: r.top - s.top, w: r.width, h: r.height });
    const card = rel(scene.querySelector<HTMLElement>(`[data-kindloopcard="${k}"]`)!.getBoundingClientRect());
    const rows = [...scene.querySelectorAll<HTMLElement>('[data-kindlooprow]')].map((el) => ({ index: Number(el.dataset.kindlooprow), ...rel(el.getBoundingClientRect()) }));
    return { card, rows, scene: { w: s.width, h: s.height }, text: (scene.textContent ?? '').trim() };
  }, kind);
}

const insideRow = (card: { y: number; h: number }, row: { y: number; h: number }) => card.y >= row.y - 0.5 && card.y + card.h <= row.y + row.h + 0.5;

/**
 * R13-U10-B1: the window lies wholly in the viewport and its footer („Fertig“) and its „+“ are reachable – each inside the viewport
 * and hit at its middle (nothing over it), without any scrolling. Empty when it holds, else what is out.
 * r13-g22 (G22-E1, the fourth kind „Heute“ with its picture) had relaxed it: in the shared window the pictures pushed „+ Kategorie“
 * under the footer, reached by scrolling the list (R13-G22-B2). r13-fk1 (FK1-E5, V525) replaces that by the strict criterion again:
 * each part has its window (`title` „Fächer“ or „Kategorien“) and its „+“ in the fixed head – in view without scrolling.
 */
async function windowOutOfView(page: Page, title: 'Fächer' | 'Kategorien', names: readonly string[]): Promise<string[]> {
  return page.evaluate(
    ({ title, names }) => {
      // the panel itself: RN-Web's modal around it is a dialog over the whole viewport too – the innermost one
      const dialog = [...document.querySelectorAll<HTMLElement>('[role="dialog"]')].find((d) => (d.textContent ?? '').startsWith(`${title} · `) && !d.querySelector('[role="dialog"]'));
      if (!dialog) return ['no window'];
      const out: string[] = [];
      const vh = window.innerHeight;
      const w = dialog.getBoundingClientRect();
      if (w.top < 0 || w.bottom > vh) out.push(`window ${Math.round(w.top)}–${Math.round(w.bottom)} of ${vh}`);
      for (const name of names) {
        const b = [...dialog.querySelectorAll<HTMLElement>('[role="button"]')].find((el) => (el.getAttribute('aria-label') ?? el.textContent ?? '').trim() === name);
        const r = b?.getBoundingClientRect();
        if (!b || !r) out.push(`${name}: missing`);
        else if (r.top < 0 || r.bottom > vh) out.push(`${name} ${Math.round(r.top)}–${Math.round(r.bottom)} of ${vh}`);
        else if (!b.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2))) out.push(`${name}: covered`);
      }
      return out;
    },
    { title, names },
  );
}

/**
 * R13-U10-B1 in a low window (the iPad held across, a laptop's window): „Ansehen“ and the link grow the window by its pictures –
 * it moves up as far as needed and stays wholly in view, „Fertig“ closes it; without the pictures it stands below its button again.
 * r13-fk1 (strict again, FK1-E5): with „Eigene“ chosen and the four pictures open „+ Fach“ stands in view without scrolling; the
 * window „Kategorien“ of the same column with its picture open shows „+ Kategorie“ the same way.
 */
async function windowStaysInView(page: Page, act: (target: Locator) => Promise<void>) {
  await gotoReady(page, '/');
  // r13-gk3 (SPEZ N187 §3.3): the menu „Ansicht“ › „Spalten bearbeiten …“ starts the mode
  await spaltenBearbeitenUmschalten(page);
  await page.waitForTimeout(300);
  const button = slotsButton(page, 'Sport');
  await act(button);
  const dialog = dialogOf(page);
  await expect(dialog).toBeVisible();
  await expect(intro(page)).toBeVisible();
  const anchor = await boxOf(button);
  await expect.poll(() => windowOutOfView(page, 'Fächer', ['Fertig']), 'with the question').toEqual([]);
  expect((await boxOf(dialog)).y, 'with the question: below its button').toBeGreaterThanOrEqual(anchor.y + anchor.height);
  await act(intro(page).getByRole('button', { name: 'Ansehen', exact: true }));
  await expect(scenes(page)).toHaveCount(4);
  await expect.poll(() => windowOutOfView(page, 'Fächer', ['Fertig']), 'after „Ansehen“').toEqual([]);
  await act(dialog.getByRole('button', { name: 'Bilder ausblenden', exact: true }));
  await expect(scenes(page)).toHaveCount(0);
  await expect.poll(async () => (await boxOf(dialog)).y, 'pictures hidden: below its button again').toBeGreaterThanOrEqual(anchor.y + anchor.height);
  expect(await windowOutOfView(page, 'Fächer', ['Fertig'])).toEqual([]);
  await act(dialog.getByRole('button', { name: 'Wie funktionieren Fächer?', exact: true }));
  await expect(scenes(page)).toHaveCount(4);
  await expect.poll(() => windowOutOfView(page, 'Fächer', ['Fertig']), 'after the link').toEqual([]);
  // r13-fk1 (strict, FK1-E5): „Eigene“ (one compartment, the pictures fold away), the pictures again – „+ Fach“ in view without scrolling
  await act(dialog.getByRole('radio', { name: 'Eigene' }));
  await expect(scenes(page)).toHaveCount(0);
  await act(dialog.getByRole('button', { name: 'Wie funktionieren Fächer?', exact: true }));
  await expect(scenes(page)).toHaveCount(4);
  await expect.poll(() => windowOutOfView(page, 'Fächer', ['Fertig', 'Fach anlegen']), 'Eigene with the pictures: „+ Fach“').toEqual([]);
  await act(dialog.getByRole('button', { name: 'Fertig', exact: true }));
  await expect(dialog).toHaveCount(0);
  // r13-fk1 (strict, FK1-E5, V525): the window „Kategorien“ of the column with its picture – „+ Kategorie“ in view without scrolling
  await act(page.locator(SCENE).getByRole('button', { name: 'Kategorien von „Sport“ bearbeiten', exact: true }));
  const labels = page.getByRole('dialog', { name: /^Kategorien · / });
  await expect(labels).toBeVisible();
  await act(labels.getByRole('button', { name: 'Wie funktionieren Kategorien?', exact: true }));
  await expect(labels.getByRole('button', { name: 'Bild ausblenden', exact: true })).toBeVisible();
  await expect.poll(() => windowOutOfView(page, 'Kategorien', ['Fertig', 'Kategorie anlegen']), 'Kategorien with the picture: „+ Kategorie“').toEqual([]);
  await act(labels.getByRole('button', { name: 'Fertig', exact: true }));
  await expect(labels).toHaveCount(0);
}

test.describe('r13-u10 · Einführung der Fächer-Arten, Maus 1440', { tag: ['@desktop', '@faecher'] }, () => {
  test('Frage einmal: nie beim Start; beim ersten Öffnen ohne Fächer oben, Fokus auf der ersten Karte; nach „Später“ nie wieder, auch nach dem Neuladen', async ({ page }) => {
    await gotoReady(page, '/');
    // never at the app's start
    await expect(page.getByText(QUESTION)).toHaveCount(0);
    expect(await storedFlag(page), 'nothing stored at the start').toBeUndefined();
    const dialog = await openWindow(page, 'Sport');
    await expect(intro(page)).toBeVisible();
    await expect(intro(page).getByRole('button', { name: 'Später', exact: true })).toBeVisible();
    await expect(intro(page).getByRole('button', { name: 'Ansehen', exact: true })).toBeVisible();
    // above the kinds; the choice stays as it was: nothing chosen, the first card has the first focus
    const q = await boxOf(intro(page));
    const kinds = dialog.getByRole('radio');
    expect(q.y + q.height, 'the question stands above the cards').toBeLessThanOrEqual((await boxOf(kinds.first())).y);
    expect(await kinds.evaluateAll((els) => els.map((e) => e.getAttribute('aria-checked')))).toEqual(['false', 'false', 'false', 'false']);
    await expect(kinds.first()).toBeFocused();
    await expect(scenes(page)).toHaveCount(0);
    await dialog.screenshot({ path: test.info().outputPath('u10-frage.png') });
    // the link waits while the question asks the same
    await expect(dialog.getByRole('button', { name: 'Wie funktionieren Fächer?', exact: true })).toHaveCount(0);
    // written when it shows (so „Später“ and closing count too)
    await expect.poll(() => storedFlag(page)).toMatch(/^\d+$/);
    await intro(page).getByRole('button', { name: 'Später', exact: true }).click();
    await expect(intro(page)).toHaveCount(0);
    await expect(kinds.first(), 'the focus goes to the cards').toBeFocused();
    await expect(scenes(page)).toHaveCount(0);
    await expect(dialog.getByRole('button', { name: 'Wie funktionieren Fächer?', exact: true })).toBeVisible();
    await dialog.getByRole('button', { name: 'Fertig' }).click();
    // another column without compartments, the same session: no question
    await openWindow(page, 'Medizin', false);
    await expect(dialogOf(page).getByText('FÄCHER', { exact: true })).toBeVisible();
    await expect(intro(page)).toHaveCount(0);
    await dialogOf(page).getByRole('button', { name: 'Fertig' }).click();
    // after a reload (the flag store): still none
    await gotoReady(page, '/');
    await openWindow(page, 'Sport');
    await expect(dialogOf(page).getByText('FÄCHER', { exact: true })).toBeVisible();
    await expect(intro(page)).toHaveCount(0);
  });

  test('Ansehen: vier Karten mit je einer Schleife (seit r13-g23 auch „Heute“), nichts gewählt; eine Wahl ist die Wahl wie bisher und klappt die Bilder weg; der Link zeigt sie wieder', async ({ page }) => {
    await gotoReady(page, '/');
    const dialog = await openWindow(page, 'Sport');
    await intro(page).getByRole('button', { name: 'Ansehen', exact: true }).click();
    await expect(intro(page)).toHaveCount(0);
    await expect(scenes(page)).toHaveCount(4);
    // r13-g3 (G3-E3): the pictures in the order of the cards – Eigene, Projekt, Wochentage; r13-g22 (G22-E1): „Heute“ at the end
    // (r13-g23: with its loop – the name turns from „Heute · Mo“ to „Heute · Di“, the card says „Mo“, then „seit Mo“)
    expect(await scenes(page).evaluateAll((els) => els.map((e) => [e.getAttribute('data-kindloop'), e.getAttribute('data-kindloopstill')]))).toEqual([
      ['free', '0'],
      ['stages', '0'],
      ['weekdays', '0'],
      ['today', '0'],
    ]);
    const kinds = dialog.getByRole('radio');
    expect(await kinds.evaluateAll((els) => els.map((e) => [e.getAttribute('aria-label'), e.getAttribute('aria-checked')]))).toEqual([
      ['Eigene', 'false'],
      ['Projekt', 'false'],
      ['Wochentage', 'false'],
      ['Heute', 'false'],
    ]);
    await expect(kinds.first(), 'the focus goes to the cards').toBeFocused();
    // the scenes name what they show: the stages, this week's days with their dates (W41: Di 6., Mi 7., Do 8.), own names
    expect((await sceneLayout(page, 'stages')).text).toBe('PlanDoDone');
    expect((await sceneLayout(page, 'weekdays')).text).toBe('Di 6.Mi 7.Do 8.');
    expect((await sceneLayout(page, 'free')).text).toBe('IdeenEinkauf');
    expect((await sceneLayout(page, 'today')).text).toBe('Heute · MoHeute · DiMoseit Mo');
    // the scenes are hidden from assistive technology (the cards' names and hints say it)
    expect(await scenes(page).evaluateAll((els) => els.every((e) => e.getAttribute('aria-hidden') === 'true'))).toBe(true);
    // stacked one per row inside the window
    const boxes = await Promise.all([0, 1, 2, 3].map((i) => boxOf(kinds.nth(i))));
    expect(boxes[1].y).toBeGreaterThanOrEqual(boxes[0].y + boxes[0].height - 1);
    expect(boxes[2].y).toBeGreaterThanOrEqual(boxes[1].y + boxes[1].height - 1);
    expect(boxes[3].y).toBeGreaterThanOrEqual(boxes[2].y + boxes[2].height - 1);
    const win = await boxOf(dialog);
    for (const b of boxes) expect(b.x + b.width).toBeLessThanOrEqual(win.x + win.width);
    // the loop moves: the card's transform or opacity changes from frame to frame
    const samples = await sampleCards(page, LOOP_FRAMES);
    for (const k of KINDS) expect(distinct(samples[k]), `${k} moves`).toBeGreaterThan(20);
    await dialog.screenshot({ path: test.info().outputPath('u10-ansehen.png') });
    // a choice is the choice as before: Wochentage shows its switches; the pictures fold away. r13-g2 (G2-E1): the choice lays out
    // Mo–Fr at once (before: nothing stored until the first day)
    await dialog.getByRole('radio', { name: 'Wochentage' }).click();
    await expect(dialog.getByRole('radio', { name: 'Wochentage' })).toHaveAttribute('aria-checked', 'true');
    await expect(scenes(page)).toHaveCount(0);
    await expect(dialog.getByRole('button', { name: 'Mittwoch', exact: true })).toBeVisible();
    await expect.poll(async () => (await readColumns(page)).find((c) => c.name === 'Sport')?.slots?.map((s) => s.label)).toEqual(['Mo', 'Di', 'Mi', 'Do', 'Fr']);
    // the link shows them again (the chosen card stays chosen), and hides them
    await dialog.getByRole('button', { name: 'Wie funktionieren Fächer?', exact: true }).click();
    await expect(scenes(page)).toHaveCount(4);
    await expect(dialog.getByRole('radio', { name: 'Wochentage' })).toHaveAttribute('aria-checked', 'true');
    await dialog.getByRole('button', { name: 'Bilder ausblenden', exact: true }).click();
    await expect(scenes(page)).toHaveCount(0);
    await expect(dialog.getByRole('button', { name: 'Mittwoch', exact: true })).toBeVisible();
    await dialog.getByRole('button', { name: 'Samstag', exact: true }).click();
    await expect.poll(async () => (await readColumns(page)).find((c) => c.name === 'Sport')?.slots?.map((s) => s.label)).toEqual(['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa']);
    expect((await readColumns(page)).find((c) => c.name === 'Sport')?.slotMode).toBe('weekdays');
  });

  test('keine Frage, wenn eine Spalte schon eine andere Art als „Eigene“ hat; der Link bleibt', async ({ page }) => {
    await gotoReady(page, '/');
    const sport = (await readColumns(page)).find((c) => c.name === 'Sport')!;
    await putColumn(page, { ...sport, slots: [{ id: 'wd-3', label: 'Mi', weekday: 3 }], slotMode: 'weekdays' });
    await gotoReady(page, '/');
    const dialog = await openWindow(page, 'Medizin');
    await expect(dialog.getByText('FÄCHER', { exact: true })).toBeVisible();
    await expect(intro(page)).toHaveCount(0);
    await expect(dialog.getByRole('button', { name: 'Wie funktionieren Fächer?', exact: true })).toBeVisible();
    expect(await storedFlag(page), 'not shown, not stored').toBeUndefined();
    await dialog.getByRole('button', { name: 'Fertig' }).click();
    // a column with compartments of its own never asks either
    await openWindow(page, 'Sport', false);
    await expect(dialogOf(page).getByRole('radio', { name: 'Wochentage' })).toHaveAttribute('aria-checked', 'true');
    await expect(intro(page)).toHaveCount(0);
  });

  test('Render-Probe: die Schleife läuft ohne React-Commit; Gegenfall: „Bewegung reduzieren“ zur Laufzeit rendert die Bilder, danach stehen sie', async ({ page }) => {
    // r13-fk1: the window's frame (its measured height) is ColumnPartWindow
    const names = ['KindLoopImpl', 'KindCards', 'SlotEditor', 'ColumnSlotsDialog', 'ColumnPartWindow'];
    await installRenderCounter(page, names);
    await gotoReady(page, '/');
    await openWindow(page, 'Sport');
    await intro(page).getByRole('button', { name: 'Ansehen', exact: true }).click();
    await expect(scenes(page)).toHaveCount(4);
    // the window settles (its measured height, the focus) – count from here on
    await page.waitForTimeout(400);
    expect(await startRenderCount(page), 'tracked components mounted').toBeGreaterThanOrEqual(6);
    const moving = await sampleCards(page, LOOP_FRAMES);
    for (const k of KINDS) expect(distinct(moving[k]), `${k} moves`).toBeGreaterThan(20);
    const counts = await readRenderCount(page);
    expect(counts, `renders while looping ${JSON.stringify(counts)}`).toEqual(Object.fromEntries([['commits', 0], ...names.map((n) => [n, 0])]));
    // counter case in the same kind of window: reduced motion switched on now renders the three scenes (still images)
    expect(await startRenderCount(page)).toBeGreaterThanOrEqual(6);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect.poll(async () => (await readRenderCount(page)).KindLoopImpl, 'the scenes render for the still images').toBeGreaterThanOrEqual(3);
    expect((await readRenderCount(page)).commits).toBeGreaterThan(0);
    await expect(scenes(page).first()).toHaveAttribute('data-kindloopstill', '1');
    const still = await sampleCards(page, 20);
    for (const k of KINDS) expect(distinct(still[k]), `${k} stands`).toBe(1);
  });

  test('„Bewegung reduzieren“ beim Laden: stehende Bilder, jedes Kasterl an seinem Platz (Dunkel)', async ({ page }) => {
    // the dark theme too (it follows the system at the start): the still images are the evidence's picture of the dark scenes
    await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'dark' });
    await gotoReady(page, '/');
    await openWindow(page, 'Sport');
    await intro(page).getByRole('button', { name: 'Ansehen', exact: true }).click();
    await expect(scenes(page)).toHaveCount(4);
    expect(await scenes(page).evaluateAll((els) => els.map((e) => e.getAttribute('data-kindloopstill')))).toEqual(['1', '1', '1', '1']);
    const samples = await sampleCards(page, 30);
    for (const k of KINDS) expect(distinct(samples[k]), `${k} stands`).toBe(1);
    // Projekt: the card in „Do“ (its arrow moves it on); Wochentage: in Wednesday; Eigene: in „Einkauf“
    const stages = await sceneLayout(page, 'stages');
    expect(insideRow(stages.card, stages.rows.find((r) => r.index === 1)!), 'Projekt: in „Do“').toBe(true);
    const days = await sceneLayout(page, 'weekdays');
    expect(insideRow(days.card, days.rows.find((r) => r.index === 1)!), 'Wochentage: in „Mi 7.“').toBe(true);
    const own = await sceneLayout(page, 'free');
    expect(insideRow(own.card, own.rows.find((r) => r.index === 2)!), 'Eigene: in „Einkauf“').toBe(true);
    // r13-g23: Heute – the card in „Heute“ (two rows high, its name on top) after the day turned: „Heute · Di“, „seit Mo“
    const today = await sceneLayout(page, 'today');
    expect(insideRow(today.card, today.rows.find((r) => r.index === 0)!), 'Heute: in „Heute“').toBe(true);
    const shown = await page.locator('[data-kindloop="today"]').evaluate((scene) =>
      [...scene.querySelectorAll<HTMLElement>('div')].filter((el) => el.children.length === 0 && (el.textContent ?? '').trim() !== '' && Number(getComputedStyle(el).opacity) > 0.5).map((el) => el.textContent),
    );
    expect(shown).toEqual(['Heute · Di', 'seit Mo']);
    for (const s of [stages, days, own, today]) expect(s.card.x + s.card.w).toBeLessThanOrEqual(s.scene.w);
    const opacities = await page.locator('[data-kindloopcard]').evaluateAll((els) => els.map((e) => getComputedStyle(e).opacity));
    expect(opacities).toEqual(['1', '1', '1', '1']);
    await page.getByRole('radiogroup').screenshot({ path: test.info().outputPath('u10-still-dunkel.png') });
  });
});

test.describe('r13-u10 · Fenster bleibt im Bild, Maus 1440 × 760', { tag: ['@desktop', '@faecher'] }, () => {
  test.use({ viewport: { width: 1440, height: 760 } });
  // r13-fk1 (L-78): the relaxed case „„+ Kategorie“ im Bild oder über die Liste erreichbar“ of r13-g22 replaced by the strict one
  test('R13-U10-B1: nach „Ansehen“ und nach dem Link liegen das Fenster und „Fertig“ ganz im Bild; „+ Fach“ und „+ Kategorie“ (mit Bildern) ohne Scrollen im Bild', async ({ page }) => {
    await windowStaysInView(page, (target) => target.click());
  });
});

test.describe('r13-u10 · Fenster bleibt im Bild, iPad quer 1024 × 768 Touch', { tag: ['@tablet', '@faecher'] }, () => {
  test.use({ hasTouch: true });
  test('R13-U10-B1: nach „Ansehen“ und nach dem Link liegen das Fenster und „Fertig“ ganz im Bild; „+ Fach“ und „+ Kategorie“ (mit Bildern) ohne Scrollen im Bild', async ({ page }) => {
    await windowStaysInView(page, (target) => target.tap());
  });
});

test.describe('r13-u10 · Einführung im Spalten-Manager, Handy 390 Touch', { tag: ['@mobile', '@faecher', '@spalten'] }, () => {
  // r13-fk1 (FK1-E5): below 768 px the trigger „Fächer“ of a column opens the sheet „Fächer · Sport“ (until r13-fk1 one button
  // „Fächer und Kategorien“ opened both parts under the row)
  test('dieselbe Frage im Spalten-Manager, 44-px-Ziele; Ansehen zeigt die Bilder in der Breite; „Projekt“ legt die Stufen an; danach keine Frage mehr', async ({ page }) => {
    await gotoReady(page, '/settings');
    await expect(page.getByText(QUESTION)).toHaveCount(0);
    await page.getByRole('button', { name: 'Fächer von „Sport“ bearbeiten', exact: true }).tap();
    await expect(intro(page)).toBeVisible();
    for (const name of ['Später', 'Ansehen']) {
      const b = await boxOf(intro(page).getByRole('button', { name, exact: true }));
      expect(Math.min(b.width, b.height), `${name}: a 44-px target`).toBeGreaterThanOrEqual(44);
    }
    await intro(page).getByRole('button', { name: 'Ansehen', exact: true }).tap();
    await expect(scenes(page)).toHaveCount(4);
    const vw = page.viewportSize()!.width;
    for (const k of KINDS) {
      const card = await boxOf(page.getByRole('radio', { name: k === 'stages' ? 'Projekt' : k === 'weekdays' ? 'Wochentage' : 'Eigene' }));
      expect(card.x).toBeGreaterThanOrEqual(0);
      expect(card.x + card.width, `${k} fits the phone`).toBeLessThanOrEqual(vw);
      expect(card.height, `${k}: a 44-px target`).toBeGreaterThanOrEqual(44);
    }
    expect(await page.evaluate(() => document.scrollingElement!.scrollWidth <= window.innerWidth + 1), 'no sideways scroll').toBe(true);
    const link = await boxOf(page.getByRole('button', { name: 'Bilder ausblenden', exact: true }));
    expect(Math.min(link.width, link.height), 'the link: a 44-px target').toBeGreaterThanOrEqual(44);
    await page.getByRole('radio', { name: 'Projekt' }).screenshot({ path: test.info().outputPath('u10-handy-projekt.png') });
    const samples = await sampleCards(page, LOOP_FRAMES);
    for (const k of KINDS) expect(distinct(samples[k]), `${k}: the loop runs on the phone`).toBeGreaterThan(20);
    await page.getByRole('radio', { name: 'Projekt' }).tap();
    await expect(scenes(page)).toHaveCount(0);
    await expect.poll(async () => (await readColumns(page)).find((c) => c.name === 'Sport')?.slots?.map((s) => s.label)).toEqual(['Plan', 'Do', 'Done']);
    // closed and another column opened: no question (the flag), and a project now exists (the data) – either keeps it away
    await page.getByRole('button', { name: 'Fächer von „Sport“ schließen', exact: true }).tap();
    await page.getByRole('button', { name: 'Fächer von „Medizin“ bearbeiten', exact: true }).tap();
    await expect(page.getByText('FÄCHER', { exact: true })).toBeVisible();
    await expect(intro(page)).toHaveCount(0);
    // a later visit of the settings (a reload: the flag store) – still none
    await gotoReady(page, '/settings');
    await page.getByRole('button', { name: 'Fächer von „Medizin“ bearbeiten', exact: true }).tap();
    await expect(page.getByText('FÄCHER', { exact: true })).toBeVisible();
    await expect(intro(page)).toHaveCount(0);
  });
});
