// The return from a provider's sign-in (r13-s3a A4, S3-E11) on the route /oauth: while it shows „Anmeldung wird abgeschlossen …“
// it holds the runs (not even the start run comes between), lets the platform check state and age and exchange the code
// (completeSignIn – the code left the address before the app started, public/index.html), waits for the store and hands the
// connection to syncStore.connect resp. – for „Verbindung erneuern“ – syncStore.renew: the one way to connect (check at the
// provider, account id compared, the flows of S1). As soon as the connection is kept it goes back to the route the sign-in
// started from (router.replace, no reload: the recovery key shown once stays in memory). A failure shows a German message with
// the way back to „Sync & Geräte“, where the state and the button to try again stand – also when the sign-in started elsewhere
// (a renewal from the toast on the board; R13-S3A-B7). A renewal without input that needs input leads on to the provider once
// more (the spinner stays). Natively
// (Android may land here through the deep link while the sign-in sheet finishes) the route closes without effect.

import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Platform, StyleSheet, View } from 'react-native';

import { completeSignIn, scrubReturnAddress, type SignInResult } from '@/platform/sync';
import { VIEW_OF_PATH, VIEW_PATH } from '@/ui/app/views';
import { Text } from '@/ui/common/AppText';
import { Chip } from '@/ui/common/Chip';
import { useAppStore } from '@/ui/state/appStore';
import { holdRunsForOAuthReturn, type SyncOutcome, useSyncStore } from '@/ui/state/syncStore';
import { FONT, LINE, RADIUS, TYPE } from '@/ui/theme/tokens';
import { useTheme } from '@/ui/theme/useTheme';

/** Back to an internal route without reload: a view, the settings, else „Sync & Geräte“ (typed routes, no cast). */
export function goBackTo(path: string): void {
  const view = VIEW_OF_PATH[path];
  if (view) router.replace(VIEW_PATH[view]);
  else if (path === '/settings') router.replace('/settings');
  else router.replace('/sync');
}

/** Natively: leave /oauth without effect – back where the person was, else „Sync & Geräte“. */
function closeNative(): void {
  if (router.canGoBack()) router.back();
  else router.replace('/sync');
}

const storeReady = (): Promise<void> =>
  new Promise((resolve) => {
    if (useAppStore.getState().ready) return resolve();
    const stop = useAppStore.subscribe((s) => {
      if (!s.ready) return;
      stop();
      resolve();
    });
  });

export interface OAuthReturnDeps {
  complete: () => Promise<SignInResult>;
  back: (path: string) => void;
  /** connect resp. renew of the sync store (S3-E11). */
  attach: (r: Extract<SignInResult, { kind: 'spec' }>, onConnected: () => void) => Promise<SyncOutcome>;
  ready: () => Promise<void>;
  /** Natively the route only closes (Android deep link). */
  native: boolean;
  close: () => void;
}

export const DEFAULT_OAUTH_RETURN_DEPS: OAuthReturnDeps = {
  complete: completeSignIn,
  back: goBackTo,
  attach: (r, onConnected) => (r.purpose === 'renew' ? useSyncStore.getState().renew(r.spec, { onConnected }) : useSyncStore.getState().connect(r.spec, { onConnected })),
  ready: storeReady,
  native: Platform.OS !== 'web',
  close: closeNative,
};

export function OAuthReturn({ deps = DEFAULT_OAUTH_RETURN_DEPS }: { deps?: OAuthReturnDeps }) {
  const theme = useTheme();
  const [failure, setFailure] = useState<string | undefined>(undefined);

  useEffect(() => {
    if (deps.native) {
      deps.close();
      return;
    }
    scrubReturnAddress();
    const release = holdRunsForOAuthReturn();
    let alive = true;
    void (async () => {
      const r = await deps.complete();
      if (!alive) return; // a remount (strict mode) carries on with the same, cached result
      if (r.kind === 'redirecting') return; // on to the provider once more (A7) – the page leaves
      if (r.kind === 'error') {
        release();
        scrubReturnAddress();
        setFailure(r.message);
        return;
      }
      await deps.ready();
      if (!alive) return;
      let left = false;
      const leave = () => {
        if (left) return;
        left = true;
        release();
        deps.back(r.returnTo);
      };
      const outcome = await deps.attach(r, leave);
      if (left) return;
      release();
      if (alive) setFailure(outcome.kind === 'failed' ? outcome.message : 'Die Verbindung wurde nicht gespeichert.');
    })();
    return () => {
      alive = false;
      release();
    };
    // once per mount: the return is consumed by the first call
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <View style={[styles.screen, { backgroundColor: theme.c.bg }]}>
      <View testID="oauth-return" style={[styles.card, { backgroundColor: theme.c.surface, borderColor: theme.c.border }]} accessibilityLiveRegion="polite">
        {failure ? (
          <>
            <Text accessibilityRole="alert" testID="oauth-error" style={[styles.text, { fontFamily: FONT.uiMedium, color: theme.c.ink }]}>
              {failure}
            </Text>
            <View style={styles.chips}>
              <Chip label="Zurück zu Sync & Geräte" theme={theme} onPress={() => deps.back('/sync')} />
            </View>
          </>
        ) : (
          <View style={styles.row}>
            <ActivityIndicator color={theme.c.muted} />
            <Text style={[styles.text, { fontFamily: FONT.ui, color: theme.c.ink2 }]}>Anmeldung wird abgeschlossen …</Text>
          </View>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 16 },
  card: { borderWidth: 1, borderRadius: RADIUS.surface, padding: 20, gap: 12, maxWidth: 420, width: '100%' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  text: { fontSize: TYPE.body, lineHeight: LINE.body, flexShrink: 1 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
});
