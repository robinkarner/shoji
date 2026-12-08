// Kalender-Tastatur (KAL-07, Plan §3.1 Tastatur-Zeile, §6.4): ← / → blättern um die Schrittweite der Ansicht (Woche, 3 Tage
// oder Tag), T springt zu heute, 1 / 3 / 7 wählen Tag / 3 Tage / Woche – in jedem Format (r14-ka1, E14; bis dahin am Handy nur
// Tag und 3 Tage; wie der Schalter im Kalenderkopf).
//
// Schlanker Modul-Store ohne React: der Kalender meldet sich mit seinen Aktionen an (subscribeCalendarCommands, im Effekt –
// die Abmeldung ist der Rückgabewert), der Tastatur-Hörer (useKeyboardShortcuts.web.ts) übersetzt den Tastendruck mit
// calendarKeyboardCommand und schickt ihn mit emitCalendarCommand an den zuletzt angemeldeten Kalender. Kein Zustand im Store,
// kein Render: ein Befehl ruft dieselben Funktionen wie die Knöpfe ‹ Heute › und der Ansichts-Schalter. Gehaltene Pfeile
// blättern höchstens alle CALENDAR_REPEAT_MS (acceptStepKey).
// Enter, Entf, Esc und Strg/Cmd+Z/Y bleiben in keyboardCommand (appStore); welche Elemente sie im Kalender treffen, entscheidet
// der Hörer (sichtbarer Block statt bloßer Auswahl).

import type { KeyLike } from '@/ui/state/appStore';

/** Ansicht des Kalenders (Schalter im Kopf). */
export type CalendarView = 'week' | '3day' | 'day';

/**
 * Grundansicht der Route (CalendarProps.mode): 'day' am Handy (wählbar Tag | 3 Tage), 'week' ab Tablet-Breite
 * (wählbar Tag | 3 Tage | Woche).
 */
export type CalendarRouteMode = 'week' | 'day';

/**
 * `editRanges` (r13-gk2, r13-gk3): the list „Zeitbereiche bearbeiten“ – the last row of the menu „Ansicht“ in every width
 * (SPEZ §3.2); the list is the calendar's.
 */
export type CalendarCommand = { kind: 'step'; dir: -1 | 1 } | { kind: 'today' } | { kind: 'view'; view: CalendarView } | { kind: 'editRanges' };

/** Was ein angemeldeter Kalender ausführt; dieselben Aktionen wie ‹ Heute › und der Ansichts-Schalter. */
export interface CalendarCommandTarget {
  mode: CalendarRouteMode;
  step(dir: -1 | 1): void;
  today(): void;
  setView(view: CalendarView): void;
  /** Opens the list of the time ranges (r13-gk2); a target without it leaves the command undone. */
  editRanges?(): void;
}

/**
 * Wählbare Ansichten je Grundansicht – Reihenfolge wie im Schalter. r14-ka1 (E14, Robin N235 Frage 1 „Woche“): Tag | 3 Tage |
 * Woche in every format, the phone too. Überholt durch E14: am Handy nur Tag und 3 Tage (7 ohne Wirkung).
 */
export function calendarViewsFor(_mode: CalendarRouteMode): readonly CalendarView[] {
  return ALL_VIEWS;
}

const ALL_VIEWS: readonly CalendarView[] = ['day', '3day', 'week'];

const DIGIT_VIEWS: Readonly<Record<string, CalendarView>> = { '1': 'day', '3': '3day', '7': 'week' };

/**
 * Tastenbelegung des Kalenders (rein, in Vitest geprüft): ← / → (ohne Umschalt-, Strg-, Cmd- oder Alt-Taste; gehalten blättert
 * es weiter), T (auch mit Feststelltaste, nicht Umschalt+T), 1 / 3 / 7. Strg/Cmd+Umschalt+Pfeil bleibt dem Verschieben
 * (keyboardCommand), Alt+Pfeil dem Browser (zurück/vor). Gehaltene Buchstaben und Ziffern wiederholen nichts.
 */
export function calendarKeyboardCommand(ev: KeyLike, mode: CalendarRouteMode): CalendarCommand | undefined {
  if (ev.ctrlKey || ev.metaKey || ev.altKey || ev.shiftKey) return undefined;
  if (ev.key === 'ArrowLeft') return { kind: 'step', dir: -1 };
  if (ev.key === 'ArrowRight') return { kind: 'step', dir: 1 };
  if (ev.repeat) return undefined;
  if (ev.key === 't' || ev.key === 'T') return { kind: 'today' };
  const view = DIGIT_VIEWS[ev.key];
  if (view && calendarViewsFor(mode).includes(view)) return { kind: 'view', view };
  return undefined;
}

/**
 * Kürzester Abstand zweier Schritte aus der Tastenwiederholung (gehaltenes ← / →): die Wiederholung des Systems kommt alle
 * ≈ 30 ms, so schnell landet weder die Seiten-Feder noch der Render des neuen Ankers (gemessen: Abstände unter 100 ms
 * verloren Schritte, die Anzeige sprang 44 → 46 → 49 → 50). Gut 6 Seiten je Sekunde bleiben lesbar; einzelne Drücke gelten
 * immer sofort.
 */
export const CALENDAR_REPEAT_MS = 150;

/**
 * Zählt dieser Druck als Schritt? `repeat` = Tastenwiederholung, `lastAt` = Zeitstempel des zuletzt ausgeführten Schritts
 * (undefined: noch keiner), `now` = Zeitstempel dieses Drucks (KeyboardEvent.timeStamp, ms).
 */
export function acceptStepKey(repeat: boolean, lastAt: number | undefined, now: number): boolean {
  if (!repeat || lastAt === undefined) return true;
  return now - lastAt >= CALENDAR_REPEAT_MS;
}

// ── Modul-Store ──

interface CommandState {
  targets: CalendarCommandTarget[];
}

/** Ein Stapel je Seite, auch über Fast Refresh hinweg (ein neu geladenes Modul sähe sonst den montierten Kalender nicht). */
function commandState(): CommandState {
  const g = globalThis as unknown as { __appCalendarCommands?: CommandState };
  if (!g.__appCalendarCommands) g.__appCalendarCommands = { targets: [] };
  return g.__appCalendarCommands;
}

/**
 * Kalender anmelden; Rückgabe meldet ihn wieder ab (passt direkt als Aufräumfunktion eines Effekts). Mehrere Anmeldungen: der
 * zuletzt angemeldete Kalender bekommt die Befehle.
 */
export function subscribeCalendarCommands(target: CalendarCommandTarget): () => void {
  const state = commandState();
  // eigene Hülle: dasselbe Objekt zweimal angemeldet bleibt zweimal abmeldbar
  const entry: CalendarCommandTarget = {
    mode: target.mode,
    step: (dir) => target.step(dir),
    today: () => target.today(),
    setView: (view) => target.setView(view),
    editRanges: target.editRanges ? () => target.editRanges?.() : undefined,
  };
  state.targets.push(entry);
  return () => {
    const i = state.targets.indexOf(entry);
    if (i >= 0) state.targets.splice(i, 1);
  };
}

/** Grundansicht des angemeldeten Kalenders (undefined: keiner angemeldet). */
export function calendarCommandMode(): CalendarRouteMode | undefined {
  const { targets } = commandState();
  return targets[targets.length - 1]?.mode;
}

/** Zahl der angemeldeten Kalender (Tests, Diagnose). */
export function calendarCommandSubscribers(): number {
  return commandState().targets.length;
}

/**
 * Befehl an den zuletzt angemeldeten Kalender. false: kein Kalender angemeldet oder die Ansicht ist dort nicht wählbar (der
 * Tastendruck bleibt dann unbehandelt).
 */
export function emitCalendarCommand(cmd: CalendarCommand): boolean {
  const { targets } = commandState();
  const target = targets[targets.length - 1];
  if (!target) return false;
  switch (cmd.kind) {
    case 'step':
      target.step(cmd.dir);
      return true;
    case 'today':
      target.today();
      return true;
    case 'view':
      if (!calendarViewsFor(target.mode).includes(cmd.view)) return false;
      target.setView(cmd.view);
      return true;
    case 'editRanges':
      if (!target.editRanges) return false;
      target.editRanges();
      return true;
  }
}
