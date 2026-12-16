// Render- und View-Zähler (Plan §4.2 Zeilen 4 und 6, §10.1 Zeilen 5 und 8, §0 C; Befunde render-zaehler, views-zaehler):
//   useRenderProbe(name)        – zählt Renders je Komponente in zwei Fenstern, beide nur bei eingeschalteter Messung
//                                 (perfProbe setzt sie per scheduleOnRN): „Lift“ von probeDragStart bis zum montierten
//                                 Ghost (probeGhostReady, Ende des Lift-Commits: Ghost, pinnedRow, Platzhalter) und
//                                 „Ziehen“ danach bis probeDragEnd. Ziel für das Ziehen: 0 je Frame, Renders nur bei
//                                 Zielwechsel und Fensterwechsel. Funktioniert auch im Release, wo <Profiler> schweigt.
//   useMountProbe(name, views)  – zählt montierte Animated.Views über einen Effekt (mount +views, unmount −views); gemeldet
//                                 wird das Maximum während des Drags (Ziel ≤ 300, Plan §0 C: Kasterl + Zeilen/Zellen).
//                                 Nur in Komponenten, die je Instanz eine feste Zahl Animated.Views montieren (siehe
//                                 unten), nicht in Containern wie Board oder Calendar. Läuft immer mit, damit der Stand beim
//                                 Einschalten des HUD stimmt; Kosten nur beim Montieren, nie je Frame.
//   probeViewAnimStart/End,     – Worklets für gleichzeitig federnde Views (Ziel ≤ 50), Zähler und Maximum in perfProbe;
//   probeAnimStart/End            je View einmal gezählt, auch wenn mehrere Achsen federn. Jeder Start löst zugleich den
//                                 offenen Zielwechsel auf (erste Nachbarbewegung): Board über Card und WeekRow, Handy über
//                                 reflowTo (useMobileDrag) in MobileCard, Section, GapSlot und TrailingShift – das Handy
//                                 braucht dafür kein probeDeltasApplied mehr; das bleibt dem Kalender-Geist (useCalendarDrag).
// Mount-Liste (Animated.Views je Instanz): Board – Card, CellBackground, WeekRow; Handy – MobileCard, Section (MobilePage,
// 4 bzw. 5 bei leerer Liste), GapSlot (Platzhalter in der Lücke, ersetzt die frühere Einfügelinie); Kalender – Block,
// TrayChip, HoverWash, SnapGhost (nur Stundenraster), TargetMarks (Umriss und Landeplatz, nur Zeitbereiche und nur die Spalten
// der sichtbaren Seite, r12fs/fs3) (DayColumn). Feste Einzel-Views (DragLayer 2, Board-Spacer, Pager-Spur, WeekEdge,
// TrailingShift je Seite) fallen unter die Grenze nicht ins Gewicht und zählen nicht.
// Render-Liste (useRenderProbe; brought up to date in r12c/p15-mess – every component that an acceptance check counts carries
// the probe, new ones in their own package): board – Board, Card, WeekRow, CellBackground, AddField, SlotFrame, FreeBand (r12fs/fs2),
// CurrentWeekCorner, CardNoteLine (r13-g32), CardView (r13-g19, general window only: scope 'window'); shell – Topbar, DragLayer; screens – BoardScreen, CalendarScreen (r12c/p15a: useRoutedSelection); details – Inspector, InspectorOverlay, DetailsSide (r12c/p15-mess), DocumentChips (r12c/p16b1), RepeatEditor and DatePicker (r13-g26); document chip drag –
// DocChipDragLayer, DocChipGhost, DocChipPill (r12c/p16b2: its own windows „docchip-drag“ and „docchip-drop“), DocTakeLayer (Shift-drop); phone –
// MobileBoard, MobilePage, Section, SubSection, MobileCard, GapSlot, DeleteBar; calendar – Calendar, DayColumn, Block,
// TrayChip. GapSlot rendert beim Lift als Verbraucher
// von LiftedCardContext mit (Platzhalter-Inhalt) – das gehört in „Renders Lift“. TrailingShift zählt nicht eigens: es hat
// keinen eigenen Zustand und rendert nur mit MobilePage (neue children), seine Bewegung läuft über reflowTo.
// Fenstergrenze: nur probeGhostReady (DragLayer) trennt „Lift“ von „Ziehen“. Kam im Drag keine Ghost-Meldung, ist das
// Ziehen nicht gemessen (renders = null, HUD „–“, nie 0) und alle Renders des Drags stehen unter „Lift“.
// Hinweis: die Render-Zahlen gelten auch im Dev-Build (die Wurzel setzt kein <StrictMode>, weder src/ noch expo-router oder
// die AppRegistry – es wird nicht doppelt gerendert). Teurer ist dort nur jeder Render (React-Dev-Prüfungen); für Gate A
// zählen Zeiten aus dem `--no-dev`-Lauf.
//
// General measuring window (r12c/p15-mess, LEISTUNG-2): probeWindowStart(label) … probeWindowStop() counts the renders per
// useRenderProbe name independently of a drag – for acceptance checks outside a gesture (light/dark switch, a tap, a change
// of selection, autosave, the end of a gesture). It only opens while the measurement is on (setPerfEnabled, reported through
// onEnabledChange of the probe extension); switched off, an open window is discarded and nothing is counted. It runs beside
// the drag windows: a render inside both counts in both, the drag windows ("Lift", "Ziehen") stay exactly as described above.
// Cost outside a measurement: the same single flag check per render as before (`counting`). Web: while the measurement is on,
// `window.__appRenderWindow` with start(label)/stop() exposes the window to the scripts in tests/perf/tools/
// (renderWindowAccess.web.ts). The names are string literals, so the production export reports them unminified.
// Plausibility rule (Auftrag runde12-los-c, Gemeinsame Regeln): a 0 only counts next to a counter case > 0 in the same run.

import { useEffect } from 'react';

import { probeAnimEnd, probeAnimStart, probeViewAnimEnd, probeViewAnimStart, registerProbeExtension } from './perfProbe';
import { exposeRenderWindow, type RenderWindowAccess } from './renderWindowAccess';

export { probeAnimEnd, probeAnimStart, probeViewAnimEnd, probeViewAnimStart };

type CountWindow = 'idle' | 'lift' | 'drag';

const rendersLift = new Map<string, number>();
const rendersDrag = new Map<string, number>();
const mounted = new Map<string, number>();
let mountedTotal = 0;
let mountedMax = 0;
let countWindow: CountWindow = 'idle';
/** Ghost-Meldung im laufenden bzw. letzten Drag – erst sie trennt das Fenster „Ziehen“ vom Lift-Commit. */
let ghostSeen = false;
let rendersUsed = false;
let mountsUsed = false;
/** Measurement on (setPerfEnabled) – only then does the general window open. */
let measuring = false;
/** Label of the open general window; null = closed. */
let windowLabel: string | null = null;
const rendersWindow = new Map<string, number>();
/**
 * r14-gl1 (Auftrag runde14-1.1-grundlagen Paket GL1, Abnahme „Renders je Element-ID“): the renders of the general window per name and
 * key (the element id of a card) – only for probes that pass a key; the window's counts per name stay as they were.
 */
const rendersWindowKeyed = new Map<string, Map<string, number>>();
/** The keyed counts of the window closed last (probeWindowKeyed). */
let lastKeyed: Record<string, Record<string, number>> = {};
/** A drag window or the general window is open – the one check a render pays outside a measurement. */
let counting = false;

function updateCounting(): void {
  counting = countWindow !== 'idle' || windowLabel !== null;
}

function setCountWindow(next: CountWindow): void {
  countWindow = next;
  updateCounting();
}

function countRender(name: string): void {
  rendersUsed = true;
  if (!counting) return;
  if (windowLabel !== null) rendersWindow.set(name, (rendersWindow.get(name) ?? 0) + 1);
  if (countWindow === 'idle') return;
  const map = countWindow === 'lift' ? rendersLift : rendersDrag;
  map.set(name, (map.get(name) ?? 0) + 1);
}

/**
 * Opens the general render window under `label` (a running one restarts with empty counts). Returns false while the
 * measurement is off – the window stays closed and nothing is counted.
 */
export function probeWindowStart(label: string): boolean {
  if (!measuring) return false;
  rendersWindow.clear();
  rendersWindowKeyed.clear();
  windowLabel = label;
  updateCounting();
  return true;
}

/** Closes the general window: renders per probe name since probeWindowStart, sorted by name; empty if none was open. */
export function probeWindowStop(): Record<string, number> {
  const out: Record<string, number> = {};
  for (const k of [...rendersWindow.keys()].sort()) out[k] = rendersWindow.get(k) ?? 0;
  rendersWindow.clear();
  lastKeyed = {};
  for (const [name, m] of rendersWindowKeyed) lastKeyed[name] = Object.fromEntries(m);
  rendersWindowKeyed.clear();
  windowLabel = null;
  updateCounting();
  return out;
}

const windowAccess: RenderWindowAccess = { start: probeWindowStart, stop: probeWindowStop, keyed: probeWindowKeyed };

function countMount(name: string, delta: number): void {
  mountsUsed = true;
  const n = Math.max(0, (mounted.get(name) ?? 0) + delta);
  if (n === 0) mounted.delete(name);
  else mounted.set(name, n);
  mountedTotal = Math.max(0, mountedTotal + delta);
  if (countWindow !== 'idle' && mountedTotal > mountedMax) mountedMax = mountedTotal;
}

/**
 * Where a probe counts: 'all' in the drag windows and the general window; 'window' only in the general window (r13-g19: CardView
 * renders inside Card and MobileCard – counting it in a drag would raise the drag windows' totals against every earlier raw file).
 */
export type ProbeScope = 'all' | 'window';

function countKeyed(name: string, key: string): void {
  let m = rendersWindowKeyed.get(name);
  if (!m) rendersWindowKeyed.set(name, (m = new Map()));
  m.set(key, (m.get(key) ?? 0) + 1);
}

/**
 * First line of a component body; counts only inside a measured drag or an open general window (measurement on). `key` (r14-gl1):
 * the general window counts this render under it as well – which card rendered (probeWindowKeyed); one check while no window is open.
 */
export function useRenderProbe(name: string, scope: ProbeScope = 'all', key?: string): void {
  if (scope === 'all') countRender(name);
  else if (windowLabel !== null) rendersWindow.set(name, (rendersWindow.get(name) ?? 0) + 1);
  if (key !== undefined && windowLabel !== null) countKeyed(name, key);
}

/** r14-gl1: renders per name and key of the general window closed last (only probes with a key); empty before the first window. */
export function probeWindowKeyed(): Record<string, Record<string, number>> {
  return lastKeyed;
}

/**
 * Counts work done outside a render under a probe name, in the same windows as the renders (r13-z0, R13-Z0-B3: the web's resting
 * layer of the pinboard's connections draws outside React – each write of its drawing counts as one).
 */
export function countProbe(name: string): void {
  countRender(name);
}

/**
 * In Komponenten, die je Instanz `views` Animated.Views montieren (Mount-Liste im Kopfkommentar; Default 1).
 * Getrennt von useRenderProbe: Container (Board, MobileBoard, Calendar, Topbar) zählen Renders, aber keine Views.
 */
export function useMountProbe(name: string, views = 1): void {
  useEffect(() => {
    const n = Number.isFinite(views) && views > 0 ? Math.round(views) : 0;
    countMount(name, n);
    return () => countMount(name, -n);
  }, [name, views]);
}

/** Aktueller Stand der montierten Animated.Views (HUD-Anzeige außerhalb eines Drags). */
export function mountedSnapshot(): { total: number; byName: Record<string, number> } {
  const byName: Record<string, number> = {};
  for (const k of [...mounted.keys()].sort()) byName[k] = mounted.get(k) ?? 0;
  return { total: mountedTotal, byName };
}

registerProbeExtension({
  onDragBegin() {
    rendersLift.clear();
    rendersDrag.clear();
    mountedMax = mountedTotal;
    ghostSeen = false;
    setCountWindow('lift');
  },
  onGhostReady() {
    if (countWindow !== 'lift') return;
    setCountWindow('drag');
    ghostSeen = true;
  },
  onDragEnd() {
    setCountWindow('idle');
  },
  onEnabledChange(on) {
    measuring = on;
    if (!on && windowLabel !== null) probeWindowStop(); // switched off: an open window is discarded, nothing more counts
    exposeRenderWindow(on ? windowAccess : null);
  },
  contribute(raw) {
    raw.rendersLift = rendersUsed ? Object.fromEntries(rendersLift) : null;
    // ohne Ghost-Meldung blieb das Fenster auf „Lift“: ein leeres „Ziehen“ wäre eine falsche 0 (Gate A Schritt 1)
    raw.renders = rendersUsed && ghostSeen ? Object.fromEntries(rendersDrag) : null;
    raw.mountedMax = mountsUsed ? mountedMax : null;
  },
});
