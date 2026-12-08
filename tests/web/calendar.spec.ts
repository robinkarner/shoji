// Kalender am Desktop (Plan §11, §6.4): Ablage-Chip per Maus in einen Zeitbereich bzw. ins Stundenraster ziehen,
// Ziel-Pille am Geist während des Drags, Landung im Tag, Strg+Z.

import type { Locator, Page } from '@playwright/test';

import { boxOf, centerOf, expect, gotoReady, mouseDrag, test } from './fixtures';

const TRAY_SUFFIX = ', Ablage';

/** Die sichtbare Seite der Spur (Kopf, Ganztägig, Körper): Nachbarwochen sind mitmontiert, aber verborgen (aria-hidden). */
const CUR = '[data-calpage="current"]';

type Box = { x: number; y: number; width: number; height: number };

/** Sichtbarer Ablage-Chip, dessen Titel in der Ablage nur einmal vorkommt (Zählungen bleiben eindeutig). */
async function uniqueTrayChip(page: Page): Promise<{ title: string; chip: Locator }> {
  const labels = await page.locator(`[aria-label$="${TRAY_SUFFIX}"]`).evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') ?? ''));
  const counts = new Map<string, number>();
  for (const l of labels) counts.set(l, (counts.get(l) ?? 0) + 1);
  for (const label of labels) {
    if (counts.get(label) !== 1) continue;
    const chip = page.locator(`[aria-label="${label}"]`);
    const box = await chip.boundingBox();
    if (box && box.y >= 0 && box.y + box.height <= page.viewportSize()!.height) return { title: label.slice(0, -TRAY_SUFFIX.length), chip };
  }
  throw new Error('Kein eindeutiger Ablage-Chip sichtbar');
}

/** Kopf des n-ten Tages, der nicht heute ist (Datumsleiste: „Mo 5“; heute heißt „Fr 9, heute“). */
async function otherDayHeader(page: Page, index = 0): Promise<Locator> {
  const headers = page.locator(CUR).locator('[aria-label^="Mo "], [aria-label^="Di "], [aria-label^="Mi "], [aria-label^="Do "], [aria-label^="Fr "], [aria-label^="Sa "], [aria-label^="So "]');
  const labels = await headers.evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') ?? ''));
  const days = labels.filter((l) => /^\S\S \d+$/.test(l));
  if (!days[index]) throw new Error(`Kein Tageskopf ${index} (gefunden: ${labels.join(', ')})`);
  return page.locator(CUR).locator(`[aria-label="${days[index]}"]`);
}

/** Blöcke eines Titels in den Tagesspalten (alles außer dem Ablage-Chip). */
function placedBlocks(page: Page, title: string): Locator {
  return page.locator(CUR).locator(`[aria-label^="${title}, "]:not([aria-label$="${TRAY_SUFFIX}"])`);
}

/** Wie viele der Elemente haben ihre Mitte im Rechteck? Der Titel kann schon anderswo platziert sein – gezählt werden Zuwächse. */
async function countInside(locator: Locator, box: Box): Promise<number> {
  return locator.evaluateAll(
    (els, b) =>
      els.filter((e) => {
        const r = e.getBoundingClientRect();
        const x = r.left + r.width / 2;
        const y = r.top + r.height / 2;
        return x >= b.x && x <= b.x + b.width && y >= b.y && y <= b.y + b.height;
      }).length,
    box,
  );
}

/** Rechteck des Vormittag-Abschnitts in der Spalte des Tageskopfs `day`. */
async function vormittagOf(page: Page, day: Box): Promise<Box> {
  const mid = day.x + day.width / 2;
  for (const section of await page.locator(CUR).locator('[aria-label="Vormittag"]').all()) {
    const b = await section.boundingBox();
    if (b && Math.abs(b.x + b.width / 2 - mid) < day.width / 2) return b;
  }
  throw new Error('Kein Vormittag-Abschnitt unter dem Tageskopf');
}

test.describe('Kalender', { tag: ['@desktop', '@kalender'] }, () => {
  test.beforeEach(async ({ page }) => {
    await gotoReady(page, '/calendar');
  });

  test('zeigt Woche, Ablage und Zeitbereiche', { tag: '@smoke' }, async ({ page }) => {
    // Kopf „KW 41 Oktober 2026“; r13-gk5 (N195, SPEZ-N195 §3.3): die Ablage zeigt keine eigene KW mehr, ihr Kopf „Ablage · n offen“
    // – r14-sl1 (L-78): neben dem Umschalter „Ablage breiter“ der schmalen Leiste (248 px) „Ablage · n“, das Wort „offen“ nur, wo es
    // ganz passt (der Name des Griffs behält es)
    await expect(page.getByText('KW 41', { exact: true })).toHaveCount(1);
    await expect(page.getByText('KW 41', { exact: true }).first()).toBeVisible();
    await expect(page.locator('[data-calsidehead]').getByText(/^Ablage · \d+( offen)?$/)).toBeVisible();
    await expect(page.locator('[aria-label="Fr 9, heute"]')).toBeVisible();
    await expect(page.locator(CUR).locator('[aria-label="Vormittag"]')).toHaveCount(7);
    expect(await page.locator(`[aria-label$="${TRAY_SUFFIX}"]`).count()).toBeGreaterThan(3);
  });

  test('Wochen blättern: Vor und Zurück wechseln KW, Tage und Ablage; „Aktuelle KW“ springt zurück (r13-kk1, vorher „Heute“)', async ({ page }) => {
    // r13-gk5 (N195, SPEZ-N195 §3.3): the tray shows no KW of its own any more – its head's count follows the week (the default
    // seed: KW 41 20, KW 42 22, KW 43 35 open items). Überholt durch N195: „KW 42“ zweimal (Kopf und Ablage)
    const trayHead = page.locator('[data-calsidehead]');
    await page.getByRole('button', { name: 'Woche vor', exact: true }).click();
    await expect(page.getByText('KW 42', { exact: true })).toHaveCount(1);
    // r14-sl1 (L-78): the narrow bar's head says „Ablage · 22“ beside its stage switch (the word „offen“ where it fits)
    await expect(trayHead).toContainText(/· 22\b/);
    await expect(page.locator(CUR).locator('[aria-label="Mo 12"]')).toBeVisible();
    await page.getByRole('button', { name: 'Woche vor', exact: true }).click();
    await expect(page.getByText('KW 43', { exact: true })).toHaveCount(1);
    await expect(trayHead).toContainText(/· 35\b/);
    await page.getByRole('button', { name: 'Woche zurück', exact: true }).click();
    await expect(page.getByText('KW 42', { exact: true })).toHaveCount(1);
    await page.getByRole('button', { name: 'Zur aktuellen KW', exact: true }).click();
    await expect(page.locator('[aria-label="Fr 9, heute"]')).toBeVisible();
    await expect(page.getByText('KW 41', { exact: true })).toHaveCount(1);
    await expect(trayHead).toContainText(/· 20\b/);
  });

  test('Ablage-Chip in den Vormittag eines anderen Tages ziehen: Ziel-Pille, Landung, Strg+Z', async ({ page }) => {
    const { title, chip } = await uniqueTrayChip(page);
    const day = await boxOf(await otherDayHeader(page));
    const band = await vormittagOf(page, day);
    const cell: Box = { ...band, x: day.x, width: day.width };
    const blocks = placedBlocks(page, title);
    const placedBefore = await blocks.count();
    const inCellBefore = await countInside(blocks, cell);

    await mouseDrag(page, await centerOf(chip), { x: band.x + band.width / 2, y: band.y + band.height / 2 }, {
      during: async () => {
        // Ziel-Pille am Geist, z. B. „Mo 5. · Vormittag“
        await expect(page.getByText(/^\S+ \d+\. · (Vormittag|\d\d:\d\d)/)).toBeVisible();
      },
    });

    await expect(page.getByRole('alert')).toContainText('In Zeitbereich gelegt');
    await expect(chip).toHaveCount(0);
    await expect(blocks).toHaveCount(placedBefore + 1);
    await expect.poll(() => countInside(blocks, cell), { message: 'Block liegt im Vormittag des Zieltags' }).toBe(inCellBefore + 1);

    await page.keyboard.press('Control+z');
    await expect(page.getByRole('alert')).toContainText('Rückgängig: In Zeitbereich gelegt');
    await expect(chip).toHaveCount(1);
    await expect(blocks).toHaveCount(placedBefore);
    await expect.poll(() => countInside(blocks, cell)).toBe(inCellBefore);
  });

  test('Breiter Bildschirm: Ablage als Seitenleiste links; ein Block zurück in die Leiste gezogen landet dort', async ({ page }) => {
    // 1440 × 900 (16:10): Seitenleiste ab 1280 px im Querformat
    const side = page.getByRole('button', { name: 'Ablage einklappen' });
    await expect(side).toBeVisible();
    const trayChips = page.locator(`[aria-label$="${TRAY_SUFFIX}"]`);
    const trayBox = await boxOf(trayChips.first());
    const day = await boxOf(await otherDayHeader(page));
    expect(trayBox.x + trayBox.width, 'Ablage-Chips liegen links vom Kalender').toBeLessThan(day.x);
    // ein platzierter Block aus dem Tageskörper (rechts der Leiste, unter der Datumsleiste) zurück in die Leiste
    const candidates = page.locator(CUR).locator(`[data-itemid][aria-label*=", "]:not([aria-label$="${TRAY_SUFFIX}"])`);
    let block: Locator | undefined;
    for (const c of await candidates.all()) {
      const b = await c.boundingBox();
      if (b && b.x > day.x - 10 && b.y > day.y + 120 && b.y + b.height < page.viewportSize()!.height - 20) {
        block = c;
        break;
      }
    }
    expect(block, 'platzierter Block im Bild').toBeDefined();
    const title = (await block!.getAttribute('aria-label'))!.split(',')[0];
    const inTray = page.locator(`[aria-label="${title}${TRAY_SUFFIX}"]`);
    const before = await inTray.count();
    await mouseDrag(page, await centerOf(block!), { x: trayBox.x + trayBox.width / 2, y: trayBox.y + 200 });
    await expect(page.getByRole('alert')).toContainText('In die Ablage');
    await expect(inTray).toHaveCount(before + 1);
    // closed, the tray stands as the button with its count in the calendar head, without chips (r12s/p08: no rail any more, P08-B15)
    await side.click();
    await expect(page.getByRole('button', { name: 'Ablage ausklappen' })).toBeVisible();
    await expect(trayChips).toHaveCount(0);
    await page.getByRole('button', { name: 'Ablage ausklappen' }).click();
  });

  test('Stunden: Ablage-Chip auf 10:00 ziehen zeigt die Zeitspanne und landet; Strg+Z macht es rückgängig', async ({ page }) => {
    await page.getByRole('button', { name: 'Stunden anzeigen', exact: true }).click();
    const tenLabel = page.getByText('10:00', { exact: true }).first(); // die Zeitachse steht vor den Spalten im DOM
    await expect(tenLabel).toBeVisible();
    await page.waitForTimeout(300); // Startposition des Stundenrasters (07:30) wird nach 30 ms gesetzt
    const { title, chip } = await uniqueTrayChip(page);
    const day = await boxOf(await otherDayHeader(page, 2));
    const chipBox = await boxOf(chip);
    const grab = { x: chipBox.x + chipBox.width / 2, y: chipBox.y + chipBox.height / 2 };
    // Im Stundenraster rastet die Oberkante des Geists: Zeiger = Linie 10:00 + Griffversatz im Chip
    const line = await centerOf(tenLabel);
    const target = { x: day.x + day.width / 2, y: line.y + (grab.y - chipBox.y) };
    const timed = page.locator(CUR).locator(`[aria-label^="${title}, 10:00–11:00"]`);
    const column: Box = { x: day.x, width: day.width, y: 0, height: page.viewportSize()!.height };
    const timedBefore = await timed.count();
    const inColumnBefore = await countInside(timed, column);

    await mouseDrag(page, grab, target, {
      during: async () => {
        const pill = page.getByText(/^\S+ \d+\. · \d\d:\d\d–\d\d:\d\d$/);
        await expect(pill).toBeVisible();
        await expect(pill).toHaveText(/10:00–11:00/);
      },
    });

    await expect(page.getByRole('alert')).toContainText('Uhrzeit gesetzt');
    await expect(chip).toHaveCount(0);
    await expect(timed).toHaveCount(timedBefore + 1);
    await expect.poll(() => countInside(timed, column), { message: 'Block 10:00–11:00 liegt in der Zieltagesspalte' }).toBe(inColumnBefore + 1);

    await page.keyboard.press('Control+z');
    await expect(page.getByRole('alert')).toContainText('Rückgängig: Uhrzeit gesetzt');
    await expect(timed).toHaveCount(timedBefore);
    await expect(chip).toHaveCount(1);
  });
});

// Design-Runde 7: Zeitbereiche direkt im Kalender bearbeiten (Konzept §5 „flexibel“, Plan §6.5 I7)
test.describe('Kalender: Zeitbereiche bearbeiten', { tag: ['@desktop', '@kalender'] }, () => {
  test.beforeEach(async ({ page }) => {
    await gotoReady(page, '/calendar');
  });

  const bandLabel = (page: Page, name: string) => page.locator(`[aria-label^="${name}, "][aria-label$=" – bearbeiten"]`);

  test('Kante ziehen: Ende der Nachmittagsschicht rastet, zeigt die Zeit und lässt sich rückgängig machen', async ({ page }) => {
    await expect(bandLabel(page, 'Nachmittagsschicht')).toHaveAttribute('aria-label', 'Nachmittagsschicht, 13:00–17:00 – bearbeiten');
    const edge = await boxOf(page.getByLabel('Ende von Nachmittagsschicht ziehen'));
    const from = { x: edge.x + edge.width - 10, y: edge.y + edge.height / 2 };
    // 30 minutes in the band's own scale (its label spans 13:00–17:00): r13-u2 – the all-day row grows with long titles (U-E6), the
    // bands share the rest of the body, so a fixed 40 px stood for 45 minutes before and for an hour now
    const pxPerMin = (await boxOf(bandLabel(page, 'Nachmittagsschicht'))).height / 240;
    await mouseDrag(page, from, { x: from.x, y: from.y + 30 * pxPerMin }, {
      during: async () => {
        await expect(page.getByText(/^bis \d\d:\d\d$/)).toBeVisible();
      },
    });
    await expect(page.getByRole('alert')).toContainText('Ende des Zeitbereichs geändert');
    await expect(bandLabel(page, 'Nachmittagsschicht')).toHaveAttribute('aria-label', /^Nachmittagsschicht, 13:00–17:(15|30|45) – bearbeiten$/);
    await page.keyboard.press('Control+z');
    await expect(bandLabel(page, 'Nachmittagsschicht')).toHaveAttribute('aria-label', 'Nachmittagsschicht, 13:00–17:00 – bearbeiten');
  });

  // r13-kd1 (KV-07, KD-E1 A): an overlap no longer stops the window – it names the neighbour's new start and offers
  // „Übernehmen und anpassen“ (before: „Überschneidet sich mit …“ and a shut button; changed on purpose, L-78)
  test('Klick auf den Bereich öffnet das Fenster: Überschneidung passt den Nachbarn an, Esc verwirft, Übernehmen speichert', async ({ page }) => {
    await bandLabel(page, 'Vormittag').click();
    const later = page.getByLabel('Bis 15 Minuten später');
    for (let i = 0; i < 5; i++) await later.click(); // 12:00 → 13:15, in die Nachmittagsschicht hinein
    await expect(page.getByText('Nachmittagsschicht beginnt dann 13:15', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Übernehmen und anpassen', exact: true })).toBeEnabled();
    await page.keyboard.press('Escape');
    await expect(bandLabel(page, 'Vormittag')).toHaveAttribute('aria-label', 'Vormittag, 08:00–12:00 – bearbeiten');
    await bandLabel(page, 'Vormittag').click();
    await page.getByLabel('Name des Zeitbereichs').fill('Morgen');
    await page.getByLabel('Von 15 Minuten früher').click();
    await page.getByText('Übernehmen', { exact: true }).click();
    await expect(bandLabel(page, 'Morgen')).toHaveAttribute('aria-label', 'Morgen, 07:45–12:00 – bearbeiten');
  });

  test('„+ Bereich“ legt in der ersten Lücke an und öffnet ihn zum Benennen', async ({ page }) => {
    await page.getByLabel('Zeitbereich hinzufügen').click();
    await expect(page.getByRole('alert')).toContainText('Zeitbereich angelegt');
    await page.getByLabel('Name des Zeitbereichs').fill('Mittag');
    await page.getByText('Übernehmen', { exact: true }).click();
    await expect(bandLabel(page, 'Mittag')).toHaveAttribute('aria-label', 'Mittag, 12:00–13:00 – bearbeiten');
  });
});

test.describe('Kalender: Ablage-Woche und Ansicht', { tag: ['@desktop', '@kalender'] }, () => {
  // r13-gk5 (K6, SPEZ-N195 §3.3, §7.4): the tray's week sits behind „⋯“ – the names „Ablage: Vorwoche“ and „Ablage: Folgewoche“
  // stay (now rows of the menu „Ablage zeigt“, menuitemradio); the chosen week shows as a chip „Vorwoche · KW 40“. Überholt durch
  // N195: die Pfeile ‹ KW 41 › in der Ablage (gesperrt am Rand) und „KW 42“ zweimal (Kopf und Ablage)
  test('die Wochenwahl der Ablage schaltet die Ablage-Woche, die Navigation setzt sie zurück; Tag | 3 Tage | Woche schaltet die Tage', async ({ page }) => {
    await gotoReady(page, '/calendar');
    const chooseTrayWeek = async (name: string) => {
      await page.getByRole('button', { name: /^Woche der Ablage: / }).first().click();
      await page.getByRole('menu', { name: 'Ablage zeigt' }).getByRole('menuitemradio', { name }).click();
    };
    await chooseTrayWeek('Ablage: Vorwoche');
    await expect(page.getByRole('button', { name: /^Vorwoche · KW 40/ })).toBeVisible();
    await page.getByRole('button', { name: /^Woche der Ablage: Vorwoche$/ }).click();
    await expect(page.getByRole('menu', { name: 'Ablage zeigt' }).getByRole('menuitemradio', { name: 'Ablage: Vorwoche' })).toHaveAttribute('aria-checked', 'true');
    await page.keyboard.press('Escape');
    // die angezeigte Woche bleibt, nur die Ablage zeigt KW 40
    await expect(page.locator('[aria-label="Fr 9, heute"]')).toBeVisible();
    await page.getByRole('button', { name: 'Woche vor', exact: true }).click();
    await expect(page.getByRole('button', { name: /^Vorwoche · KW/ })).toHaveCount(0);
    await expect(page.getByText('KW 42', { exact: true })).toHaveCount(1);
    await page.getByRole('button', { name: 'Zur aktuellen KW', exact: true }).click();

    await page.getByRole('button', { name: 'Tag', exact: true }).click();
    await expect(page.locator('[aria-label="Fr 9, heute"]')).toBeVisible();
    await expect(page.locator('[aria-label="Mo 5"]')).toHaveCount(0);
    await page.getByRole('button', { name: '3 Tage', exact: true }).click();
    await expect(page.locator('[aria-label="So 11"]')).toBeVisible();
    await expect(page.locator('[aria-label="Mo 5"]')).toHaveCount(0);
    await page.getByRole('button', { name: 'Woche', exact: true }).click();
    await expect(page.locator('[aria-label="Mo 5"]')).toBeVisible();
  });
});
