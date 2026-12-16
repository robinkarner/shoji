// Einstellungen › „Sync & Geräte“ (r13-s2 requirement 5): the section of the settings is one row with the state (Aktuell ·
// Gleicht ab … · Offline · Aktion nötig · Nicht verbunden) and the place; „Öffnen“ leads to the page „Sync & Geräte“ (route
// /sync, SyncPage.tsx), which replaces the former section „Sync (experimentell)“.
// Here also useSyncAutoRun, mounted once at the root (requirement 7): a run at the start (remembered target without a
// question), on every return into the foreground (natively AppState, on the web visibilitychange through react-native-web) and
// CHANGE_DEBOUNCE_MS after the last local change – never within AUTO_MIN_INTERVAL_MS of the last run, never two at once, not
// for changes the sync applies itself (syncStore.watchLocalChanges); r13-s3a: every 60 s in the foreground the change query of
// OneDrive and Dropbox (syncStore.watchRemoteChanges). Quiet: toasts only for changes of other
// devices, a pending choice and what needs the person. In Safari without a connection a calm toast once a week points to the
// 7-day rule with „Sync einrichten“ (requirement 8, SNC-41; remembered in localStorage, a per-device convenience).
// r13-sic1 (P-SIC1-1, architecture „Hintergrund“): back in the foreground the folder's availability is evaluated again
// (syncStore.refresh) before the run; leaving for the background, a last run under the system's grace (syncOnLeave, iOS folder).
// r13-su2 (requirements 1 to 3): the return runs at once (syncOnReturn, no throttle), leaving runs once when changes wait (every
// target), the folder is asked every 15 s, the event `online` ends the back-off of a store over HTTP (syncOnOnline).

import { router } from 'expo-router';
import { useEffect } from 'react';
import { AppState, useWindowDimensions } from 'react-native';

import { safariDeletesStorage } from '@/platform/sync';
import { useSyncLabel } from '@/ui/app/SyncBadge';
import { Chip } from '@/ui/common/Chip';
import { Section } from '@/ui/common/Section';
import { useAppStore } from '@/ui/state/appStore';
import { saveOpenDrafts } from '@/ui/state/openDrafts';
import { syncOnLeave, syncOnOnline, syncOnReturn, useSyncStore, watchLocalChanges, watchRemoteChanges } from '@/ui/state/syncStore';
import { useTheme } from '@/ui/theme/useTheme';

import { SETTINGS_STACK_BELOW, SettingsRow } from './IcsExportRow';


/** Stored name (S-E4): when the Safari note was shown last (ms). */
export const SAFARI_HINT_KEY = 'boardy.safariHintAt';
const SAFARI_HINT_EVERY_MS = 7 * 24 * 60 * 60 * 1000;

function safariHintDue(now: number): boolean {
  try {
    const last = Number(globalThis.localStorage?.getItem(SAFARI_HINT_KEY) ?? 0);
    if (Number.isFinite(last) && now - last < SAFARI_HINT_EVERY_MS) return false;
    globalThis.localStorage?.setItem(SAFARI_HINT_KEY, String(now));
    return true;
  } catch {
    return false;
  }
}

export function useSyncAutoRun(): void {
  const ready = useAppStore((s) => s.ready);
  useEffect(() => {
    if (!ready) return;
    let alive = true;
    void useSyncStore
      .getState()
      .load()
      .then(() => {
        if (!alive) return;
        const sync = useSyncStore.getState();
        void sync.syncNow({ auto: true });
        if (!sync.folderName && safariDeletesStorage() && safariHintDue(Date.now())) {
          useAppStore.getState().showToast('Safari löscht Website-Daten nach 7 Tagen ohne Besuch. Mit Sync bleiben sie erhalten.', false, {
            label: 'Sync einrichten',
            run: () => router.push('/sync'),
          });
        }
      });
    const sub = AppState.addEventListener('change', (next) => {
      // r13-su2 (AZ-4): back in the foreground a run at once (without the throttle); leaving, one run when changes wait – r14-gf14
      // (GF14 requirement 1): the open drafts first, so the last run takes them along (the root's onLeave saves them as well; the
      // second call finds nothing to do)
      if (next === 'active') void syncOnReturn();
      else if (next === 'background') {
        saveOpenDrafts();
        void syncOnLeave();
      }
    });
    // r13-su2 (requirement 3): the network is back (web) – the back-off of a store over HTTP ends, a run at once
    const onOnline = () => void syncOnOnline();
    const target = globalThis as { addEventListener?: (type: string, fn: () => void) => void; removeEventListener?: (type: string, fn: () => void) => void };
    target.addEventListener?.('online', onOnline);
    // a run a few seconds after the last local change (requirement 7)
    const stopWatching = watchLocalChanges();
    // r13-s3a (A10): in the foreground the connected store says what changed – OneDrive, Dropbox every 60 s, r13-su2: the folder
    // every 15 s
    const stopPolling = watchRemoteChanges();
    return () => {
      alive = false;
      sub.remove();
      target.removeEventListener?.('online', onOnline);
      stopWatching();
      stopPolling();
    };
  }, [ready]);
}

export interface SyncSectionProps {
  /** Like settings.tsx (width < 560); computed here when absent. */
  stacked?: boolean;
}

/** The settings' row for „Sync & Geräte“: state and place, „Öffnen“ leads to the page. */
export function SyncSection({ stacked }: SyncSectionProps) {
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const label = useSyncLabel();
  const folderName = useSyncStore((s) => s.folderName);
  // r13-k5 (R13-K5-D2): „Ordner“ only where the page offers it – the app on the iPhone and iPad and Safari have no folder access
  const folderAvailable = useSyncStore((s) => s.folderAvailable);
  const folderSwitch = useSyncStore((s) => s.folderSwitch);
  useEffect(() => {
    void useSyncStore.getState().load();
  }, []);
  const folderWord = folderSwitch ? 'iCloud-Ordner' : 'Ordner';
  const hint = folderName ? `${folderName} · Geräte, Speicherort, Wiederherstellungsschlüssel` : `Über ein Konto, das du schon hast: GitHub, Nextcloud/WebDAV${folderAvailable ? `, ${folderWord}` : ''} – verschlüsselt`;
  return (
    <Section theme={theme} title="Sync & Geräte">
      <SettingsRow theme={theme} label={label} hint={hint} stacked={stacked ?? width < SETTINGS_STACK_BELOW}>
        <Chip label="Sync & Geräte öffnen" theme={theme} onPress={() => router.push('/sync')} />
      </SettingsRow>
    </Section>
  );
}
