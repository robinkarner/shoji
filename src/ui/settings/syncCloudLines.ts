// r13-sic2 (requirements 2 and 3): the lines under the state of the page „Sync & Geräte“ for a store kept in step by iCloud – gaps,
// devices gone on without, conflicts and copies, an upload error. Pure (no React), so the real state word and these lines are
// tested together (tests/unit/syncIcloudStates.test.ts).

import { incompleteText, UPLOAD_ERROR_TEXT } from '@/core/sync/syncReport';
import type { SyncCloudState } from '@/ui/state/syncStore';

export interface CloudLine {
  key: string;
  text: string;
  bad?: boolean;
}

/**
 * The lines for `cloud`; `stateLabel` is the state word above them. R13-SIC2-B6: a line that says the same as the state word
 * („Unvollständig: Gerät PC (2 Dateien)“ for the first gap) is left out – gaps of other devices and „Ohne Gerät … weiter“ stay.
 */
export function syncCloudLines(cloud: SyncCloudState | undefined, stateLabel: string): CloudLine[] {
  if (!cloud) return [];
  const out: CloudLine[] = [];
  for (const w of cloud.waits) {
    if (w.kind === 'incomplete') out.push({ key: `gap-${w.deviceId}`, text: incompleteText(w.name, w.files) });
    else if (w.free) out.push({ key: `free-${w.deviceId}`, text: `Ohne Gerät „${w.name}“ weiter – seine fehlenden Dateien (${w.files}) kommen, sobald sie da sind.` });
  }
  const s = cloud.summary;
  if (s?.uploadError) out.push({ key: 'upload-error', text: UPLOAD_ERROR_TEXT[s.uploadError], bad: s.uploadError === 'quota' || s.uploadError === 'unavailable' });
  if (s && s.conflictVersions + s.copies + s.manifestCopies > 0) {
    const parts = [s.conflictVersions ? `${s.conflictVersions} Konfliktversion${s.conflictVersions === 1 ? '' : 'en'}` : '', s.copies ? `${s.copies} ${s.copies === 1 ? 'Kopie' : 'Kopien'}` : '', s.manifestCopies ? `${s.manifestCopies} Kopie${s.manifestCopies === 1 ? '' : 'n'} des Manifests` : '']
      .filter(Boolean)
      .join(', ');
    out.push({ key: 'copies', text: `Im Ordner: ${parts} – nichts geht verloren; jedes Gerät führt seine eigenen zusammen.` });
  }
  return out.filter((l) => l.text !== stateLabel);
}
