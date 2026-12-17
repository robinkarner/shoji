// Perf-Messung im Web (Plan §10 „Messen und Abnehmen“): skriptete Maus-Drags gegen den laufenden Dev-Server, Zahlen aus dem
// In-App-Perf-HUD (src/dev/PerfHud.tsx; Sonde perfProbe.ts, Rechnung perfStats.ts). Läuft nur ausdrücklich:
// npx playwright test --grep @perf
//
// - Desktop 1600 × 900, feste Uhr und eingefrorener Dev-Server aus fixtures.ts (frischer Kontext → die App legt ihren Seed an;
//   die Perf-Last mit 5 Spalten lädt loadPerfSeed ausdrücklich über ?seed=42&weeks=26&cols=5&perCell=10).
// - Perf-HUD über /settings → „Perf-HUD“ einschalten. Messfenster je Drag: vom Lift bis die Drop-/Cancel-Feder ausgelaufen
//   ist (Phase wieder idle) – Commit-Render und Landung zählen mit. Danach zeigt das HUD
//   „Frames N · Drops D (x %) · Folge L · p95 P ms · max M ms · Worklet p95 W ms · Start S ms · Renders R · Views m/a · DB B ms · H Hz“.
//   Drops = verpasste VSyncs (je Frame-Abstand round(dt / Budget) − 1, ein 100-ms-Hänger bei 60 Hz zählt 5), x = D / (N + D),
//   Folge = meiste verpasste VSyncs in Folge. Das Präfix bis „max M ms“ ist fest; die angehängten Felder werden gelesen,
//   soweit vorhanden („–“ = nicht gemessen → null).
// - Gegenprobe: am Ende jedes Abschnitts liefert ein Tap auf das HUD den JSON-Export (alle Messungen, volle Genauigkeit, dazu
//   p50, Frames nach dem Loslassen, DB-Zeit, Zielwechsel, Gruppen mit Gate-A-Haken). Anzahl und Werte müssen zur gelesenen
//   HUD-Zeile passen.
// - Zwei Läufe: ohne Drosselung und mit CDP Emulation.setCPUThrottlingRate { rate: 4 } (Näherung Mittelklasse-Gerät).
//   Gedrosselt wird nur während der Drags, nicht beim Laden des Bundles.
// - Ergebnis: tests/perf/web-chrome-2026-10-09-r2.json (je Drag + Aggregate je Geste); jeder Lauf schreibt seinen Schlüssel.
//   Runde 1 (web-chrome-2026-10-09.json) bleibt unverändert: dort zählten Drops Abstände > 1,5 × Budget und das Fenster
//   endete beim Loslassen – die Zahlen sind mit Runde 2 nicht vergleichbar.
//
// Gate A ist das nicht: Reanimated läuft im Web auf dem JS-Thread, headless Chrome, Dev-Bundle (siehe tests/perf/PROTOKOLL.md).

import { execSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import type { CDPSession, Locator, Page } from '@playwright/test';

import { boxOf, centerOf, expect, goToCurrentWeek, gotoReady, onScreen, test, type Point } from './fixtures';

/** Runde 2 (HUD v2: verpasste VSyncs, Fenster bis zur ausgelaufenen Feder); Runde 1 liegt in web-chrome-2026-10-09.json. */
const RESULT_FILE = 'web-chrome-2026-10-09-r2.json';
const PREVIOUS_RESULT_FILE = 'web-chrome-2026-10-09.json';
const STEP_MS = 16;
const TRAY_SUFFIX = ', Ablage';

/** Abstand zu Kopfzeile/HUD oben und zu Toast/Auto-Scroll-Zone unten, damit Picks nicht verdeckt sind. */
const BOARD_INSET = { top: 180, bottom: 160 };

type Gesture = 'g1-umsortieren' | 'g2-spaltenwechsel' | 'g3-wochenwechsel-autoscroll' | 'kalender-ablage-zeitbereich';

const GESTURES: { key: Gesture; label: string; reps: number }[] = [
  { key: 'g1-umsortieren', label: 'Geste 1 – Umsortieren in der Zelle', reps: 5 },
  { key: 'g2-spaltenwechsel', label: 'Geste 2 – Spaltenwechsel', reps: 5 },
  { key: 'g3-wochenwechsel-autoscroll', label: 'Geste 3 – Wochenwechsel per Auto-Scroll (≥ 1,5 s)', reps: 3 },
  { key: 'kalender-ablage-zeitbereich', label: 'Kalender – Ablage → Zeitbereich', reps: 3 },
];

const RUNS = [
  { key: 'ohne-drosselung', label: 'ohne Drosselung', cpuThrottlingRate: 1 },
  { key: 'cpu-4x', label: 'CPU-Drosselung ×4', cpuThrottlingRate: 4 },
] as const;

/** Das feste Präfix der HUD-Zeile; im Export der Block `stats` (perfStats.legacyStats). */
interface FrameStats {
  frames: number;
  /** verpasste VSyncs */
  drops: number;
  /** drops / (frames + drops) */
  dropRate: number;
  longestRun: number;
  p95: number;
  max: number;
}

/**
 * HUD-Zeile: festes Präfix plus angehängte Felder. Fehlt ein Feld in der Zeile, bleibt die Eigenschaft weg; „–“ in der
 * Zeile (nicht gemessen) wird null.
 */
interface HudStats extends FrameStats {
  /** „Worklet p95 W ms“: Worklet-Arbeitszeit p95 (je Frame summiert, ohne Frame-Callback je onUpdate) */
  workP95?: number | null;
  /** „Start S ms“: Haltezeit-Ende → erster Frame mit montiertem Ghost (bzw. erster Frame) */
  startLatencyMs?: number | null;
  /** „Renders R“: React-Renders während des Ziehens nach dem Lift-Commit (Fenster endet beim Loslassen) */
  renders?: number | null;
  /** Renders / Frames bis zum Loslassen (Frames − releaseFrames aus dem Export); abgeleitet in attachLogger */
  rendersPerFrame?: number | null;
  /** „Views m/a“: Höchststand montierter bzw. gleichzeitig federnder Animated.Views */
  mountedViews?: number | null;
  animatedViews?: number | null;
  /** „DB B ms“: DB-Schreibzeit des Drops – wird nachgereicht, steht also nur in der Zeile, wenn sie vor dem Auslesen kam */
  dbWriteMs?: number | null;
  /** „H Hz“: geschätzte Bildrate (Budget = 1000 / H) */
  hz?: number;
}

interface ExportStats extends FrameStats {
  p50: number;
  budgetMs: number;
}

/** Eine Messung im Export (perfStats.PerfExportSample): `stats` plus die v2-Felder (in älteren Exporten fehlen sie). */
interface ExportSample {
  at: string;
  label: string;
  stats: ExportStats;
  hz?: number;
  histogram?: [number, number, number, number];
  workP50?: number | null;
  workP95?: number | null;
  workMax?: number | null;
  workBasis?: 'frame' | 'event' | null;
  workEvents?: number;
  startLatencyMs?: number | null;
  startLatencyBasis?: 'ghost' | 'frame' | null;
  targetChanges?: number;
  targetToDeltaFrames?: number | null;
  targetUnresolved?: number;
  rendersDuringDrag?: Record<string, number> | null;
  rendersTotal?: number | null;
  rendersLift?: Record<string, number> | null;
  rendersLiftTotal?: number | null;
  mountedViews?: number | null;
  animatedViewsMax?: number | null;
  dbWriteMs?: number | null;
  releaseFrames?: number | null;
  pausedMs?: number | null;
  overflow?: number;
}

interface PerfExportFile {
  meta: Record<string, unknown>;
  /** Gruppen je Beschriftung mit Gate-A-Haken (perfStats.groupSamples) */
  groups?: unknown[];
  samples: ExportSample[];
}

/** Gegenprobe je Drag: Frame-Block in voller Genauigkeit plus die v2-Felder der Messung. */
type LoggerStats = ExportStats & Omit<ExportSample, 'at' | 'stats'>;

interface DragResult {
  gesture: Gesture;
  rep: number;
  item: string;
  from: Point;
  to: Point;
  /** Wandzeit vom Drücken bis zum Loslassen (inkl. Halten in der Auto-Scroll-Zone). */
  wallMs: number;
  moveSteps: number;
  /** mittlerer Abstand zweier Mausbewegungen in der Bewegungsphase */
  stepIntervalMs: number;
  holdMs: number;
  /** Long Tasks der Seite (> 50 ms) ab kurz vor dem Drücken bis zur neuen HUD-Zeile; atMs relativ dazu (Diagnose). */
  longTasks: { atMs: number; durMs: number }[];
  /** Nur Geste 3: so weit hat der Auto-Scroll den Board-Container bewegt. */
  scrolledPx?: number;
  /** Toast-Texte seit dem Drücken (Rückgängig-Knopf hängt am Text) */
  toasts: string[];
  /** Drop ist gelandet: der erwartete Toast der Geste kam (Umsortiert / Umkategorisiert / … verschoben / In Zeitbereich gelegt) */
  landed: boolean;
  /** HUD-Zeile hat sich nach dem Drag nicht geändert (identische Zahlen) – dann entscheidet die Export-Gegenprobe */
  hudUnchanged?: true;
  hudLine: string;
  hud: HudStats;
  /** Gegenprobe aus dem JSON-Export des Perf-HUD (volle Genauigkeit). */
  logger?: LoggerStats;
}

type Spread = { median: number; max: number } | null;

interface Aggregate {
  drags: number;
  /** Drops (im Sinne von Ablegen), die mit dem erwarteten Toast gelandet sind */
  landed: number;
  frames: number;
  /** verpasste VSyncs, Summe */
  drops: number;
  /** gepoolt über alle VSyncs: Summe Drops / (Summe Frames + Summe Drops) */
  dropRate: number;
  longestRun: number;
  /** Median der p95-Werte je Drag (ein gepooltes p95 gibt der Logger nicht her) */
  p95: number;
  p95Worst: number;
  max: number;
  /** Frames nach dem Loslassen (Drop-/Cancel-Feder), Summe aus dem Export; null ohne Angabe */
  releaseFrames: number | null;
  /** Worklet-Arbeitszeit p95 je Drag, Median/Max in ms; null = nicht gemessen */
  workP95: Spread;
  /** Drag-Start-Latenz je Drag, Median/Max in ms */
  startLatencyMs: Spread;
  /** Renders während des Ziehens: Summe, schlechtester Drag, je Frame bis zum Loslassen (gepoolt) */
  renders: { total: number; max: number; perFrame: number | null } | null;
  /** Höchststand montierter / federnder Animated.Views über alle Drags */
  mountedViewsMax: number | null;
  animatedViewsMax: number | null;
  /** größter Abstand Zielwechsel → erste Nachbarbewegung in Frames (Export) */
  targetToDeltaFramesMax: number | null;
  /** DB-Schreibzeit des Drops, Median/Max in ms (Export; HUD nur als Rückfall) */
  dbWriteMs: Spread;
  /** Dauer des ersten Long Tasks nach dem Drücken (≈ Lift-Render), Median/Max in ms; null = kein Long Task */
  liftLongTaskMs: Spread;
}

const EXPECTED_TOAST: Record<Gesture, RegExp> = {
  'g1-umsortieren': /^Umsortiert/,
  'g2-spaltenwechsel': /^Umkategorisiert/,
  'g3-wochenwechsel-autoscroll': /^In KW \d+ verschoben/,
  'kalender-ablage-zeitbereich': /^In Zeitbereich gelegt/,
};

// ───────────────────────────── HUD ─────────────────────────────

/** Festes Präfix (perfStats.formatHudLine): Drops = verpasste VSyncs, Anteil = D / (N + D), Folge = verpasste in Folge. */
const HUD_RE = /Frames (\d+) · Drops (\d+) \(([\d.]+) %\) · Folge (\d+) · p95 ([\d.]+) ms · max ([\d.]+) ms/;

/** Zahl oder „–“ (nicht gemessen) in den angehängten Feldern. */
const HUD_NUM = '(\\d+(?:\\.\\d+)?|–)';
const HUD_FIELDS = {
  workP95: new RegExp(` · Worklet p95 ${HUD_NUM} ms`),
  startLatencyMs: new RegExp(` · Start ${HUD_NUM} ms`),
  renders: new RegExp(` · Renders ${HUD_NUM}(?= ·|$)`),
  views: new RegExp(` · Views ${HUD_NUM}/${HUD_NUM}(?= ·|$)`),
  dbWriteMs: new RegExp(` · DB ${HUD_NUM} ms`),
  hz: / · (\d+) Hz(?= ·|$)/,
};

function hud(page: Page): Locator {
  // r14-bg (E31, N237; L-78: the hint before „HUD: Kasterl ziehen“)
  return page.getByText(/^(HUD: Element ziehen|Frames \d+ · Drops)/);
}

async function hudText(page: Page): Promise<string> {
  return ((await hud(page).textContent()) ?? '').trim();
}

/** Präfix einer HUD-Zeile (bzw. der Hinweis vor der ersten Messung) – ändert sich nur mit einer neuen Messung. */
function hudHead(line: string): string {
  return HUD_RE.exec(line)?.[0] ?? line;
}

const hudValue = (v: string): number | null => (v === '–' ? null : +v);

function parseHud(line: string): HudStats {
  const m = HUD_RE.exec(line);
  if (!m) throw new Error(`HUD-Zeile nicht lesbar: „${line}“`);
  const stats: HudStats = { frames: +m[1], drops: +m[2], dropRate: +m[3] / 100, longestRun: +m[4], p95: +m[5], max: +m[6] };
  // angehängte Felder nur hinter dem Präfix suchen
  const tail = line.slice(m.index + m[0].length);
  const work = HUD_FIELDS.workP95.exec(tail);
  if (work) stats.workP95 = hudValue(work[1]);
  const start = HUD_FIELDS.startLatencyMs.exec(tail);
  if (start) stats.startLatencyMs = hudValue(start[1]);
  const renders = HUD_FIELDS.renders.exec(tail);
  if (renders) stats.renders = hudValue(renders[1]);
  const views = HUD_FIELDS.views.exec(tail);
  if (views) {
    stats.mountedViews = hudValue(views[1]);
    stats.animatedViews = hudValue(views[2]);
  }
  const db = HUD_FIELDS.dbWriteMs.exec(tail);
  if (db) stats.dbWriteMs = hudValue(db[1]);
  const hz = HUD_FIELDS.hz.exec(tail);
  if (hz) stats.hz = +hz[1];
  return stats;
}

/**
 * Wartet, bis das HUD eine neue Messung zeigt (Drop-/Cancel-Feder ausgelaufen, Phase wieder idle). Verglichen wird das
 * Präfix: die DB-Zeit wird nachgereicht und ändert nur das Ende der Zeile – das ist keine neue Messung.
 */
async function waitForNewHudLine(page: Page, before: string): Promise<{ line: string; changed: boolean }> {
  const head = hudHead(before);
  try {
    await expect.poll(async () => hudHead(await hudText(page)), { timeout: 8000, intervals: [100] }).not.toBe(head);
    return { line: await hudText(page), changed: true };
  } catch {
    // identische Zahlen in zwei Drags hintereinander sind möglich, aber unwahrscheinlich – die Export-Gegenprobe entscheidet
    return { line: await hudText(page), changed: false };
  }
}

/** Tap auf das HUD = JSON-Export aller Messungen (Web: Download). */
async function exportLogger(page: Page): Promise<PerfExportFile> {
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 10_000 }), hud(page).click()]);
  const file = await download.path();
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

/** Perf-Last aus Plan §0 C und §9: 26 Wochen × 5 Spalten × 10 (≈ 1300 Kasterl); der Standard-Seed hat seit 2026-10-10 vier Spalten. */
const PERF_SEED_QUERY = 'seed=42&weeks=26&cols=5&perCell=10';

/**
 * Lädt die Perf-Last ausdrücklich mit fünf Spalten (Adresse, Entwicklung: sofort); der Standard-Seed der frischen App hat nur
 * vier, die Gesten 1–2 brauchen aber die Spalten 1…5 der aktuellen Woche. Der Bestand liegt danach in der IndexedDB und
 * übersteht die folgenden Seitenaufrufe des Tests.
 */
async function loadPerfSeed(page: Page): Promise<void> {
  await gotoReady(page, `/?${PERF_SEED_QUERY}`);
  await expect(page.getByText(`Testdaten geladen (${PERF_SEED_QUERY})`)).toBeVisible({ timeout: 60_000 });
  await page.waitForTimeout(500);
}

async function enableHud(page: Page): Promise<void> {
  await gotoReady(page, '/settings');
  const chip = page.getByText('Perf-HUD', { exact: true });
  await chip.scrollIntoViewIfNeeded();
  await chip.click();
  await expect(hud(page)).toBeVisible();
  // Einstellung ist gespeichert (Dexie) und übersteht den Neuladen
  await page.waitForTimeout(500);
}

// ───────────────────────────── Drag ─────────────────────────────

const smooth = (t: number) => t * t * (3 - 2 * t);
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Wartet im Testprozess (ohne Protokoll-Rundreise) den Rest des 16-ms-Takts ab dem Schrittbeginn. */
async function paceFrom(stepStart: number): Promise<void> {
  const rest = STEP_MS - (performance.now() - stepStart);
  if (rest > 1) await sleep(rest);
}

interface DragTiming {
  wallMs: number;
  steps: number;
  /** mittlerer Abstand zweier mouse.move in der Bewegungsphase (ms) */
  stepIntervalMs: number;
}

/**
 * Maus-Drag mit menschlichem Tempo: drücken, dann zeitbasiert bewegen – die Position folgt der verstrichenen Zeit
 * (sanfter An-/Auslauf über `durationMs`), höchstens ein mouse.move je 16 ms. So bleibt die Drag-Dauer realistisch, auch wenn
 * ein mouse.move selbst länger braucht (Chrome bestätigt Mausbewegungen frame-synchron; bei CPU-Drosselung entsprechend
 * seltener – wie bei einer echten Maus, deren Ereignisse Chrome je Frame zusammenfasst). Optional am Ziel mit ±1 px
 * Zittern halten (Auto-Scroll), dann loslassen.
 *
 * Erste Fassung mit fester Schrittzahl und page.waitForTimeout(16) je Schritt: gemessen ≈ 61 ms je Schritt (Protokoll-
 * Rundreise + Windows-Timer), Drags dauerten 2,5–3 s statt 0,6–0,9 s – zu langsam für „realistisches Tempo“.
 */
async function humanDrag(page: Page, from: Point, to: Point, opts: { durationMs: number; holdMs?: number }): Promise<DragTiming> {
  await page.mouse.move(from.x, from.y);
  const t0 = performance.now();
  await page.mouse.down();
  await paceFrom(t0);
  const moveStart = performance.now();
  let steps = 0;
  for (;;) {
    const stepStart = performance.now();
    const t = Math.min(1, (stepStart - moveStart) / opts.durationMs);
    const e = smooth(t);
    await page.mouse.move(from.x + (to.x - from.x) * e, from.y + (to.y - from.y) * e);
    steps++;
    if (t >= 1) break;
    await paceFrom(stepStart);
  }
  const moveMs = performance.now() - moveStart;
  if (opts.holdMs) {
    const holdUntil = performance.now() + opts.holdMs;
    let k = 0;
    while (performance.now() < holdUntil) {
      const stepStart = performance.now();
      k++;
      await page.mouse.move(to.x + (k % 2 ? 1 : -1), to.y);
      await paceFrom(stepStart);
    }
    await page.mouse.move(to.x, to.y);
  }
  await page.mouse.up();
  return { wallMs: Math.round(performance.now() - t0), steps, stepIntervalMs: round(moveMs / steps, 1) };
}

// ───────────────────────────── Long Tasks (Diagnose, nicht Teil des HUD) ─────────────────────────────

/**
 * Beobachter ab Dokumentstart, ändern die App nicht:
 * - PerformanceObserver „longtask“ (> 50 ms Hauptthread-Arbeit),
 * - Toast-Texte (role="alert") mit Zeitstempel – ob ein Drop wirklich gelandet ist (der Toast kann vor dem Auslesen
 *   schon ersetzt sein; Beobachten nur von childList/characterData, nicht von Style-Attributen der Animationen).
 */
async function installObservers(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as { __perfLongTasks: { start: number; dur: number }[]; __perfToasts: { at: number; text: string }[] };
    w.__perfLongTasks = [];
    w.__perfToasts = [];
    try {
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) w.__perfLongTasks.push({ start: e.startTime, dur: e.duration });
      }).observe({ type: 'longtask', buffered: true });
    } catch {
      // Browser ohne Long-Task-API: Liste bleibt leer
    }
    // je Toast-Element der zuletzt gesehene Text: neues Element oder geänderter Text = neuer Eintrag
    const seen = new WeakMap<Element, string>();
    new MutationObserver(() => {
      for (const el of document.querySelectorAll('[role="alert"]')) {
        const text = (el.textContent ?? '').trim();
        if (text && seen.get(el) !== text) {
          seen.set(el, text);
          w.__perfToasts.push({ at: performance.now(), text });
        }
      }
    }).observe(document, { subtree: true, childList: true, characterData: true });
  });
}

async function toastsSince(page: Page, since: number): Promise<string[]> {
  return page.evaluate(
    (t0) => (window as unknown as { __perfToasts?: { at: number; text: string }[] }).__perfToasts?.filter((e) => e.at >= t0).map((e) => e.text) ?? [],
    since,
  );
}

async function pageNow(page: Page): Promise<number> {
  return page.evaluate(() => performance.now());
}

/** Long Tasks seit `since` (Seiten-Uhr), Versatz relativ zu `since`. */
async function longTasksSince(page: Page, since: number): Promise<{ atMs: number; durMs: number }[]> {
  return page.evaluate(
    (t0) =>
      (window as unknown as { __perfLongTasks?: { start: number; dur: number }[] }).__perfLongTasks
        ?.filter((e) => e.start >= t0)
        .map((e) => ({ atMs: Math.round(e.start - t0), durMs: Math.round(e.dur) })) ?? [],
    since,
  );
}

// ───────────────────────────── Board-Picks ─────────────────────────────

interface CardBox {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Sichtbare, nicht verdeckte Kasterl mit Id-Präfix, nach y sortiert. */
async function visibleCards(page: Page, prefix: string, inset = BOARD_INSET): Promise<CardBox[]> {
  return page.locator(`[data-itemid^="${prefix}"]`).evaluateAll(
    (els, m) =>
      els
        .map((e) => {
          const r = e.getBoundingClientRect();
          const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          const visible = r.width > 0 && r.height > 0 && r.top >= m.top && r.bottom <= window.innerHeight - m.bottom && r.left >= 0 && r.right <= window.innerWidth;
          return visible && at && e.contains(at) ? { id: e.getAttribute('data-itemid') ?? '', x: r.left, y: r.top, width: r.width, height: r.height } : null;
        })
        .filter((c): c is { id: string; x: number; y: number; width: number; height: number } => c !== null)
        .sort((a, b) => a.y - b.y),
    inset,
  );
}

const mid = (c: CardBox): Point => ({ x: c.x + c.width / 2, y: c.y + c.height / 2 });

/** Scroll-Container des Boards (nächster scrollbarer Vorfahre eines Kasterls) – scrollTop für die Auto-Scroll-Strecke. */
async function boardScrollTop(page: Page): Promise<number> {
  return page.evaluate(() => {
    let el: HTMLElement | null = document.querySelector('[data-itemid]');
    while (el) {
      const s = getComputedStyle(el);
      if (/(auto|scroll)/.test(s.overflowY) && el.scrollHeight > el.clientHeight + 10) return el.scrollTop;
      el = el.parentElement;
    }
    return -1;
  });
}

/** Aktuelle Woche oben, wie früher „Heute“ (r12s/p06: der Knopf „Aktuelle KW“ in der Ecke des Boards, fixtures.goToCurrentWeek). */
async function scrollToCurrentWeek(page: Page): Promise<void> {
  await goToCurrentWeek(page);
  // animiertes Scrollen abwarten, bis scrollTop steht
  let last = -2;
  for (let i = 0; i < 30; i++) {
    await page.waitForTimeout(100);
    const now = await boardScrollTop(page);
    if (now === last) break;
    last = now;
  }
  await page.waitForTimeout(300);
}

// ───────────────────────────── Kalender-Picks (wie calendar.spec.ts) ─────────────────────────────

async function uniqueTrayChip(page: Page): Promise<{ title: string; chip: Locator }> {
  const labels = await page.locator(`[aria-label$="${TRAY_SUFFIX}"]`).evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') ?? ''));
  const counts = new Map<string, number>();
  for (const l of labels) counts.set(l, (counts.get(l) ?? 0) + 1);
  for (const label of labels) {
    if (counts.get(label) !== 1) continue;
    const chip = page.locator(`[aria-label="${label}"]`);
    const picked = await onScreen(chip).catch(() => null);
    if (picked) return { title: label.slice(0, -TRAY_SUFFIX.length), chip: picked };
  }
  // Rückfall nur für die Messung, wenn KEIN Chip beschriftet ist (Integrationscheck 2026-10-09): die Ablage hielt alle Chips
  // für „abgeschnitten“ (onLayout-y im Web relativ zum display:contents-Wrapper des GestureDetector = Seitenkoordinate) und
  // nahm ihnen aria-label und Fokus. Gemessen wird hier die Drag-Physik, nicht die Beschriftung – die fängt calendar.spec.ts.
  if (labels.length === 0) {
    const ids = await page.locator('[data-itemid]:not([aria-label])').evaluateAll((els) => els.map((e) => [e.getAttribute('data-itemid') ?? '', (e.textContent ?? '').trim()] as const));
    const texts = new Map<string, number>();
    for (const [, t] of ids) texts.set(t, (texts.get(t) ?? 0) + 1);
    for (const [id, t] of ids) {
      if (!id || texts.get(t) !== 1) continue;
      const picked = await onScreen(page.locator(`[data-itemid="${id}"]:not([aria-label])`)).catch(() => null);
      if (picked) {
        console.warn(`[perf] Ablage-Chips ohne aria-label – Rückfall auf data-itemid (${id})`);
        return { title: t, chip: picked };
      }
    }
  }
  throw new Error('Kein eindeutiger, sichtbarer Ablage-Chip');
}

async function otherDayHeader(page: Page, index: number): Promise<Locator> {
  const headers = page.locator('[aria-label^="Mo "], [aria-label^="Di "], [aria-label^="Mi "], [aria-label^="Do "], [aria-label^="Fr "], [aria-label^="Sa "], [aria-label^="So "]');
  const labels = await headers.evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') ?? ''));
  const days = labels.filter((l) => /^\S\S \d+$/.test(l));
  if (!days[index]) throw new Error(`Kein Tageskopf ${index} (gefunden: ${labels.join(', ')})`);
  return page.locator(`[aria-label="${days[index]}"]`);
}

async function vormittagOf(page: Page, day: { x: number; width: number }): Promise<{ x: number; y: number; width: number; height: number }> {
  const center = day.x + day.width / 2;
  for (const section of await page.locator('[aria-label="Vormittag"]').all()) {
    const b = await section.boundingBox();
    if (b && Math.abs(b.x + b.width / 2 - center) < day.width / 2) return b;
  }
  throw new Error('Kein Vormittag-Abschnitt unter dem Tageskopf');
}

// ───────────────────────────── Auswertung ─────────────────────────────

const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  if (s.length === 0) return 0;
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Erster Long Task, der in den ersten 600 ms nach dem Drücken beginnt (Lift: Ghost + pinnedRow per React). */
const LIFT_WINDOW_MS = 600;

/** Endliche Zahlen einer Liste (null/undefined = nicht gemessen, fällt weg). */
function numbers(values: readonly (number | null | undefined)[]): number[] {
  return values.filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
}

function spread(values: readonly (number | null | undefined)[], digits = 2): Spread {
  const xs = numbers(values);
  return xs.length ? { median: round(median(xs), digits), max: round(Math.max(...xs), digits) } : null;
}

function maxOrNull(values: readonly (number | null | undefined)[]): number | null {
  const xs = numbers(values);
  return xs.length ? Math.max(...xs) : null;
}

/** Frames bis zum Loslassen: Frames minus die Frames der Drop-/Cancel-Feder (ohne Angabe im Export: alle Frames). */
function dragFrames(r: DragResult): number {
  const release = r.logger?.releaseFrames;
  return Math.max(0, r.hud.frames - (typeof release === 'number' ? release : 0));
}

function aggregate(list: DragResult[]): Aggregate {
  const frames = list.reduce((a, r) => a + r.hud.frames, 0);
  const drops = list.reduce((a, r) => a + r.hud.drops, 0);
  const lifts = list.map((r) => r.longTasks.find((t) => t.atMs <= LIFT_WINDOW_MS)?.durMs);
  const releases = numbers(list.map((r) => r.logger?.releaseFrames));
  const withRenders = list.filter((r) => typeof r.hud.renders === 'number');
  const renderTotal = withRenders.reduce((a, r) => a + (r.hud.renders ?? 0), 0);
  const renderFrames = withRenders.reduce((a, r) => a + dragFrames(r), 0);
  return {
    drags: list.length,
    landed: list.filter((r) => r.landed).length,
    frames,
    drops,
    dropRate: frames + drops > 0 ? round(drops / (frames + drops), 4) : 0,
    longestRun: Math.max(0, ...list.map((r) => r.hud.longestRun)),
    p95: round(median(list.map((r) => r.hud.p95)), 1),
    p95Worst: Math.max(0, ...list.map((r) => r.hud.p95)),
    max: Math.max(0, ...list.map((r) => r.hud.max)),
    releaseFrames: releases.length ? releases.reduce((a, v) => a + v, 0) : null,
    workP95: spread(list.map((r) => r.hud.workP95)),
    startLatencyMs: spread(list.map((r) => r.hud.startLatencyMs), 0),
    renders: withRenders.length
      ? { total: renderTotal, max: Math.max(...withRenders.map((r) => r.hud.renders ?? 0)), perFrame: renderFrames > 0 ? round(renderTotal / renderFrames, 4) : null }
      : null,
    mountedViewsMax: maxOrNull(list.map((r) => r.hud.mountedViews)),
    animatedViewsMax: maxOrNull(list.map((r) => r.hud.animatedViews)),
    targetToDeltaFramesMax: maxOrNull(list.map((r) => r.logger?.targetToDeltaFrames)),
    // DB-Zeit kommt nachgereicht: der Export am Abschnittsende hat sie sicher, die HUD-Zeile nur, wenn sie vor dem Auslesen kam
    dbWriteMs: spread(list.map((r) => r.logger?.dbWriteMs ?? r.hud.dbWriteMs), 1),
    liftLongTaskMs: spread(lifts, 0),
  };
}

/** v2-Felder einer Export-Messung, die ins Ergebnis kommen (ohne die Dubletten des Frame-Blocks wie missed/frameP95). */
const V2_KEYS = [
  'label',
  'hz',
  'histogram',
  'workP50',
  'workP95',
  'workMax',
  'workBasis',
  'workEvents',
  'startLatencyMs',
  'startLatencyBasis',
  'targetChanges',
  'targetToDeltaFrames',
  'targetUnresolved',
  'rendersDuringDrag',
  'rendersTotal',
  'rendersLift',
  'rendersLiftTotal',
  'mountedViews',
  'animatedViewsMax',
  'dbWriteMs',
  'releaseFrames',
  'pausedMs',
  'overflow',
] as const satisfies readonly (keyof ExportSample)[];

/** Auf so viele Stellen gerundet ins Ergebnis (volle Genauigkeit steht im Export selbst). */
const V2_DIGITS: Partial<Record<(typeof V2_KEYS)[number], number>> = { workP50: 4, workP95: 4, workMax: 4, startLatencyMs: 2, dbWriteMs: 2 };

function v2Fields(sample: ExportSample): Omit<ExportSample, 'at' | 'stats'> {
  const out: Record<string, unknown> = {};
  for (const k of V2_KEYS) {
    const v = sample[k];
    if (v === undefined) continue;
    const digits = V2_DIGITS[k];
    out[k] = digits !== undefined && typeof v === 'number' ? round(v, digits) : v;
  }
  return out as Omit<ExportSample, 'at' | 'stats'>;
}

/**
 * HUD-Zeile und Export-Messung müssen übereinstimmen (HUD rundet p95/max auf 0,1 ms, Drop-Anteil auf 0,1 %, Worklet p95 auf
 * 0,01 ms, Start auf 1 ms). Die angehängten Felder werden weich geprüft (expect.soft): eine Abweichung markiert den Lauf als
 * fehlgeschlagen, die Zahlen werden trotzdem geschrieben.
 */
function attachLogger(results: DragResult[], samples: ExportSample[]): void {
  expect(samples.length, 'Perf-HUD-Export: eine Messung je Drag').toBe(results.length);
  results.forEach((r, i) => {
    const s = samples[i].stats;
    const v2 = v2Fields(samples[i]);
    const name = `Drag ${r.gesture} #${r.rep}`;
    r.logger = { ...v2, ...s, dropRate: round(s.dropRate, 4), p50: round(s.p50, 2), p95: round(s.p95, 2), max: round(s.max, 2) };
    expect(r.hud.frames, `${name}: Frames HUD = Logger`).toBe(s.frames);
    expect(r.hud.drops, `${name}: Drops (verpasste VSyncs) HUD = Logger`).toBe(s.drops);
    expect(Math.abs(r.hud.p95 - s.p95), `${name}: p95 HUD ≈ Logger`).toBeLessThanOrEqual(0.051);

    if (r.hud.workP95 != null && v2.workP95 != null) {
      expect.soft(Math.abs(r.hud.workP95 - v2.workP95), `${name}: Worklet p95 HUD ≈ Logger`).toBeLessThanOrEqual(0.0051);
    }
    if (r.hud.startLatencyMs != null && v2.startLatencyMs != null) {
      expect.soft(Math.abs(r.hud.startLatencyMs - v2.startLatencyMs), `${name}: Start-Latenz HUD ≈ Logger`).toBeLessThanOrEqual(0.51);
    }
    if (r.hud.renders !== undefined && v2.rendersTotal !== undefined) expect.soft(r.hud.renders, `${name}: Renders HUD = Logger`).toBe(v2.rendersTotal);
    if (r.hud.mountedViews !== undefined && v2.mountedViews !== undefined) expect.soft(r.hud.mountedViews, `${name}: Views montiert HUD = Logger`).toBe(v2.mountedViews);
    if (r.hud.animatedViews !== undefined && v2.animatedViewsMax !== undefined) {
      expect.soft(r.hud.animatedViews, `${name}: Views animiert HUD = Logger`).toBe(v2.animatedViewsMax);
    }

    // Renders je Frame bis zum Loslassen (Plan §10.1: 0 je Frame während dragging, Renders nur bei Ziel-/Fensterwechsel)
    if (typeof r.hud.renders === 'number') {
      const n = dragFrames(r);
      r.hud.rendersPerFrame = n > 0 ? round(r.hud.renders / n, 4) : null;
    } else if (r.hud.renders === null) {
      r.hud.rendersPerFrame = null;
    }
  });
}

function writeResult(file: string, runKey: string, payload: unknown, meta: Record<string, unknown>): void {
  let doc: { meta?: Record<string, unknown>; runs?: Record<string, unknown> } = {};
  try {
    doc = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    doc = {};
  }
  doc.meta = { ...(doc.meta ?? {}), ...meta };
  doc.runs = { ...(doc.runs ?? {}), [runKey]: payload };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(doc, null, 2) + '\n', 'utf8');
}

function gitRevision(): string {
  try {
    const head = execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim();
    const dirty = execSync('git status --porcelain', { encoding: 'utf8' }).trim().length > 0;
    return dirty ? `${head} + ungesicherte Änderungen` : head;
  } catch {
    return 'unbekannt';
  }
}

// ───────────────────────────── Messläufe ─────────────────────────────

async function throttle(cdp: CDPSession, rate: number): Promise<void> {
  await cdp.send('Emulation.setCPUThrottlingRate', { rate });
}

type DragBase = Pick<DragResult, 'gesture' | 'rep' | 'item' | 'from' | 'to' | 'holdMs'>;

async function measureDrag(page: Page, base: DragBase, run: () => Promise<DragTiming>, results: DragResult[]): Promise<DragResult> {
  // Vorheriger Toast ist weg (5 s): kein Toast-Abbau-Render im Messfenster des nächsten Drags, und ein gleichlautender
  // neuer Toast ist im DOM erkennbar (ToastHost tauscht bei gleichem Text nur den Store-Eintrag, das Element bleibt gleich).
  await expect(page.getByRole('alert'), 'vorheriger Toast abgelaufen').toHaveCount(0, { timeout: 10_000 });
  const before = await hudText(page);
  const since = await pageNow(page);
  const { wallMs, steps, stepIntervalMs } = await run();
  const first = await waitForNewHudLine(page, before);
  expect(first.line, `HUD nach ${base.gesture} #${base.rep}`).toMatch(HUD_RE);
  const changed = first.changed;
  // Ruhe zwischen zwei Drags (Commit, Toast, Re-Render setzen sich); danach Long Tasks und Toasts einsammeln
  await page.waitForTimeout(500);
  // dieselbe Messung, inzwischen meist mit nachgereichter DB-Zeit („DB – ms“ → „DB B ms“); neue Messung wäre ein Fehler im Ablauf
  const settled = await hudText(page);
  const line = hudHead(settled) === hudHead(first.line) ? settled : first.line;
  const longTasks = await longTasksSince(page, since);
  const toasts = await toastsSince(page, since);
  const landed = toasts.some((t) => EXPECTED_TOAST[base.gesture].test(t));
  const r: DragResult = { ...base, wallMs, moveSteps: steps, stepIntervalMs, longTasks, toasts, landed, hudLine: line, hud: parseHud(line) };
  if (!changed) r.hudUnchanged = true;
  results.push(r);
  return r;
}

test.describe('Perf Web (Plan §10) @perf', { tag: ['@desktop', '@board', '@messung'] }, () => {
  test.use({ viewport: { width: 1600, height: 900 } });

  for (const run of RUNS) {
    test(`Frame-Logger: Gesten 1–3 und Kalender-Drop, ${run.label} @perf`, async ({ page, browser }, testInfo) => {
      test.setTimeout(360_000);
      await installObservers(page);
      const cdp = await page.context().newCDPSession(page);
      await throttle(cdp, 1);
      await loadPerfSeed(page);
      await enableHud(page);

      const board: DragResult[] = [];
      const calendar: DragResult[] = [];

      // ── Board ──
      await gotoReady(page, '/');
      await expect(hud(page)).toBeVisible();
      await expect(hud(page)).toHaveText(/HUD: Element ziehen/);
      await throttle(cdp, run.cpuThrottlingRate);
      await page.waitForTimeout(500);

      // Geste 1: Umsortieren in der Zelle – Kasterl k auf die Position von k+2 (bzw. k−2), Spalten 1…5 der aktuellen Woche
      for (let rep = 1; rep <= 5; rep++) {
        const col = rep;
        const cards = await visibleCards(page, `it-4-col-${col}-`);
        if (cards.length < 3) throw new Error(`Geste 1: zu wenige sichtbare Kasterl in Spalte ${col}`);
        const k = (rep - 1) % Math.max(1, cards.length - 2);
        const src = cards[k];
        const dst = cards[k + 2] ?? cards[k - 2];
        const from = mid(src);
        const to = { x: from.x + 6, y: mid(dst).y + 4 };
        await measureDrag(page, { gesture: 'g1-umsortieren', rep, item: src.id, from, to, holdMs: 0 }, () => humanDrag(page, from, to, { durationMs: 650 }), board);
      }

      // Geste 2: Spaltenwechsel – Spalte c → c+1 (5 → 4), gleiche Höhe
      for (let rep = 1; rep <= 5; rep++) {
        const col = rep;
        const target = col < 5 ? col + 1 : col - 1;
        const cards = await visibleCards(page, `it-4-col-${col}-`);
        const targets = await visibleCards(page, `it-4-col-${target}-`);
        if (cards.length === 0 || targets.length === 0) throw new Error(`Geste 2: keine sichtbaren Kasterl in Spalte ${col}/${target}`);
        const src = cards[Math.min(cards.length - 1, rep % 3)];
        const from = mid(src);
        const to = { x: mid(targets[0]).x, y: from.y + 10 };
        await measureDrag(page, { gesture: 'g2-spaltenwechsel', rep, item: src.id, from, to, holdMs: 0 }, () => humanDrag(page, from, to, { durationMs: 800 }), board);
      }

      // Geste 3: Wochenwechsel – an den unteren Rand ziehen, Auto-Scroll ≥ 1,5 s laufen lassen, dort loslassen
      const viewport = page.viewportSize()!;
      for (let rep = 1; rep <= 3; rep++) {
        await scrollToCurrentWeek(page);
        const cards = await visibleCards(page, `it-4-col-${rep + 1}-`);
        if (cards.length === 0) throw new Error(`Geste 3: keine sichtbaren Kasterl in Spalte ${rep + 1}`);
        const src = cards[0];
        const from = mid(src);
        // 12 px über dem unteren Rand: 48 von 60 px tief in der Zone → kubisch 0,8³ ≈ 51 % von vmax (≈ 610 px/s)
        const to = { x: from.x + 4, y: viewport.height - 12 };
        const holdMs = 1500 + 150 + 250; // ≥ 1,5 s Auto-Scroll nach 150 ms Anlaufverzögerung, plus Reserve
        const scrollBefore = await boardScrollTop(page);
        const last = await measureDrag(page, { gesture: 'g3-wochenwechsel-autoscroll', rep, item: src.id, from, to, holdMs }, () => humanDrag(page, from, to, { durationMs: 600, holdMs }), board);
        last.scrolledPx = Math.round((await boardScrollTop(page)) - scrollBefore);
        expect(last.scrolledPx, 'Auto-Scroll hat den Board-Container bewegt').toBeGreaterThan(300);
      }

      await throttle(cdp, 1);
      const boardExport = await exportLogger(page);
      attachLogger(board, boardExport.samples);

      // ── Kalender ──
      await gotoReady(page, '/calendar');
      await expect(hud(page)).toHaveText(/HUD: Element ziehen/);
      await throttle(cdp, run.cpuThrottlingRate);
      await page.waitForTimeout(500);
      for (let rep = 1; rep <= 3; rep++) {
        const { title, chip } = await uniqueTrayChip(page);
        const day = await boxOf(await otherDayHeader(page, rep - 1));
        const band = await vormittagOf(page, day);
        const from = await centerOf(chip);
        const to = { x: band.x + band.width / 2, y: band.y + band.height / 2 };
        await measureDrag(page, { gesture: 'kalender-ablage-zeitbereich', rep, item: title, from, to, holdMs: 0 }, () => humanDrag(page, from, to, { durationMs: 800 }), calendar);
      }
      await throttle(cdp, 1);
      const calendarExport = await exportLogger(page);
      attachLogger(calendar, calendarExport.samples);

      // ── Ergebnis ──
      const all = [...board, ...calendar];
      const byGesture = Object.fromEntries(
        GESTURES.map((g) => {
          const list = all.filter((r) => r.gesture === g.key);
          expect(list.length, `${g.label}: Anzahl Drags`).toBe(g.reps);
          return [g.key, { label: g.label, ...aggregate(list) }];
        }),
      );
      const payload = {
        label: run.label,
        cpuThrottlingRate: run.cpuThrottlingRate,
        measuredAt: new Date(Date.now()).toISOString(),
        items: boardExport.meta.items,
        aggregates: { ...byGesture, alle: { label: 'alle Gesten', ...aggregate(all) } },
        // Gruppen der App selbst (perfStats.groupSamples, mit Gate-A-Haken je Metrik) – zum Abgleich, nicht neu gerechnet
        appGroups: { board: boardExport.groups ?? null, calendar: calendarExport.groups ?? null },
        drags: all,
      };
      const meta = {
        title: 'Perf-Messung Web (Plan §10), Runde 2: Perf-HUD v2 (perfProbe/perfStats)',
        previous: `tests/perf/${PREVIOUS_RESULT_FILE} (Runde 1: Drops = Abstände > 1,5 × 16,7 ms, Fenster nur phase = dragging) – mit Runde 2 nicht vergleichbar`,
        device: `Desktop-Chrome (headless), ${os.cpus()[0]?.model.trim() ?? 'CPU unbekannt'}, ${os.cpus().length} logische Kerne, ${Math.round(os.totalmem() / 2 ** 30)} GB RAM`,
        os: `${os.type()} ${os.release()} (${os.arch()})`,
        browser: `Chrome ${browser.version()} (Playwright ${testInfo.config.version}, headless)`,
        // R14-WN4-B3: the target as the run had it (playwright.config.ts: test build 8087, APP_ZIEL=dev the dev server 8088)
        build: `${process.env.APP_ZIEL === 'dev' ? 'Expo-Web-Dev-Server (Metro, Dev-Bundle, nicht minifiziert)' : 'Testfassung (expo export --dev --no-minify)'}, ${String(testInfo.project.use.baseURL)}`,
        revision: gitRevision(),
        viewport: '1600 × 900',
        clock: 'Date verankert auf 2026-10-09 10:00 Europe/Vienna (fixtures.ts), Timer/rAF echt',
        gestures:
          'Maus-Drags zeitbasiert: Position folgt der Zeit (sanfter An-/Auslauf, 650–800 ms Bewegung), höchstens ein mouse.move je 16 ms (stepIntervalMs = tatsächlicher Abstand); Geste 3: 600 ms an den unteren Rand (12 px), dort 1,9 s halten mit ±1 px Zittern',
        definitions: {
          window:
            'Messfenster je Drag: vom Lift (Ende der Haltezeit) bis die Drop-/Cancel-Feder ausgelaufen ist (Phase wieder idle) – Commit-Render und Landung zählen mit; ein Abstand > 1 s beendet die Messung als Pause (pausedMs, nicht gezählt)',
          frames: 'Anzahl Frame-Abstände im Messfenster (useFrameCallback im PerfHud; im Web rAF auf dem JS-Thread); releaseFrames = davon nach dem Loslassen',
          budget: 'Budget = 1000 / Bildrate; Bildrate aus dem Median der Abstände, gerastet auf 60/90/120/144 Hz (Logger: budgetMs, hz)',
          drops: 'verpasste VSyncs: je Frame-Abstand dt round(dt / Budget) − 1, summiert (ein 100-ms-Hänger bei 60 Hz zählt 5)',
          dropRate: 'Drops / (Frames + Drops) = Anteil verpasster VSyncs an allen VSyncs des Messfensters (Aggregat: gepoolt über alle Drags der Geste)',
          longestRun: 'meiste verpasste VSyncs in Folge (innerhalb eines Frame-Abstands); Aggregat: schlechtester Drag',
          p95: 'Frame-Abstand p95 in ms (Aggregat: Median der p95 je Drag; p95Worst = schlechtester Drag)',
          max: 'größter Frame-Abstand in ms',
          workP95:
            'Worklet-Arbeitszeit p95 in ms (HUD „Worklet p95“): Geste + Hit-Test + Ghost je Frame summiert, ohne Frame-Callback je onUpdate (Logger workBasis); Aggregat Median/Max der Drags',
          startLatencyMs:
            'Drag-Start-Latenz in ms (HUD „Start“): Ende der Haltezeit → erster Frame mit montiertem Ghost (Logger startLatencyBasis = ghost) bzw. erster Frame (= frame); Aggregat Median/Max',
          renders: 'React-Renders während des Ziehens nach dem Lift-Commit (HUD „Renders“; das Fenster endet beim Loslassen, der Drop-Commit zählt nicht); Aggregat Summe/Max',
          rendersPerFrame:
            'Renders / Frames bis zum Loslassen (Frames − releaseFrames); Plan §10.1: 0 je Frame, Renders nur bei Ziel-/Fensterwechsel; Aggregat gepoolt',
          views: 'Höchststand montierter / gleichzeitig federnder Animated.Views (HUD „Views m/a“; Grenzen 300 / 50)',
          targetToDeltaFrames: 'größter Abstand Zielwechsel → erste Nachbarbewegung in Frames (nur Logger; Ziel ≤ 1)',
          dbWriteMs: 'DB-Schreibzeit des Drops in ms (Logger, nachgereicht; HUD „DB“ nur, wenn sie vor dem Auslesen kam)',
          wallMs: 'Wandzeit Drücken → Loslassen aus Sicht des Testtreibers',
          landed: 'erwarteter Toast der Geste kam (Drop wurde committet); Aggregat: Anzahl gelandeter Drags',
          longTasks: 'PerformanceObserver „longtask“ (> 50 ms) ab kurz vor dem Drücken bis 500 ms nach der neuen HUD-Zeile; atMs relativ zum Drücken – Diagnose, nicht Teil des HUD',
          liftLongTaskMs: `erster Long Task, der ≤ ${LIFT_WINDOW_MS} ms nach dem Drücken beginnt (≈ Lift-Render: Ghost + pinnedRow), Median/Max`,
        },
        notMeasured: [
          'Android-Wahrheit (dumpsys gfxinfo, Release-Build) – nur am Gerät',
          'Fühl-Test (Plan §10.1) – nur am Gerät',
        ],
        knownIssues: [
          'RNGH 2.32 Web: die Mausbewegung, die das Kasterl verlässt (innen → außen), geht als onPointerLeave nicht in die Positionsverfolgung des Pan ein. Ist sie die letzte vor dem Loslassen (bei CPU ×4 nach dem Lift-Long-Task zu einer einzigen Bewegung zusammengefasst), meldet onEnd die Startposition → Drop „unverändert“, kein Commit (landed = false).',
        ],
      };
      writeResult(path.join(testInfo.project.testDir, '..', 'perf', RESULT_FILE), run.key, payload, meta);

      // Kurzfassung in die Testausgabe
      for (const [key, a] of Object.entries(payload.aggregates)) {
        const lift = a.liftLongTaskMs ? ` · Lift-Long-Task ${a.liftLongTaskMs.median} ms (max ${a.liftLongTaskMs.max})` : '';
        const work = a.workP95 ? ` · Worklet p95 ${a.workP95.median} ms (max ${a.workP95.max})` : '';
        const start = a.startLatencyMs ? ` · Start ${a.startLatencyMs.median} ms (max ${a.startLatencyMs.max})` : '';
        const renders = a.renders ? ` · Renders ${a.renders.total} (max ${a.renders.max}, je Frame ${a.renders.perFrame ?? '–'})` : '';
        const views = a.mountedViewsMax !== null || a.animatedViewsMax !== null ? ` · Views ${a.mountedViewsMax ?? '–'}/${a.animatedViewsMax ?? '–'}` : '';
        console.log(
          `[perf ${run.key}] ${key}: gelandet ${a.landed}/${a.drags} · Frames ${a.frames} · Drops ${a.drops} verpasste VSyncs (${(a.dropRate * 100).toFixed(1)} %) · Folge ${a.longestRun} · p95 ${a.p95} ms (schlechtester ${a.p95Worst}) · max ${a.max} ms${work}${start}${renders}${views}${lift}`,
        );
      }
      await cdp.detach();

      // Ohne Drosselung muss jeder Drop landen (sonst misst der Lauf eine andere Geste als beschrieben). Mit Drosselung wird
      // „landed“ nur festgehalten: dort greift der bekannte RNGH-Web-Fehler (knownIssues), die Frame-Zahlen bleiben gültig.
      if (run.cpuThrottlingRate === 1) {
        for (const r of all) expect(r.landed, `${r.gesture} #${r.rep} gelandet (Toasts: ${r.toasts.join(' | ') || '—'})`).toBe(true);
      }
    });
  }
});
