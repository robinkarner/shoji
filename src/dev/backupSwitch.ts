// Switch of the daily backup for the tests and the measuring run (r13-k3, Auftrag runde13-kleinpaket Paket K3 requirement 5; like
// seedSwitch.ts): the global `__APP_DAILY_BACKUP__`, set by a script before the app's code runs (Playwright addInitScript –
// tests/web/fixtures.ts sets false for every test, tests/perf/tools/lib.cjs false unless a session asks for it):
//   false | 'aus'          → no daily backup (the whole web suite, the measuring runs without backup)
//   true  | 'an'           → the daily backup as in the app (r13-k3's spec)
//   'jeder-start'          → at every start, also when one of today exists or nothing changed (the measuring run „mit Sicherung“)
// Absent (the app on every device) → 'an'. Only while the switch is set, the app shows the backup's state in the global
// `__appBackup` (backupService.ts) – the spec and the measuring run read it; on Robin's devices it never exists.
// Pure TypeScript (tests/unit/backups.test.ts).

/** Name of the global switch. */
export const DAILY_BACKUP_SWITCH = '__APP_DAILY_BACKUP__';

export type DailyBackupMode = 'aus' | 'an' | 'jeder-start';

/** The mode of the daily backup from the switch in `scope` (default globalThis); `set` = the switch is there (tests, measuring). */
export function dailyBackupMode(scope: object = globalThis): { mode: DailyBackupMode; set: boolean } {
  if (!(DAILY_BACKUP_SWITCH in scope)) return { mode: 'an', set: false };
  const value = (scope as Record<string, unknown>)[DAILY_BACKUP_SWITCH];
  if (value === false || value === 'aus') return { mode: 'aus', set: true };
  if (value === 'jeder-start') return { mode: 'jeder-start', set: true };
  return { mode: 'an', set: true };
}
