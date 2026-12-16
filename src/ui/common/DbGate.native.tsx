// Nativ: Drizzle-Migrationen vor dem ersten Render (Plan §5.7). Der einzige Ort neben db.native.ts, der expo-sqlite berührt.
// r12s/p13 requirement 0 (P13-B5): before a pending migration lifts the data, the same gate as in the web takes a backup
// (upgradeGate: „vor-hebung-v<alt>-v<neu>“ in `<documents>/backups`, at most three) – the version is the number of migrations
// applied (nativeGate). A failed backup does not migrate: the message with „Sicherung als Datei speichern“ (share sheet) and
// „Trotzdem öffnen“. A fresh database and the normal start (nothing pending) only read the migrations table once more.

import { useMigrations } from 'drizzle-orm/expo-sqlite/migrator';
import { type ReactNode, useEffect, useState } from 'react';
import { View } from 'react-native';

import { getDb, getSqlite } from '@/core/store/db.native';
import { NATIVE_TABLES, nativeMigrationState, sqliteRowsToTables } from '@/core/store/nativeGate';
import { type GateOutcome, openThroughGate, type UpgradeGatePorts } from '@/core/store/upgradeGate';
import { backups } from '@/platform/backups/backups';
import { newId } from '@/platform/ids';
import { Text } from '@/ui/common/AppText';
import { UpgradeBackupFailed } from '@/ui/common/UpgradeBackupFailed';
import { noteUpgrade } from '@/ui/common/upgradeNotice';
import { useBootPalette } from '@/ui/theme/useTheme';

import migrations from '../../../drizzle/migrations';

/** The journal's folder times (Drizzle applies every entry newer than the newest applied one). */
const JOURNAL_WHENS = (migrations.journal.entries as { when: number }[]).map((e) => e.when);

/** created_at of the newest applied migration; null without the migrations table (a fresh database). */
function lastApplied(): number | null {
  try {
    const row = getSqlite().getFirstSync<{ created_at: number | string }>('SELECT created_at FROM __drizzle_migrations ORDER BY created_at DESC LIMIT 1');
    return row ? Number(row.created_at) : null;
  } catch {
    return null;
  }
}

function readTables(): Record<string, Record<string, unknown>[]> {
  const sqlite = getSqlite();
  const out: Record<string, Record<string, unknown>[]> = {};
  for (const table of NATIVE_TABLES) {
    try {
      out[table] = sqlite.getAllSync<Record<string, unknown>>(`SELECT * FROM "${table}"`);
    } catch {
      out[table] = []; // a table a later migration adds
    }
  }
  return out;
}

const gatePorts: UpgradeGatePorts = {
  // nothing is opened here: „refused“ = a migration is pending on existing data (the migrator lifts afterwards)
  openUnlifted: async () => (nativeMigrationState(lastApplied(), JOURNAL_WHENS).pending ? 'refused' : 'opened'),
  readInstalled: async () => ({ version: nativeMigrationState(lastApplied(), JOURNAL_WHENS).from, tables: sqliteRowsToTables(readTables()) }),
  writeBackup: (record) => backups.write(record),
  listBackups: () => backups.list(),
  removeBackup: (id) => backups.remove(id),
  openLifting: async () => undefined,
  now: () => Date.now(),
  newId,
};

type GateState = { phase: 'checking' } | { phase: 'migrate' } | (Extract<GateOutcome, { kind: 'backupFailed' }> & { phase: 'backupFailed' });

export function DbGate({ children }: { children: ReactNode }) {
  const palette = useBootPalette();
  const [state, setState] = useState<GateState>({ phase: 'checking' });
  useEffect(() => {
    let alive = true;
    openThroughGate(gatePorts, JOURNAL_WHENS.length).then(
      (outcome) => {
        if (!alive) return;
        if (outcome.kind === 'backupFailed') {
          setState({ ...outcome, phase: 'backupFailed' });
          return;
        }
        if (outcome.upgraded) noteUpgrade(outcome.upgraded);
        setState({ phase: 'migrate' });
      },
      // the check itself failed (no SQLite at all): the migrator reports the real error
      () => alive && setState({ phase: 'migrate' }),
    );
    return () => {
      alive = false;
    };
  }, []);
  if (state.phase === 'backupFailed') {
    return <UpgradeBackupFailed palette={palette} from={state.from} to={state.to} message={state.message} bundle={state.bundle} onOpenAnyway={() => setState({ phase: 'migrate' })} />;
  }
  if (state.phase !== 'migrate') return <View style={{ flex: 1, backgroundColor: palette.bg }} />;
  return <Migrate>{children}</Migrate>;
}

/** The migrations themselves (after the gate). */
function Migrate({ children }: { children: ReactNode }) {
  const palette = useBootPalette();
  const { success, error } = useMigrations(getDb(), migrations);
  if (error) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: palette.bg }}>
        <Text style={{ color: palette.bad }}>Datenbank-Migration fehlgeschlagen: {error.message}</Text>
      </View>
    );
  }
  if (!success) return <View style={{ flex: 1, backgroundColor: palette.bg }} />;
  return <>{children}</>;
}
