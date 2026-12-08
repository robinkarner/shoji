// Web: Dexie lazy öffnen (nie im Modul-Scope — Static Export läuft in Node).
// r12s/p13 requirement 0: through the upgrade gate (src/core/store/upgradeGate.ts) – an older installed version is backed up
// into BACKUP_DB_NAME before the database is lifted; a failed backup does not lift it (message with „Sicherung als Datei
// speichern“ and „Trotzdem öffnen“). The normal start is the one opening it always was. A lift is noted for the one-time toast
// after the start (upgradeNotice, StoreBoot); the message names the reason in one German line and says what „Trotzdem öffnen“
// does (P13-B4).

import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';

import { errorMessage } from '@/core/domain/errors';
import { DB_VERSION, openDbLifting, openDbUnlifted, readInstalledTables } from '@/core/store/db';
import { type GateOutcome, openThroughGate, type UpgradeGatePorts } from '@/core/store/upgradeGate';
import { backups } from '@/platform/backups/backups';
import { newId } from '@/platform/ids';
import { Text } from '@/ui/common/AppText';
import { ensureFontLoaded } from '@/ui/common/measureText';
import { UpgradeBackupFailed } from '@/ui/common/UpgradeBackupFailed';
import { noteUpgrade } from '@/ui/common/upgradeNotice';
import { useBootPalette } from '@/ui/theme/useTheme';

const gatePorts: UpgradeGatePorts = {
  openUnlifted: () => openDbUnlifted(),
  readInstalled: () => readInstalledTables(),
  writeBackup: (record) => backups.write(record),
  listBackups: () => backups.list(),
  removeBackup: (id) => backups.remove(id),
  openLifting: () => openDbLifting(),
  now: () => Date.now(),
  newId,
};

type GateState = { phase: 'pending' } | { phase: 'ready' } | { phase: 'error'; message: string } | Extract<GateOutcome, { kind: 'backupFailed' }> & { phase: 'backupFailed' };

export function DbGate({ children }: { children: ReactNode }) {
  const palette = useBootPalette();
  const [state, setState] = useState<GateState>({ phase: 'pending' });
  const alive = useRef(true);

  const finish = useCallback(async () => {
    try {
      await (navigator as { storage?: { persist?: () => Promise<boolean> } }).storage?.persist?.();
    } catch {
      // optional
    }
    await ensureFontLoaded();
    if (alive.current) setState({ phase: 'ready' });
  }, []);

  const fail = useCallback((e: unknown) => {
    if (alive.current) setState({ phase: 'error', message: errorMessage(e) });
  }, []);

  useEffect(() => {
    alive.current = true;
    (async () => {
      try {
        const outcome = await openThroughGate(gatePorts, DB_VERSION);
        if (outcome.kind === 'backupFailed') {
          if (alive.current) setState({ ...outcome, phase: 'backupFailed' });
          return;
        }
        if (outcome.upgraded) noteUpgrade(outcome.upgraded);
        await finish();
      } catch (e) {
        fail(e);
      }
    })();
    return () => {
      alive.current = false;
    };
  }, [finish, fail]);

  if (state.phase === 'error') {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: palette.bg }}>
        <Text style={{ color: palette.bad }}>IndexedDB konnte nicht geöffnet werden: {state.message}</Text>
      </View>
    );
  }
  if (state.phase === 'backupFailed') {
    const openAnyway = () => {
      setState({ phase: 'pending' });
      openDbLifting().then(finish, fail);
    };
    return <UpgradeBackupFailed palette={palette} from={state.from} to={state.to} message={state.message} bundle={state.bundle} onOpenAnyway={openAnyway} />;
  }
  if (state.phase !== 'ready') return <View style={{ flex: 1, backgroundColor: palette.bg }} />;
  return <>{children}</>;
}
