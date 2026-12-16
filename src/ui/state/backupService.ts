// The app's backups (r13-k3): backupActions wired to this platform – the store (src/platform/backups/), the snapshot of the
// tables, idle time and input, the switch of the tests (src/dev/backupSwitch.ts). StoreBoot starts the daily backups after the
// first frame with data; the settings (BackupRows, the data rows) take the event backups, the list and restoring from here.

import { Platform } from 'react-native';

import { errorMessage } from '@/core/domain/errors';
import type { BackupEvent } from '@/core/store/backups';
import { readableGateReason } from '@/core/store/upgradeGate';
import { dailyBackupMode } from '@/dev/backupSwitch';
import { backups } from '@/platform/backups/backups';
import { idleHost, watchInput } from '@/platform/backups/idle';
import { readBackupTables } from '@/platform/backups/tables';
import { newId } from '@/platform/ids';

import { type BackupActions, createBackupActions, type EventBackup } from './backupActions';

let actions: BackupActions | undefined;

/** The backups of this app (made on first use; the switch is read then). */
export function backupService(): BackupActions {
  actions ??= createBackupActions({
    store: backups,
    readTables: (step) => readBackupTables(step),
    host: idleHost,
    watchInput,
    storeAsInput: Platform.OS !== 'web',
    newId,
    mode: () => dailyBackupMode(),
  });
  return actions;
}

/** The outcome of an event backup before an action: taken (or already there), or the reason in one plain German line. */
export type BackupBefore = ({ ok: true } & EventBackup) | { ok: false; reason: string };

/**
 * An event backup before `event` (23b requirement 3: import, „Alles löschen“, test data; K3 requirement 4: restoring) – the user
 * waits. A failure never throws: the caller then says why and lets the user go on without a backup or stop (like the gate's
 * „Trotzdem öffnen“, ADR 0008).
 */
export async function backupBefore(event: BackupEvent): Promise<BackupBefore> {
  try {
    return { ok: true, ...(await backupService().takeEventBackup(event)) };
  } catch (e) {
    return { ok: false, reason: readableGateReason(errorMessage(e)) };
  }
}
