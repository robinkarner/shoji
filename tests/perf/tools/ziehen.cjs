// Drags with the mouse at a production export (r12c/p16b2, Auftrag runde12-los-c Paket 16b Abnahme 6b „Messfassung: Chip-Drag
// ×1 ≤ 5 %, ×4 notiert; Board-Drag unverändert“). 1440×900, standard seed, rAF logger as in tests/perf/PROTOKOLL.md §6c
// (lib.cjs measure): missed frames while dragging (press to release) and in the landing (1 s after the release), longest gap,
// long tasks and long animation frames. One warm-up run, then RUNS measured runs per scenario and CPU step.
// Scenarios (SZENARIEN, comma separated):
// - chip: the details of a task in view are open, a document hangs on it (made once through „+ Neu“); its chip is pressed,
//   lifted with 4 moves of 3 px, drawn in 40 moves over 640 ms onto a card of another task, held 200 ms and released – the
//   document hangs on that card too; Strg+Z takes the link back before the next run.
// - board: a card of the current week (details closed) pressed in its left quarter, lifted with 4 moves, drawn in 40 moves
//   over 640 ms onto the next column, held 200 ms, released; Strg+Z puts it back (the method of r12s/p13).
// - faecher (r12fs/fs2, Auftrag runde12-feinschliff Paket fs2 Anf. 11, W13): the column „Sport“ gets the compartments Mo–Fr
//   once (settings, column manager); a card in the topmost compartment that holds one, in a cell whose foot is in view, is
//   pressed in its left part, lifted with 4 moves, then drawn in 40 moves over 640 ms straight down – over the compartments
//   below, the cards without one („Allgemein“) – onto its cell's „Löschen“ (located after the lift, where the source cell shows
//   it then), held 200 ms and released: the card is deleted; Strg+Z brings it back. Not part of the default list.
// - projekt (r13-u8, Auftrag runde13-oberflaeche Paket U8 Anf. 11 „Board ziehen mit zwei Projekt-Spalten“): the second and the
//   third column (the first lies under the details' place, where boardTargets takes no card) become projects „Plan · Do · Done“
//   once (settings, column manager, the kind „Projekt“); then the board drag as in „board“ with a card of the second column's
//   current week drawn onto the third, so it leaves a project cell and lands in one; Strg+Z. Not in the default list.
// - etiketten (r13-u11, Auftrag runde13-oberflaeche Paket U11 Abnahme „Messung Board ziehen“): three labels per column written to
//   the database once and every second item (by id) given one of its column's labels, then the board loads again – the cards carry
//   symbol and name in their meta line; then the board drag as in „board“; Strg+Z. Not in the default list.
// - u9 (r13-u9, Auftrag runde13-oberflaeche Paket U9 Anf. 6 „Board ziehen mit zwei Wochentage-Spalten (Mo bis So, wenige belegt)
//   und einer Projekt-Spalte“): the second and the third column (by name, read from the column manager) get the kind
//   „Wochentage“ with the template Mo–So, the fourth the kind „Projekt“ (settings, column manager); then the board drag as in
//   „board“ with a card of the second column's current week drawn onto the third – it leaves a cell with compartments and enters
//   one, whose empty compartments open (U9); Strg+Z. Not in the default list.
// - u9-handy (r13-u9, Paket U9 Anf. 5 „Messung am Handy über einen neuen Formfaktor handy-390x844“): the same setup on the phone
//   (lib.cjs FFS.handy, touch); on the page of the current week the second column's compartments stand at about 300 px; a card
//   of the first column above them is held at its grip (300 ms), drawn by touch in 40 moves over 640 ms onto the middle of the
//   first empty compartment (a narrow row – only it opens), held 200 ms and released; Strg+Z. Not in the default list.
// - kalender-ablage (r12fs/fs3, Auftrag runde12-feinschliff Paket fs3 Anf. 8): calendar week at 1440 (tray as the sidebar), a tray
//   chip whose centre hits itself is pressed, lifted with 4 moves, drawn in 40 moves over 640 ms onto the middle of a time-range
//   section of the current page that holds blocks and shows no „+ n weitere“ (the first such in DOM order, two or more blocks
//   preferred), held 200 ms and released – the chip lands in that range; Strg+Z puts it back. Not part of the default list.
// - start (r13-k3, Auftrag runde13-kleinpaket Paket K3 Anf. 6 „sofort nach dem Start ziehen, mit und ohne Sicherung“; 23b Anf. 5
//   (a)): the load SEED_BACKUP (?seed=42&weeks=57&cols=8&perCell=5&docs=2000) in two sessions – without the daily backup and with
//   it at every start (lib.cjs setDailyBackup 'jeder-start'); per run in turns a fresh start of the board, at once the board drag,
//   then idle until 10 s after the start (with backup until it is done): blocking time of the first 10 s (Σ long task − 50 ms),
//   long tasks during the backup's steps (window.__appBackup), the drag's frames, size and duration of the backup. CPUS ignored
//   (×1). Not in the default list.
// - waehrend (r13-k3, 23b Anf. 5 (b)): with the daily backup at every start, a fresh start without input; once the backup's first
//   step ran, the board drag – the backup pauses for it and goes on after the next rest: the drag's frames, long tasks during the
//   backup's steps, the finished backup (written, with a pause). ×1. Not in the default list.
// - bereich-kante (r13-kd1, Auftrag runde13-kalender Paket KD1 Abnahme „Gate A ≤ 5 % beim Kantenzug“): calendar week at 1440 with
//   the seed's time ranges; the end of „Vormittag“ (12:00, its line in the axis) is pressed, lifted with 4 moves, drawn in 40
//   moves over 640 ms to 13:30 in the band of „Nachmittagsschicht“ – it pushes that range's start along (two pills, the line
//   crosses the gap and a band of another scale) – held 200 ms and released; Strg+Z puts both back. Not in the default list.
// - bereich-verschieben (r13-kd1, KV-07): the same week; the band of „Nachmittagsschicht“ pressed in its middle (15:00), lifted
//   with 4 moves, drawn in 40 moves 90 min down in its own scale – the whole range moves to 14:30–18:30 and pushes the start of
//   „Abendaktivität“ (two lines, a scaled surface, pills) – held 200 ms and released; Strg+Z. Not in the default list.
// - kalender-griff (r13-kd2, Auftrag runde13-kalender Paket KD2 Abnahme „Gate A beim Griff-Zug“, CAL-25): calendar week at 1440 in
//   the hour grid; the earliest end grip of the page's timed blocks scrolled to a third of the body, pressed, lifted with 4
//   moves, drawn in 40 moves over 640 ms down to 20 px above the body's bottom edge, held 800 ms
//   there – the calendar scrolls along and the end grows (the frame loop of the edge drag) – and released; Strg+Z. Not in the
//   default list.
// - kalender-sortieren (r13-kd6a, Auftrag runde13-kalender Paket KD6a Anf. 4 „Gate A ≤ 5 % an der Messfassung, vorher und
//   nachher im selben Lauf“): calendar week at 1440 (tray as the sidebar); in the sidebar's column group with the most chips
//   wholly in view (at least three) the first chip is pressed, lifted with 4 moves, drawn in 40 moves over 640 ms straight down
//   to 20 px below the group's last chip – it passes every neighbour, each slot change springs the chips of the group (KD6a
//   sorting) – held 200 ms and released; 150 ms into the hold it counts the group's chips that stand > 2 px away from their
//   rest (the evidence that the drag sprang them; 0 on a build without sorting). Strg+Z only when the group's order changed
//   (a build without the drop's reorder leaves it). Not in the default list.
// - kalender-raster (r13-kd8, Auftrag runde13-kalender Paket KD8 Anf. 4 „Gate A beim Ziehen im Raster“; since r13-kf2, Auftrag
//   runde13-los-m Paket KF2 Anf. 5e, „Ganztägig“ → Uhrzeit): calendar week at 1440 in the hour grid with the seed's ranges – their
//   items stand in „Ganztägig“ with the range's name; the first range item of the current page's all-day row whose middle hits
//   itself (else the first all-day item) is pressed in its left part, lifted with 4 moves, drawn in 40 moves over 640 ms two day
//   columns aside (to the left near the right edge) down to 15:00 – out of the all-day row across the grid's blocks, where the hit
//   test passes the all-day row and clock times – held 200 ms and released: the item gets a clock time („Uhrzeit gesetzt“);
//   Strg+Z. Before r13-kf2 the drag started in a container of the grid (the same path down). Not in the default list.
// - kalender-loeschen (r14-kl, Auftrag runde14-1.0.2-teil-a Paket KL Anf. 7 (e) „Gate A Kalender-Zug ≤ 5 %“): the setup of
//   kalender-raster (week at 1440, hour grid); the same all-day item pressed in its left part, lifted with 4 moves, drawn in 40
//   moves over 640 ms onto the middle of the „Löschen“ bar (measured where it stands at rest, invisible: the bar fades in at the
//   lift), held 200 ms and released – the item vanishes into the bar and is deleted („Element gelöscht“); Strg+Z. Not in the
//   default list.
// - kalender-abschnitt (r13-kd6b, Auftrag runde13-los-m Paket KD6b Anf. 7 „Gate A ≤ 5 % über volle Abschnitte an der Messfassung,
//   vorher und nachher im selben Lauf“): calendar at 1440 in the week view (ABSCHNITT_ANSICHT=tag: the day view, two blocks side
//   by side); on the current page the full section („+ n weitere“) with the most blocks wholly in view (at least three) – its last
//   shown block is pressed at its left part and middle, lifted with 4 moves, drawn in 40 moves over 640 ms to the top of the
//   section's first block – it passes every sortable neighbour, each slot change springs the blocks (KD6b sorting) – held 200 ms
//   and released; 150 ms into the hold it counts the section's shown blocks that stand > 2 px away from their rest (0 on a build
//   without sorting). Strg+Z only when the section's order changed. Not in the default list.
// - heute (r13-g21, Auftrag runde13-los-m Paket G21 Abnahme „Gate A an der Messfassung, ziehen.cjs Szenario heute“): the setup of
//   u9, then the third column becomes the kind „Heute“ in the database (one compartment „Heute“, slotMode 'today' – the form
//   setColumnSlots(…, 'today') stores; the kind is hidden in the choice until G22) and the board loads again: the frame „Heute“
//   stands only in the current week (checked: one frame „Heute · …“, none in another week). The current week's row scrolled to
//   240 px; a card of the second column's current week („Wochentage“) pressed in its left quarter, lifted with 4 moves, drawn in
//   40 moves over 640 ms onto the middle of the frame „Heute“ – it leaves a cell with compartments and enters one – held 200 ms
//   and released: it gets today's date; Strg+Z. Compared with u9 before (the same columns but a day's compartment). Not in the
//   default list.
// - heute-handy (r13-g22, Auftrag runde13-los-m Paket G22 Abnahme „Gate A an der Messfassung: Szenario heute-handy gegen u9-handy
//   vorher“): the setup of u9-handy on the phone (FFS.handy, touch), then the third column becomes „Heute“ in the database as in
//   „heute“; checked: one frame „Heute · …“ on the phone, on the page of the current week only. On that page the frame is scrolled
//   to about 360 px; the grip of the nearest card above it (the second column, „Wochentage“) is held 300 ms, drawn by touch in 40
//   moves over 640 ms onto the middle of the frame „Heute“ – it leaves a cell with compartments and enters one – held 200 ms and
//   released: it gets today's date; Strg+Z. Compared with u9-handy before. Not in the default list.
// - leiste-kante (r14-sz, Auftrag runde14-1.0.2-teil-b Paket SZ Abnahme (g) „Gate A Ziehen der Kante im Wochenboard (40
//   Bewegungen) höchstens 5 %, Neuordnung beim Loslassen ohne Long Task über 50 ms“): board at 1440, the details of a card in view
//   open beside it (narrow, on the device's side); the panel's edge pressed in its middle, lifted with 4 moves, drawn in 40 moves
//   over 640 ms 276 px towards wider (the Spaltenfuge with 4 columns beside), held 200 ms and released – the panel snaps and the
//   board lays out once in the landing; afterwards Pos1 on the edge sets narrow again (a width is no undo entry). Not in the
//   default list.
// - handy-kante (r14-hw, Auftrag runde14-1.0.2-teil-d Paket HW Abnahme (f) „Gate A an der Messfassung: Zug am Handy über den Rand in
//   die nächste Woche“): the phone (FFS.handy, touch) with the standard seed on the page of the current week; a card wholly in view
//   held at its title 400 ms (it lifts), drawn by touch in 40 moves over 640 ms to the right edge (x 385: the next week, r14-nf,
//   Robin N305; the run of r14-hw drew to the left edge) – the strips of both neighbour weeks slide in (E38) and the edge counts – it stays until the page turns (KW 42 in the head, at most
//   1.5 s), then 10 moves back into the middle, held 200 ms and released: the card lands in KW 42; Strg+Z, „Vorwoche“ back to the
//   current week. Not in the default list.
// Parameters (environment): BASE (an export :8091–:8099; the dev server only for orientation), RUNS (5), CPUS (1 | 1,4),
// SZENARIEN (chip,board; also faecher, projekt, u9, u9-handy, heute, heute-handy, handy-kante, etiketten, kalender-ablage, kalender-sortieren, kalender-loeschen, kalender-abschnitt, bereich-kante, bereich-verschieben, kalender-griff, kalender-raster, leiste-kante, start, waehrend), SEED (address query; default lib.cjs SEED_STANDARD), LABEL, PAKET (p16b2), OUT
// (explicit result file; must not exist).
// Result: tests/perf/web-chrome-<date>-<paket>[-<label>].json (never overwrites, L-21).
//   BASE=http://localhost:8091 LABEL=ziehen-nachher node tests/perf/tools/ziehen.cjs
'use strict';

const L = require('./lib.cjs');

const BASE = L.baseUrl();
const RUNS = Number(L.env('RUNS', '5'));
const CPUS = L.envList('CPUS', '1').map(Number);
const SCENARIOS = L.envList('SZENARIEN', 'chip,board');
const SEED = L.env('SEED', L.SEED_STANDARD);
const LABEL = L.env('LABEL', '');
const PAKET = L.env('PAKET', 'p16b2');
const STEPS = 40;
const STEP_MS = 16;

/** Moves the pressed mouse from `a` to `b` in `steps` events, one per frame budget. */
async function glide(page, a, b, steps) {
  for (let i = 1; i <= steps; i++) {
    await page.mouse.move(a.x + ((b.x - a.x) * i) / steps, a.y + ((b.y - a.y) * i) / steps);
    await L.sleep(STEP_MS);
  }
}

/** Press, lift (4 × 3 px), draw onto `to` (40 moves over 640 ms), hold 200 ms, release. */
async function dragOnto(page, from, to) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  const lifted = { x: from.x + 12, y: from.y + 8 };
  await glide(page, from, lifted, 4);
  await glide(page, lifted, to, STEPS);
  await L.sleep(200);
  await page.mouse.up();
}

/** Undo the drop (Strg+Z) and let the board settle. */
async function undo(page) {
  await page.keyboard.press('Control+z');
  await L.sleep(700);
}

/** The chip scenario's setup: open the details of a task in view, hang a new document on it; returns the chip's centre. */
async function chipSetup(page) {
  const targets = await L.boardTargets(page);
  if (targets.length < 3) throw new Error('zu wenige Kasterl im Bild');
  const own = targets[0];
  await L.clickAt(page, own);
  await L.sleep(500);
  await L.endTitleEditing(page);
  // r13-g10 (R13-G10-B6): an item without documents has no chip row – the section „Dokumente“ tells when the panel stands open
  await page.waitForSelector('[data-panel="details"] [data-docsection="ready"]', { timeout: 15000 });
  await page.locator('[data-panel="details"]').getByRole('button', { name: 'Neues Dokument' }).click();
  await L.sleep(300);
  await page.keyboard.type('Messblatt Ziehen');
  await page.keyboard.press('Escape');
  const chip = page.locator('[data-panel="details"]').getByRole('tab', { name: 'Dokument: Messblatt Ziehen' });
  await chip.waitFor({ timeout: 10000 });
  await L.sleep(600);
  const b = await chip.boundingBox();
  return { own: own.id, chip: { x: b.x + b.width / 2, y: b.y + b.height / 2 } };
}

/** A card of another task right of the details, the n-th of those in view (each run its own). */
async function chipTarget(page, own, n) {
  const list = (await L.boardTargets(page)).filter((t) => t.id !== own);
  if (!list.length) throw new Error('kein Ziel-Kasterl im Bild');
  return list[n % list.length];
}

/**
 * The board scenario: a card of the current week and the point one column to the right of its press point. `onlyColumn` (the
 * projekt scenario: 1): only a card of that column – from the first project into the second.
 */
async function boardPair(page, onlyColumn = -1) {
  const heads = await page.evaluate(() =>
    [...document.querySelectorAll('[data-tabscene="active"] [data-colhead]')].map((e) => {
      const r = e.getBoundingClientRect();
      return { x: r.left, w: r.width };
    }),
  );
  const cards = await L.boardTargets(page);
  for (const c of cards) {
    const col = heads.findIndex((h) => c.left >= h.x - 4 && c.left < h.x + h.w);
    if (col < 0 || col + 1 >= heads.length || (onlyColumn >= 0 && col !== onlyColumn)) continue;
    const from = { x: c.left + 24, y: c.y };
    return { id: c.id, from, to: { x: from.x + (heads[col + 1].x - heads[col].x), y: from.y + 6 } };
  }
  throw new Error('kein Kasterl mit einer Spalte rechts daneben');
}

/**
 * The leiste-kante scenario (r14-sz): the details of a card in view open beside the board (once); the edge's middle and the point
 * 276 px towards wider (at 1440 the Spaltenfuge with 4 columns beside, 660 px). Read before each run (the edge stands at the
 * panel's width).
 */
async function leistePair(page) {
  const edgeAt = () =>
    page.evaluate(() => {
      const el = document.querySelector('[data-tabscene="active"] [data-paneledge="details"]');
      const r = el?.getBoundingClientRect();
      return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2, right: el.getAttribute('data-paneledgeside') === 'right' } : null;
    });
  let edge = await edgeAt();
  if (!edge) {
    const own = (await L.boardTargets(page))[0];
    if (!own) throw new Error('kein Kasterl im Bild');
    await L.clickAt(page, own);
    await L.sleep(500);
    await L.endTitleEditing(page);
    await L.sleep(800);
    edge = await edgeAt();
  }
  if (!edge) throw new Error('keine Kante der Leiste (Details offen, Maus?)');
  const dx = edge.right ? -276 : 276;
  return { from: { x: edge.x, y: edge.y }, to: { x: edge.x + dx, y: edge.y + 8 } };
}

/** After a leiste-kante run: the panel's width (it snapped), then Pos1 on the edge sets narrow again (a width is no undo entry). */
async function leisteReset(page) {
  const w = await page.evaluate(() => document.querySelector('[data-tabscene="active"] [data-side="details"]')?.getBoundingClientRect().width ?? 0);
  await page.locator('[data-tabscene="active"] [data-paneledge="details"]').first().focus();
  await page.keyboard.press('Home');
  await L.sleep(700);
  return Math.round(w);
}

/** Column of the faecher scenario (seed column with cards in every week). */
const FAECHER_COLUMN = 'Sport';
const SCENE = '[data-tabscene="active"]';

/** The faecher scenario's setup: the column gets the compartments Mo–Fr in the settings; returns its id on the board. */
async function faecherSetup(page) {
  await L.gotoReady(page, BASE, '/settings');
  await page.getByRole('button', { name: `Fächer und Kategorien von „${FAECHER_COLUMN}“ bearbeiten` }).first().click();
  // r13-u7: the template is a quick choice of the kind „Wochentage“ (an export before U7 has no such card)
  const kind = page.getByRole('radio', { name: 'Wochentage' }).first();
  if (await kind.count()) await kind.click();
  await page.getByRole('button', { name: 'Vorlage Mo–Fr' }).first().click();
  await page.getByRole('alert').filter({ hasText: 'Fächer Mo–Fr' }).first().waitFor({ timeout: 10000 });
  await L.gotoReady(page, BASE, '/');
  const id = await page.locator(`${SCENE} [data-colhead]`).filter({ hasText: FAECHER_COLUMN }).first().getAttribute('data-colhead');
  if (!id) throw new Error(`Spalte ${FAECHER_COLUMN} nicht gefunden`);
  return id;
}

/** The projekt scenario's setup (r13-u8): the second and the third column become projects in the settings (an export before U8: none). */
async function projektSetup(page) {
  await L.gotoReady(page, BASE, '/settings');
  for (let i = 1; i <= 2; i++) {
    await page.getByRole('button', { name: /^Fächer und Kategorien von „.*“ bearbeiten$/ }).nth(i).click();
    const kind = page.getByRole('radio', { name: 'Projekt' }).first();
    if (!(await kind.count())) throw new Error('keine Art „Projekt“ (Stand vor U8)');
    await kind.click();
    await page.getByRole('alert').filter({ hasText: 'Fächer: Projekt' }).first().waitFor({ timeout: 10000 });
    await L.sleep(400);
  }
  await L.gotoReady(page, BASE, '/');
  // two project columns on the board (each shows its „Plan“), else the measurement would not be what it says
  const projects = await page.evaluate((scene) => new Set([...document.querySelectorAll(`${scene} [data-slotframe]`)].filter((f) => (f.textContent || '').trim() === 'Plan').map((f) => (f.getAttribute('data-slotframe') || '').split('/')[1])).size, SCENE);
  if (projects < 2) throw new Error(`nur ${projects} Projekt-Spalte(n) im Board`);
}

/**
 * The u9 scenario's setup (r13-u9): the second and the third column become „Wochentage“ Mo–So, the fourth a project, each by its
 * name (the button of an open editor says „schließen“, so an index would shift after the first click).
 */
async function u9Setup(page, phone = false) {
  await L.gotoReady(page, BASE, '/settings');
  // r13-fk1 (FK1-E5): below 768 px each column has the trigger „Fächer“ with its sheet instead of „Fächer und Kategorien“
  const re = /^(?:Fächer und Kategorien|Fächer) von „(.*)“ bearbeiten$/;
  const labels = await page.getByRole('button', { name: re }).evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') || e.textContent || ''));
  const names = labels.map((l) => (re.exec(l) || [])[1]).filter(Boolean);
  if (names.length < 4) throw new Error(`nur ${names.length} Spalten im Spalten-Manager`);
  const open = async (name) => {
    // an open sheet (the phone) closes first: Esc closes the settings' top layer
    if (await page.locator('[data-partsheet]').count()) {
      await page.keyboard.press('Escape');
      await L.sleep(200);
    }
    const both = page.getByRole('button', { name: `Fächer und Kategorien von „${name}“ bearbeiten`, exact: true });
    await (await both.count() ? both : page.getByRole('button', { name: `Fächer von „${name}“ bearbeiten`, exact: true })).first().click();
    await L.sleep(300);
  };
  for (const name of names.slice(1, 3)) {
    await open(name);
    await page.getByRole('radio', { name: 'Wochentage' }).first().click();
    await page.getByRole('button', { name: 'Vorlage Mo–So' }).first().click();
    await page.getByRole('alert').filter({ hasText: 'Fächer Mo–So' }).first().waitFor({ timeout: 10000 });
    await L.sleep(400);
  }
  await open(names[3]);
  await page.getByRole('radio', { name: 'Projekt' }).first().click();
  await page.getByRole('alert').filter({ hasText: 'Fächer: Projekt' }).first().waitFor({ timeout: 10000 });
  await L.sleep(400);
  await L.gotoReady(page, BASE, '/');
  // two columns with seven compartments and one project on the board (on the phone: on its pages), else the measurement would not
  // be what it says
  const kinds = await page.evaluate(({ scene, attr }) => {
    const per = new Map();
    for (const f of document.querySelectorAll(`${scene} [${attr}]`)) {
      const [week, col] = (f.getAttribute(attr) || '').split('/');
      const key = `${week}/${col}`;
      per.set(key, [...(per.get(key) || []), (f.textContent || '').trim()]);
    }
    const days = new Set();
    const projects = new Set();
    for (const [key, list] of per) {
      if (list.length === 7) days.add(key.split('/')[1]);
      if (list[0] === 'Plan') projects.add(key.split('/')[1]);
    }
    return { days: days.size, projects: projects.size };
  }, { scene: SCENE, attr: phone ? 'data-mslotframe' : 'data-slotframe' });
  if (kinds.days < 2 || kinds.projects < 1) throw new Error(`Spalten im Board: ${kinds.days} mit Wochentagen, ${kinds.projects} Projekt(e)`);
  return { spalten: names.slice(1, 4), ...kinds };
}

/** The current week of FIXED_NOW in lib.cjs (Fr 9 Oct 2026): the „Heute“ scenario's row. */
const HEUTE_WEEK = '2026-W41';

/**
 * The heute scenario's setup (r13-g21): u9's columns, then the third column („Wochentage“ there) becomes „Heute“ in the database and
 * the board loads again; checks one frame „Heute“ in the current week and none in any other row. Returns the column's id.
 */
async function heuteSetup(page) {
  const u9 = await u9Setup(page);
  const name = u9.spalten[1];
  const id = await page.locator(`${SCENE} [data-colhead]`).filter({ hasText: name }).first().getAttribute('data-colhead');
  if (!id) throw new Error(`Spalte ${name} nicht gefunden`);
  await page.evaluate(
    (col) =>
      new Promise((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction('columns', 'readwrite');
          const get = tx.objectStore('columns').get(col);
          get.onsuccess = () => tx.objectStore('columns').put({ ...get.result, slots: [{ id: 'mess-heute', label: 'Heute' }], slotMode: 'today', updatedAt: Date.now() });
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    id,
  );
  await L.gotoReady(page, BASE, '/');
  const frames = await page.evaluate(({ scene, col }) => [...document.querySelectorAll(`${scene} [data-slotframe*="/${col}/"]`)].map((f) => ({ week: (f.getAttribute('data-slotframe') || '').split('/')[0], text: (f.textContent || '').trim() })), { scene: SCENE, col: id });
  if (frames.length !== 1 || frames[0].week !== HEUTE_WEEK || !frames[0].text.startsWith('Heute ·')) throw new Error(`Rahmen „Heute“: ${JSON.stringify(frames)}`);
  return { spalte: name, id, rahmen: frames[0].text, u9: { days: u9.days, projects: u9.projects } };
}

/**
 * The heute pair (r13-g21): the current week's row scrolled to 240 px (its frame „Heute“ out of the auto-scroll band); a card of the
 * second column in that row, pressed in its left quarter, and the middle of the frame „Heute“ of the third.
 */
async function heutePair(page, col) {
  await page.evaluate(
    ({ sel, y }) => {
      const el = document.querySelector(sel);
      let n = el && el.parentElement;
      while (n && !(n.scrollHeight > n.clientHeight + 10 && /(auto|scroll)/.test(getComputedStyle(n).overflowY))) n = n.parentElement;
      if (n) n.scrollTop += el.getBoundingClientRect().top - y;
    },
    { sel: `${SCENE} [data-boardweek="${HEUTE_WEEK}"]`, y: 240 },
  );
  await page.mouse.move(5, 5);
  await L.sleep(500);
  const pair = await page.evaluate(
    ({ scene, week, col }) => {
      const heads = [...document.querySelectorAll(`${scene} [data-colhead]`)].map((e) => e.getBoundingClientRect());
      const row = document.querySelector(`${scene} [data-boardweek="${week}"]`);
      const frame = document.querySelector(`${scene} [data-slotframe^="${week}/${col}/"]`);
      if (!row || !frame || heads.length < 3) return null;
      const f = frame.getBoundingClientRect();
      for (const el of row.querySelectorAll('[data-itemid][data-inline="1"]')) {
        const r = el.getBoundingClientRect();
        if (r.left < heads[1].left - 4 || r.left >= heads[1].right || r.top < 200 || r.bottom > innerHeight - 120) continue;
        return { id: el.getAttribute('data-itemid'), from: { x: r.left + r.width * 0.25, y: r.top + r.height / 2 }, to: { x: f.left + f.width / 2, y: f.top + f.height / 2 }, frame: { top: f.top, height: f.height } };
      }
      return null;
    },
    { scene: SCENE, week: HEUTE_WEEK, col },
  );
  if (!pair) throw new Error('kein Kasterl der zweiten Spalte in der aktuellen Woche oder kein Rahmen „Heute“');
  return pair;
}

/** Does the card stand in the frame „Heute“ now? */
async function inHeute(page, id, col) {
  return page.evaluate(
    ({ scene, week, col, id }) => {
      const frame = document.querySelector(`${scene} [data-slotframe^="${week}/${col}/"]`);
      const card = document.querySelector(`${scene} [data-itemid="${id}"][data-inline="1"]`);
      if (!frame || !card) return false;
      const f = frame.getBoundingClientRect();
      const c = card.getBoundingClientRect();
      return c.top >= f.top - 1 && c.bottom <= f.bottom + 1 && c.left >= f.left - 1 && c.right <= f.right + 1;
    },
    { scene: SCENE, week: HEUTE_WEEK, col, id },
  );
}

/** The phone's current page (FIXED_NOW in lib.cjs: KW 41). */
const PHONE_WEEK = '2026-W41';
/** Where the finger holds a phone card: its title in the card's body (r14-ks, E22: no grip any more – the hold lifts, 250 ms). */
const GRIP = '[role="button"] [data-cardtitle]';

/**
 * The u9-handy pair (r13-u9): on the page of the current week, the second column's compartments are scrolled to about 300 px; the
 * target is the middle of its first empty compartment (a narrow row), the source the grip of a card of another column above them.
 * Read anew before each run. Returns the press point, the target and the column.
 */
async function handyPair(page) {
  const sel = `${SCENE} [data-mpage="${PHONE_WEEK}"] [data-mslotframe^="${PHONE_WEEK}/"]`;
  const col = await page.evaluate((sel) => {
    const per = new Map();
    for (const f of document.querySelectorAll(sel)) {
      const c = (f.getAttribute('data-mslotframe') || '').split('/')[1];
      per.set(c, (per.get(c) || 0) + 1);
    }
    for (const [c, n] of per) if (n === 7) return c;
    return null;
  }, sel);
  if (!col) throw new Error('keine Spalte mit sieben Fächern auf der Handy-Seite');
  const colSel = `${SCENE} [data-mpage="${PHONE_WEEK}"] [data-mslotframe^="${PHONE_WEEK}/${col}/"]`;
  await page.evaluate((sel) => {
    const el = document.querySelector(sel);
    let n = el ? el.parentElement : null;
    while (n && !(n.scrollHeight > n.clientHeight + 10 && /(auto|scroll)/.test(getComputedStyle(n).overflowY))) n = n.parentElement;
    if (el && n) n.scrollTop += el.getBoundingClientRect().top - 300;
  }, colSel);
  await L.sleep(500);
  const pair = await page.evaluate(
    ({ colSel, scene, week, grip }) => {
      const frames = [...document.querySelectorAll(colSel)].map((f) => f.getBoundingClientRect());
      // an empty compartment (no card in it: a narrow row since r13-u9, a 56-px hollow before) in view
      const cards = [...document.querySelectorAll(`${scene} [data-mpage="${week}"] [role="button"][aria-label]`)].map((c) => c.getBoundingClientRect()).filter((c) => c.height > 30);
      const empty = (r) => !cards.some((c) => c.left >= r.left - 1 && c.right <= r.right + 1 && c.top >= r.top - 1 && c.bottom <= r.bottom + 1);
      const target = frames.find((r) => empty(r) && r.top > 140 && r.bottom < innerHeight - 140);
      if (!target) return null;
      const top = Math.min(...frames.map((r) => r.top));
      let from = null;
      for (const g of document.querySelectorAll(`${scene} [data-mpage="${week}"] ${grip}`)) {
        const r = g.getBoundingClientRect();
        if (!(r.width > 0 && r.left >= 0 && r.right <= innerWidth && r.top > 130 && r.bottom < top - 12)) continue;
        from = { x: r.left + 10, y: r.top + r.height / 2 };
      }
      return from ? { from, to: { x: target.left + target.width / 2, y: target.top + target.height / 2 } } : null;
    },
    { colSel, scene: SCENE, week: PHONE_WEEK, grip: GRIP },
  );
  if (!pair) throw new Error('kein leeres Fach bzw. kein Griff darüber im Bild');
  const cards = await handyCardsIn(page, colSel);
  return { ...pair, col, colSel, cards };
}

/** Cards standing in the compartments of `colSel` on the phone page. */
async function handyCardsIn(page, colSel) {
  return page.evaluate(
    ({ colSel, scene, week }) => {
      const frames = [...document.querySelectorAll(colSel)].map((f) => f.getBoundingClientRect());
      let n = 0;
      for (const c of document.querySelectorAll(`${scene} [data-mpage="${week}"] [role="button"][aria-label]`)) {
        const r = c.getBoundingClientRect();
        if (r.height < 30) continue;
        if (frames.some((f) => r.left >= f.left - 1 && r.right <= f.right + 1 && r.top >= f.top - 1 && r.bottom <= f.bottom + 1)) n++;
      }
      return n;
    },
    { colSel, scene: SCENE, week: PHONE_WEEK },
  );
}

/**
 * The heute-handy scenario's setup (r13-g22): u9-handy's columns, then the third column („Wochentage“ there) becomes „Heute“ in the
 * database (as heuteSetup) and the phone's board loads again; checks one frame „Heute · …“, on the page of the current week only.
 */
async function heuteHandySetup(page) {
  const u9 = await u9Setup(page, true);
  const name = u9.spalten[1];
  const id = await page.evaluate(
    (n) =>
      new Promise((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction('columns', 'readwrite');
          const all = tx.objectStore('columns').getAll();
          all.onsuccess = () => {
            const col = all.result.find((c) => c.name === n);
            if (col) tx.objectStore('columns').put({ ...col, slots: [{ id: 'mess-heute', label: 'Heute' }], slotMode: 'today', updatedAt: Date.now() });
            tx.oncomplete = () => {
              db.close();
              resolve(col ? col.id : null);
            };
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    name,
  );
  if (!id) throw new Error(`Spalte ${name} nicht gefunden`);
  await L.gotoReady(page, BASE, '/');
  await L.sleep(1000);
  const frames = await page.evaluate(({ scene, col }) => [...document.querySelectorAll(`${scene} [data-mslotframe*="/${col}/"]`)].map((f) => ({ week: (f.getAttribute('data-mslotframe') || '').split('/')[0], text: (f.textContent || '').trim() })), { scene: SCENE, col: id });
  if (frames.length !== 1 || frames[0].week !== PHONE_WEEK || !frames[0].text.startsWith('Heute ·')) throw new Error(`Rahmen „Heute“ am Handy: ${JSON.stringify(frames)}`);
  return { spalte: name, id, rahmen: frames[0].text, u9: { days: u9.days, projects: u9.projects } };
}

/**
 * The heute-handy pair (r13-g22): on the page of the current week the frame „Heute“ scrolled to about 360 px; the target is its
 * middle, the source the grip of the nearest card above it. Read anew before each run.
 */
async function heuteHandyPair(page, col) {
  const colSel = `${SCENE} [data-mpage="${PHONE_WEEK}"] [data-mslotframe^="${PHONE_WEEK}/${col}/"]`;
  await page.evaluate((sel) => {
    const el = document.querySelector(sel);
    let n = el ? el.parentElement : null;
    while (n && !(n.scrollHeight > n.clientHeight + 10 && /(auto|scroll)/.test(getComputedStyle(n).overflowY))) n = n.parentElement;
    if (el && n) n.scrollTop += el.getBoundingClientRect().top - 360;
  }, colSel);
  await L.sleep(500);
  const pair = await page.evaluate(
    ({ colSel, scene, week, grip }) => {
      const frame = document.querySelector(colSel);
      if (!frame) return null;
      const f = frame.getBoundingClientRect();
      let from = null;
      for (const g of document.querySelectorAll(`${scene} [data-mpage="${week}"] ${grip}`)) {
        const r = g.getBoundingClientRect();
        if (!(r.width > 0 && r.left >= 0 && r.right <= innerWidth && r.top > 130 && r.bottom < f.top - 12)) continue;
        from = { x: r.left + 10, y: r.top + r.height / 2 };
      }
      return from ? { from, to: { x: f.left + f.width / 2, y: f.top + f.height / 2 } } : null;
    },
    { colSel, scene: SCENE, week: PHONE_WEEK, grip: GRIP },
  );
  if (!pair) throw new Error('kein Rahmen „Heute“ bzw. kein Griff darüber im Bild');
  const cards = await handyCardsIn(page, colSel);
  return { ...pair, col, colSel, cards };
}

/** r14-hw: the KW the phone's head shows („KW 42“). */
const phoneHeadWeek = (page) => page.evaluate(() => /KW \d+/.exec(document.querySelector('[role="button"][aria-label="Vorwoche"]')?.parentElement?.innerText ?? '')?.[0] ?? '');

/** r14-hw (handy-kante): the press point of a card of the current week wholly in view – its title, 10 px in. */
async function handyKantePair(page) {
  const from = await page.evaluate(
    ({ scene, week, grip }) => {
      for (const g of document.querySelectorAll(`${scene} [data-mpage="${week}"] ${grip}`)) {
        const r = g.getBoundingClientRect();
        if (r.width > 0 && r.left >= 0 && r.right <= innerWidth && r.top > 180 && r.bottom < innerHeight - 160) return { x: r.left + 10, y: r.top + r.height / 2 };
      }
      return null;
    },
    { scene: SCENE, week: PHONE_WEEK, grip: GRIP },
  );
  if (!from) throw new Error('kein Kasterl der aktuellen Woche im Bild');
  return { from, to: { x: 385, y: from.y } };
}

/**
 * r14-hw (handy-kante): hold 400 ms, draw to the right edge (r14-nf, N305: the next week) in 40 moves over 640 ms, stay until the head shows the next week (at most
 * 1.5 s), back into the middle in 10 moves, hold 200 ms, release.
 */
async function handyKanteDrag(page, pair) {
  const cdp = await page.context().newCDPSession(page);
  try {
    const touch = (type, p) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [{ x: p.x, y: p.y, id: 1 }] : [] });
    await touch('touchStart', pair.from);
    await L.sleep(400);
    for (let i = 1; i <= STEPS; i++) {
      await touch('touchMove', { x: pair.from.x + ((pair.to.x - pair.from.x) * i) / STEPS, y: pair.from.y });
      await L.sleep(STEP_MS);
    }
    const t0 = Date.now();
    while (Date.now() - t0 < 1500 && (await phoneHeadWeek(page)) === 'KW 41') await L.sleep(30);
    for (let i = 1; i <= 10; i++) {
      await touch('touchMove', { x: pair.to.x + ((195 - pair.to.x) * i) / 10, y: pair.from.y });
      await L.sleep(STEP_MS);
    }
    await L.sleep(200);
    await touch('touchEnd', null);
  } finally {
    await cdp.detach();
  }
}

/**
 * Touch at the card's body, hold 400 ms (the hold lifts after 250 ms – r14-ks: no grip, before it lifted after 150 ms), draw in 40
 * moves over 640 ms, hold 200 ms, release.
 */
async function handyDrag(page, pair) {
  const cdp = await page.context().newCDPSession(page);
  try {
    const touch = (type, p) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [{ x: p.x, y: p.y, id: 1 }] : [] });
    await touch('touchStart', pair.from);
    await L.sleep(400);
    for (let i = 1; i <= STEPS; i++) {
      await touch('touchMove', { x: pair.from.x + ((pair.to.x - pair.from.x) * i) / STEPS, y: pair.from.y + ((pair.to.y - pair.from.y) * i) / STEPS });
      await L.sleep(STEP_MS);
    }
    await L.sleep(200);
    await touch('touchEnd', null);
  } finally {
    await cdp.detach();
  }
}

/**
 * r13-u11: three labels per column and a label on every second item (by id), written to the database; the board loads again and
 * shows them. Returns the number of labelled items.
 */
async function etikettenSetup(page) {
  // R13-G19-B1: the scene's writing lives in lib.cjs (labelScene), shared with latenz.cjs KATEGORIEN=1
  const n = await L.labelScene(page);
  await L.gotoReady(page, BASE, '/');
  const shown = await page.evaluate((scene) => document.querySelectorAll(`${scene} [data-label]`).length, SCENE);
  if (shown < 10) throw new Error(`nur ${shown} Kategorien im Board (Stand vor U11?)`);
  return n;
}

/**
 * A card in the topmost compartment that holds one, in a cell of column `col` whose „+ Element“ foot is in view (out of the
 * auto-scroll bands); scrolls the board once so the current week's foot stands low in the window when none is. Returns the press
 * point (left part of the card) and the cell's week.
 */
async function faecherCard(page, col) {
  const find = () =>
    page.evaluate(
      ({ scene, col }) => {
        for (const frame of document.querySelectorAll(`${scene} [data-slotframe*="/${col}/"]`)) {
          const week = (frame.getAttribute('data-slotframe') || '').split('/')[0];
          const zone = document.querySelector(`${scene} [data-deletezone="${week}/${col}"]`);
          if (!zone) continue;
          const z = zone.getBoundingClientRect();
          if (z.top < 160 || z.bottom > innerHeight - 100) continue;
          const f = frame.getBoundingClientRect();
          for (const el of document.querySelectorAll(`${scene} [data-itemid][data-inline="1"]`)) {
            const r = el.getBoundingClientRect();
            const cy = r.top + r.height / 2;
            if (r.left + r.width / 2 < f.left || r.left > f.right || cy < f.top || cy > f.bottom || r.top < 140) continue;
            const hit = document.elementFromPoint(r.left + 24, cy);
            if (!hit || !el.contains(hit)) continue;
            return { id: el.getAttribute('data-itemid'), week, from: { x: r.left + 24, y: cy } };
          }
        }
        return null;
      },
      { scene: SCENE, col },
    );
  let found = await find();
  if (found) return found;
  await page.evaluate(
    ({ scene, col }) => {
      const zone = document.querySelector(`${scene} [data-deletezone*="/${col}"]`);
      let n = document.querySelector(`${scene} [data-boardlane]`)?.parentElement ?? null;
      while (n && !/(auto|scroll)/.test(getComputedStyle(n).overflowY)) n = n.parentElement;
      if (zone && n) n.scrollTop += zone.getBoundingClientRect().bottom - (innerHeight - 220);
    },
    { scene: SCENE, col },
  );
  await L.sleep(500);
  found = await find();
  if (!found) throw new Error('kein Kasterl in einem Fach mit sichtbarem Zellfuß');
  return found;
}

/** The faecher drag: press, lift, then straight down onto the source cell's „Löschen“ as it stands after the lift. */
async function faecherDrag(page, col, card) {
  await page.mouse.move(card.from.x, card.from.y);
  await page.mouse.down();
  const lifted = { x: card.from.x + 4, y: card.from.y + 8 };
  await glide(page, card.from, lifted, 4);
  const zone = await page.evaluate(({ scene, key }) => {
    const r = document.querySelector(`${scene} [data-deletezone="${key}"]`)?.getBoundingClientRect();
    return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
  }, { scene: SCENE, key: `${card.week}/${col}` });
  const to = zone ? { x: lifted.x, y: zone.y } : { x: lifted.x, y: lifted.y + 200 };
  await glide(page, lifted, to, STEPS);
  await L.sleep(200);
  await page.mouse.up();
}

/**
 * The kalender-ablage pair: a tray chip in view (its press point) and the middle of a time-range section of the current page that
 * holds blocks and is not full (no „+ n weitere“). Read anew before each run (Strg+Z puts the chip back into the tray).
 */
async function kalenderPair(page) {
  const pair = await page.evaluate((scene) => {
    const hits = (el, x, y) => {
      const h = document.elementFromPoint(x, y);
      return !!h && el.contains(h);
    };
    let chip = null;
    for (const el of document.querySelectorAll(`${scene} [data-itemid][aria-label$=", Ablage"]`)) {
      const r = el.getBoundingClientRect();
      const p = { x: r.left + Math.min(40, r.width / 2), y: r.top + r.height / 2 };
      if (r.width < 20 || r.top < 120 || r.bottom > innerHeight - 20 || !hits(el, p.x, p.y)) continue;
      chip = { id: el.getAttribute('data-itemid'), ...p };
      break;
    }
    const pages = document.querySelectorAll(`${scene} [data-calpage="current"]`);
    const body = pages[pages.length - 1];
    const sections = new Map();
    for (const block of body ? body.querySelectorAll('[data-itemid]') : []) {
      const section = block.parentElement ? block.parentElement.closest('[aria-label]') : null;
      if (!section || !body.contains(section) || section.getAttribute('aria-label').includes(',')) continue;
      sections.set(section, (sections.get(section) ?? 0) + 1);
    }
    let best = null;
    for (const [section, n] of sections) {
      const r = section.getBoundingClientRect();
      if (r.top < 200 || r.bottom > innerHeight - 40 || r.width < 60) continue;
      if ([...section.querySelectorAll('[aria-label]')].some((e) => /weitere in /.test(e.getAttribute('aria-label')))) continue;
      if (!best || (best.n < 2 && n >= 2)) best = { n, name: section.getAttribute('aria-label'), to: { x: r.left + r.width / 2, y: r.top + r.height / 2 } };
      if (best.n >= 2) break;
    }
    return { chip, target: best };
  }, '[data-tabscene="active"]');
  if (!pair.chip) throw new Error('kein Ablage-Chip im Bild');
  if (!pair.target) throw new Error('kein Zeitbereich mit Blöcken und Platz im Bild');
  return pair;
}

/**
 * The kalender-sortieren pair (r13-kd6a): in the tray sidebar the column group with the most chips wholly in view (at least
 * three; a group = the container whose children hold one chip each – its head and its chips), its first chip's press point and
 * 20 px below its last chip; with the group's ids in their shown order (the outcome compares them after the release).
 */
async function sortierenPair(page) {
  const pair = await page.evaluate((scene) => {
    const CHIP = '[data-itemid][aria-label*=", Ablage"]';
    const chipsIn = (el) => (el.matches(CHIP) ? 1 : 0) + el.querySelectorAll(CHIP).length;
    const groups = new Map();
    for (const el of document.querySelectorAll(`${scene} [data-calside="open"] ${CHIP}`)) {
      let p = el.parentElement;
      while (p) {
        const kids = [...p.children].map(chipsIn);
        if (kids.some((c) => c > 1)) {
          p = null;
          break;
        }
        // the group: its head first (no chip), then one chip per child
        if (kids[0] === 0 && kids.filter((c) => c === 1).length >= 2) break;
        p = p.parentElement;
      }
      if (!p) continue;
      const list = groups.get(p) ?? [];
      list.push(el);
      groups.set(p, list);
    }
    let best = null;
    for (const list of groups.values()) {
      const rs = list.map((el) => el.getBoundingClientRect());
      if (rs.some((r) => r.top < 100 || r.bottom > innerHeight - 40 || r.width < 40)) continue;
      if (!best || list.length > best.list.length) best = { list, rs };
    }
    if (!best || best.list.length < 3) return { why: `größte Gruppe ganz im Bild: ${best ? best.list.length : 0} Chips` };
    const first = best.rs[0];
    const last = best.rs[best.rs.length - 1];
    return {
      ids: best.list.map((el) => el.getAttribute('data-itemid')),
      tops: best.rs.map((r) => r.top),
      from: { x: first.left + Math.min(40, first.width / 2), y: first.top + first.height / 2 },
      to: { x: first.left + Math.min(40, first.width / 2), y: last.bottom + 20 },
    };
  }, '[data-tabscene="active"]');
  if (!pair || pair.why) throw new Error(`keine Spaltengruppe mit drei Chips in der Ablage-Leiste: ${pair ? pair.why : '–'}`);
  return pair;
}

/**
 * The kalender-sortieren drag: as dragOnto, but in the hold before the release it counts the group's chips that stand away from
 * their rest (> 2 px: the sort moved them) – the evidence that the measured drag sprang the chips (0 on a build without sorting).
 */
async function sortierenDrag(page, pair) {
  await page.mouse.move(pair.from.x, pair.from.y);
  await page.mouse.down();
  const lifted = { x: pair.from.x + 12, y: pair.from.y + 8 };
  await glide(page, pair.from, lifted, 4);
  await glide(page, lifted, pair.to, STEPS);
  await L.sleep(150);
  const moved = await page.evaluate(
    ({ scene, ids, tops }) =>
      ids.filter((id, k) => {
        const el = document.querySelector(`${scene} [data-calside="open"] [data-itemid="${id}"][aria-label*=", Ablage"]`);
        return el && Math.abs(el.getBoundingClientRect().top - tops[k]) > 2;
      }).length,
    { scene: '[data-tabscene="active"]', ids: pair.ids, tops: pair.tops },
  );
  await L.sleep(50);
  await page.mouse.up();
  return moved;
}

/** The order of the given chips in the sidebar now (top to bottom). */
async function sortierenOrder(page, ids) {
  return page.evaluate(
    ({ scene, list }) =>
      list
        .map((id) => ({ id, el: document.querySelector(`${scene} [data-calside="open"] [data-itemid="${id}"][aria-label*=", Ablage"]`) }))
        .filter((x) => x.el)
        .sort((a, b) => a.el.getBoundingClientRect().top - b.el.getBoundingClientRect().top)
        .map((x) => x.id),
    { scene: '[data-tabscene="active"]', list: ids },
  );
}

/**
 * The kalender-abschnitt setup (r13-kd6b): the standard seed fills no section – the current week's tray items (not done ones
 * first, by id) go into „Nachmittagsschicht“, 16 per day, today first, then Monday on (the database once, then the calendar loads
 * again). Returns the number of items placed and the days.
 */
async function abschnittSetup(page) {
  const placed = await page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const pad = (v) => String(v).padStart(2, '0');
        const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
        const today = new Date();
        today.setHours(12, 0, 0, 0);
        const monday = new Date(today);
        monday.setDate(today.getDate() - ((today.getDay() + 6) % 7));
        const thursday = new Date(monday);
        thursday.setDate(monday.getDate() + 3);
        const jan4 = new Date(thursday.getFullYear(), 0, 4, 12);
        const week1 = new Date(jan4);
        week1.setDate(jan4.getDate() - ((jan4.getDay() + 6) % 7));
        const week = `${thursday.getFullYear()}-W${pad(1 + Math.round((monday - week1) / (7 * 86400000)))}`;
        const days = Array.from({ length: 7 }, (_, k) => {
          const d = new Date(monday);
          d.setDate(monday.getDate() + k);
          return iso(d);
        });
        const order = [iso(today), ...days.filter((d) => d !== iso(today))];
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction('items', 'readwrite');
          const all = tx.objectStore('items').getAll();
          let count = 0;
          all.onsuccess = () => {
            const tray = all.result.filter((it) => it.week === week && !it.date && !it.deletedAt).sort((a, b) => (!!a.doneAt !== !!b.doneAt ? (a.doneAt ? 1 : -1) : a.id < b.id ? -1 : 1));
            tray.slice(0, 16 * order.length).forEach((it, i) => {
              tx.objectStore('items').put({ ...it, date: order[Math.floor(i / 16)], timeRangeId: 'tr-nachmittag', updatedAt: Date.now() });
              count++;
            });
          };
          tx.oncomplete = () => {
            db.close();
            resolve({ count, week, days: order.slice(0, Math.ceil(count / 16)) });
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
  );
  await L.gotoReady(page, BASE, '/calendar');
  if (placed.count < 16) throw new Error(`nur ${placed.count} Ablage-Elemente in ${placed.week} für die Abschnitte`);
  return placed;
}

/**
 * The kalender-abschnitt pair (r13-kd6b): on the current page the full section (with „+ n weitere“) with the most blocks wholly in
 * view (at least three; a block's section = the nearest element with a name and no comma above it), its last shown block's press
 * point (left part, middle) and the top of its first block; with the blocks' ids and rest rectangles in their shown order.
 */
async function abschnittPair(page) {
  const pair = await page.evaluate((scene) => {
    const pages = document.querySelectorAll(`${scene} [data-calpage="current"]`);
    const body = pages[pages.length - 1];
    const sections = new Map();
    for (const el of body ? body.querySelectorAll('[data-itemid]') : []) {
      const section = el.parentElement ? el.parentElement.closest('[aria-label]') : null;
      if (!section || !body.contains(section) || section.getAttribute('aria-label').includes(',')) continue;
      const list = sections.get(section) ?? [];
      list.push(el);
      sections.set(section, list);
    }
    let best = null;
    for (const [section, list] of sections) {
      if (![...section.querySelectorAll('[aria-label]')].some((e) => / weitere in /.test(e.getAttribute('aria-label')))) continue;
      const rs = list.map((el) => el.getBoundingClientRect());
      if (rs.some((r) => r.top < 120 || r.bottom > innerHeight - 20 || r.width < 40)) continue;
      if (!best || list.length > best.list.length) best = { list, rs, name: section.getAttribute('aria-label') };
    }
    if (!best || best.list.length < 3) return { why: `größter voller Abschnitt ganz im Bild: ${best ? best.list.length : 0} Blöcke` };
    const first = best.rs[0];
    const last = best.rs[best.rs.length - 1];
    return {
      name: best.name,
      ids: best.list.map((el) => el.getAttribute('data-itemid')),
      rests: best.rs.map((r) => ({ x: r.left, y: r.top })),
      from: { x: last.left + Math.min(24, last.width / 4), y: last.top + last.height / 2 },
      to: { x: first.left + Math.min(24, first.width / 4), y: first.top + 4 },
    };
  }, '[data-tabscene="active"]');
  if (!pair || pair.why) throw new Error(`kein voller Zeitbereich mit drei Blöcken im Bild: ${pair ? pair.why : '–'}`);
  return pair;
}

/** The shown places of the given blocks of the current page (null where one is gone). */
async function abschnittRects(page, ids) {
  return page.evaluate(
    ({ scene, list }) => {
      const pages = document.querySelectorAll(`${scene} [data-calpage="current"]`);
      const body = pages[pages.length - 1];
      return list.map((id) => {
        const el = body ? body.querySelector(`[data-itemid="${id}"]`) : null;
        const r = el ? el.getBoundingClientRect() : null;
        return r ? { x: r.left, y: r.top } : null;
      });
    },
    { scene: '[data-tabscene="active"]', list: ids },
  );
}

/** The kalender-abschnitt drag: as sortierenDrag – in the hold it counts the section's blocks away from their rest (> 2 px). */
async function abschnittDrag(page, pair) {
  await page.mouse.move(pair.from.x, pair.from.y);
  await page.mouse.down();
  const lifted = { x: pair.from.x + 12, y: pair.from.y - 8 };
  await glide(page, pair.from, lifted, 4);
  await glide(page, lifted, pair.to, STEPS);
  await L.sleep(150);
  const now = await abschnittRects(page, pair.ids);
  const moved = now.filter((r, k) => r && Math.max(Math.abs(r.x - pair.rests[k].x), Math.abs(r.y - pair.rests[k].y)) > 2).length;
  await L.sleep(50);
  await page.mouse.up();
  return moved;
}

/** The order of the given blocks now (top to bottom, then left to right). */
async function abschnittOrder(page, ids) {
  const now = await abschnittRects(page, ids);
  return ids
    .map((id, k) => ({ id, r: now[k] }))
    .filter((x) => x.r)
    .sort((a, b) => Math.round(a.r.y - b.r.y) || a.r.x - b.r.x)
    .map((x) => x.id);
}

/**
 * The bereich-kante pair (r13-kd1): the line of the end of „Vormittag“ in the axis (bottom of its band, right part of the axis)
 * and 13:30 in the band of „Nachmittagsschicht“ (its own scale). Read anew before each run (Strg+Z puts both ranges back).
 */
async function kantePair(page) {
  const pair = await page.evaluate((scene) => {
    const band = (name) => {
      for (const el of document.querySelectorAll(`${scene} [aria-label^="${name}, "][aria-label$=" – bearbeiten"]`)) {
        const r = el.getBoundingClientRect();
        const m = /(\d\d):(\d\d)–(\d\d):(\d\d)/.exec(el.getAttribute('aria-label'));
        if (r.height > 0 && m) return { r, from: Number(m[1]) * 60 + Number(m[2]), to: Number(m[3]) * 60 + Number(m[4]), label: el.getAttribute('aria-label') };
      }
      return null;
    };
    const vor = band('Vormittag');
    const nach = band('Nachmittagsschicht');
    if (!vor || !nach) return null;
    const x = vor.r.right - 10;
    const target = 13 * 60 + 30;
    return {
      vorher: vor.label,
      from: { x, y: vor.r.bottom },
      to: { x, y: nach.r.top + ((target - nach.from) / (nach.to - nach.from)) * nach.r.height },
    };
  }, '[data-tabscene="active"]');
  if (!pair) throw new Error('Zeitbereiche „Vormittag“ und „Nachmittagsschicht“ nicht im Bild');
  return pair;
}

/**
 * The bereich-verschieben pair (r13-kd1, KV-07): the band of „Nachmittagsschicht“ pressed in its free middle (its name side,
 * 15:00) and 90 min further down in its own scale (16:30): the range moves to 14:30–18:30 and pushes „Abendaktivität“ to 18:30.
 */
async function movePair(page) {
  const pair = await page.evaluate((scene) => {
    for (const el of document.querySelectorAll(`${scene} [aria-label^="Nachmittagsschicht, "][aria-label$=" – bearbeiten"]`)) {
      const r = el.getBoundingClientRect();
      const m = /(\d\d):(\d\d)–(\d\d):(\d\d)/.exec(el.getAttribute('aria-label'));
      if (r.height <= 0 || !m) continue;
      const from = Number(m[1]) * 60 + Number(m[2]);
      const to = Number(m[3]) * 60 + Number(m[4]);
      const y = (min) => r.top + ((min - from) / (to - from)) * r.height;
      return { vorher: el.getAttribute('aria-label'), from: { x: r.left + 24, y: y(15 * 60) }, to: { x: r.left + 24, y: y(16 * 60 + 30) } };
    }
    return null;
  }, '[data-tabscene="active"]');
  if (!pair) throw new Error('Zeitbereich „Nachmittagsschicht“ nicht im Bild');
  return pair;
}

/** The edge drag (and the move, same path): press, lift with 4 moves straight down, draw 40 moves to the target, hold, release. */
async function kanteDrag(page, pair) {
  await page.mouse.move(pair.from.x, pair.from.y);
  await page.mouse.down();
  const lifted = { x: pair.from.x, y: pair.from.y + 8 };
  await glide(page, pair.from, lifted, 4);
  await glide(page, lifted, pair.to, STEPS);
  await L.sleep(200);
  await page.mouse.up();
}

/**
 * The kalender-griff setup (r13-kd2): the hour grid (once per session); the earliest end grip of the page scrolled to a third of
 * the body (read anew before each run: Strg+Z gives the end back, the auto-scroll moved the body).
 */
async function griffPair(page) {
  const pair = await page.evaluate((scene) => {
    const pages = document.querySelectorAll(`${scene} [data-calpage="current"]`);
    const cur = pages[pages.length - 1];
    let el = cur;
    while (el && !/(auto|scroll)/.test(getComputedStyle(el).overflowY)) el = el.parentElement;
    if (!el) return null;
    const hour = [...document.querySelectorAll(`${scene} *`)].filter((e) => e.childElementCount === 0 && /^(10|11):00$/.test(e.textContent || ''));
    const y = (h) => {
      const t = hour.find((e) => e.textContent === h);
      const r = t ? t.getBoundingClientRect() : null;
      return r ? r.top + r.height / 2 : null;
    };
    const a = y('10:00');
    const b = y('11:00');
    if (a === null || b === null) return { why: 'keine Stundenachse' };
    el.scrollTop = Math.round(7.5 * (b - a));
    const box = el.getBoundingClientRect();
    // the earliest end grip of the page (by its place in the content), scrolled to a third of the body: its drag then crosses
    // two thirds of the body before the auto-scroll zone
    let first = null;
    for (const g of cur.querySelectorAll('[aria-label="Ende ändern"]')) {
      const r = g.getBoundingClientRect();
      const at = r.top + r.height / 2 + el.scrollTop;
      if (r.width >= 20 && (!first || at < first.at)) first = { at, el: g };
    }
    if (!first) return { why: 'kein Ende-Griff auf der Seite' };
    el.scrollTop = Math.max(0, Math.round(first.at - box.top - box.height / 3));
    const r = first.el.getBoundingClientRect();
    const mid = r.top + r.height / 2;
    if (mid < box.top + 60 || mid > box.bottom - 200) return { why: `Griff nicht frei im Bild (${Math.round(mid)})` };
    return { from: { x: r.left + r.width / 2, y: mid }, to: { x: r.left + r.width / 2, y: box.bottom - 20 } };
  }, '[data-tabscene="active"]');
  if (!pair || pair.why) throw new Error(`kein Ende-Griff eines Blocks im Bild: ${pair ? pair.why : 'kein Tageskörper'}`);
  await L.sleep(300);
  return pair;
}

/**
 * The kalender-raster pair (r13-kf2): the first range item of the current page's all-day row whose middle hits itself (its left
 * part; a block with the range's name line, data-blockmeta – else the first all-day item) and the point two day columns aside at
 * 15:00 (the body scrolled so that 08:00 and 15:00 are in view). Read anew before each run.
 */
async function rasterPair(page) {
  const pair = await page.evaluate((scene) => {
    const pages = document.querySelectorAll(`${scene} [data-calpage="current"]`);
    const cur = pages[pages.length - 1];
    let el = cur;
    while (el && !/(auto|scroll)/.test(getComputedStyle(el).overflowY)) el = el.parentElement;
    if (!el || !cur) return { why: 'kein Tageskörper' };
    const label = (h) => [...document.querySelectorAll(`${scene} *`)].find((e) => e.childElementCount === 0 && e.textContent === h);
    const l8 = label('08:00');
    const l9 = label('09:00');
    if (!l8 || !l9) return { why: 'keine Stundenachse' };
    const hour = l9.getBoundingClientRect().top - l8.getBoundingClientRect().top;
    el.scrollTop = Math.max(0, Math.round(7.5 * hour));
    const box = el.getBoundingClientRect();
    const columns = [...cur.children];
    // the all-day row's page: the current page with items above the body's (the date bar's page has none; the body's is the last)
    const row = [...pages].slice(0, -1).find((pg) => pg.querySelector('[data-itemid]'));
    if (!row) return { why: 'keine Ganztägig-Zeile' };
    const cells = [...row.children];
    for (const ranged of [true, false]) {
      for (const [day, cell] of cells.entries()) {
        for (const it of cell.querySelectorAll('[data-itemid]')) {
          if (ranged && !it.querySelector('[data-blockmeta]')) continue;
          const r = it.getBoundingClientRect();
          const p = { x: r.left + Math.min(30, r.width / 3), y: r.top + r.height / 2 };
          const h = document.elementFromPoint(p.x, p.y);
          if (r.width < 40 || !h || !it.contains(h) || day >= columns.length) continue;
          const target = day + 2 < columns.length ? day + 2 : day - 2;
          const t = columns[target].getBoundingClientRect();
          const y15 = label('15:00').getBoundingClientRect();
          const to = { x: t.left + t.width / 2, y: Math.min(box.bottom - 30, y15.top + y15.height / 2 + 10) };
          return { id: it.getAttribute('data-itemid'), from: p, to, ranged };
        }
      }
    }
    return { why: 'kein Kasterl in der Ganztägig-Zeile im Bild' };
  }, '[data-tabscene="active"]');
  if (!pair || pair.why) throw new Error(`kalender-raster: ${pair ? pair.why : 'nichts gefunden'}`);
  await L.sleep(300);
  return pair;
}

/** The kalender-loeschen pair (r14-kl): the kalender-raster item and the middle of the „Löschen“ bar (laid out at rest, invisible). */
async function loeschenPair(page) {
  const pair = await rasterPair(page);
  const bar = await page.evaluate(() => {
    const r = document.querySelector('[data-tabscene="active"] [data-deletebar]')?.getBoundingClientRect();
    return r && r.width > 0 ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
  });
  if (!bar) throw new Error('kalender-loeschen: keine Leiste „Löschen“');
  return { ...pair, to: bar };
}

/** The edge drag at the grip: hover, press, lift with 4 moves, draw 40 moves to the bottom zone, hold 800 ms, release. */
async function griffDrag(page, pair) {
  await page.mouse.move(pair.from.x, pair.from.y - 6);
  await L.sleep(120);
  await page.mouse.move(pair.from.x, pair.from.y);
  await page.mouse.down();
  const lifted = { x: pair.from.x, y: pair.from.y + 8 };
  await glide(page, pair.from, lifted, 4);
  await glide(page, lifted, pair.to, STEPS);
  await L.sleep(800);
  await page.mouse.up();
}

// ── r13-k3: drag right after the start, with and without the daily backup; drag while a backup runs ──

/** 23b requirement 5: the load of the backup measurement (≈ 2280 elements and 2000 documents). */
const SEED_BACKUP = 'seed=42&weeks=57&cols=8&perCell=5&docs=2000';
/** The window of the blocking time after the start (23b requirement 5 (a): „in den ersten 10 s“). */
const START_WINDOW_MS = 10000;

/** Blocking time of the long tasks in [0, until) of the page's time: Σ (duration − 50) of each, clipped at `until`. */
function blockingIn(longTasks, until) {
  let sum = 0;
  for (const e of longTasks) {
    if (e.start >= until) continue;
    const end = Math.min(e.start + e.dur, until);
    sum += Math.max(0, end - e.start - 50);
  }
  return L.round(sum, 0);
}

/** Long tasks that overlap a step of the backup (the steps of the app's state, page time). */
function backupLongTasks(longTasks, steps) {
  return longTasks.filter((e) => steps.some(([s, t]) => e.start < t && e.start + e.dur > s)).map((e) => ({ atMs: L.round(e.start, 0), durMs: L.round(e.dur, 0) }));
}

/** What a finished backup run did: result, time, steps, size (from window.__appBackup). */
function backupFigures(run) {
  if (!run) return null;
  const durs = (run.steps || []).map(([s, t]) => t - s);
  return {
    ergebnis: run.result ?? null,
    grund: run.reason ?? null,
    beginnMs: run.startedAt === undefined ? null : L.round(run.startedAt, 0),
    endeMs: run.endedAt === undefined ? null : L.round(run.endedAt, 0),
    wandzeitMs: run.startedAt === undefined || run.endedAt === undefined ? null : L.round(run.endedAt - run.startedAt, 0),
    arbeitMs: L.round(durs.reduce((a, d) => a + d, 0), 0),
    schritte: durs.length,
    laengsterSchrittMs: L.round(durs.reduce((a, d) => Math.max(a, d), 0), 1),
    teile: run.parts ?? null,
    zeichen: run.size ?? null,
    pausen: run.pauses ?? 0,
  };
}

/** Opens the board as a fresh start and waits only until a card is there (no extra settle time). */
async function freshStart(page) {
  await page.goto(`${BASE}/`, { timeout: 240000 });
  await page.waitForFunction(() => !!document.querySelector('[data-tabscene="active"] [data-itemid][data-inline="1"]'), null, { timeout: 120000, polling: 'raf' });
}

/** The newest backup run once it has an outcome (or null after `timeout`). */
async function backupDone(page, timeout) {
  try {
    await page.waitForFunction(() => !!window.__appBackup?.runs?.at(-1)?.result, null, { timeout, polling: 200 });
  } catch {
    return (await L.backupStatus(page))?.runs?.at(-1) ?? null;
  }
  return (await L.backupStatus(page)).runs.at(-1);
}

/**
 * „start“ (r13-k3, Auftrag runde13-kleinpaket Paket K3 Anf. 6; 23b Anf. 5 (a)): two sessions with SEED_BACKUP, one without the
 * daily backup, one with it at every start ('jeder-start'); per run in turns a fresh start, at once a board drag (dragOnto, the
 * card one column to the right), then idle until 10 s after the start (with backup: until it is done) – blocking time in the first
 * 10 s, long tasks during the backup's steps, the drag's frames, size and duration of the backup.
 */
async function startScenario(browser, result) {
  const sessions = {};
  for (const variant of ['ohne', 'mit']) {
    const S = await L.newSession(browser, L.FFS.desktop);
    await L.loadSeedProd(S.page, BASE, SEED_BACKUP);
    if (variant === 'mit') await L.setDailyBackup(S, 'jeder-start');
    sessions[variant] = S;
  }
  const runs = { ohne: [], mit: [] };
  for (let r = 0; r <= RUNS; r++) {
    for (const variant of ['ohne', 'mit']) {
      const S = sessions[variant];
      await freshStart(S.page);
      const pair = await boardPair(S.page);
      const m = await L.measure(S, () => dragOnto(S.page, pair.from, pair.to), { landMs: 1000 });
      await S.page.waitForFunction((ms) => performance.now() > ms, START_WINDOW_MS + 200, { timeout: 60000 });
      const backup = variant === 'mit' ? await backupDone(S.page, 30000) : null;
      const longTasks = await S.page.evaluate(() => window.__perfLongTasks.slice());
      const line = {
        blockierzeit10sMs: blockingIn(longTasks, START_WINDOW_MS),
        longTasks10s: longTasks.filter((e) => e.start < START_WINDOW_MS).map((e) => ({ atMs: L.round(e.start, 0), durMs: L.round(e.dur, 0) })),
        ziehen: m.ziehen ?? null,
        landung: m.landung ?? null,
        verpasstProzent: m.missedPct,
        ziehenBeginnMs: L.round(m.startAt, 0),
        sicherung: backupFigures(backup),
        longTasksDerSicherung: backup ? backupLongTasks(longTasks, backup.steps || []) : [],
        triggerError: m.triggerError,
      };
      await undo(S.page);
      if (r === 0) continue; // warm-up
      runs[variant].push(line);
      L.log(`start ${variant} #${r}`, JSON.stringify({ tbt10: line.blockierzeit10sMs, ziehen: line.ziehen?.missedPct, sicherung: line.sicherung && { ergebnis: line.sicherung.ergebnis, wandzeitMs: line.sicherung.wandzeitMs, laengsterSchrittMs: line.sicherung.laengsterSchrittMs }, lt: line.longTasksDerSicherung.length }));
    }
  }
  const tbt = (v) => L.stat(runs[v].map((x) => x.blockierzeit10sMs));
  const zusammenfassung = {
    blockierzeit10sOhneMs: tbt('ohne'),
    blockierzeit10sMitMs: tbt('mit'),
    blockierzeitMehrMedianMs: L.round(tbt('mit').median - tbt('ohne').median, 0),
    longTasksDerSicherung: runs.mit.reduce((a, x) => a + x.longTasksDerSicherung.length, 0),
    ziehenVerpasstOhneProzent: L.stat(runs.ohne.map((x) => x.ziehen?.missedPct ?? 0)),
    ziehenVerpasstMitProzent: L.stat(runs.mit.map((x) => x.ziehen?.missedPct ?? 0)),
    sicherungWandzeitMs: L.stat(runs.mit.map((x) => x.sicherung?.wandzeitMs ?? 0)),
    sicherungArbeitMs: L.stat(runs.mit.map((x) => x.sicherung?.arbeitMs ?? 0)),
    sicherungLaengsterSchrittMs: L.stat(runs.mit.map((x) => x.sicherung?.laengsterSchrittMs ?? 0)),
    sicherungZeichen: runs.mit[0]?.sicherung?.zeichen ?? null,
    sicherungTeile: runs.mit[0]?.sicherung?.teile ?? null,
    sicherungFertigVor10s: runs.mit.filter((x) => x.sicherung?.endeMs !== null && x.sicherung?.endeMs < START_WINDOW_MS).length,
  };
  result.ergebnisse['start x1'] = { ...zusammenfassung, laeufe: runs };
  L.log('start x1', JSON.stringify(zusammenfassung));
  for (const variant of ['ohne', 'mit']) {
    result.fehler = [...(result.fehler ?? []), ...sessions[variant].errors.map((e) => `start ${variant}: ${e}`)];
    await sessions[variant].context.close();
  }
}

/**
 * „waehrend“ (r13-k3, K3 Anf. 6; 23b Anf. 5 (b)): with the daily backup at every start, per run a fresh start without input;
 * as soon as the backup's first step ran (phase 'laeuft'), the board drag – the backup pauses for it and goes on after the next
 * rest; the drag's frames (×1 ≤ 5 %), long tasks during the backup's steps, and the finished backup (written, after a pause).
 */
async function waehrendScenario(browser, result) {
  const S = await L.newSession(browser, L.FFS.desktop);
  await L.loadSeedProd(S.page, BASE, SEED_BACKUP);
  await L.setDailyBackup(S, 'jeder-start');
  const runs = [];
  for (let r = 0; r <= RUNS; r++) {
    await freshStart(S.page);
    const pair = await boardPair(S.page);
    await S.page.waitForFunction(() => window.__appBackup?.phase === 'laeuft', null, { timeout: 30000, polling: 'raf' });
    const before = await L.backupStatus(S.page);
    const m = await L.measure(S, () => dragOnto(S.page, pair.from, pair.to), { landMs: 1000 });
    const backup = await backupDone(S.page, 40000);
    const longTasks = await S.page.evaluate(() => window.__perfLongTasks.slice());
    const line = {
      ausgang: backup?.result ?? 'kein Ergebnis',
      laeuftBeimDruck: before?.phase === 'laeuft',
      verpasstProzent: m.missedPct,
      ziehen: m.ziehen ?? null,
      landung: m.landung ?? null,
      longTasksImFenster: m.longTasks,
      sicherung: backupFigures(backup),
      longTasksDerSicherung: backup ? backupLongTasks(longTasks, backup.steps || []) : [],
      triggerError: m.triggerError,
    };
    await undo(S.page);
    if (r === 0) continue; // warm-up
    runs.push(line);
    L.log(`waehrend #${r}`, JSON.stringify({ ausgang: line.ausgang, ziehen: line.ziehen?.missedPct, pausen: line.sicherung?.pausen, lt: line.longTasksDerSicherung.length }));
  }
  const zusammenfassung = {
    ziehenVerpasstProzent: L.stat(runs.map((x) => x.ziehen?.missedPct ?? 0)),
    landungVerpasstProzent: L.stat(runs.map((x) => x.landung?.missedPct ?? 0)),
    longTasksDerSicherung: runs.reduce((a, x) => a + x.longTasksDerSicherung.length, 0),
    geschrieben: runs.filter((x) => x.ausgang === 'written').length,
    mitPause: runs.filter((x) => (x.sicherung?.pausen ?? 0) > 0).length,
    sicherungWandzeitMs: L.stat(runs.map((x) => x.sicherung?.wandzeitMs ?? 0)),
  };
  result.ergebnisse['waehrend x1'] = { ...zusammenfassung, laeufe: runs };
  L.log('waehrend x1', JSON.stringify(zusammenfassung));
  result.fehler = [...(result.fehler ?? []), ...S.errors.map((e) => `waehrend: ${e}`)];
  await S.context.close();
}

function summary(runs) {
  const pick = (k) => runs.map((r) => (r[k] ? r[k].missedPct : null)).filter((x) => x !== null);
  return {
    ziehenVerpasstProzent: L.stat(pick('ziehen')),
    landungVerpasstProzent: L.stat(pick('landung')),
    gesamtVerpasstProzent: L.stat(runs.map((r) => r.missedPct)),
    ziehenMaxMs: L.stat(runs.map((r) => (r.ziehen ? r.ziehen.max : 0))),
    longTasks: runs.reduce((a, r) => a + r.longTasks.length, 0),
    longAnimationFrames: runs.reduce((a, r) => a + r.loaf.zahl, 0),
  };
}

async function main() {
  const file = process.env.OUT || L.resultPath(PAKET, LABEL);
  const stand = await L.readStand(BASE);
  const result = { werkzeug: 'ziehen.cjs', base: BASE, stand, seed: SEED, runs: RUNS, schritte: STEPS, schrittMs: STEP_MS, formfaktor: SCENARIOS.includes('u9-handy') || SCENARIOS.includes('heute-handy') || SCENARIOS.includes('handy-kante') ? L.FFS.handy.key : L.FFS.desktop.key, ergebnisse: {} };
  const browser = await L.launch();
  try {
    for (const scenario of SCENARIOS) {
      if (scenario === 'start') {
        await startScenario(browser, result);
        continue;
      }
      if (scenario === 'waehrend') {
        await waehrendScenario(browser, result);
        continue;
      }
      // r13-g22: heute-handy on the phone as well
      const phone = scenario === 'u9-handy' || scenario === 'heute-handy' || scenario === 'handy-kante';
      const S = await L.newSession(browser, phone ? L.FFS.handy : L.FFS.desktop);
      await L.loadSeedProd(S.page, BASE, SEED);
      await L.gotoReady(S.page, BASE, scenario.startsWith('kalender-') || scenario.startsWith('bereich-') ? '/calendar' : '/');
      if (scenario === 'kalender-griff' || scenario === 'kalender-raster' || scenario === 'kalender-loeschen') {
        await S.page.getByRole('button', { name: 'Stunden anzeigen' }).first().click();
        await L.sleep(800);
      }
      // r13-kd6b: kalender-abschnitt fills the sections once, in the day view (two blocks side by side) on ABSCHNITT_ANSICHT=tag
      if (scenario === 'kalender-abschnitt') result.abschnitt = await abschnittSetup(S.page);
      if (scenario === 'kalender-abschnitt' && L.env('ABSCHNITT_ANSICHT', 'woche') === 'tag') {
        await S.page.getByRole('button', { name: 'Tag', exact: true }).click();
        await L.sleep(800);
        result.abschnittAnsicht = 'tag';
      }
      let chipCtx = null;
      if (scenario === 'chip') chipCtx = await chipSetup(S.page);
      const faecherCol = scenario === 'faecher' ? await faecherSetup(S.page) : '';
      if (scenario === 'projekt') await projektSetup(S.page);
      if (scenario === 'u9') result.u9 = await u9Setup(S.page);
      if (scenario === 'u9-handy') result.u9Handy = await u9Setup(S.page, true);
      if (scenario === 'heute-handy') result.heuteHandy = await heuteHandySetup(S.page);
      if (scenario === 'heute') result.heute = await heuteSetup(S.page);
      if (scenario === 'etiketten') result.etiketten = await etikettenSetup(S.page);
      // the faecher card and the calendar pair are found before the measuring window (the search may scroll once)
      let faecherNext = null;
      let kalenderNext = null;
      let kanteNext = null;
      let heuteNext = null;
      const prepare = async () => {
        if (scenario === 'faecher') faecherNext = await faecherCard(S.page, faecherCol);
        if (scenario === 'heute') heuteNext = await heutePair(S.page, result.heute.id);
        if (scenario === 'kalender-ablage') kalenderNext = await kalenderPair(S.page);
        if (scenario === 'kalender-sortieren') kanteNext = await sortierenPair(S.page);
        if (scenario === 'kalender-abschnitt') kanteNext = await abschnittPair(S.page);
        if (scenario === 'bereich-kante') kanteNext = await kantePair(S.page);
        if (scenario === 'bereich-verschieben') kanteNext = await movePair(S.page);
        if (scenario === 'kalender-griff') kanteNext = await griffPair(S.page);
        if (scenario === 'kalender-raster') kanteNext = await rasterPair(S.page);
        if (scenario === 'kalender-loeschen') kanteNext = await loeschenPair(S.page);
        if (scenario === 'leiste-kante') kanteNext = await leistePair(S.page);
      };
      const once = async (n) => {
        if (scenario === 'chip') {
          const t = await chipTarget(S.page, chipCtx.own, n);
          await dragOnto(S.page, chipCtx.chip, t);
          return { ziel: t.id };
        }
        if (scenario === 'faecher') {
          await faecherDrag(S.page, faecherCol, faecherNext);
          return { kasterl: faecherNext.id, woche: faecherNext.week };
        }
        if (scenario === 'heute') {
          await dragOnto(S.page, heuteNext.from, heuteNext.to);
          return { kasterl: heuteNext.id, rahmen: heuteNext.frame };
        }
        if (scenario === 'heute-handy') {
          const pair = await heuteHandyPair(S.page, result.heuteHandy.id);
          await handyDrag(S.page, pair);
          return { spalte: pair.col, fachVorher: pair.cards, colSel: pair.colSel };
        }
        if (scenario === 'handy-kante') {
          const pair = await handyKantePair(S.page);
          await handyKanteDrag(S.page, pair);
          return { von: pair.from };
        }
        if (phone) {
          const pair = await handyPair(S.page);
          await handyDrag(S.page, pair);
          return { spalte: pair.col, fachVorher: pair.cards, colSel: pair.colSel };
        }
        if (scenario === 'bereich-kante' || scenario === 'bereich-verschieben') {
          await kanteDrag(S.page, kanteNext);
          return { vorher: kanteNext.vorher };
        }
        if (scenario === 'leiste-kante') {
          await dragOnto(S.page, kanteNext.from, kanteNext.to);
          return { kanteVorher: Math.round(kanteNext.from.x) };
        }
        if (scenario === 'kalender-griff') {
          await griffDrag(S.page, kanteNext);
          return { griff: kanteNext.from };
        }
        if (scenario === 'kalender-raster' || scenario === 'kalender-loeschen') {
          await dragOnto(S.page, kanteNext.from, kanteNext.to);
          return { kasterl: kanteNext.id, bereichsAufgabe: kanteNext.ranged };
        }
        if (scenario === 'kalender-sortieren') {
          const verschoben = await sortierenDrag(S.page, kanteNext);
          return { kasterl: kanteNext.ids[0], gruppe: kanteNext.ids, verschoben };
        }
        if (scenario === 'kalender-abschnitt') {
          const verschoben = await abschnittDrag(S.page, kanteNext);
          return { kasterl: kanteNext.ids[kanteNext.ids.length - 1], bereich: kanteNext.name, bloecke: kanteNext.ids, verschoben };
        }
        if (scenario === 'kalender-ablage') {
          await dragOnto(S.page, kalenderNext.chip, kalenderNext.target.to);
          return { kasterl: kalenderNext.chip.id, bereich: kalenderNext.target.name, bloeckeVorher: kalenderNext.target.n };
        }
        const pair = await boardPair(S.page, scenario === 'projekt' || scenario === 'u9' ? 1 : -1);
        await dragOnto(S.page, pair.from, pair.to);
        return { kasterl: pair.id, linksVorher: Math.round(pair.from.x) };
      };
      /** What the drag did (after the landing): the chip drag's record, or where the card's left edge stands now. */
      const outcome = async (extra) => {
        if (scenario === 'chip') return S.page.evaluate(() => window.__appDocChipDrag?.last?.outcome ?? 'kein Ergebnis');
        // r14-sz: the width the panel snapped to; the reset to narrow follows (leisteReset)
        if (scenario === 'leiste-kante') return `Leiste ${await leisteReset(S.page)} px`;
        if (scenario === 'faecher') {
          const there = await S.page.evaluate((id) => !!document.querySelector(`[data-tabscene="active"] [data-itemid="${id}"][data-inline="1"]`), extra?.kasterl);
          return there ? 'nicht gelöscht' : 'gelöscht';
        }
        if (scenario === 'heute') return extra && (await inHeute(S.page, extra.kasterl, result.heute.id)) ? 'in Heute' : 'nicht in Heute';
        if (scenario === 'heute-handy') {
          const now = extra ? await handyCardsIn(S.page, extra.colSel) : 0;
          return extra && now > extra.fachVorher ? 'in Heute' : 'nicht in Heute';
        }
        if (scenario === 'handy-kante') {
          const said = await S.page.evaluate(() => [...document.querySelectorAll('[role="alert"]')].map((e) => e.textContent || '').join(' '));
          const head = await phoneHeadWeek(S.page);
          return /In KW 42 verschoben/.test(said) ? `in KW 42 (Kopf ${head})` : `nicht verschoben (Kopf ${head}; ${said})`;
        }
        if (phone) {
          const now = extra ? await handyCardsIn(S.page, extra.colSel) : 0;
          return extra && now > extra.fachVorher ? 'im Fach' : 'nicht im Fach';
        }
        if (scenario === 'bereich-kante') {
          const now = await S.page.evaluate(() => document.querySelector('[data-tabscene="active"] [aria-label^="Vormittag, "][aria-label$=" – bearbeiten"]')?.getAttribute('aria-label') ?? '');
          return now === 'Vormittag, 08:00–13:30 – bearbeiten' ? 'angeschoben' : `nicht angeschoben (${now})`;
        }
        if (scenario === 'bereich-verschieben') {
          const now = await S.page.evaluate(() => document.querySelector('[data-tabscene="active"] [aria-label^="Nachmittagsschicht, "][aria-label$=" – bearbeiten"]')?.getAttribute('aria-label') ?? '');
          return now === 'Nachmittagsschicht, 14:30–18:30 – bearbeiten' ? 'verschoben und angeschoben' : `nicht verschoben (${now})`;
        }
        if (scenario === 'kalender-griff') {
          const said = await S.page.evaluate(() => [...document.querySelectorAll('[role="alert"]')].map((e) => e.textContent || '').join(' '));
          return /Dauer geändert/.test(said) ? 'Dauer geändert' : `nicht geändert (${said})`;
        }
        if (scenario === 'kalender-raster') {
          const said = await S.page.evaluate(() => [...document.querySelectorAll('[role="alert"]')].map((e) => e.textContent || '').join(' '));
          return /Uhrzeit gesetzt/.test(said) ? 'Uhrzeit gesetzt' : `nicht gesetzt (${said})`;
        }
        if (scenario === 'kalender-loeschen') {
          const said = await S.page.evaluate(() => [...document.querySelectorAll('[role="alert"]')].map((e) => e.textContent || '').join(' '));
          return /Element gelöscht/.test(said) ? 'gelöscht' : `nicht gelöscht (${said})`;
        }
        if (scenario === 'kalender-sortieren') {
          const now = extra ? await sortierenOrder(S.page, extra.gruppe) : [];
          const moved = `${extra ? extra.verschoben : 0} von ${extra ? extra.gruppe.length : 0} Chips verschoben`;
          return `${extra && now.join() !== extra.gruppe.join() ? 'umsortiert' : 'Reihenfolge gleich'}, ${moved}`;
        }
        if (scenario === 'kalender-abschnitt') {
          const now = extra ? await abschnittOrder(S.page, extra.bloecke) : [];
          const moved = `${extra ? extra.verschoben : 0} von ${extra ? extra.bloecke.length : 0} Blöcken verschoben`;
          return `${extra && now.join() !== extra.bloecke.join() ? 'umsortiert' : 'Reihenfolge gleich'}, ${moved}`;
        }
        if (scenario === 'kalender-ablage') {
          const placed = await S.page.evaluate((id) => {
            const pages = document.querySelectorAll('[data-tabscene="active"] [data-calpage="current"]');
            return !!pages[pages.length - 1]?.querySelector(`[data-itemid="${id}"]`);
          }, extra?.kasterl);
          return placed ? 'im Zeitbereich' : 'nicht gelegt';
        }
        const left = await S.page.evaluate((id) => document.querySelector(`[data-tabscene="active"] [data-itemid="${id}"][data-inline="1"]`)?.getBoundingClientRect().left ?? null, extra?.kasterl);
        return left !== null && extra && Math.abs(left + 24 - extra.linksVorher) > 40 ? 'verschoben' : 'nicht verschoben';
      };
      // r13-kd6a: a sort that left the order as it was has nothing to undo (Strg+Z would take back an earlier change)
      const undoAfter = async (done) => {
        // r14-sz: the edge's run set narrow again in its outcome – nothing to undo
        if (scenario === 'leiste-kante') {
          if (!done) await leisteReset(S.page);
          return;
        }
        // r14-hw: the card back, then the page back to the current week (the undo does not turn the phone's page)
        if (scenario === 'handy-kante') {
          await undo(S.page);
          if ((await phoneHeadWeek(S.page)) !== 'KW 41') await S.page.getByRole('button', { name: 'Vorwoche', exact: true }).first().tap();
          await L.sleep(900);
          return;
        }
        if ((scenario !== 'kalender-sortieren' && scenario !== 'kalender-abschnitt') || done.startsWith('umsortiert')) await undo(S.page);
        else await L.sleep(700);
      };
      // warm-up
      await prepare();
      const warm = await once(0);
      await L.sleep(1100);
      await undoAfter(scenario === 'kalender-sortieren' || scenario === 'kalender-abschnitt' ? await outcome(warm) : '');
      for (const cpu of CPUS) {
        const runs = [];
        for (let r = 0; r < RUNS; r++) {
          await prepare();
          const m = await L.measure(S, () => once(r + 1), { cpu, landMs: 1000 });
          const done = await outcome(m.extra);
          runs.push({ ausgang: done, missedPct: m.missedPct, frames: m.frames, max: m.max, ziehen: m.ziehen, landung: m.landung, longTasks: m.longTasks, loaf: L.loafSummary(m.loaf), extra: m.extra, triggerError: m.triggerError });
          await undoAfter(done);
        }
        result.ergebnisse[`${scenario} x${cpu}`] = { ...summary(runs), laeufe: runs };
        L.log(`${scenario} x${cpu}`, JSON.stringify({ ...summary(runs), ausgang: runs.map((x) => x.ausgang) }));
      }
      result.fehler = [...(result.fehler ?? []), ...S.errors.map((e) => `${scenario}: ${e}`)];
      await S.context.close();
    }
  } finally {
    await browser.close();
  }
  L.writeResult(file, result);
  L.log(`Ergebnis: ${file}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
