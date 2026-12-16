// Error page (r14-gf14, Auftrag runde14-1.0.1 Paket GF14 requirement 3, Systemanalyse Z-7): every tab and every full-screen route
// exports an `ErrorBoundary` (Expo Router wraps the route in its Try with it). A view that fails while drawing shows this calm page
// instead of ending the app natively or leaving an empty page on the web: one sentence, „Neu laden“ (Try's retry draws the route
// again) and the error text to share („Fehlertext teilen“: natively the system's share sheet, on the web the clipboard –
// platform/clipboard copyText). A tab keeps its topbar (ViewErrorBoundary inside the ViewShell), so the other views stay one tap
// away; a full-screen route and the layouts show the page alone (RouteErrorPage). No red: nothing the person did is wrong.
// R14-GF14-B2: a full-screen route's page has a way back – „Schließen“ (the route's own close: back, else to the view) and on the
// web Esc; natively the stack's back gesture and Android's back key stay as they are. The layouts' page has none (nothing to leave).
// Worklet errors on the UI thread are not caught here (GF1's watch stays). Test switch: src/dev/crashSwitch.ts.

import type { ErrorBoundaryProps } from 'expo-router';
import { CircleAlert } from 'lucide-react-native';
import { use, useEffect, useMemo, useState } from 'react';
import { Platform, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';

import { errorReportText, errorSummary } from '@/core/domain/errorReport';
import { versionLine } from '@/core/domain/versionLine';
import { APP_VERSION, appBuildNumber, peekBuildStand } from '@/platform/buildInfo';
import { copyText } from '@/platform/clipboard';
import { VIEW_LABEL } from '@/ui/app/views';
import { ViewKeyContext } from '@/ui/app/viewScene';
import { ViewShell } from '@/ui/app/ViewShell';
import { Text } from '@/ui/common/AppText';
import { Chip } from '@/ui/common/Chip';
import { usePhoneLayout } from '@/ui/common/usePhoneLayout';
import { FONT, LINE, RADIUS, TYPE } from '@/ui/theme/tokens';
import { useTheme } from '@/ui/theme/useTheme';

/** The page's texts (tests read them). */
export const ERROR_TITLE = 'Diese Ansicht konnte nicht angezeigt werden';
export const ERROR_TEXT = 'Gespeichertes bleibt erhalten. Lade die Ansicht neu. Hilft das nicht, teile den Fehlertext.';
export const ERROR_RELOAD = 'Neu laden';
/** A full-screen route's way back (R14-GF14-B2). */
export const ERROR_CLOSE = 'Schließen';
/** Natively the share sheet, on the web the clipboard. */
export const ERROR_SHARE = Platform.OS === 'web' ? 'Fehlertext kopieren' : 'Fehlertext teilen';
export const ERROR_COPIED = 'Fehlertext kopiert';
export const ERROR_COPY_FAILED = 'Kopieren ging nicht – Text bitte markieren';
/** How long the web's answer to „Fehlertext kopieren“ stays. */
const ANSWER_MS = 2000;
/** Web: the page's mark (tests). */
const ERROR_MARK = (Platform.OS === 'web' ? { dataSet: { errorpage: '1' } } : {}) as object;
/** Web: title and sentence in lines of about equal length (no lone „werden“ at 390 px), as the day plan's page. */
const BALANCED = (Platform.OS === 'web' ? { textWrap: 'balance' } : {}) as object;

export interface ErrorPageProps extends ErrorBoundaryProps {
  /** Where it happened: the view's or route's name. */
  where: string;
  /** A full-screen route's close (R14-GF14-B2): „Schließen“ and on the web Esc; absent, the page has no way back of its own. */
  onClose?: () => void;
}

/** The key's target is a field: Esc there belongs to the field. */
function isEditableTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || typeof el.tagName !== 'string') return false;
  return el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable;
}

/**
 * Web: Esc closes the route's error page, as Esc closes the route itself (useScreenEscape) – a window capture listener ahead of the
 * global Esc on the document. A plain effect, not the route's focus effect: the root's page stands outside the navigation.
 */
function useEscapeToClose(onClose: (() => void) | undefined): void {
  useEffect(() => {
    if (!onClose || Platform.OS !== 'web' || typeof window === 'undefined') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || isEditableTarget(e.target)) return;
      e.preventDefault();
      e.stopPropagation();
      onClose();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);
}

/** The page's content on the view's ground: sign, sentence, the buttons and the error's summary. */
export function ErrorPage({ error, retry, where, onClose }: ErrorPageProps) {
  const theme = useTheme();
  useEscapeToClose(onClose);
  const [answer, setAnswer] = useState<'copied' | 'failed' | null>(null);
  // the moment the page came, for the shared text
  const [at] = useState(() => new Date().toISOString());
  const version = versionLine({ version: APP_VERSION, build: appBuildNumber(), stand: peekBuildStand() });
  const report = useMemo(() => errorReportText({ error, where, version, at }), [error, where, version, at]);
  useEffect(() => {
    if (!answer) return;
    const t = setTimeout(() => setAnswer(null), ANSWER_MS);
    return () => clearTimeout(t);
  }, [answer]);
  const share = () => {
    // synchronously inside the press: the browser's clipboard wants the person's gesture
    void copyText(report).then((ok) => {
      // natively the share sheet is the answer; a dismissed sheet is no failure
      if (Platform.OS === 'web') setAnswer(ok ? 'copied' : 'failed');
    });
  };
  const muted = { fontFamily: FONT.ui, color: theme.c.ink2 };
  return (
    <ScrollView style={{ backgroundColor: theme.c.ground }} contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
      <View style={styles.column} {...ERROR_MARK}>
        <CircleAlert size={28} color={theme.c.muted} strokeWidth={1.75} />
        <Text accessibilityRole="header" style={[styles.title, BALANCED, { fontFamily: FONT.uiSemibold, color: theme.c.ink }]}>
          {ERROR_TITLE}
        </Text>
        <Text style={[styles.text, BALANCED, muted]}>{ERROR_TEXT}</Text>
        <View style={styles.actions}>
          <Chip label={ERROR_RELOAD} accessibilityLabel={ERROR_RELOAD} theme={theme} filled onPress={() => void retry()} />
          {/* the way back right beside „Neu laden“; on a narrow screen the share chip is the one that wraps */}
          {onClose ? <Chip label={ERROR_CLOSE} accessibilityLabel={ERROR_CLOSE} theme={theme} onPress={onClose} /> : null}
          <Chip label={ERROR_SHARE} accessibilityLabel={ERROR_SHARE} theme={theme} onPress={share} />
        </View>
        {answer ? (
          <Text accessibilityLiveRegion="polite" style={[styles.answer, muted]}>
            {answer === 'copied' ? ERROR_COPIED : ERROR_COPY_FAILED}
          </Text>
        ) : null}
        <View style={[styles.report, { backgroundColor: theme.c.lane, borderColor: theme.c.laneEdge }]}>
          <Text selectable style={[styles.reportText, { fontFamily: FONT.mono, color: theme.c.ink2 }]}>
            {`${errorSummary(error)}\n${where} · ${version}`}
          </Text>
        </View>
      </View>
    </ScrollView>
  );
}

/** A tab's error boundary: the page inside the view's shell – the topbar stays, the other views are one tap away. */
export function ViewErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  const view = use(ViewKeyContext);
  const compact = usePhoneLayout();
  return (
    <ViewShell compact={compact}>
      <ErrorPage error={error} retry={retry} where={view ? VIEW_LABEL[view] : 'Ansicht'} />
    </ViewShell>
  );
}

/**
 * A full-screen route's (and a layout's) error page: the page alone, inside the safe area. Without any provider – the root
 * layout's boundary stands outside them (no safe-area provider: no inset).
 */
export function RouteErrorPage({ error, retry, where, onClose }: ErrorPageProps) {
  const theme = useTheme();
  const insets = use(SafeAreaInsetsContext);
  return (
    <View style={[styles.route, { backgroundColor: theme.c.ground, paddingTop: insets?.top ?? 0, paddingBottom: insets?.bottom ?? 0, paddingLeft: insets?.left ?? 0, paddingRight: insets?.right ?? 0 }]}>
      <ErrorPage error={error} retry={retry} where={where} onClose={onClose} />
    </View>
  );
}

/** The root layout's and the tab layout's boundary: everything that is not caught by a route's own. */
export function RouteErrorBoundary(props: ErrorBoundaryProps) {
  return <RouteErrorPage {...props} where="App" />;
}

const styles = StyleSheet.create({
  route: { flex: 1 },
  // centred, a little above the middle like the day plan's page; a long error text lets the whole page scroll, never a box
  scroll: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16, paddingTop: 24, paddingBottom: 48 },
  column: { width: '100%', maxWidth: 440, alignItems: 'center' },
  title: { marginTop: 12, fontSize: TYPE.h3, lineHeight: LINE.h3, textAlign: 'center' },
  text: { marginTop: 8, maxWidth: 380, fontSize: TYPE.body, lineHeight: LINE.body, textAlign: 'center' },
  actions: { marginTop: 20, flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8 },
  answer: { marginTop: 8, fontSize: TYPE.eyebrow, lineHeight: LINE.eyebrow },
  report: { marginTop: 20, alignSelf: 'stretch', borderWidth: 1, borderRadius: RADIUS.surface, paddingHorizontal: 12, paddingVertical: 10 },
  reportText: { fontSize: TYPE.eyebrow, lineHeight: LINE.eyebrow },
});
