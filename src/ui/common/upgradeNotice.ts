// The one-time notice after the data were lifted to a new version (r12s/p13 requirement 0; runde12-los-c Paket 15-0 requirement
// 5: „nach einer Hebung einmalig ein Toast „Daten auf Version n gehoben · Sicherung vom <Datum> liegt bereit““). The database
// gate of the platform (DbGate.tsx: Dexie, DbGate.native.tsx: Drizzle migrations) notes the lift it did with the backup it took
// before; StoreBoot shows the toast once the data are loaded. A plain module (no React): both gates and the boot read it.

import type { UpgradeDone } from '@/core/store/upgradeGate';

let pending: UpgradeDone | undefined;

/** The gate lifted the data this start (the backup taken before it). */
export function noteUpgrade(done: UpgradeDone): void {
  pending = done;
}

/** The lift of this start, once: the second call gives nothing (the toast shows once). */
export function takeUpgradeNotice(): UpgradeDone | undefined {
  const u = pending;
  pending = undefined;
  return u;
}

/** „20.10.2026, 07:30“ – local date and time of a backup. */
export function backupTimeLabel(at: number): string {
  const d = new Date(at);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${d.getDate()}.${d.getMonth() + 1}.${d.getFullYear()}, ${two(d.getHours())}:${two(d.getMinutes())}`;
}

/** The toast's text: „Daten auf Version 2 gehoben · Sicherung vom 20.10.2026, 07:30 liegt bereit“. */
export function upgradeNoticeText(done: UpgradeDone): string {
  return `Daten auf Version ${Math.floor(done.to)} gehoben · Sicherung vom ${backupTimeLabel(done.at)} liegt bereit`;
}
