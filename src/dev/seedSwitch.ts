// Dev-Schalter für Testdaten, Perf-HUD und Gesten-Recorder (Plan §9 URL `?seed=42&weeks=26&cols=5&perCell=10`, `?hud=1`,
// `?record=1`; §2; §4.1 src/dev/seedSwitch.ts; Befund
// url-parameter-seedswitch). Ohne React, RN und Reanimated: Store, HUD-Schalter und Recorder kommen als Abhängigkeiten
// herein (StoreBoot bzw. Perf-HUD), damit Vitest die Regeln prüft (tests/unit/seedSwitch.test.ts).
//
// Web: StoreBoot liest nach dem ersten Laden EINMAL `location.search` und wendet die Parameter an:
//   ?seed=…      → loadSeed({seed, weeks, cols, perCell}) – ersetzt den Bestand; danach verschwinden seed/weeks/cols/perCell
//                  aus der Adresse (history.replaceState), damit ein Neuladen nicht noch einmal ersetzt.
//                  weeks/cols/perCell ohne ?seed bewirken nichts.
//   ?seed=voll   → r14-gf12: das Prüfprofil „voll“ (core/store/seedVoll.ts: lange Namen und Titel, alle Felder, 8 und 30 je
//                  Zelle, KW 52/53/1) statt des Zufalls-Seeds; weeks/cols/perCell und die Zusätze gelten dann nicht.
//   ?seed=robin  → das Prüfprofil „Robin“ (core/store/seedRobin.ts: Robins Datenform – 4 Spalten, 0 bis 3 Einträge je Zelle,
//                  eine leere Woche); dieselbe Regel wie voll.
//   ?docs=2000   → zusätzlich so viele Bibliotheks-Dokumente in realistischer Größe (r12c/p15b Anf. 7, 1–5000; mit ?seed oder
//                  allein, dann mit dem Standard-Seed); verschwindet ebenso aus der Adresse.
//   ?canvas=500  → so viele Karten (Notizen, Dokumente, Elemente gemischt) auf der Standard-Pinnwand statt der 12 des
//                  Standard-Seeds (r12c/p17a Anf. 5, 1–1000; Messlast für 17b); dieselbe Regel wie docs.
//   ?routines=20 → so viele tägliche Routinen mit Verlauf (r13-w2 Anf. 9, 1–50; Messlast für Gate A mit Routinen, und bis W3
//                  der Weg der Specs zu Routinen); dieselbe Regel wie docs.
//   ?links=200   → so viele Verbindungen zwischen benachbarten Karten der Standard-Pinnwand, dazu eine Knotenkarte mit 8
//                  Verbindungen (r13-z0 Anf. 10, 0–1000; Messlast für die Verbindungen); dieselbe Regel wie docs.
//   ?notes=33    → so viel Prozent der Elemente tragen eine Kurznotiz (r13-g32 Anf. 1, 1–100; Messlast für „Kurznotizen im
//                  Kasterl“, gleichmäßig verteilt, ohne Zufallszahl); dieselbe Regel wie docs.
//   ?hud=1|0    → gerätelokaler HUD-Schalter (settings.hud, wandert nicht mit dem Export)
//   ?record=1|0  → Gesten-Recorder (gestureRecorder.setRecorderEnabled)
// Freigabe: in der Entwicklung (__DEV__) wirkt alles sofort (Dev-Server, Playwright). Im Web-Export nur bei schon
// eingeschaltetem Perf-HUD – und auch dann wirken nur hud und record sofort: ?seed lädt NICHT, sondern liefert
// `pendingSeed`; StoreBoot fragt wie der Chip „Testdaten laden“ in den Einstellungen zweistufig nach (mit „Vorher
// exportieren“), bevor applySeedSwitch den Bestand ersetzt. Ein Link oder Lesezeichen allein ersetzt also nie echte Daten
// (loadSeed leert auch das Undo-Log).
// Nativ: kein URL-Lesen (Deep-Links sind ein eigener Schritt); das Perf-HUD ruft applySeedSwitch(params, loadSeed) nach
// zweistufiger Rückfrage.
// Export-Meta `seed` (exportSeedQuery): der gerätelokal gespeicherte Seed (settings.seedQuery, den der Store beim Laden der
// Testdaten ablegt und bei „Alles löschen“ bzw. Import auf null setzt – überlebt den Neustart für die Kaltstart-Messung);
// der in dieser Sitzung geladene nur, wenn der Schlüssel fehlt.
// Tests: tests/unit/seedSwitch.test.ts.

import { DEFAULT_SEED, SEED_PROFILES, type SeedProfile } from '@/core/store/seed';

/** Die vier Seed-Parameter aus Plan §9 (startOffset bleibt beim Kern-Default −4). */
export interface DevSeedParams {
  seed: number;
  weeks: number;
  cols: number;
  perCell: number;
  /** Extra library documents in realistic size (r12c/p15b requirement 7: `docs` 1–5000); absent = none. */
  docs?: number;
  /** Cards on the default pinboard instead of the default seed's 12 (r12c/p17a requirement 5: `canvas` 1–1000); absent = 12. */
  canvas?: number;
  /** Daily routines with a history (r13-w2 requirement 9: `routines` 1–50); absent = none. */
  routines?: number;
  /** Connections between neighbouring cards of the default pinboard and a knot card with 8 (r13-z0 requirement 10: `links` 0–1000). */
  links?: number;
  /** Share of the items with a short note in percent (r13-g32 requirement 1: `notes` 1–100); absent = none. */
  notes?: number;
  /**
   * r14-gf12: a test profile named by `seed` (`?seed=voll`, core/store/seedVoll.ts) – it fixes its own stock, so weeks, cols,
   * perCell and the extras are passed over (formatSeedQuery writes only `seed=voll`); absent = the random seed.
   */
  profile?: SeedProfile;
}

/** The optional extras of the test data (each with its own range, absent = the default seed's amount). */
type DevExtraKey = 'docs' | 'canvas' | 'routines' | 'links' | 'notes';

export type DevSeedKey = Exclude<keyof DevSeedParams, DevExtraKey | 'profile'>;

/** Gelesene Dev-Parameter; null = nicht angegeben (nichts ändern). */
export interface DevParams {
  seed: DevSeedParams | null;
  hud: boolean | null;
  record: boolean | null;
}

export const DEV_SEED_KEYS: readonly DevSeedKey[] = ['seed', 'weeks', 'cols', 'perCell'];

/**
 * Number of library documents (r12c/p15b requirement 7): `?seed=42&docs=2000` loads 2000 documents in realistic size (median
 * 4 kB, 20 of them 50 kB) besides the seed; `docs` alone stands for the default seed with that many documents.
 */
export const DEV_DOCS_RANGE = { min: 1, max: 5000 } as const;

/**
 * Number of pinboard cards (r12c/p17a requirement 5): `?canvas=500` lays 500 cards – notes, documents and items mixed – on the
 * default pinboard (the measuring load of 17b); `canvas` alone stands for the default seed with that many cards.
 */
export const DEV_CANVAS_RANGE = { min: 1, max: 1000 } as const;

/**
 * Number of daily routines (r13-w2 requirement 9): `?routines=20` adds that many routines with a history to the seed (the
 * measuring load of Gate A with routines); `routines` alone stands for the default seed with them.
 */
export const DEV_ROUTINES_RANGE = { min: 1, max: 50 } as const;

/**
 * Number of connections (r13-z0 requirement 10): `?canvas=500&links=200` connects neighbouring cards of the default pinboard and a
 * knot card with 8 more (the measuring load of the connections); `links` alone stands for the default seed with them.
 */
export const DEV_LINKS_RANGE = { min: 0, max: 1000 } as const;

/**
 * Share of the items with a short note in percent (r13-g32 requirement 1): `?notes=33` gives a third of the seed's items a note
 * (the measuring load of „Kurznotizen im Kasterl“); `notes` alone stands for the default seed with them.
 */
export const DEV_NOTES_RANGE = { min: 1, max: 100 } as const;

const EXTRA_RANGES: Readonly<Record<DevExtraKey, { min: number; max: number }>> = { docs: DEV_DOCS_RANGE, canvas: DEV_CANVAS_RANGE, routines: DEV_ROUTINES_RANGE, links: DEV_LINKS_RANGE, notes: DEV_NOTES_RANGE };

/** The extras in the order of the address (formatSeedQuery). */
const EXTRA_KEYS: readonly DevExtraKey[] = ['docs', 'canvas', 'routines', 'links', 'notes'];

/** Every address key that belongs to the test data (read, then removed from the address). */
const SEED_QUERY_KEYS: readonly string[] = [...DEV_SEED_KEYS, ...EXTRA_KEYS];

/** Letzte Board-Zeile relativ zur aktuellen Woche: Datenfenster heute −8 … +52 (Plan §5.7, appStore loadedTo). */
const BOARD_LAST_WEEK_OFFSET = 52;

/**
 * Grenzen: mulberry32 nimmt 32 Bit; seed.ts kennt 8 Spalten. Wochen: der Seed beginnt bei startOffset (−4) und darf nicht
 * über die letzte Board-Zeile (+52) hinaus – sonst zählen Kasterl, die das Board nie zeigt, in meta.items des Perf-Exports.
 * −4 … +52 sind 57 Wochen.
 */
export const DEV_SEED_RANGES: Readonly<Record<DevSeedKey, { min: number; max: number }>> = {
  seed: { min: 0, max: 0xffffffff },
  weeks: { min: 1, max: BOARD_LAST_WEEK_OFFSET - DEFAULT_SEED.startOffset + 1 },
  cols: { min: 1, max: 8 },
  perCell: { min: 1, max: 30 },
};

/** Kern-Defaults (seed.ts): 42 · 26 Wochen · 4 Spalten · 10 je Zelle (die Perf-Last von Plan §0 C: cols=5 per URL bzw. HUD-Stufe). */
export const DEV_SEED_DEFAULTS: Readonly<DevSeedParams> = {
  seed: DEFAULT_SEED.seed,
  weeks: DEFAULT_SEED.weeks,
  cols: DEFAULT_SEED.cols,
  perCell: DEFAULT_SEED.perCell,
};

/** Stufen für den Seed-Schalter im HUD (Segmented); der Seed selbst per Stepper. */
export const DEV_SEED_PRESETS: Readonly<Record<Exclude<DevSeedKey, 'seed'>, readonly number[]>> = {
  weeks: [4, 13, 26, 52],
  cols: [1, 3, 4, 5, 8],
  perCell: [5, 10, 20, 30],
};

const FLAG_KEYS = ['hud', 'record'] as const;

function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s.replace(/\+/g, ' '));
  } catch {
    return s;
  }
}

/** `?a=1&b` → Map; der erste Wert je Schlüssel gilt, ein Fragment (#…) zählt nicht. Ohne URLSearchParams (in RN unvollständig). */
function queryEntries(search: string): Map<string, string> {
  const out = new Map<string, string>();
  const hash = search.indexOf('#');
  const q = (hash >= 0 ? search.slice(0, hash) : search).replace(/^\?/, '');
  for (const part of q.split('&')) {
    if (!part) continue;
    const eq = part.indexOf('=');
    const key = safeDecode(eq < 0 ? part : part.slice(0, eq));
    if (!out.has(key)) out.set(key, safeDecode(eq < 0 ? '' : part.slice(eq + 1)));
  }
  return out;
}

/** Schalter-Wert: leer, 1, true, on, ja → an; 0, false, off, nein → aus; sonst null (ignoriert). */
export function parseFlag(value: string | undefined): boolean | null {
  if (value === undefined) return null;
  const v = value.trim().toLowerCase();
  if (v === '' || v === '1' || v === 'true' || v === 'on' || v === 'ja') return true;
  if (v === '0' || v === 'false' || v === 'off' || v === 'nein') return false;
  return null;
}

/** Ein Seed-Parameter: ganze Zahl im Bereich; Unsinn, leer oder fehlend → `fallback`. */
function seedValue(key: DevSeedKey, raw: unknown, fallback: number): number {
  const n = typeof raw === 'number' ? raw : typeof raw === 'string' && raw.trim() !== '' ? Number(raw.trim()) : Number.NaN;
  if (!Number.isFinite(n)) return fallback;
  const r = DEV_SEED_RANGES[key];
  return Math.min(r.max, Math.max(r.min, Math.round(n)));
}

/** Teil-Angaben auf vollständige, gültige Seed-Parameter abbilden (klemmen, runden; fehlend → `base`). */
export function clampSeedParams(p: Partial<Record<DevSeedKey | DevExtraKey | 'profile', unknown>>, base: Readonly<DevSeedParams> = DEV_SEED_DEFAULTS): DevSeedParams {
  const out: DevSeedParams = {
    seed: seedValue('seed', p.seed, base.seed),
    weeks: seedValue('weeks', p.weeks, base.weeks),
    cols: seedValue('cols', p.cols, base.cols),
    perCell: seedValue('perCell', p.perCell, base.perCell),
  };
  // library documents and pinboard cards only when asked for (r12c/p15b requirement 7, r12c/p17a requirement 5)
  const docs = extraValue('docs', p.docs);
  if (docs !== undefined) out.docs = docs;
  const canvas = extraValue('canvas', p.canvas);
  if (canvas !== undefined) out.canvas = canvas;
  // daily routines only when asked for (r13-w2 requirement 9)
  const routines = extraValue('routines', p.routines);
  if (routines !== undefined) out.routines = routines;
  // connections only when asked for (r13-z0 requirement 10)
  const links = extraValue('links', p.links);
  if (links !== undefined) out.links = links;
  // short notes only when asked for (r13-g32 requirement 1)
  const notes = extraValue('notes', p.notes);
  if (notes !== undefined) out.notes = notes;
  // r14-gf12: `seed=voll` names a profile (the number stays the default seed's); clamped params keep it in `profile`
  const profile = profileOf(p.profile) ?? profileOf(p.seed);
  if (profile) out.profile = profile;
  return out;
}

/** A profile's name in `seed` (`voll`, any case, around spaces), else undefined. */
function profileOf(raw: unknown): SeedProfile | undefined {
  const name = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  return (SEED_PROFILES as readonly string[]).includes(name) ? (name as SeedProfile) : undefined;
}

/** An extra of the test data: whole number in its range; nonsense, empty or missing → none. */
function extraValue(key: DevExtraKey, raw: unknown): number | undefined {
  const n = typeof raw === 'number' ? raw : typeof raw === 'string' && raw.trim() !== '' ? Number(raw.trim()) : Number.NaN;
  if (!Number.isFinite(n)) return undefined;
  const r = EXTRA_RANGES[key];
  return Math.min(r.max, Math.max(r.min, Math.round(n)));
}

/**
 * Dev-Parameter aus einem Query-String (`location.search`); null, wenn keiner der Schlüssel seed, weeks, cols, perCell,
 * hud, record vorkommt. Seed-Parameter zählen nur mit `seed` (Plan §9: `?seed=42&…`); `?seed` ohne Wert = 42.
 */
export function parseDevParams(search: string): DevParams | null {
  const q = queryEntries(search);
  const known = [...SEED_QUERY_KEYS, ...FLAG_KEYS].some((k) => q.has(k));
  if (!known) return null;
  const wantsSeed = q.has('seed') || EXTRA_KEYS.some((k) => extraValue(k, q.get(k)) !== undefined);
  return {
    seed: wantsSeed ? clampSeedParams({ seed: q.get('seed'), weeks: q.get('weeks'), cols: q.get('cols'), perCell: q.get('perCell'), docs: q.get('docs'), canvas: q.get('canvas'), routines: q.get('routines'), links: q.get('links'), notes: q.get('notes') }) : null,
    hud: parseFlag(q.get('hud')),
    record: parseFlag(q.get('record')),
  };
}

/** Kanonische Schreibweise für Export-Meta, Meldungen und Protokoll: „seed=42&weeks=26&cols=5&perCell=10“. */
export function formatSeedQuery(p: Readonly<DevSeedParams>): string {
  if (p.profile) return `seed=${p.profile}`;
  return `seed=${p.seed}&weeks=${p.weeks}&cols=${p.cols}&perCell=${p.perCell}${p.docs ? `&docs=${p.docs}` : ''}${p.canvas ? `&canvas=${p.canvas}` : ''}${p.routines ? `&routines=${p.routines}` : ''}${p.links ? `&links=${p.links}` : ''}${p.notes ? `&notes=${p.notes}` : ''}`;
}

/**
 * The question before test data from the address replace the stock (StoreBoot, web export). r14-bg (E31): it names the items
 * „Elemente“ (before „Kasterl“); a function so that a test reads the words the app shows (the test build has __DEV__ and loads at once).
 */
export function seedUrlQuestion(query: string): string {
  return `Die Adresse enthält ${query}. Das ersetzt alle Elemente durch Testdaten und leert den Verlauf für Rückgängig; die Einstellungen bleiben. Vorher exportieren, was bleiben soll.`;
}

/** The measuring display's question before its seed switch replaces the stock (PerfHud; r14-bg, E31: „Elemente“). */
export function seedSwitchQuestion(query: string): string {
  return `Alle Elemente durch Testdaten ersetzen (${query})? Leert auch den Verlauf für Rückgängig; Einstellungen bleiben. Vorher exportieren, was bleiben soll.`;
}

/** Query-String ohne die Seed-Parameter (Reihenfolge und andere Parameter bleiben); leer → ''. */
export function stripSeedQuery(search: string): string {
  const hash = search.indexOf('#');
  const q = (hash >= 0 ? search.slice(0, hash) : search).replace(/^\?/, '');
  const kept = q.split('&').filter((part) => {
    if (!part) return false;
    const eq = part.indexOf('=');
    return !SEED_QUERY_KEYS.includes(safeDecode(eq < 0 ? part : part.slice(0, eq)));
  });
  return kept.length > 0 ? `?${kept.join('&')}` : '';
}

interface WebLocation {
  search: string;
  pathname: string;
  hash: string;
}

interface WebHistory {
  state: unknown;
  replaceState(data: unknown, unused: string, url?: string): void;
}

function webLocation(): WebLocation | null {
  const loc = (globalThis as { location?: Partial<WebLocation> }).location;
  return loc && typeof loc.search === 'string' && typeof loc.pathname === 'string' ? { search: loc.search, pathname: loc.pathname, hash: loc.hash ?? '' } : null;
}

/** Web: `location.search`; nativ (kein location) null. */
export function readLocationSearch(): string | null {
  return webLocation()?.search ?? null;
}

/** Web: seed/weeks/cols/perCell aus der Adresse nehmen, ohne neuen Verlaufseintrag und ohne Neuladen. */
export function removeSeedFromUrl(): void {
  const loc = webLocation();
  const history = (globalThis as { history?: Partial<WebHistory> }).history;
  if (!loc || !history || typeof history.replaceState !== 'function') return;
  const next = stripSeedQuery(loc.search);
  if (next === loc.search) return;
  history.replaceState(history.state ?? null, '', `${loc.pathname}${next}${loc.hash}`);
}

// ---------------------------------------------------------------------------------------------
// Anwenden
// ---------------------------------------------------------------------------------------------

/** Was ein Seed-Wechsel braucht: appStore.loadSeed (ersetzt den Bestand, behält die Einstellungen). */
export type SeedLoader = (p: DevSeedParams) => Promise<void>;

export interface SeedSwitchDeps {
  loadSeed: SeedLoader;
  /** Gerätelokaler HUD-Schalter: appStore.updateSettings({ hud }). */
  setHud: (on: boolean) => Promise<void> | void;
  /** gestureRecorder.setRecorderEnabled */
  setRecorder: (on: boolean) => void;
}

export interface SeedSwitchContext {
  /** __DEV__: Testdaten aus der Adresse sofort laden; sonst nur nach Rückfrage (pendingSeed). */
  dev: boolean;
  /** settings.hud vor dem Anwenden */
  hudOn: boolean;
}

export interface DevParamsOutcome {
  /** Parameter vorhanden, aber gesperrt (Web-Export ohne eingeschaltetes Perf-HUD) – nichts geändert. */
  blocked: boolean;
  /** Geladene Testdaten (formatSeedQuery) oder null. */
  seeded: string | null;
  /** Web-Export: Testdaten aus der Adresse, noch NICHT geladen – erst nach der Rückfrage (applySeedSwitch). */
  pendingSeed: DevSeedParams | null;
  hud: boolean | null;
  record: boolean | null;
}

let lastSeed: string | null = null;
let bootApplied = false;

/** Zuletzt in dieser Sitzung geladene Testdaten; null = keine. Für den Export exportSeedQuery nehmen. */
export function lastSeedQuery(): string | null {
  return lastSeed;
}

/** Gespeicherte Seed-Angabe (`?seed=…` oder `seed=…`) kanonisch; Unsinn oder ohne `seed` → null. */
function normalizeSeedQuery(value: unknown): string | null {
  if (typeof value !== 'string' || value.trim() === '') return null;
  const v = value.trim();
  const p = parseDevParams(v.startsWith('?') ? v : `?${v}`)?.seed;
  return p ? formatSeedQuery(p) : null;
}

/**
 * Export-Meta `seed`: der gerätelokale Schlüssel `settings.seedQuery` (kanonisch). Der Store pflegt ihn selbst – loadSeed
 * setzt ihn (auch beim Auto-Seed des ersten Starts und über den Chip in den Einstellungen), „Alles löschen“ und Import
 * setzen null („keine Testdaten“) – und er überlebt den Neustart für die Kaltstart-Messung. null, leer oder Unsinn → null,
 * ohne Rückfall: sonst trügen Messungen nach „Alles löschen“ oder Import noch die alten Testdaten. Nur wenn der Schlüssel
 * fehlt (Einstellungen ohne das Feld), gilt der in dieser Sitzung über HUD oder Adresse geladene Seed (lastSeedQuery).
 */
export function exportSeedQuery(settings: Readonly<{ seedQuery?: unknown }>): string | null {
  return settings.seedQuery === undefined ? lastSeed : normalizeSeedQuery(settings.seedQuery);
}

/** Seed-Schalter (HUD, nach Rückfrage): Parameter klemmen, Bestand ersetzen; liefert die geladenen Parameter. */
export async function applySeedSwitch(params: Partial<Record<DevSeedKey | DevExtraKey | 'profile', unknown>>, loadSeed: SeedLoader): Promise<DevSeedParams> {
  const p = clampSeedParams(params);
  await loadSeed(p);
  lastSeed = formatSeedQuery(p);
  return p;
}

/**
 * Dev-Parameter anwenden: erst HUD und Recorder (Messung läuft ab dem Laden), dann die Testdaten – in der Entwicklung
 * sofort, im Web-Export nur als `pendingSeed` (der Bestand bleibt unberührt, bis die Rückfrage bestätigt ist).
 */
export async function applyDevParams(params: DevParams, deps: SeedSwitchDeps, ctx: SeedSwitchContext): Promise<DevParamsOutcome> {
  if (!ctx.dev && !ctx.hudOn) return { blocked: true, seeded: null, pendingSeed: null, hud: null, record: null };
  if (params.hud !== null) await deps.setHud(params.hud);
  if (params.record !== null) deps.setRecorder(params.record);
  const flags = { blocked: false, hud: params.hud, record: params.record };
  if (params.seed && !ctx.dev) return { ...flags, seeded: null, pendingSeed: { ...params.seed } };
  const seeded = params.seed ? formatSeedQuery(await applySeedSwitch(params.seed, deps.loadSeed)) : null;
  return { ...flags, seeded, pendingSeed: null };
}

/**
 * Beim Start genau einmal je Sitzung (StoreBoot nach dem ersten Laden; ein zweiter Aufruf, etwa nach „Erneut versuchen“
 * oder einem Neu-Montieren, liefert null). `search` = readLocationSearch(); null bzw. ohne Dev-Parameter → null.
 */
export async function applyDevParamsOnce(search: string | null, deps: SeedSwitchDeps, ctx: SeedSwitchContext): Promise<DevParamsOutcome | null> {
  if (bootApplied) return null;
  bootApplied = true;
  const params = search === null ? null : parseDevParams(search);
  return params ? applyDevParams(params, deps, ctx) : null;
}

/** Nur für Tests: Einmal-Sperre und letzten Seed vergessen. */
export function resetSeedSwitchForTests(): void {
  bootApplied = false;
  lastSeed = null;
}
