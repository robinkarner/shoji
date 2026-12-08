// Native Datenbank: expo-sqlite + Drizzle, lazy Singleton. Migrationen laufen in DbGate.native.tsx (useMigrations).

import { drizzle } from 'drizzle-orm/expo-sqlite';
import { openDatabaseSync } from 'expo-sqlite';

import * as schema from './schema';

export type NativeDb = ReturnType<typeof drizzle<typeof schema>>;

let instance: NativeDb | undefined;
let sqlite: ReturnType<typeof openDatabaseSync> | undefined;

/**
 * The SQLite file (r13-rb1, Robin N191; R6-E4, R6-E6): neutral and fixed, never from APP_FILE. Until 1.0 „boardy.db“ – renamed
 * without a move because iPad and iPhone install 1.0 fresh (nothing lies under the bundle id then); after 1.0 never again.
 */
export function getSqlite() {
  if (!sqlite) sqlite = openDatabaseSync('daten.db', { enableChangeListener: false });
  return sqlite;
}

export function getDb(): NativeDb {
  if (!instance) instance = drizzle(getSqlite(), { schema });
  return instance;
}
