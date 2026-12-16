// The probe report and the probe's texts on the page (r13-sip requirement 3): plain text to copy into the chat, without contents –
// device kind, iOS version, JS engine, the state the app was built from (EXPO_PUBLIC_COMMIT, the account menu's version line),
// per step result, time and error code, the placeholders (number, load time), whether the upload state was readable, the ping
// per direction (median and maximum) with the clocks' estimated offset, and the load test per part. Never a folder name, a file's
// text or a device id: the other devices are „anderes Gerät“ (numbered when there are several).
// Nachbesserung R13-SIP-B1: Robin's probe steps copy the report in step 8, after the page was left (step 5) and the apps were
// closed (step 7). So the page keeps each run's finished section (KeptReport: the text below, never a result with the other
// devices' ids) in the flag store PROBE_REPORT_FLAG; a probe without steps (refused, failed before them) never replaces one with
// them – H-107 (3) picks the sync folder on purpose after the probe.
// R13-SIP-B5: the flag outlives an app update, the header „App: …“ is the running build's – so each kept section carries the
// version line of the build it ran in and names it where it differs; a later probe without steps stands as „Letzter Versuch“
// (outcome, error, start) under the section it does not replace.

import { APP_NAME } from '../domain/appName';
import { clockOffset, PING_COUNT, PING_DURATION_MS, PING_INTERVAL_MS, pingDirections, placeholderStats, POLL_MS, PROBE_STEP_LABEL, type ProbeProgress, type ProbeResult, type TimeStats } from './folderProbe';
import { LOAD_PART_LABEL, type LoadPart, type LoadResult } from './loadProbe';

/** What the page knows of the device and the build. */
export interface ProbeFacts {
  /** The account menu's version line: „Shoji 1.0.0 (2) · Stand 1746014 · 1.11.2026“ (versionLine). */
  app: string;
  /** „iPad“, „iPhone“. */
  device: string;
  /** The iOS version. */
  os: string;
  /** „Hermes“ or another engine. */
  engine: string;
}

const decimal = (n: number, digits = 1) => n.toFixed(digits).replace('.', ',');
/** „6,0 s“ */
export const secondsText = (ms: number) => `${decimal(ms / 1000)} s`;
const msText = (ms: number) => (ms >= 10_000 ? secondsText(ms) : `${Math.round(ms)} ms`);
const sizeText = (n: number) => (n >= 1024 * 1024 ? `${decimal(n / 1024 / 1024)} MB` : n >= 1024 ? `${Math.round(n / 1024)} KB` : `${n} B`);
const durationText = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} min`;
};
const utcText = (ms: number) => `${new Date(ms).toISOString().slice(0, 16).replace('T', ' ')} UTC`;
const statsText = (label: string, s: TimeStats) => (s.median === undefined || s.max === undefined ? `${label} –` : `${label} Median ${secondsText(s.median)} · höchstens ${secondsText(s.max)}`);
const countsText = (codes: readonly string[]) => {
  const counts = new Map<string, number>();
  for (const c of codes) counts.set(c, (counts.get(c) ?? 0) + 1);
  return [...counts].map(([c, n]) => (n > 1 ? `${c} ×${n}` : c)).join(', ');
};

export const PROBE_REFUSED_TEXT: Record<NonNullable<ProbeResult['refusal']>, string> = {
  manifest: 'Im Ordner liegt manifest.json – das ist ein Sync-Ordner. Die Probe braucht einen eigenen, neuen Ordner.',
  'sync-data': 'Im Ordner liegen Sync-Daten (log, snapshot, devices oder assets). Die Probe braucht einen eigenen, neuen Ordner.',
};

function outcomeText(r: ProbeResult): string {
  if (r.outcome === 'refused') return `verweigert – ${PROBE_REFUSED_TEXT[r.refusal ?? 'manifest']}`;
  if (r.outcome === 'failed') return `Fehler ${r.error ?? 'io'}`;
  if (r.outcome === 'cancelled') return 'abgebrochen (Seite verlassen oder Schalter aus)';
  return 'fertig';
}

function uploadText(r: ProbeResult): string {
  const all = r.uploads.length;
  if (!all) return 'Upload-Stand: keine Datei geschrieben';
  const known = r.uploads.filter((u) => u !== 'unknown');
  const count = (s: string) => r.uploads.filter((u) => u === s).length;
  const verdict = known.length === all ? 'lesbar' : known.length === 0 ? 'nicht lesbar' : 'teilweise lesbar';
  return `Upload-Stand: ${verdict} (${known.length} von ${all} Dateien; hochgeladen ${count('uploaded')}, lädt hoch ${count('uploading')}, Fehler ${count('error')}, unbekannt ${count('unknown')})`;
}

function placeholderText(r: ProbeResult): string {
  const p = placeholderStats(r.placeholders);
  if (!p.total) return 'Platzhalter: keine';
  const parts = [`Platzhalter: ${p.total}`, `geladen ${p.count}`];
  if (p.count) parts.push(statsText('Ladezeit', p));
  if (p.missing) parts.push(`nicht angekommen ${p.missing}`);
  if (p.gone) parts.push(`vorher gelöscht ${p.gone}`);
  return parts.join(' · ');
}

function pingLines(r: ProbeResult): string[] {
  const head = `Ping (alle ${PING_INTERVAL_MS / 1000} s, ${PING_DURATION_MS / 60_000} min, Auflösung ${POLL_MS / 1000} s): ${r.pingsSent} von ${PING_COUNT} gesendet`;
  const incoming = pingDirections(r.sightings);
  const outgoing = pingDirections(r.acks);
  const peers = [...new Set([...incoming, ...outgoing].map((d) => d.peer))].sort();
  const lines = [head];
  if (!peers.length) lines.push('- kein anderes Gerät gesehen');
  peers.forEach((peer, i) => {
    const name = peers.length > 1 ? `anderes Gerät ${i + 1}` : 'anderes Gerät';
    const into = incoming.find((d) => d.peer === peer);
    const out = outgoing.find((d) => d.peer === peer);
    lines.push(into ? `- ${name} → dieses Gerät: ${into.count} Pings · ${statsText('sichtbar', into.visible)} · ${statsText('lesbar', into.readable)}` : `- ${name} → dieses Gerät: keine Pings gesehen`);
    lines.push(out ? `- dieses Gerät → ${name}: ${out.count} Pings bestätigt · ${statsText('sichtbar', out.visible)} · ${statsText('lesbar', out.readable)}` : `- dieses Gerät → ${name}: keine Bestätigung`);
    const offset = into && out ? clockOffset(into.visible, out.visible) : undefined;
    lines.push(
      offset === undefined
        ? '- Uhren als gleich angenommen; Abweichung nicht schätzbar (eine Richtung fehlt)'
        : `- Uhren als gleich angenommen; geschätzte Abweichung: ${name} geht ${secondsText(Math.abs(offset))} ${offset >= 0 ? 'vor' : 'nach'} (aus den Medianen beider Richtungen, gleich lange Wege angenommen)`,
    );
  });
  lines.push(`Fehler beim Ping: ${r.pingErrors.length ? countsText(r.pingErrors) : 'keine'}`);
  return lines;
}

function probeLines(r: ProbeResult): string[] {
  const lines = [`Probe: ${outcomeText(r)} · Beginn ${utcText(r.startedAt)} · Dauer ${durationText(r.endedAt - r.startedAt)}`];
  if (r.outcome === 'refused' || (r.outcome === 'failed' && !r.steps.length)) return lines;
  lines.push(`Ordner: ${r.inICloud ? 'in iCloud Drive' : 'nur auf diesem Gerät'}`);
  lines.push(`Schritte: ${r.steps.filter((s) => s.ok).length} von ${r.steps.length} ohne Fehler`);
  for (const s of r.steps) lines.push(`- ${PROBE_STEP_LABEL[s.step]}: ${s.ok ? 'ok' : `Fehler ${s.error}`} · ${msText(s.ms)}`);
  lines.push(uploadText(r), placeholderText(r), ...pingLines(r), `Aufräumen: ${r.cleanup === undefined ? 'ok' : `Fehler ${r.cleanup}`}`);
  return lines;
}

/** Why the load test ran only in memory although a probe folder was held (R13-SIP-B3). */
function memoryReasonText(reason: string): string {
  if (reason === 'manifest') return 'im Probe-Ordner liegt jetzt manifest.json';
  if (reason === 'sync-data') return 'im Probe-Ordner liegen jetzt Sync-Daten';
  return `Probe-Ordner nicht lesbar: ${reason}`;
}

function loadLines(r: LoadResult): string[] {
  const failed = r.parts.filter((p) => !p.ok).length;
  const where = r.where === 'folder' ? 'im Probe-Ordner' : r.memoryReason ? `nur im Speicher (${memoryReasonText(r.memoryReason)})` : 'nur im Speicher';
  const lines = [`Lasttest: ${failed ? `${failed} von ${r.parts.length} Teilen mit Fehler` : 'fertig'} · ${where} · gesamt ${secondsText(r.endedAt - r.startedAt)}`];
  for (const p of r.parts) lines.push(`- ${LOAD_PART_LABEL[p.part]}: ${p.ok ? 'ok' : `Fehler ${p.error}`} · ${msText(p.ms)}${p.size !== undefined ? ` · ${p.part === 'stock' ? `${p.size} Zeilen` : sizeText(p.size)}` : ''}`);
  lines.push(`Aufräumen: ${r.cleanup === undefined ? 'ok' : `Fehler ${r.cleanup}`}`);
  return lines;
}

/** The report to copy: plain text, no contents. */
export function probeReport(facts: ProbeFacts, probe?: ProbeResult, load?: LoadResult): string {
  return probeReportText(facts, probe && probeLines(probe), load && loadLines(load));
}

/** The report from the sections of the runs (probeLines, loadLines – as kept); the device's facts as they are now. */
export function probeReportText(facts: ProbeFacts, probe?: readonly string[], load?: readonly string[]): string {
  return [
    `Probe-Bericht · ${APP_NAME}`,
    `App: ${facts.app}`,
    `Gerät: ${facts.device} · iOS ${facts.os} · ${facts.engine}`,
    '',
    ...(probe ?? ['Probe: nicht gelaufen']),
    '',
    ...(load ?? ['Lasttest: nicht gelaufen']),
  ].join('\n');
}

// ------------------------------------------------------------------------------------- kept for the report (R13-SIP-B1)

/** The repository's flag with the kept sections (a key of this device: never exported, never synced). */
export const PROBE_REPORT_FLAG = 'sync.probeReport';

/** A later probe without steps, kept with the section it does not replace (R13-SIP-B5): its head line names outcome and error. */
export interface KeptAttempt {
  line: string;
  summary: string;
  /** The version line of the build it ran in. */
  app?: string;
}

/** A run's part of the report as kept over leaving the page and a restart: its section and its line on the page. */
export interface KeptPart {
  lines: string[];
  summary: string;
  /** A probe without steps (refused, failed before them): it never replaces a kept probe with steps. */
  weak?: true;
  /**
   * R13-SIP-B5: the version line of the build the run ran in – the flag outlives an update (a new IPA), so the report names it
   * wherever it is not the running build's („Fassung dieses Laufs“); missing in a flag kept before (then „unbekannt“).
   */
  app?: string;
  attempt?: KeptAttempt;
}

export interface KeptReport {
  probe?: KeptPart;
  load?: KeptPart;
  /** Which ran last: its line stands under the buttons when the page opens again. */
  last?: 'probe' | 'load';
}

/** `app` = the running build's version line (ProbeFacts.app), kept with the part (R13-SIP-B5). */
export function keptProbePart(r: ProbeResult, app: string): KeptPart {
  return { lines: probeLines(r), summary: probeSummaryText(r), app, ...(r.steps.length ? {} : { weak: true as const }) };
}

export function keptLoadPart(r: LoadResult, app: string): KeptPart {
  return { lines: loadLines(r), summary: loadSummaryText(r), app };
}

/**
 * `kept` with the new part of a run. A weak probe never replaces one with steps; R13-SIP-B5: it is kept with it as the last
 * attempt (its head line with the error, its build) and its line is the one the page opens with.
 */
export function keepPart(kept: KeptReport, kind: 'probe' | 'load', part: KeptPart): KeptReport {
  const before = kept[kind];
  if (part.weak && before && !before.weak) {
    const attempt: KeptAttempt = { line: part.lines[0] ?? '', summary: part.summary, ...(part.app !== undefined ? { app: part.app } : {}) };
    return { ...kept, [kind]: { ...before, attempt }, last: kind };
  }
  return { ...kept, [kind]: part, last: kind };
}

/** The line under the buttons when the page opens: the last run's. */
export function keptSummary(kept: KeptReport): string | undefined {
  const part = kept.last ? kept[kept.last] : undefined;
  return part?.attempt?.summary ?? part?.summary;
}

/** A kept section as the report shows it: the build it ran in where that is not `app` (the running one), the last attempt. */
function keptLines(part: KeptPart | undefined, app: string): string[] | undefined {
  if (!part) return undefined;
  const [head = '', ...rest] = part.lines;
  const lines = [head, ...(part.app === app ? [] : [`Fassung dieses Laufs: ${part.app ?? 'unbekannt'}`]), ...rest];
  const a = part.attempt;
  if (a) lines.push(`Letzter Versuch: ${a.line.replace(/^Probe: /, '')}`, ...(a.app === app ? [] : [`Fassung des Versuchs: ${a.app ?? 'unbekannt'}`]));
  return lines;
}

export function keptReportText(facts: ProbeFacts, kept: KeptReport): string {
  return probeReportText(facts, keptLines(kept.probe, facts.app), keptLines(kept.load, facts.app));
}

const isText = (x: unknown): x is string => typeof x === 'string';

function keptAttemptOf(x: unknown): KeptAttempt | undefined {
  if (!x || typeof x !== 'object') return undefined;
  const { line, summary, app } = x as Record<string, unknown>;
  if (!isText(line) || !isText(summary)) return undefined;
  return { line, summary, ...(isText(app) ? { app } : {}) };
}

function keptPartOf(x: unknown): KeptPart | undefined {
  if (!x || typeof x !== 'object') return undefined;
  const { lines, summary, weak, app, attempt } = x as Record<string, unknown>;
  if (!Array.isArray(lines) || !lines.every(isText) || !isText(summary)) return undefined;
  const a = keptAttemptOf(attempt);
  return { lines: lines as string[], summary, ...(weak === true ? { weak: true as const } : {}), ...(isText(app) ? { app } : {}), ...(a ? { attempt: a } : {}) };
}

/** The flag's value; anything unreadable is nothing kept (never throws). */
export function parseKeptReport(raw: string | undefined): KeptReport {
  if (!raw) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {};
  }
  if (!parsed || typeof parsed !== 'object') return {};
  const o = parsed as Record<string, unknown>;
  const probe = keptPartOf(o.probe);
  const load = keptPartOf(o.load);
  const last = o.last === 'probe' && probe ? 'probe' : o.last === 'load' && load ? 'load' : undefined;
  return { ...(probe ? { probe } : {}), ...(load ? { load } : {}), ...(last ? { last } : {}) };
}

/** The line under the buttons while the probe runs. */
export function probeProgressText(p: ProbeProgress): string {
  switch (p.phase) {
    case 'steps':
      return 'Probe läuft: Schreiben, Lesen, Ersetzen, Auflisten, Löschen …';
    case 'ping':
      return `Ping ${p.sent} von ${p.total} · ${p.seen} vom anderen Gerät gesehen – Bildschirm anlassen`;
    case 'load':
      return `Wartet auf ${p.pending} Platzhalter …`;
    case 'cleanup':
      return 'Räumt auf …';
  }
}

/** The line under the buttons after the probe. */
export function probeSummaryText(r: ProbeResult): string {
  if (r.outcome === 'refused') return PROBE_REFUSED_TEXT[r.refusal ?? 'manifest'];
  if (r.outcome === 'failed' && !r.steps.length) return `Probe gescheitert (${r.error ?? 'io'}).`;
  const ok = r.steps.filter((s) => s.ok).length;
  const head = r.outcome === 'cancelled' ? 'Probe abgebrochen' : r.outcome === 'failed' ? `Probe mit Fehler (${r.error ?? 'io'})` : 'Probe fertig';
  return `${head}: ${ok} von ${r.steps.length} Schritten ohne Fehler, ${r.pingsSent} Pings gesendet, ${r.sightings.length} vom anderen Gerät gesehen.`;
}

/** The line under the buttons while the load test runs, and after it. */
export function loadProgressText(part: LoadPart): string {
  return `Lasttest läuft: ${LOAD_PART_LABEL[part]} …`;
}

export function loadSummaryText(r: LoadResult): string {
  const failed = r.parts.filter((p) => !p.ok).length;
  const head = failed ? `Lasttest: ${failed} von ${r.parts.length} Teilen mit Fehler (${secondsText(r.endedAt - r.startedAt)}).` : `Lasttest fertig: ${r.parts.length} Teile ohne Fehler in ${secondsText(r.endedAt - r.startedAt)}.`;
  return r.memoryReason ? `${head} Nur im Speicher – ${memoryReasonText(r.memoryReason)}.` : head;
}
