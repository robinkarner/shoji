// Web: Dexie lazy öffnen (nie im Modul-Scope — Static Export läuft in Node).
// r12s/p13 requirement 0: through the upgrade gate (src/core/store/upgradeGate.ts) – an older installed version is backed up
// into BACKUP_DB_NAME before the database is lifted; a failed backup does not lift it (message with „Sicherung als Datei
// speichern“ and „Trotzdem öffnen“). The normal start is the one opening it always was. A lift is noted for the one-time toast
// after the start (upgradeNotice, StoreBoot); the message names the reason in one German line and says what „Trotzdem öffnen“
// does (P13-B4).
// Los 1.1-W Paket W3 (W3-3, src/core/store/newerData.ts): before the gate, the native version of the database is read; data of a
// later stage are not opened (no Dexie open, no write) – the message NewerDataBlocked takes the app's place. After the open the
// version is checked once more (another tab may have lifted it in between), and a versionchange to a later stage (another tab
// lifts it) saves what this tab holds, closes the database for good and shows the same message – r14-wn3 (RV-W34-3): it waits for
// every write (bounded by VERSIONCHANGE_SAVE_MS, ui/state/liftSave.ts) and names what it could still not store under „Nicht
// gespeichert“. Before all that, a new version
// takes over (src/platform/delivery, „beim nächsten Start“): one the service worker installed during the last session, or one the
// server has by now (F5 after `npm run stable`) – installed first, bounded in time. R14-W3-B6: while the start waits for it, the
// start screen shows one quiet line („Neue Version wird geladen …“) instead of an empty area.

import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';

import { START_UPDATE_TEXT } from '@/core/domain/delivery';
import { errorMessage } from '@/core/domain/errors';
import { DB_VERSION, getDb, openDbLifting, openDbUnlifted, readInstalledTables, readNativeVersion, watchVersionChange } from '@/core/store/db';
import { isNewerData } from '@/core/store/newerData';
import { type GateOutcome, openThroughGate, type UpgradeGatePorts } from '@/core/store/upgradeGate';
import { backups } from '@/platform/backups/backups';
import { activateWaitingAtStart, reloadForNewerData } from '@/platform/delivery';
import { newId } from '@/platform/ids';
import { Text } from '@/ui/common/AppText';
import { ensureFontLoaded } from '@/ui/common/measureText';
import { NewerDataBlocked } from '@/ui/common/NewerDataBlocked';
import { UpgradeBackupFailed } from '@/ui/common/UpgradeBackupFailed';
import { noteUpgrade } from '@/ui/common/upgradeNotice';
import { type LiftOutcome, saveBeforeLift, unsavedAfterLift } from '@/ui/state/liftSave';
import { LINE, TYPE } from '@/ui/theme/tokens';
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

type GateState =
  /** `newVersion`: the start waits for a new version (R14-W3-B6). */
  | { phase: 'pending'; newVersion?: boolean }
  | { phase: 'ready' }
  | { phase: 'error'; message: string }
  /**
   * W3-3: the data belong to a newer version – not opened (start) or closed (another tab lifted them). r14-wn3: `unsaved` and
   * `pending` – what this tab could not store before the close („Nicht gespeichert“, ui/state/liftSave.ts).
   */
  | ({ phase: 'newerData' } & Partial<LiftOutcome>)
  | (Extract<GateOutcome, { kind: 'backupFailed' }> & { phase: 'backupFailed' });

export function DbGate({ children }: { children: ReactNode }) {
  const palette = useBootPalette();
  const [state, setState] = useState<GateState>({ phase: 'pending' });
  const alive = useRef(true);
  const stopWatch = useRef<(() => void) | null>(null);

  const blockNewer = useCallback(() => {
    if (alive.current) setState({ phase: 'newerData' });
  }, []);

  /** Another tab lifted the database, this tab closed it after its last save: the message, with what could not be stored (RV-W34-3). */
  const lifted = useCallback(() => {
    void unsavedAfterLift().then((outcome) => {
      if (alive.current) setState({ phase: 'newerData', ...outcome });
    });
  }, []);

  const finish = useCallback(async () => {
    // W3-3: another tab may have lifted the database between the check and the open – then it is closed again, nothing written
    const db = getDb();
    if (isNewerData(db.backendDB()?.version, DB_VERSION)) {
      db.close({ disableAutoOpen: true });
      blockNewer();
      return;
    }
    stopWatch.current?.();
    stopWatch.current = watchVersionChange(db, DB_VERSION, { beforeClose: saveBeforeLift, onClosed: lifted });
    try {
      await (navigator as { storage?: { persist?: () => Promise<boolean> } }).storage?.persist?.();
    } catch {
      // optional
    }
    await ensureFontLoaded();
    if (alive.current) setState({ phase: 'ready' });
  }, [blockNewer, lifted]);

  const fail = useCallback((e: unknown) => {
    if (alive.current) setState({ phase: 'error', message: errorMessage(e) });
  }, []);

  useEffect(() => {
    alive.current = true;
    (async () => {
      try {
        const waiting = () => {
          if (alive.current) setState({ phase: 'pending', newVersion: true });
        };
        if (await activateWaitingAtStart(waiting)) return; // the new version takes over, the page reloads
        if (alive.current) setState((s) => (s.phase === 'pending' && s.newVersion ? { phase: 'pending' } : s));
        if (isNewerData(await readNativeVersion(), DB_VERSION)) {
          blockNewer();
          return;
        }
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
      stopWatch.current?.();
      stopWatch.current = null;
    };
  }, [finish, fail, blockNewer]);

  if (state.phase === 'newerData') return <NewerDataBlocked palette={palette} onReload={() => void reloadForNewerData()} unsaved={state.unsaved} pending={state.pending} />;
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
  if (state.phase === 'pending' && state.newVersion) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: palette.bg }}>
        <Text accessibilityRole="text" accessibilityLiveRegion="polite" style={{ color: palette.muted, fontSize: TYPE.body, lineHeight: LINE.body, textAlign: 'center' }}>
          {START_UPDATE_TEXT}
        </Text>
      </View>
    );
  }
  if (state.phase !== 'ready') return <View style={{ flex: 1, backgroundColor: palette.bg }} />;
  return <>{children}</>;
}
