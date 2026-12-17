// This device's own data when it meets a sync target that holds a state already (r13-sr1, Auftrag runde13-release-1.0 Paket SR1
// requirements 5 and 6, P-SR1-3 to P-SR1-6):
// - „Eigene Daten“ are only items, documents, pinboard cards, pictures, or a column resp. time range list that differs from the
//   defaults (core/domain/defaults.ts), compared without ids and time stamps (`hasOwnData`, defaultLists.ts).
// - What the first-sync choice preselects (`firstSyncPreset`): „Zusammenführen“ with own data, „Stand aus dem Ordner übernehmen“
//   with only the defaults – and also when the device was bound to another workspace before (P-SR1-5); after a mass removal the
//   device follows the other one unless it has changes of its own not yet sent.
// - „Zusammenführen“ (`mergeOwnIntoFolder`): the folder's state is the base, this device's own state comes in over the import's
//   „Zusammenführen“ (planImport … 'merge': by id the younger wins, a differing text keeps a conflict copy, nothing doubled; the
//   device's unchanged default columns and time ranges never come in – defaultLists.ts, rule 'join': what lies in them moves to
//   the folder's records, an item in a time range only to one at the same time of day, else it keeps its day without a range).
// Pure TypeScript, deterministic: ids, labels and the time come from the caller.

import type { Settings } from '../domain/types';
import type { ExportBundle } from '../store/repository';
import { RECORD_ENTITIES, SYNC_LIST_OF, type SyncData } from '../sync/schema';
import { isDefaultColumnList, isDefaultTimeRangeList, withoutUnchangedDefaults } from './defaultLists';
import { type ImportDeps, type ImportFit, type ImportStats, planImport } from './importModes';

/** Records of a data set as the import and the sync both see them: the record lists (settings apart). */
type Lists = Pick<SyncData, 'columns' | 'timeRanges' | 'items' | 'documents' | 'canvasCards' | 'assets'>;

/** Requirement 5: this device has data of its own – a choice between both states means something. */
export function hasOwnData(data: Lists): boolean {
  return (
    data.items.length > 0 ||
    data.documents.length > 0 ||
    data.canvasCards.length > 0 ||
    data.assets.length > 0 ||
    !isDefaultColumnList(data.columns) ||
    !isDefaultTimeRangeList(data.timeRanges)
  );
}

export type FirstSyncPreset = 'merge' | 'adopt';

/**
 * What the first-sync choice preselects (requirement 5, P-SR1-5, P-SR1-6): bound to another workspace before → „übernehmen“
 * (its data are that workspace's; „Zusammenführen“ only when chosen); after a mass removal → „Zusammenführen“ only with own
 * changes not yet sent, else follow the other device; every other reason (first sync, unknown folder, unreadable base, a data
 * set rebuilt) → „Zusammenführen“ with own data, never „übernehmen“.
 */
export function firstSyncPreset(input: { previousWorkspace: boolean; ownData: boolean; massRemoval?: boolean; pendingChanges?: boolean }): FirstSyncPreset {
  if (input.previousWorkspace) return 'adopt';
  if (input.massRemoval) return input.pendingChanges ? 'merge' : 'adopt';
  return input.ownData ? 'merge' : 'adopt';
}

/** A sync data set as an export bundle (the import's functions work on bundles; the settings travel unchanged). */
export function bundleOfSyncData(data: SyncData): ExportBundle {
  const out: Record<string, unknown> = { version: 1, exportedAt: 0, settings: data.settings as unknown as Settings };
  for (const entity of RECORD_ENTITIES) out[SYNC_LIST_OF[entity]] = data[SYNC_LIST_OF[entity]] ?? [];
  return out as unknown as ExportBundle;
}

/**
 * P-SR1-3 („Zusammenführen“ at the first-sync choice – joining with own data, or a restored backup): the folder's state with this
 * device's own state merged in, without the device's unchanged default columns and time ranges (rule 'join'; requirement 5). The
 * result keeps the folder's settings (they travel with the workspace). Throws with the import's German message when the columns
 * would exceed the board's limit – before anything is written.
 */
export function mergeOwnIntoFolder(folder: SyncData, own: SyncData, deps: ImportDeps): { data: SyncData; stats: ImportStats; fit: ImportFit } {
  const mine = withoutUnchangedDefaults(bundleOfSyncData(own), folder, 'join');
  const { bundle, stats, fit } = planImport(bundleOfSyncData(folder), { kind: 'backup', bundle: mine }, 'merge', deps);
  const out: Record<string, unknown> = { settings: folder.settings };
  for (const entity of RECORD_ENTITIES) out[SYNC_LIST_OF[entity]] = (bundle as unknown as Record<string, unknown[] | undefined>)[SYNC_LIST_OF[entity]] ?? [];
  // fit (R14-WN2-B3): what of this device's state does not fit next to the folder's and where it goes – the choice names it before
  return { data: out as unknown as SyncData, stats, fit };
}
