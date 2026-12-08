// Visuelle Regression (Plan §11): Board je Breakpoint × Lite/Deep (Theme „Auto“ folgt colorScheme), am Desktop dazu die
// vergangenen Wochen über der aktuellen (r12s/p07), Kalender am Desktop
// in beiden Themes, Einstellungen am Desktop hell, „Editor & Dateien“ am Desktop in beiden Themes (r12c/p16a), dasselbe
// Dokument im gestalteten Schreiben (r13-u14), die Büroklammer am Kasterl in beiden Themes (r12c/p16b1), ein Termin am Kasterl
// in beiden Themes (r13-u6), Etiketten am Kasterl in beiden Themes (r13-u11), Pinnwand mit Verbindungen in beiden Themes (r13-z0). Baselines: npx playwright test tests/web/visual.spec.ts --update-snapshots
// Jeder Titel trägt „@visual“: die Baselines gibt es nur für Windows (-win32), die CI (ubuntu) schließt sie mit
// --grep-invert "@visual|@perf" aus. Lokal laufen sie im Standardlauf mit.

import { expect, gotoReady, SEED_ITEM, test } from './fixtures';

const SHOT = { maxDiffPixelRatio: 0.01, animations: 'disabled' } as const;

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`Visuell ${scheme === 'light' ? 'hell (Lite)' : 'dunkel (Deep)'}`, { tag: ['@board', '@kalender'] }, () => {
    test.use({ colorScheme: scheme });

    test(`Board ${scheme} @visual`, { tag: ['@desktop', '@tablet', '@mobile'] }, async ({ page }) => {
      await gotoReady(page, '/');
      await expect(page).toHaveScreenshot(`board-${scheme}.png`, SHOT);
    });

    // r12s/p07: the past weeks above the current one – same lane structure, a quieter lighter tone, one hairline at the boundary
    test(`Board Vergangenheit ${scheme} @visual`, { tag: '@desktop' }, async ({ page }) => {
      await gotoReady(page, '/');
      await page.mouse.move(720, 500);
      await page.mouse.wheel(0, -380);
      await page.waitForTimeout(700);
      // the pointer rests on the KW column (no hover on a card or a field)
      await page.mouse.move(30, 880);
      await page.waitForTimeout(300);
      await expect(page).toHaveScreenshot(`board-past-${scheme}.png`, SHOT);
    });

    test(`Kalender ${scheme} @visual`, { tag: '@desktop' }, async ({ page }) => {
      await gotoReady(page, '/calendar');
      await expect(page).toHaveScreenshot(`calendar-${scheme}.png`, SHOT);
    });

    // r13-gk3 (Robin N187 „wie das dann vielleicht aussieht, wenn ich eine Seitenleiste im Wochenboard offen habe“; Auftrag GK3
    // Anf. 8): the bar with an open side panel – the board's details on the left, the calendar's on the right – and at the iPad across
    test(`Board mit Details links ${scheme} @visual`, { tag: '@desktop' }, async ({ page }) => {
      await gotoReady(page, `/?item=${SEED_ITEM}`);
      await expect(page.locator('[data-tabscene="active"] [data-panel="details"]').first()).toBeVisible();
      await page.mouse.move(30, 880);
      await page.waitForTimeout(600);
      await expect(page).toHaveScreenshot(`board-details-links-${scheme}.png`, SHOT);
    });

    test(`Kalender mit Details rechts ${scheme} @visual`, { tag: '@desktop' }, async ({ page }) => {
      await gotoReady(page, '/calendar');
      const block = page.locator('[data-tabscene="active"] [data-calpage="current"] [data-itemid][data-calhover]').filter({ visible: true }).first();
      await block.click();
      const card = page.locator('[data-tabscene="active"] [data-detailcard]').first();
      await card.getByRole('button', { name: 'Details', exact: true }).click();
      await expect(page.locator('[data-tabscene="active"] [data-panel="details"]').first()).toBeVisible();
      await page.mouse.move(30, 880);
      await page.waitForTimeout(600);
      await expect(page).toHaveScreenshot(`calendar-details-rechts-${scheme}.png`, SHOT);
    });

    test(`Board iPad quer ${scheme} @visual`, { tag: '@ipad' }, async ({ page }) => {
      await page.setViewportSize({ width: 1180, height: 820 });
      await gotoReady(page, '/');
      await expect(page).toHaveScreenshot(`board-ipad-quer-${scheme}.png`, SHOT);
    });
  });
}

test('Einstellungen hell @visual', { tag: ['@desktop', '@einstellungen'] }, async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await gotoReady(page, '/settings');
  await expect(page).toHaveScreenshot('settings-light.png', SHOT);
});

// r12c/p16a: „Editor & Dateien“ – the library beside the editor (a document in reading), both themes
for (const scheme of ['light', 'dark'] as const) {
  test(`Dateien ${scheme} @visual`, { tag: ['@desktop', '@dokument'] }, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto('/dateien?doc=lib-1');
    await expect(page.locator('[data-tabscene="active"] [data-pane] [data-docstate="read"]')).toBeVisible({ timeout: 60_000 });
    await expect(page.locator('[data-tabscene="active"] [data-pane]').getByText('Zehn Kilometer unter einer Stunde')).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    await page.mouse.move(1430, 890);
    await page.waitForTimeout(500);
    await expect(page).toHaveScreenshot(`dateien-${scheme}.png`, SHOT);
  });
}

// r13-u14 (U-E16, Robin N069 „Gestaltet, Zeichen leise“): the same document written – the styled field (CodeMirror 6) with its
// headings, bold, lists, tasks, quote, code and table; the marks quiet (the screenshot hides the caret)
for (const scheme of ['light', 'dark'] as const) {
  test(`Editor schreiben ${scheme} @visual`, { tag: ['@desktop', '@dokument'] }, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto('/dateien?doc=lib-1');
    const pane = page.locator('[data-tabscene="active"] [data-pane]');
    await expect(pane.locator('[data-docstate="read"]')).toBeVisible({ timeout: 60_000 });
    await page.keyboard.press('Control+e');
    const field = pane.getByRole('textbox', { name: 'Dokument' });
    await expect(field).toBeFocused();
    await expect(field.locator('.cm-md-l-h1').first()).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    await page.mouse.move(1430, 890);
    await page.waitForTimeout(500);
    await expect(pane).toHaveScreenshot(`editor-schreiben-${scheme}.png`, SHOT);
  });
}

// r12c/p16b1: the paperclip with its number in the card's meta line – after the date of a task with a date, alone in its own meta
// line on a task without one (the board counts that line into the card's height); one document each, made in the details
for (const scheme of ['light', 'dark'] as const) {
  test(`Büroklammer am Kasterl ${scheme} @visual`, { tag: ['@desktop', '@board', '@dokument'] }, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await gotoReady(page, '/');
    // two open tasks of KW 41 without documents: one with a date, one without (read from the app's database)
    const ids = await page.evaluate(
      () =>
        new Promise<string[]>((resolve, reject) => {
          const req = indexedDB.open('boardy');
          req.onerror = () => reject(req.error);
          req.onsuccess = () => {
            const db = req.result;
            const tx = db.transaction(['items', 'item_documents'], 'readonly');
            const items = tx.objectStore('items').getAll();
            const links = tx.objectStore('item_documents').getAll();
            tx.oncomplete = () => {
              const linked = new Set((links.result as { itemId: string }[]).map((l) => l.itemId));
              const open = (items.result as { id: string; week: string; date?: string; doneAt?: number }[]).filter((i) => i.week === '2026-W41' && !i.doneAt && !linked.has(i.id));
              db.close();
              resolve([open.find((i) => !!i.date)?.id ?? '', open.find((i) => !i.date)?.id ?? '']);
            };
          };
        }),
    );
    const details = page.locator('[data-tabscene="active"] [data-panel="details"]');
    for (const id of ids) {
      expect(id, 'a task of KW 41').not.toBe('');
      await gotoReady(page, `/?item=${id}`);
      await details.getByRole('button', { name: 'Neues Dokument' }).click();
      await expect(details.getByRole('textbox', { name: 'Dokument' })).toBeFocused();
      await page.keyboard.type('Notizen');
      await page.keyboard.press('Escape');
      await expect(details.getByRole('tab', { name: 'Dokument: Notizen' })).toBeVisible();
    }
    await gotoReady(page, '/');
    await page.mouse.move(30, 880);
    for (const [i, id] of ids.entries()) {
      const card = page.locator(`[data-tabscene="active"] [data-itemid="${id}"][data-inline="1"]`);
      await card.scrollIntoViewIfNeeded();
      await expect(card.locator('[data-docclip="1"]')).toBeVisible();
      await page.waitForTimeout(300);
      await expect(card).toHaveScreenshot(`clip-${i === 0 ? 'datum' : 'ohne-datum'}-${scheme}.png`, SHOT);
    }
  });
}

// r13-u6 (U-E10): an appointment on the board – the quiet calendar sign (muted) where a task's circle stands, the title as wide as
// before; a task of KW 41 from today on made an appointment in the database before the board loads (no toast in the picture)
for (const scheme of ['light', 'dark'] as const) {
  test(`Termin am Kasterl ${scheme} @visual`, { tag: ['@desktop', '@board'] }, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await gotoReady(page, '/');
    const id = await page.evaluate(
      () =>
        new Promise<string>((resolve, reject) => {
          const req = indexedDB.open('boardy');
          req.onerror = () => reject(req.error);
          req.onsuccess = () => {
            const db = req.result;
            const tx = db.transaction('items', 'readwrite');
            const store = tx.objectStore('items');
            const all = store.getAll();
            let chosen = '';
            all.onsuccess = () => {
              const items = all.result as { id: string; week: string; date?: string; doneAt?: number; kind?: string }[];
              const it = items.filter((i) => i.week === '2026-W41' && !i.doneAt && !!i.date && i.date >= '2026-10-09').sort((a, b) => (a.id < b.id ? -1 : 1))[0];
              if (it) {
                chosen = it.id;
                store.put({ ...it, kind: 'event' });
              }
            };
            tx.oncomplete = () => {
              db.close();
              resolve(chosen);
            };
            tx.onerror = () => reject(tx.error);
          };
        }),
    );
    expect(id, 'a task of KW 41 from today on').not.toBe('');
    await gotoReady(page, '/');
    await page.mouse.move(30, 880);
    const card = page.locator(`[data-tabscene="active"] [data-itemid="${id}"][data-inline="1"]`);
    await card.scrollIntoViewIfNeeded();
    await expect(page.locator(`[data-tabscene="active"] [data-eventmark="${id}"]`)).toBeVisible();
    await page.waitForTimeout(300);
    // the card with the sign beside it (the sign lies over the card's right part, a sibling of its button)
    const box = await card.boundingBox();
    expect(box).not.toBeNull();
    await expect(page).toHaveScreenshot(`termin-${scheme}.png`, { ...SHOT, clip: { x: box!.x - 4, y: box!.y - 4, width: box!.width + 8, height: box!.height + 8 } });
  });
}

// r13-u11 (U11 requirement 3, Robin N072 question 12 „Zeichen und Name“): labels on the board – symbol (ink2) and name first in the
// meta line, before the date of a task with a day, alone in its own meta line on a task without one (the board counts that line into
// the card's height); the stripe and the card's style unchanged. Two labels of the first column written to the database, given to
// two open tasks of KW 41 before the board loads.
for (const scheme of ['light', 'dark'] as const) {
  test(`Etiketten am Kasterl ${scheme} @visual`, { tag: ['@desktop', '@board'] }, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await gotoReady(page, '/');
    const ids = await page.evaluate(
      () =>
        new Promise<string[]>((resolve, reject) => {
          const req = indexedDB.open('boardy');
          req.onerror = () => reject(req.error);
          req.onsuccess = () => {
            const db = req.result;
            const tx = db.transaction(['columns', 'items', 'labels'], 'readwrite');
            const cols = tx.objectStore('columns').getAll();
            const all = tx.objectStore('items').getAll();
            const chosen: string[] = [];
            all.onsuccess = () => {
              const first = (cols.result as { id: string; order: number }[]).sort((a, b) => a.order - b.order)[0].id;
              const at = 1_760_000_000_000;
              tx.objectStore('labels').put({ id: 'vis-pruefung', name: 'Prüfung', icon: 'graduation-cap', columnId: first, order: 0, createdAt: at, updatedAt: at });
              tx.objectStore('labels').put({ id: 'vis-abgabe', name: 'Abgabe', icon: 'flag', columnId: first, order: 1, createdAt: at, updatedAt: at });
              const open = (all.result as { id: string; week: string; columnId: string; date?: string; doneAt?: number }[]).filter((i) => i.week === '2026-W41' && i.columnId === first && !i.doneAt).sort((a, b) => (a.id < b.id ? -1 : 1));
              const dated = open.find((i) => !!i.date);
              const undated = open.find((i) => !i.date);
              if (dated) {
                chosen.push(dated.id);
                tx.objectStore('items').put({ ...dated, labelId: 'vis-pruefung' });
              }
              if (undated) {
                chosen.push(undated.id);
                tx.objectStore('items').put({ ...undated, labelId: 'vis-abgabe' });
              }
            };
            tx.oncomplete = () => {
              db.close();
              resolve(chosen);
            };
            tx.onerror = () => reject(tx.error);
          };
        }),
    );
    expect(ids, 'two open tasks of KW 41 in the first column').toHaveLength(2);
    await gotoReady(page, '/');
    await page.mouse.move(30, 880);
    for (const [i, id] of ids.entries()) {
      const card = page.locator(`[data-tabscene="active"] [data-itemid="${id}"][data-inline="1"]`);
      await card.scrollIntoViewIfNeeded();
      await expect(card.locator('[data-label]')).toBeVisible();
      await page.waitForTimeout(300);
      const box = await card.boundingBox();
      expect(box).not.toBeNull();
      await expect(page).toHaveScreenshot(`etikett-${i === 0 ? 'datum' : 'ohne-datum'}-${scheme}.png`, { ...SHOT, clip: { x: box!.x - 4, y: box!.y - 4, width: box!.width + 8, height: box!.height + 8 } });
    }
  });
}

// r12c/p17b: the pinboard – the default pinboard fitted at 86 % (notes with their caps, documents, item cards) on the dot grid
// (from 60 %; P17B-B5: the earlier baselines had none); both themes. Waits for the staged faces and their measured heights (window.__appCanvas).
for (const scheme of ['light', 'dark'] as const) {
  test(`Pinnwand ${scheme} @visual`, { tag: ['@desktop', '@pinnwand'] }, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto('/pinnwand');
    await expect.poll(() => page.locator('[data-tabscene="active"] [data-canvascard]').count(), { timeout: 60_000 }).toBe(12);
    await page.evaluate(() => document.fonts.ready);
    await page.waitForFunction(() => (window as unknown as { __appCanvas?: { pendingFaces(): number } }).__appCanvas?.pendingFaces() === 0);
    await page.mouse.move(1430, 890);
    await page.waitForTimeout(800);
    await expect(page).toHaveScreenshot(`pinnwand-${scheme}.png`, SHOT);
  });
}

// r12fs/fs10 (Anf. 6, 10; analysis vorschau-pinnwand.md (d)): a chosen note with its ring, its „⋯“ and its grip at 1440, both
// themes – holds the look of the choice (the reference is taken in fs11, W5); note 5 (the choice opens no panel since r13-u3; the
// panel stands on the right since r13-g7). r13-gk4 (N187, SPEZ §6.3; überholt: the grip pills on the ring): the ring 3 px out,
// ONE corner grip, no points. The mouse rests outside the card. Sammelrunde r13-rb4 (R13-GK4-B2, Leitung 2026-11-15; überholt:
// „⋯“ inside the corner): „⋯“ above the top-right corner, flush with the right edge, 4 px above the ring – the text whole, as at
// rest (the clip keeps 40 px above the card for it). r14-pw (E27, Robin N214; überholt: ONE corner grip): the two pills on the ring
// again, right and bottom in the middle of the edges (note 5 has no connection) – references taken anew.
for (const scheme of ['light', 'dark'] as const) {
  test(`Pinnwand Auswahl ${scheme} @visual`, { tag: ['@desktop', '@pinnwand'] }, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto('/pinnwand');
    const scene = '[data-tabscene="active"]';
    await expect.poll(() => page.locator(`${scene} [data-canvascard]`).count(), { timeout: 60_000 }).toBe(12);
    await page.evaluate(() => document.fonts.ready);
    await page.waitForFunction(() => (window as unknown as { __appCanvas?: { pendingFaces(): number } }).__appCanvas?.pendingFaces() === 0);
    const note = page.locator(`${scene} [data-canvascard="canvas-allgemein~doc~note-05"]`);
    await note.click({ position: { x: 24, y: 16 } });
    await expect(page.locator(`${scene} [data-cardcontrols="canvas-allgemein~doc~note-05"] [data-grippill="width"]`)).toBeVisible();
    await page.mouse.move(1430, 890);
    await page.waitForTimeout(800);
    const box = (await note.boundingBox())!;
    await expect(page).toHaveScreenshot(`pinnwand-auswahl-${scheme}.png`, { ...SHOT, clip: { x: box.x - 40, y: box.y - 40, width: box.width + 80, height: box.height + 80 } });
  });
}

// r13-gk4 (Robin N187, SPEZ §6.4): the tool „Pfeil“ – the toolbar with „Pfeil P“ chosen, the hint above it, the card under the
// mouse with its ring in accentLine and its four points (no other card has any); dark at 1440.
test('Pinnwand Werkzeug Pfeil dark @visual', { tag: ['@desktop', '@pinnwand'] }, async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/pinnwand');
  const scene = '[data-tabscene="active"]';
  await expect.poll(() => page.locator(`${scene} [data-canvascard]`).count(), { timeout: 60_000 }).toBe(12);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForFunction(() => (window as unknown as { __appCanvas?: { pendingFaces(): number } }).__appCanvas?.pendingFaces() === 0);
  await page.keyboard.press('p');
  const note = page.locator(`${scene} [data-canvascard="canvas-allgemein~doc~note-02"]`);
  const box = (await note.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await expect(page.locator(`${scene} [data-cardcontrols="canvas-allgemein~doc~note-02"] [data-edgepoint]`)).toHaveCount(4);
  await page.waitForTimeout(800);
  await expect(page).toHaveScreenshot('pinnwand-pfeil-dark.png', SHOT);
});

// r13-z0 (Z-E2): connections between cards – lines from side to side under the cards, arrow heads, coloured ones and a label
// as pills (`?links=12`: the knot card and the neighbour pairs of the default pinboard), a chosen one in `accent` with its „⋯“;
// both themes.
for (const scheme of ['light', 'dark'] as const) {
  test(`Pinnwand Verbindungen ${scheme} @visual`, { tag: ['@desktop', '@pinnwand'] }, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto('/pinnwand?links=12');
    const scene = '[data-tabscene="active"]';
    await expect.poll(() => page.locator(`${scene} [data-canvascard]`).count(), { timeout: 60_000 }).toBe(12);
    await expect.poll(() => page.locator(`${scene} [data-canvasedges] g[data-edge]`).count()).toBe(20);
    await page.evaluate(() => document.fonts.ready);
    await page.waitForFunction(() => (window as unknown as { __appCanvas?: { pendingFaces(): number } }).__appCanvas?.pendingFaces() === 0);
    // the longest line: chosen (a click a third along it) and labelled (Enter writes the label, Enter saves)
    const at = await page.evaluate((s) => {
      const cam = (window as unknown as { __appCanvas: { camera(): { x: number; y: number; zoom: number } } }).__appCanvas.camera();
      const surf = document.querySelector(`${s} [data-canvas]`)!.getBoundingClientRect();
      let best = { len: -1, x: 0, y: 0 };
      for (const g of document.querySelectorAll<SVGGElement>(`${s} [data-canvasedges] g[data-edge]`)) {
        const [x1, y1, x2, y2] = g.dataset.ends!.split(' ').map(Number);
        const len = Math.hypot(x2 - x1, y2 - y1);
        if (len > best.len) best = { len, x: surf.left + (x1 + (x2 - x1) / 3 - cam.x) * cam.zoom, y: surf.top + (y1 + (y2 - y1) / 3 - cam.y) * cam.zoom };
      }
      return best;
    }, scene);
    await page.mouse.click(at.x, at.y);
    await expect(page.locator(`${scene} [data-canvasedges] g[data-edgechosen="1"]`)).toHaveCount(1);
    await page.keyboard.press('Enter');
    await expect(page.locator(`${scene} [data-edgefield] input`)).toBeFocused();
    await page.keyboard.type('hängt ab von');
    await page.keyboard.press('Enter');
    await expect(page.locator(`${scene} [data-edgelabel]`)).toHaveCount(1);
    await page.mouse.move(1430, 890);
    await page.waitForTimeout(800);
    const surface = (await page.locator(`${scene} [data-canvas]`).boundingBox())!;
    await expect(page).toHaveScreenshot(`pinnwand-verbindungen-${scheme}.png`, { ...SHOT, clip: { x: surface.x, y: surface.y, width: Math.min(1100, surface.width), height: Math.min(620, surface.height) } });
  });
}
