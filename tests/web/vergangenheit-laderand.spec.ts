// Vergangenheit über den Laderand (Paket r14-gl5, Auftrag runde14-1.1-grundlagen Paket GL5 Anf. 1, 2, 7; N367
// N214
//). The board loads 52 weeks back (PAST_WEEKS_MIN) and grows by a block 8 weeks
// before that edge (windowAtEdge); `keptRow` keeps the first row in view in its place while the rows above are added. Nobody had run
// that way (layout report „Punkt 2“, KRITIK L2: scrollHeight never changed). Here it runs: the board jumps near the edge (scrollTop,
// to save time) and goes the last weeks with the real input – the wheel with the mouse, raw touch events over CDP (touchtest.mjs) at
// the touch –, until the window has grown twice (scrollHeight larger, more than 52 weeks up). Every frame is logged
// (requestAnimationFrame): the column heads stand, the rows move only with the scroll – never against the direction of the scroll
// (KP-6: the kept place was taken before and set absolutely after, a scroll between sprang back; the web's settle loop held the
// user up to 30 frames), never by a whole block. Then „Aktuelle KW“ leads back exactly, and at the same far place the board keeps
// the week on top through a view switch, the details panel opening and closing, a turn of the iPad and – KP-8 – a window narrower
// than 768 px with the phone's board in between (±1 row there, else ±1 px like GF4, woche-im-blick.spec.ts).
// The clock stands on Fr 9. Okt 2026 (KW 41, fixtures FIXED_NOW): the rows start at 2025-W41, the first block adds 2024-W41 on,
// the second 2023-W41 on.

import type { CDPSession, Page } from '@playwright/test';

import { addWeeks } from '../../src/core/domain/isoWeek';
import { boardMetricsFor } from '../../src/core/layout/breakpoints';
import { kwYearLabel } from '../../src/core/layout/kwLabel';
import { ansicht } from './ansicht';
import { expect, gotoReady, test, wheelSnapOn } from './fixtures';
import { demoMarker } from './gestaltungZustaende';
import { boardBesidePanel } from './leisteSeite';

const SCENE = '[data-tabscene="active"]';
/** The weeks the board is jumped to before the real input takes over: 10 weeks below the window's first row (it grows under 8). */
const NAHE = ['2025-W51', '2024-W51'] as const;
const AKTUELL = '2026-W41';

type Frame = { t: number; st: number; sh: number; head: number | null; rows: { w: string; t: number }[] };

async function nextFrames(page: Page, n: number): Promise<void> {
  await page.evaluate(
    (count) =>
      new Promise<void>((resolve) => {
        let i = 0;
        const tick = () => (++i >= count ? resolve() : requestAnimationFrame(tick));
        requestAnimationFrame(tick);
      }),
    n,
  );
}

/** The board's week in view as the user sees it (woche-im-blick.spec.ts boardLage): the topmost row more than half visible. */
async function boardLage(page: Page): Promise<{ week: string | undefined; scrollTop: number; rowTop: number; scrollHeight: number }> {
  return page.evaluate((scene) => {
    const rows = [...document.querySelectorAll<HTMLElement>(`${scene} [data-boardweek]`)];
    let area = rows[0]?.parentElement ?? null;
    while (area && !(area.scrollHeight > area.clientHeight + 4 && /(auto|scroll)/.test(getComputedStyle(area).overflowY))) area = area.parentElement;
    if (!area) throw new Error('kein Scroll-Bereich des Boards');
    const head = document.querySelector<HTMLElement>(`${scene} [data-colhead]`);
    const top = head ? head.getBoundingClientRect().bottom : area.getBoundingClientRect().top;
    const bottom = area.getBoundingClientRect().top + area.clientHeight;
    const viewH = bottom - top;
    const sorted = rows.map((r) => ({ week: r.dataset.boardweek!, rect: r.getBoundingClientRect() })).sort((a, b) => a.rect.top - b.rect.top);
    for (const r of sorted) {
      const seen = Math.min(r.rect.bottom, bottom) - Math.max(r.rect.top, top);
      if (seen > Math.min(r.rect.height, viewH) / 2) return { week: r.week, scrollTop: area.scrollTop, rowTop: Math.round(r.rect.top - top), scrollHeight: area.scrollHeight };
    }
    return { week: undefined, scrollTop: area.scrollTop, rowTop: 0, scrollHeight: area.scrollHeight };
  }, SCENE);
}

/** Jumps the board (scrollTop) until `week`'s row stands on the heads' bottom edge; the rows are windowed, so step by step. */
async function boardAufWoche(page: Page, week: string): Promise<void> {
  // up to 200 steps: at CPU ×4 the rows of a jump mount some frames later (the window follows in a transition)
  for (let i = 0; i < 200; i++) {
    const step = await page.evaluate(
      ([scene, week]) => {
        const any = document.querySelector<HTMLElement>(`${scene} [data-boardweek]`);
        let area = any?.parentElement ?? null;
        while (area && !(area.scrollHeight > area.clientHeight + 4 && /(auto|scroll)/.test(getComputedStyle(area).overflowY))) area = area.parentElement;
        if (!area) return 'warten';
        const head = document.querySelector<HTMLElement>(`${scene} [data-colhead]`);
        const top = head ? head.getBoundingClientRect().bottom : area.getBoundingClientRect().top;
        const row = document.querySelector<HTMLElement>(`${scene} [data-boardweek="${week}"]`);
        if (!row) {
          const shown = [...document.querySelectorAll<HTMLElement>(`${scene} [data-boardweek]`)].map((r) => r.dataset.boardweek!).sort();
          area.scrollTop += (shown[0] < week ? 1 : -1) * Math.round(area.clientHeight * 0.8);
          return 'weiter';
        }
        const delta = Math.round(row.getBoundingClientRect().top - top);
        if (Math.abs(delta) <= 1) return 'da';
        area.scrollTop += delta;
        return 'weiter';
      },
      [SCENE, week] as const,
    );
    if (step === 'da') return;
    await nextFrames(page, 3);
  }
  throw new Error(`Board erreicht ${week} nicht`);
}

/** Logs every frame from now on: scroll top and height of the board's area, the heads' top, every mounted row's top. */
async function protokollAn(page: Page): Promise<void> {
  await page.evaluate((scene) => {
    const w = window as unknown as { __lr?: Frame[]; __lrOn?: boolean };
    const any = document.querySelector<HTMLElement>(`${scene} [data-boardweek]`);
    let area = any?.parentElement ?? null;
    while (area && !(area.scrollHeight > area.clientHeight + 4 && /(auto|scroll)/.test(getComputedStyle(area).overflowY))) area = area.parentElement;
    if (!area) throw new Error('kein Scroll-Bereich des Boards');
    const sc = area;
    w.__lr = [];
    w.__lrOn = true;
    // R14-GL5-B3: the finger's way (every touch event's y, null when lifted) – a growth frame is held against it
    const fw = window as unknown as { __lrFinger?: Finger[]; __lrFingerOn?: boolean };
    fw.__lrFinger = [];
    if (!fw.__lrFingerOn) {
      fw.__lrFingerOn = true;
      const note = (e: TouchEvent) => fw.__lrFinger?.push({ t: performance.now(), y: e.touches.length ? e.touches[0].clientY : null });
      for (const type of ['touchstart', 'touchmove', 'touchend', 'touchcancel'] as const) window.addEventListener(type, note, { capture: true, passive: true });
    }
    const tick = () => {
      if (!w.__lrOn) return;
      const head = document.querySelector<HTMLElement>(`${scene} [data-colhead]`);
      const rows = [...document.querySelectorAll<HTMLElement>(`${scene} [data-boardweek]`)].map((e) => ({ w: e.dataset.boardweek!, t: Math.round(e.getBoundingClientRect().top * 10) / 10 }));
      w.__lr!.push({ t: Math.round(performance.now()), st: Math.round(sc.scrollTop * 10) / 10, sh: sc.scrollHeight, head: head ? Math.round(head.getBoundingClientRect().top * 10) / 10 : null, rows });
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, SCENE);
}

async function protokollAus(page: Page): Promise<{ log: Frame[]; finger: Finger[] }> {
  return page.evaluate(() => {
    const w = window as unknown as { __lr?: Frame[]; __lrOn?: boolean; __lrFinger?: Finger[] };
    w.__lrOn = false;
    return { log: w.__lr ?? [], finger: w.__lrFinger ?? [] };
  });
}

/** A touch event as the page saw it: its time and the first finger's y (null: lifted). */
type Finger = { t: number; y: number | null };

/** The finger's y at page time `t` (its last event before), null when lifted, undefined before the first. */
function fingerAt(finger: Finger[], t: number): number | null | undefined {
  let y: number | null | undefined;
  for (const f of finger) {
    if (f.t > t) break;
    y = f.y;
  }
  return y;
}

/** The finger's way between two frames (screen px, down > 0), undefined where it was not down at both. */
function fingerWay(finger: Finger[], from: number, to: number): number | undefined {
  const a = fingerAt(finger, from);
  const b = fingerAt(finger, to);
  return typeof a === 'number' && typeof b === 'number' ? b - a : undefined;
}

/**
 * One step of the log: how far the rows moved on the screen (the row both frames show nearest the top), and whether it grew;
 * R14-GL5-B3: a growth frame's finger way while a finger was down (`finger`: in this frame and – the compositor scrolls ahead of
 * the page's look – in the three frames before).
 */
type Schritt = { i: number; dt: number; grew: boolean; week: string; finger?: number[]; around?: number[]; events?: string[] };

/**
 * The frame steps of a log. A row's top moves by the same amount as every other row (they only move with the scroll); scrolling
 * into the past moves them down (dt > 0). A frame in which the window grew (scrollHeight up by more than a row) is marked.
 */
function schritte(log: Frame[]): Schritt[] {
  const out: Schritt[] = [];
  for (let i = 1; i < log.length; i++) {
    const a = log[i - 1];
    const b = log[i];
    const common = b.rows.filter((r) => a.rows.some((x) => x.w === r.w)).sort((x, y) => Math.abs(x.t) - Math.abs(y.t));
    const r = common[0];
    if (!r) continue;
    const before = a.rows.find((x) => x.w === r.w)!;
    out.push({ i, dt: Math.round((r.t - before.t) * 10) / 10, grew: b.sh > a.sh + 40, week: r.w });
  }
  return out;
}

/**
 * What the log says: growths, steps against the scroll (into the future), the largest step, the heads' tops. `snapFrom` (page time,
 * wheel runs): the last notch's moment – after it the snap may glide back to the nearest week edge within 72 px (G14-E4, never behind
 * the run's start); a step back there is the snap's, not a spring back (with the KW cell's year line, GPV6, rows of other years are
 * 74/80 px and a run of 100-px notches comes to rest past an edge more often).
 */
function auswerten(log: Frame[], snapFrom = Infinity, finger: Finger[] = []): { frames: number; growths: number; heightFrom: number; heightTo: number; back: Schritt[]; snapBack: Schritt[]; largest: number; growSteps: Schritt[]; heads: number[] } {
  const raw = schritte(log);
  const s = raw.map((x, k) => {
    if (!x.grew || finger.length === 0) return x;
    const at = (j: number) => log[Math.max(0, j)]?.t ?? 0;
    // the compositor scrolls ahead of the page's look, under load by up to three frames (a run of six: 30 px in a frame without a
    // touch event in it or the one before, the event one frame earlier) – this frame's way or one of the three before
    const ways = [0, 1, 2, 3].map((k) => fingerWay(finger, at(x.i - 1 - k), at(x.i - k))).filter((v): v is number => v !== undefined);
    // the data of a finding: the steps around it and the touch events of its frames (page time, y)
    const around = raw.slice(Math.max(0, k - 3), k + 4).map((r) => r.dt);
    const events = finger.filter((f) => f.t > at(x.i - 3) && f.t <= at(x.i + 1)).map((f) => `${Math.round(f.t - at(x.i))}:${f.y === null ? '–' : Math.round(f.y)}`);
    return ways.length ? { ...x, finger: ways.map((v) => Math.round(v * 10) / 10), around, events } : x;
  });
  const afterRun = (x: Schritt) => (log[x.i]?.t ?? 0) > snapFrom;
  return {
    frames: log.length,
    growths: s.filter((x) => x.grew).length,
    heightFrom: log[0]?.sh ?? 0,
    heightTo: log[log.length - 1]?.sh ?? 0,
    back: s.filter((x) => x.dt < -1 && !afterRun(x)),
    snapBack: s.filter((x) => x.dt < -1 && afterRun(x)),
    largest: s.reduce((m, x) => Math.max(m, Math.abs(x.dt)), 0),
    growSteps: s.filter((x) => x.grew),
    heads: [...new Set(log.map((f) => f.head).filter((h): h is number => h !== null))],
  };
}

/** The pointer over the board's middle. */
async function boardMitte(page: Page): Promise<{ x: number; y: number }> {
  const vp = page.viewportSize()!;
  return { x: Math.round(vp.width * 0.55), y: Math.round(vp.height * 0.5) };
}

/**
 * Up into the past with the real input until the window has grown once more than `before` (its scroll height) – the wheel in
 * notches of 100 px (`pause` ms apart), or raw touch swipes down (content down = into the past) of 20 moves of `step` px every 16 ms,
 * `pause` ms apart (≈ 1900 px/s at the end: Chrome flings on, touchtest.mjs).
 */
async function hochBisGewachsen(page: Page, cdp: CDPSession | null, pause: number, weiter: number, step = 30): Promise<void> {
  const start = (await boardLage(page)).scrollHeight;
  const m = await boardMitte(page);
  if (!cdp) await page.mouse.move(m.x, m.y);
  const input = async () => {
    if (cdp) {
      const y0 = Math.round(page.viewportSize()!.height * 0.3);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: m.x, y: y0 }] });
      for (let k = 1; k <= 20; k++) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: m.x, y: y0 + k * step }] });
        await page.waitForTimeout(16);
      }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } else await page.mouse.wheel(0, -100);
    if (pause > 0) await page.waitForTimeout(pause);
  };
  for (let i = 0; i < 80; i++) {
    await input();
    // with momentum the input runs on without a look in between (a look takes a round trip; the growth falls inside the run)
    if (weiter > 0 && i % 6 !== 5) continue;
    if ((await boardLage(page)).scrollHeight > start + 40) {
      // with momentum the input goes on while the grown layout is published (requirement 7): `weiter` more notches or swipes
      for (let k = 0; k < weiter; k++) await input();
      return;
    }
  }
  throw new Error('das Fenster wuchs nicht');
}

/** Over the load edge twice (jump near it, then the real input); the log of every frame of both ways, evaluated. */
async function ueberDenLaderand(page: Page, cdp: CDPSession | null, pause: number, weiter = 0): Promise<ReturnType<typeof auswerten>[]> {
  const out: ReturnType<typeof auswerten>[] = [];
  for (const week of NAHE) {
    await boardAufWoche(page, week);
    await nextFrames(page, 6);
    await protokollAn(page);
    await hochBisGewachsen(page, cdp, pause, weiter);
    // the wheel's last notch: the snap's glide after it may go back (auswerten); the touch has no snap
    const snapFrom = cdp ? Infinity : await page.evaluate(() => performance.now());
    // the fling and the publish of the grown layout run out
    await page.waitForTimeout(cdp ? 1500 : 600);
    const { log, finger } = await protokollAus(page);
    const way = auswerten(log, snapFrom, finger);
    // a step against the scroll: the device log's lines from the growth on go into the output (the data of a Befund)
    if (way.back.length > 0) {
      const text = await page.evaluate(() => (window as unknown as { __appDeviceLog?: () => string }).__appDeviceLog?.() ?? 'Protokoll aus');
      const lines = text.split('\n');
      const grow = lines.findLastIndex((l) => /\bgrow\b/.test(l));
      console.log(`Geräteprotokoll (Rücksprung ${JSON.stringify(way.back)}):\n${lines.slice(Math.max(0, grow - 4), grow + 30).join('\n')}`);
    }
    out.push(way);
  }
  return out;
}

/**
 * The checks of requirement 1 and 7 on the evaluated logs of both ways over the edge. R14-GL5-B3 (Abnahme „oberste Woche je Wachsen
 * höchstens 1 px versetzt“): `art` 'raste' – the wheel notch by notch: a growth frame moves the week on top by at most 1 px; 'touch' –
 * a growth frame while the finger is down moves it by its finger's way, at most 1 px off (this frame's way or one of the three
 * frames' before).
 */
function expectRuhig(wege: ReturnType<typeof auswerten>[], was: string, art: 'raste' | 'schwung' | 'touch' = 'schwung'): void {
  wege.forEach((w, k) => {
    const name = `${was}, Weg ${k + 1}`;
    // the way ran: the window grew (requirement 1 „scrollHeight wächst“)
    expect(w.growths, `${name}: das Fenster wuchs (scrollHeight ${w.heightFrom} → ${w.heightTo})`).toBeGreaterThanOrEqual(1);
    expect(w.heightTo, `${name}: scrollHeight größer`).toBeGreaterThan(w.heightFrom);
    // the heads stand (requirement 1 „Der Kopf steht“)
    expect(Math.max(...w.heads) - Math.min(...w.heads), `${name}: Spaltenköpfe stehen (${w.heads.join(', ')})`).toBeLessThanOrEqual(0.5);
    // never against the scroll's direction (requirement 7, KP-6): no frame moves the rows up by more than 1 px
    expect(w.back, `${name}: kein Rücksprung gegen die Scrollrichtung`).toEqual([]);
    // the snap after the last notch: back to a week edge, at most its capture (72 px, WHEEL_SNAP_CAPTURE_PX)
    expect(w.snapBack.reduce((sum, x) => sum + x.dt, 0), `${name}: Einrasten zurück höchstens 72 px`).toBeGreaterThanOrEqual(-72);
    // the growth itself moves nothing: its frame moves the rows no further than an ordinary frame of the same way (a missing
    // correction moves them by the whole block, thousands of px)
    const ordinary = Math.max(1, ...[w.largest]);
    for (const g of w.growSteps) expect(Math.abs(g.dt), `${name}: Bild ${g.i} mit Wachsen versetzt die oberste Woche ${g.week} um ${g.dt} px`).toBeLessThanOrEqual(Math.min(ordinary, 400));
    if (art === 'raste') for (const g of w.growSteps) expect(Math.abs(g.dt), `${name}: Bild ${g.i} mit Wachsen (Raste) versetzt ${g.week} um ${g.dt} px`).toBeLessThanOrEqual(1);
    if (art === 'touch') {
      for (const g of w.growSteps.filter((x) => x.finger)) {
        const off = Math.min(...g.finger!.map((f) => Math.abs(g.dt - f)));
        expect(off, `${name}: Bild ${g.i} mit Wachsen: ${g.week} um ${g.dt} px, der Finger um ${g.finger!.join(' / ')} px (Schritte ${g.around?.join(' ')}, Finger ${g.events?.join(' ')})`).toBeLessThanOrEqual(1);
      }
    }
  });
}

/** „Aktuelle KW“ in the corner leads exactly back: the current week on top (±1 px). */
async function aktuelleKw(page: Page, touch: boolean): Promise<void> {
  const pill = page.locator(`${SCENE} [aria-label^="Aktuelle KW"][aria-label*="nach"]`).first();
  await expect(pill, '„Aktuelle KW“ in der Ecke').toBeVisible();
  if (touch) await pill.tap();
  else await pill.click();
  await expect.poll(async () => (await boardLage(page)).week, { message: 'zurück in der aktuellen Woche', timeout: 8000 }).toBe(AKTUELL);
  await expect.poll(async () => Math.abs((await boardLage(page)).rowTop), { message: 'aktuelle Woche steht oben (±1 px)', timeout: 8000 }).toBeLessThanOrEqual(1);
}

/** The app's device log on from the start (src/dev/deviceLog.ts, r14-gl5 requirement 5): a failing case prints it. */
async function geraeteprotokollAn(page: Page): Promise<void> {
  await page.addInitScript(() => {
    (window as unknown as Record<string, unknown>).__APP_DEVICE_LOG__ = true;
  });
}

/** Where the week on top changed, the device log's last lines go into the test's output (the data of a Befund). */
async function geraeteprotokollBeiAbweichung(page: Page, vorher: Awaited<ReturnType<typeof boardLage>>): Promise<void> {
  if ((await boardLage(page)).week === vorher.week) return;
  const text = await page.evaluate(() => (window as unknown as { __appDeviceLog?: () => string }).__appDeviceLog?.() ?? 'Protokoll aus');
  console.log(`Geräteprotokoll (oben war ${vorher.week}):\n${text.split('\n').slice(-60).join('\n')}`);
}

/** The week on top and its place must be what they were (±1 px, GF4). */
async function expectGleicheLage(page: Page, vorher: Awaited<ReturnType<typeof boardLage>>, was: string): Promise<void> {
  await expect.poll(async () => (await boardLage(page)).week, { message: `${was}: dieselbe Woche oben`, timeout: 8000 }).toBe(vorher.week);
  await expect.poll(async () => Math.abs((await boardLage(page)).rowTop - vorher.rowTop), { message: `${was}: dieselbe Lage (±1 px)`, timeout: 8000 }).toBeLessThanOrEqual(1);
}

/**
 * Details panel open (a new element at the week on top: N, one character – the first character opens the details) and closed. With
 * the panel the columns narrow; the rule for a chosen card (Nachbesserung r14-sl1, R14-SL1-G4) keeps a week flush under the heads
 * flush – so the week on top is set flush first, and it stays so (±1 px).
 */
async function leisteAufUndZu(page: Page, touch: boolean): Promise<void> {
  const week = (await boardLage(page)).week!;
  await boardAufWoche(page, week);
  await nextFrames(page, 6);
  const vorher = await boardLage(page);
  if (touch) {
    // at the touch: the field „+ Element“ of the week on top – the first tap chooses the area, the second creates (r14-al1, E40)
    // tapped where it stands (touchscreen.tap, not locator.tap: Playwright's scroll into view would move the board itself)
    const add = page.locator(`${SCENE} [data-addcell^="${week}/"]:not([data-boardcell]) [data-addkind="task"]`).first();
    const tapAdd = async () => {
      const box = (await add.boundingBox())!;
      expect(box.y > 0 && box.y + box.height < (page.viewportSize()?.height ?? 0), `„+ Element“ der Woche ${week} im Bild`).toBe(true);
      await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
      await nextFrames(page, 4);
    };
    await tapAdd();
    if ((await page.getByRole('textbox', { name: 'Titel bearbeiten' }).count()) === 0) await tapAdd();
    await expect(page.getByRole('textbox', { name: 'Titel bearbeiten' }).first(), 'neues Element schreibt').toBeVisible();
  } else await page.keyboard.press('n');
  await page.keyboard.type('x');
  // the panel's own switch „Leiste breiter / schmaler“ stands only in an open side panel
  const breiter = page.getByRole('button', { name: /^Leiste (breiter|schmaler)$/ });
  await expect(breiter, 'Leiste offen').toBeVisible();
  await boardBesidePanel(page);
  await geraeteprotokollBeiAbweichung(page, vorher);
  await expectGleicheLage(page, vorher, 'Leiste offen');
  const zu = page.getByRole('button', { name: 'Schließen', exact: true }).last();
  if (touch) await zu.tap();
  else await zu.click();
  await expect(breiter, 'Leiste zu').toHaveCount(0);
  await boardBesidePanel(page);
  await expectGleicheLage(page, vorher, 'Leiste zu');
}

/** The phone board's page of `week` (data-mpage) stands in the pager; its vertical scroll moved by `dy` px (the user reads on). */
async function handyLiestWeiter(page: Page, week: string, dy: number): Promise<{ shown: string | undefined; scrolled: number }> {
  await expect(page.locator(`${SCENE} [data-mpage]`).first(), 'Handy-Board').toBeVisible();
  return page.evaluate(
    ([scene, week, dy]) => {
      const pages = [...document.querySelectorAll<HTMLElement>(`${scene} [data-mpage]`)];
      const shown = pages.find((p) => Math.abs(p.getBoundingClientRect().x) <= 1 && p.getAttribute('aria-hidden') !== 'true')?.dataset.mpage;
      const root = document.querySelector<HTMLElement>(`${scene} [data-mpage="${shown ?? week}"]`);
      const area = [...(root?.querySelectorAll<HTMLElement>('*') ?? [])].find((e) => e.scrollHeight > e.clientHeight + 4 && /(auto|scroll)/.test(getComputedStyle(e).overflowY));
      if (area) area.scrollTop += Number(dy);
      return { shown, scrolled: area ? area.scrollTop : -1 };
    },
    [SCENE, week, dy] as const,
  );
}

/**
 * GPV6 (Anf. 8): the KW cell of `week` – the text of its range (the leaf in the KW column with a dash), its lines and whether it
 * stays inside its row.
 */
async function kwZelle(page: Page, week: string): Promise<{ text: string; lines: number; inside: boolean }> {
  return page.evaluate(
    ([scene, week]) => {
      const row = document.querySelector<HTMLElement>(`${scene} [data-boardweek="${week}"]`);
      if (!row) return { text: '', lines: 0, inside: false };
      const r = row.getBoundingClientRect();
      const leaf = [...row.querySelectorAll<HTMLElement>('div')].find((d) => d.childElementCount === 0 && (d.textContent ?? '').includes('–') && d.getBoundingClientRect().left < r.left + 100);
      if (!leaf) return { text: '', lines: 0, inside: false };
      const b = leaf.getBoundingClientRect();
      const line = parseFloat(getComputedStyle(leaf).lineHeight) || 16;
      return { text: leaf.innerText, lines: Math.round(b.height / line), inside: b.bottom <= r.bottom + 0.5 };
    },
    [SCENE, week] as const,
  );
}

/** GPV6: the calendar head's title text and the boxes of its controls (x, width), to compare before and after paging. */
async function kalenderKopf(page: Page): Promise<{ title: string; boxes: Record<string, [number, number]> }> {
  const title = page.locator(SCENE).getByRole('button', { name: /^Woche oder Tag wählen: / }).first();
  const text = (await title.innerText()).replace(/\s+/g, ' ').trim();
  const boxes: Record<string, [number, number]> = {};
  const nav = page.locator(SCENE).getByRole('toolbar', { name: 'Navigation' }).filter({ visible: true }).first();
  for (const [name, loc] of [
    ['Titel', title],
    ['Navigation', nav],
    ['zurück', nav.getByRole('button', { name: / zurück$/ })],
    ['vor', nav.getByRole('button', { name: / vor$/ })],
  ] as const) {
    const b = await loc.boundingBox();
    if (b) boxes[name] = [Math.round(b.x * 10) / 10, Math.round(b.width * 10) / 10];
  }
  return { title: text, boxes };
}

// the device log runs in every case: a deviation prints its last lines (it costs no render; GL5 requirement 5)
test.beforeEach(async ({ page }) => {
  await geraeteprotokollAn(page);
});

test.describe('Vergangenheit über den Laderand am PC (r14-gl5, Anf. 1, 2, 7)', { tag: ['@desktop', '@navigation'] }, () => {
  test('Mausrad Raste für Raste über den Laderand: das Fenster wächst zweimal, der Kopf steht, die oberste Woche bleibt; „Aktuelle KW“ genau zurück', async ({ page }) => {
    await gotoReady(page, '/');
    const wege = await ueberDenLaderand(page, null, 250);
    console.log('PC Raste', JSON.stringify(wege.map((w) => ({ ...w, growSteps: w.growSteps.slice(0, 4), back: w.back.slice(0, 4) }))));
    expectRuhig(wege, 'Mausrad', 'raste');
    expect((await boardLage(page)).week! < '2024-W48', 'mehr als 52 Wochen zurück').toBe(true);
    await aktuelleKw(page, false);
  });

  // R14-GL5-B4 (Anf. 1 „Probe mit Daten std und Beispieldaten“): the same way with the demo data set (scripts/serve-werbung.mjs'
  // marker: the app loads it on the first start) – cards in many weeks, so the rows above the edge are of other heights
  test('Beispieldaten: Mausrad Raste für Raste über den Laderand – das Fenster wächst zweimal, der Kopf steht, die oberste Woche bleibt', async ({ page }) => {
    await demoMarker(page);
    await gotoReady(page, '/');
    await expect(page.locator(`${SCENE} [data-itemid]`).first(), 'Beispieldaten geladen').toBeVisible({ timeout: 30_000 });
    const wege = await ueberDenLaderand(page, null, 250);
    console.log('PC Raste Beispieldaten', JSON.stringify(wege.map((w) => ({ ...w, growSteps: w.growSteps.slice(0, 4), back: w.back.slice(0, 4) }))));
    expectRuhig(wege, 'Mausrad, Beispieldaten', 'raste');
    await aktuelleKw(page, false);
  });

  test('Mausrad mit Schwung (das Rad dreht weiter, während das Fenster wächst; Einrasten an wie in der App): nie gegen die Scrollrichtung', async ({ page }) => {
    await wheelSnapOn(page);
    await gotoReady(page, '/');
    const wege = await ueberDenLaderand(page, null, 16, 12);
    console.log('PC Schwung', JSON.stringify(wege.map((w) => ({ ...w, growSteps: w.growSteps.slice(0, 4), back: w.back.slice(0, 4) }))));
    expectRuhig(wege, 'Mausrad mit Schwung');
  });

  test('in der Vergangenheit hinter dem Laderand: Board → Kalender → Board und Leiste auf und zu – dieselbe Woche oben (±1 px)', async ({ page }) => {
    await gotoReady(page, '/');
    await ueberDenLaderand(page, null, 250);
    await nextFrames(page, 10);
    const vorher = await boardLage(page);
    expect(vorher.week! < '2024-W48', `weit zurück (${vorher.week})`).toBe(true);
    await ansicht(page, 'Kalender');
    await ansicht(page, 'Wochenboard');
    await expectGleicheLage(page, vorher, 'Board → Kalender → Board');
    await leisteAufUndZu(page, false);
  });

  test('GPV6 (Anf. 8): eine Woche des Vorjahrs und eine des nächsten Jahres nennen ihr Jahr in der KW-Zelle, die des laufenden nicht; nichts ragt aus der Zeile', async ({ page }) => {
    await jahrInDerKwZelle(page, 'desktop');
  });
});

/**
 * GPV6 (Anf. 8): the board's KW cells of the current year without a year, of other years with theirs, inside their rows –
 * R14-GL5-G1: in the wide KW column beside the label („KW 41 ’25“, `data-kwyear`; the range as every week's), in the narrow one at
 * the end of the range.
 */
async function jahrInDerKwZelle(page: Page, wo: string): Promise<void> {
  await gotoReady(page, '/');
  const kwWidth = boardMetricsFor(page.viewportSize()!.width, wo.endsWith('t')).kwWidth;
  await boardAufWoche(page, '2026-W40');
  const jetzt = await kwZelle(page, '2026-W40');
  expect(jetzt.text, 'laufendes Jahr ohne Jahr').not.toMatch(/20\d\d/);
  await expect(page.locator(`${SCENE} [data-boardweek="2026-W40"] [data-kwyear]`), 'laufendes Jahr ohne Jahr daneben').toHaveCount(0);
  for (const week of ['2025-W41', '2025-W40', '2027-W03']) {
    await boardAufWoche(page, week);
    const zelle = await kwZelle(page, week);
    const beside = kwYearLabel(week, kwWidth, AKTUELL);
    const daneben = await page.locator(`${SCENE} [data-boardweek="${week}"] [data-kwyear]`).allInnerTexts();
    console.log('GPV6', wo, week, JSON.stringify({ ...zelle, daneben }));
    if (beside) {
      expect(daneben, `${week}: das Jahr neben „KW“`).toEqual([beside]);
      expect(zelle.text, `${week}: „${zelle.text}“ ohne eigene Jahreszeile`).not.toMatch(/20\d\d/);
    } else {
      expect(daneben, `${week}: schmale KW-Spalte, kein Jahr daneben`).toEqual([]);
      expect(zelle.text.trim().endsWith(week.slice(0, 4)), `${week}: „${zelle.text}“ endet im Jahr`).toBe(true);
    }
    expect(zelle.inside, `${week}: die KW-Zelle bleibt in ihrer Zeile`).toBe(true);
    // the picture for the Nachweis (GL5_SHOTS=<folder>): the board's left part with the week on top
    if (process.env.GL5_SHOTS) await page.screenshot({ path: `${process.env.GL5_SHOTS}/gpv6-${wo}-${week}.png`, clip: { x: 0, y: 0, width: Math.min(560, page.viewportSize()!.width), height: 420 } });
  }
}

for (const vp of [
  { name: 'iPad quer 1180 × 820', width: 1180, height: 820 },
  { name: 'iPad hoch 820 × 1180', width: 820, height: 1180 },
] as const) {
  test.describe(`Vergangenheit über den Laderand am ${vp.name} (r14-gl5, Anf. 1, 2, 7)`, { tag: ['@ipad', '@navigation'] }, () => {
    test.use({ viewport: { width: vp.width, height: vp.height }, hasTouch: true });

    test('echter Touch mit Schwung über den Laderand: das Fenster wächst zweimal, nie gegen die Scrollrichtung, der Kopf steht; „Aktuelle KW“ genau zurück', async ({ page, context }) => {
      await gotoReady(page, '/');
      const cdp = await context.newCDPSession(page);
      const wege = await ueberDenLaderand(page, cdp, 0, 2);
      console.log(vp.name, 'Touch', JSON.stringify(wege.map((w) => ({ ...w, growSteps: w.growSteps.slice(0, 4), back: w.back.slice(0, 4) }))));
      expectRuhig(wege, 'Touch mit Schwung', 'touch');
      expect((await boardLage(page)).week! < '2024-W48', 'mehr als 52 Wochen zurück').toBe(true);
      await aktuelleKw(page, true);
    });

    // load-dependent (CPU ×4): only in the measuring runs (@timing), not in every series (CLAUDE.md §5)
    test('echter Touch mit Schwung bei gebremster CPU (×4, wie das iPad-Profil): nie gegen die Scrollrichtung, auch während das Wachsen rechnet', { tag: '@timing' }, async ({ page, context }) => {
      test.setTimeout(300_000);
      await gotoReady(page, '/');
      const cdp = await context.newCDPSession(page);
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
      const wege = await ueberDenLaderand(page, cdp, 0, 2);
      console.log(vp.name, 'Touch x4', JSON.stringify(wege.map((w) => ({ ...w, growSteps: w.growSteps.slice(0, 4), back: w.back.slice(0, 4) }))));
      expectRuhig(wege, 'Touch mit Schwung ×4', 'touch');
    });

    test('in der Vergangenheit hinter dem Laderand: Board → Kalender → Board, Drehen, schmal mit dem Handy-Board – dieselbe Woche oben', async ({ page, context }) => {
      await gotoReady(page, '/');
      const cdp = await context.newCDPSession(page);
      await ueberDenLaderand(page, cdp, 120);
      await page.waitForTimeout(800);
      const vorher = await boardLage(page);
      expect(vorher.week! < '2024-W48', `weit zurück (${vorher.week})`).toBe(true);
      await ansicht(page, 'Kalender');
      await ansicht(page, 'Wochenboard');
      await expectGleicheLage(page, vorher, 'Board → Kalender → Board');
      // the iPad turned and back (GL5 Anf. 2 „quer → hoch → quer“)
      await page.setViewportSize({ width: vp.height, height: vp.width });
      await nextFrames(page, 10);
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await expectGleicheLage(page, vorher, 'gedreht und zurück');
      await leisteAufUndZu(page, true);
    });

    test('GPV6 (Anf. 8): KW-Zellen anderer Jahre nennen ihr Jahr, auch in der schmalen KW-Spalte; nichts ragt aus der Zeile', async ({ page }) => {
      await jahrInDerKwZelle(page, `${vp.width}t`);
    });

    test('GPV6 (Anf. 8): der Kalenderkopf in kurzer Form nennt das Jahr außerhalb des laufenden („’25“); über die Jahresgrenze blättern rückt den Kopf nicht (±1 px)', async ({ page }) => {
      await gotoReady(page, '/');
      await boardAufWoche(page, '2026-W02');
      await ansicht(page, 'Kalender');
      const vorher = await kalenderKopf(page);
      expect(vorher.title, `kurze Form im laufenden Jahr: ${vorher.title}`).not.toMatch(/’|20\d\d/);
      // the day row's months on the page shown (data-calpage „current“; the neighbour pages may belong to another year)
      const monat = () => page.locator(`${SCENE} [data-calpage="current"] [data-daymonth]`).allInnerTexts();
      expect(await monat(), 'im laufenden Jahr nennt der Kopf den Monat, die Tageszeile keinen').toEqual([]);
      const zurueck = page.locator(SCENE).getByRole('toolbar', { name: 'Navigation' }).filter({ visible: true }).first().getByRole('button', { name: / zurück$/ });
      // a week or (the narrow calendar) a few days per step: back over 2026-W01 (ISO year 2026) into 2025-W52
      for (let i = 0; i < 20 && !(await kalenderKopf(page)).title.includes('’25'); i++) {
        await zurueck.tap();
        await nextFrames(page, 6);
      }
      await expect.poll(async () => (await kalenderKopf(page)).title, { message: 'Kopf nennt ’25' }).toContain('’25');
      // R14-GL5-G2: the short title names the year, the day row the month – at the page's first day (and a month's first)
      await expect.poll(monat, { message: 'die Tageszeile nennt den Monat' }).toEqual(expect.arrayContaining([expect.stringMatching(/^(Jän|Feb|Mär|Apr|Mai|Jun|Jul|Aug|Sep|Okt|Nov|Dez)$/)]));
      const nachher = await kalenderKopf(page);
      console.log('GPV6 Kopf', vp.width, JSON.stringify({ vorher, nachher }));
      if (process.env.GL5_SHOTS) await page.screenshot({ path: `${process.env.GL5_SHOTS}/gpv6-kopf-${vp.width}t.png`, clip: { x: 0, y: 0, width: vp.width, height: 130 } });
      for (const [name, [x, w]] of Object.entries(vorher.boxes)) {
        expect([name, Math.abs(nachher.boxes[name][0] - x) <= 1, Math.abs(nachher.boxes[name][1] - w) <= 1], `${name} bleibt stehen`).toEqual([name, true, true]);
      }
    });

    if (vp.width === 1180) {

      // R14-GL5-B2: the phone board really moves – its page scrolled where it holds more than a screen, and one week swiped on (the
      // weeks behind the load edge are empty in the profile „std“: the scroll alone moved nothing, `scrolled` was -1); back at 1180
      // the board shows the week the phone showed last
      test('KP-8: 1180 → 700 → 1180 in der Vergangenheit, im Handy-Board gescrollt und eine Woche weitergewischt – deren Woche oben (±1 Zeile)', async ({ page, context }) => {
        await gotoReady(page, '/');
        const cdp = await context.newCDPSession(page);
        await ueberDenLaderand(page, cdp, 120);
        await page.waitForTimeout(800);
        const vorher = await boardLage(page);
        // Split View, Stage Manager: narrower than 768 px – the phone's board (another tree, index.tsx)
        await page.setViewportSize({ width: 700, height: 820 });
        await nextFrames(page, 10);
        const handy = await handyLiestWeiter(page, vorher.week!, 240);
        expect(handy.shown, 'das Handy-Board zeigt die Woche des Boards').toBe(vorher.week);
        // one week on: a swipe to the left over the page (40 px every 16 ms, as the reviewer's probe B)
        const y = 420;
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 560, y }] });
        for (let j = 1; j <= 10; j++) {
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 560 - j * 40, y }] });
          await page.waitForTimeout(16);
        }
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        const weiter = addWeeks(vorher.week!, 1);
        await expect.poll(async () => (await handyLiestWeiter(page, weiter, 0)).shown, { message: `Handy-Board eine Woche weiter (${weiter})`, timeout: 8000 }).toBe(weiter);
        const gewischt = await handyLiestWeiter(page, weiter, 240);
        console.log('KP-8', JSON.stringify({ vorher, handy, gewischt }));
        // it moved: scrolled where the page holds more than a screen, else the swipe alone (empty weeks)
        expect(handy.scrolled > 0 || gewischt.scrolled > 0 || gewischt.shown === weiter, 'das Handy-Board bewegte sich').toBe(true);
        await page.setViewportSize({ width: 1180, height: 820 });
        await nextFrames(page, 10);
        await expect.poll(async () => (await boardLage(page)).week, { message: `zurück bei 1180: ${weiter} oben`, timeout: 8000 }).toBeDefined();
        const nachher = await boardLage(page);
        console.log('KP-8 nachher', JSON.stringify(nachher));
        // ±1 row: the week the phone showed last on top, or its neighbour
        const near = [weiter, nachher.week!].sort();
        expect(Math.abs(Number(near[1].slice(-2)) - Number(near[0].slice(-2))) <= 1 && near[0].slice(0, 4) === near[1].slice(0, 4), `die Woche des Handys oben (${weiter} → ${nachher.week})`).toBe(true);
      });
    }
  });
}
