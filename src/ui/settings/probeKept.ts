// The probe's report kept for „Probe-Bericht kopieren“ (r13-sip, Nachbesserung R13-SIP-B1): Robin's probe steps copy the report in
// step 8 – after the page was left (step 5) and both apps were closed (step 7). So SyncProbe keeps the finished sections of the
// last probe and the last load test (core/sync/probeReport.ts KeptReport: report text without contents, G3) in memory for the
// session and in the repository's flag store (PROBE_REPORT_FLAG) over a restart. A flag of this device: never exported, never
// synced; a rebuild of the data set („Alles löschen“, import) clears it with the other flags – the probe steps do neither.
// The flag is read once per session; a run's part is kept only after that read, so it never overwrites the other kept part.
// Without a repository (component tests of other pages) or when a read or write fails: memory only.

import { type KeptPart, type KeptReport, keepPart, parseKeptReport, PROBE_REPORT_FLAG } from '@/core/sync/probeReport';
import { getRepository } from '@/ui/state/appStore';

let memory: KeptReport = {};
let reading: Promise<void> | null = null;

function readOnce(): Promise<void> {
  let raw: Promise<string | undefined>;
  try {
    raw = getRepository().readFlag(PROBE_REPORT_FLAG);
  } catch {
    return Promise.resolve();
  }
  return raw.then(
    (value) => void (memory = parseKeptReport(value)),
    () => undefined,
  );
}

/** What is kept now (memory; before the first read of this session empty). */
export function peekKeptProbe(): KeptReport {
  return memory;
}

/** What is kept, once the flag of this session has been read. */
export async function keptProbe(): Promise<KeptReport> {
  if (!reading) reading = readOnce();
  await reading;
  return memory;
}

/** Keeps a run's part (keepPart: a probe without steps never replaces one with them, it stands as its last attempt) and writes the flag. */
export async function keepProbePart(kind: 'probe' | 'load', part: KeptPart): Promise<KeptReport> {
  const before = await keptProbe();
  const next = keepPart(before, kind, part);
  if (next === before) return before;
  memory = next;
  try {
    await getRepository()
      .writeFlag(PROBE_REPORT_FLAG, JSON.stringify(next))
      .catch(() => undefined);
  } catch {
    // no repository: memory holds it for the session
  }
  return next;
}

/** Tests only: a restart – memory and the read of this session are gone, the flag store stays. */
export function resetKeptProbeForTests(): void {
  memory = {};
  reading = null;
}
