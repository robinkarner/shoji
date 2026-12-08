// Ansichten als Reiter (Entscheidung D2, Prüfung 11): Wochenboard, Kalender, Pinnwand und Editor & Dateien bleiben montiert,
// sobald sie einmal gezeigt wurden (lazy). Der Wechsel montiert nichts neu – vorher kostete Pinnwand → Board 250–270 ms
// Long Task (×4: 1,4 s), Board → Kalender 100–123 ms; Scroll-Lage, Kalender-Woche und Modus bleiben von selbst erhalten.
// Die Tab-Leiste ist aus, die Kopfzeile jeder Ansicht navigiert (Topbar: router.navigate). backBehavior 'fullHistory': jeder
// Wechsel ist ein Verlaufseintrag (Browser-Zurück führt zur vorigen Ansicht, nicht aus der App); ?item= ersetzt nur.
//
// Szene je Ansicht (sceneLayout): nativ hängt react-native-screens die verborgene Ansicht nur ab (detachInactiveScreens) – sie
// bleibt montiert und gelayoutet wie im Web. Im Web gibt es dort keine Screens – die verborgene Ansicht läge nur hinter der
// sichtbaren (zIndex −1) und bliebe fokussier- und vorlesbar. Sie wird deshalb übersprungen (content-visibility: hidden, siehe
// hideScene): kein Zeichnen, keine Treffer, kein Tab-Halt, für Bedienhilfen verborgen – Layout und Scroll-Lagen bleiben.
// Bewusst nicht `display: none` (wie der Web-Stack es macht): dann melden alle onLayout-Hörer 0 × 0, Scroll-Lagen gehen
// verloren, und bei der Rückkehr federt das Board neu ein (ipad-hoch-board-bewegt-sich-nach-rueckkehr).
// r14-gf4 (E2, Robin N214 „dass das Wochenboard nicht mal beim Menü-Switch in derselben Position bleibt“): no view freezes on
// blur any more, natively neither (freezeOnBlur false). The freeze is React Suspense (react-freeze): a thaw rebuilt every layout
// effect of the view in the commit that showed it – every gesture handler dropped and created anew (≈ 600 on the iPad board),
// the start anchor scrolled again – and coming back the board stood elsewhere or briefly without gestures (diagnosis
// .werkstatt/r16/diagnose/ansichtswechsel; the earlier comment here equated the freeze with the web's content-visibility, which
// was never checked on the device). Hidden views now render on store changes as on the web (narrow subscriptions, L-03/L-04;
// costs counted in tests/components/viewSwitch.test.tsx, Nachweis r14-gf4). Fallback if a device shows them too costly: freeze
// only the pinboard and the editor (`options={{ freezeOnBlur: true }}` on their screens), never the board or the calendar.
// Eine verborgene Szene hält außerdem ihre Palette fest (ThemeNameContext) und zieht einen Hell/Dunkel-Wechsel erst in
// Leerlaufzeit nach – der sichtbare Wechsel rendert nicht alle vier Ansichten (D3).
//
// Zwei Arten „nicht sichtbar“ (ViewActiveContext): `active` = diese Ansicht ist der gewählte Reiter. Liegt nur eine Route
// darüber (Einstellungen, Details am Handy), bleibt sie aktiv – Auswahl und Details-Leiste bleiben stehen, nach der Rückkehr
// bewegt sich nichts. Ein anderer Reiter macht sie inaktiv; ihre eigene Auswahl und Leiste behält sie (r12fs/fs5, Robin N056
// Punkt 2, viewMemory.ts) – überholt durch N056: „dann gehört die Auswahl der anderen Ansicht“. Web: `data-view` nennt die
// Ansicht der Szene (Tests).

import { useIsFocused, useNavigation } from 'expo-router';
import { Tabs } from 'expo-router/js-tabs';
import { type ReactNode, startTransition, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';

import { noteActiveView, setViewNavigator, VIEW_OF_ROUTE, type ViewKey } from '@/ui/app/views';
import { noteShownView } from '@/ui/app/viewMemory';
import { switchView, ViewActiveContext, ViewKeyContext } from '@/ui/app/viewScene';
import { ThemeNameContext } from '@/ui/theme/useTheme';

/** Leerlauf abwarten (Safari kennt requestIdleCallback nicht); die Rückgabe bricht ab. */
function whenIdle(run: () => void): () => void {
  const g = globalThis as unknown as {
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
    cancelIdleCallback?: (id: number) => void;
  };
  if (g.requestIdleCallback && g.cancelIdleCallback) {
    const id = g.requestIdleCallback(run, { timeout: 2000 });
    return () => g.cancelIdleCallback!(id);
  }
  const t = setTimeout(run, 250);
  return () => clearTimeout(t);
}

/**
 * Web: verborgene Szene überspringen. `content-visibility: hidden` lässt den Teilbaum ungezeichnet, ohne Treffer, Fokus und
 * Bedienhilfen, behält aber seinen Zustand (Scroll-Lagen, gerechnetes Layout). Anders als `visibility: hidden` (vererbt sich:
 * jeder der 1000+ Knoten des Boards bekäme beim Umschalten einen neuen berechneten Stil) ändert es keinen Stil der Nachfahren,
 * und Stil, Layout und Zeichnen des verborgenen Teilbaums entfallen ganz. Ältere Browser ohne content-visibility
 * (Safari < 18) fallen auf visibility + inert zurück.
 */
const SKIP_SUPPORTED = typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('content-visibility', 'hidden');

function hideScene(el: HTMLElement, hidden: boolean): void {
  if (SKIP_SUPPORTED) {
    el.style.contentVisibility = hidden ? 'hidden' : '';
    return;
  }
  el.style.visibility = hidden ? 'hidden' : '';
  el.inert = hidden;
}

function TabScene({ view, children }: { view: ViewKey; children: ReactNode }) {
  // sichtbar = gewählter Reiter UND keine Route darüber
  const focused = useIsFocused();
  const navigation = useNavigation();
  // Reiter gewählt? Nicht fokussiert, aber die Reiter-Gruppe selbst unfokussiert ⇒ es liegt nur eine Route darüber.
  // Wird mit jedem Fokuswechsel dieser Szene neu bestimmt (useIsFocused rendert dann neu).
  const parent = navigation.getParent();
  const active = focused || (parent ? !parent.isFocused() : false);

  const live = useContext(ThemeNameContext);
  const [kept, setKept] = useState(live);
  // sichtbar: die laufende Palette; verborgen: die zuletzt sichtbare, bis der Leerlauf nachzieht
  const name = focused ? live : kept;
  useEffect(() => {
    if (kept === live) return;
    if (focused) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- merkt die sichtbare Palette für die nächste Verborgenheit
      setKept(live);
      return;
    }
    return whenIdle(() => startTransition(() => setKept(live)));
  }, [focused, live, kept]);

  // direkt am DOM-Knoten, vor dem Zeichnen: kein React-Abgleich des Teilbaums, kein Frame mit beiden Szenen
  const ref = useRef<View>(null);
  // sichtbare Ansicht merken: ein Browser-Zurück/Vor in eine andere übergibt den Zustand (viewScene.ts), und Rückgängig wartet
  // beim Wechsel in die Ansicht eines Eintrags auf diese Meldung (views.ts, showView). The memory per view (r12fs/fs5) learns the
  // first shown view here; a switch that did not come through enterView is handed over here, still before the paint.
  useLayoutEffect(() => {
    if (!focused) return;
    noteActiveView(view);
    noteShownView(view);
  }, [focused, view]);
  useLayoutEffect(() => {
    if (Platform.OS !== 'web') return;
    const el = ref.current as unknown as HTMLElement | null;
    if (!el) return;
    hideScene(el, !focused);
    el.dataset.tabscene = focused ? 'active' : 'hidden';
    el.dataset.view = view;
  }, [focused, view]);

  return (
    <ViewKeyContext.Provider value={view}>
      <ViewActiveContext.Provider value={active}>
        <ThemeNameContext.Provider value={name}>
          <View ref={ref} collapsable={false} style={styles.scene}>
            {children}
          </View>
        </ThemeNameContext.Provider>
      </ViewActiveContext.Provider>
    </ViewKeyContext.Provider>
  );
}

function sceneLayout({ route, children }: { route: { name: string }; children: ReactNode }) {
  return <TabScene view={VIEW_OF_ROUTE[route.name] ?? 'board'}>{children}</TabScene>;
}

/** Keine Tab-Leiste: die Kopfzeile jeder Ansicht trägt die Navigation. */
const NO_TAB_BAR = () => null;

// r14-gf14 (requirement 3): each view has its own boundary inside its shell (ViewErrorBoundary); what fails in the shell itself
// (the topbar) ends here, on the page alone
export { RouteErrorBoundary as ErrorBoundary } from '@/ui/app/ErrorPage';

export default function TabsLayout() {
  // undo and redo of an entry of another view switch there first (C-E2, r12c/p15a Anf. 5): the store reaches the router only
  // through this navigator (it never imports expo-router) – the same switch as the topbar's
  useEffect(() => {
    setViewNavigator(switchView);
    return () => setViewNavigator(undefined);
  }, []);
  return (
    <Tabs
      backBehavior="fullHistory"
      tabBar={NO_TAB_BAR}
      screenLayout={sceneLayout}
      screenOptions={{ headerShown: false, lazy: true, freezeOnBlur: false, animation: 'none' }}
    >
      {/* r13-gk3 (R5-E2): `index` first, so `/` stays the start (the week board); the day plan's place in the bar is VIEW_KEYS'.
          r14-ro (N262; überholt: r14-gf7, N214-9): the rest in the bar's order – Kalender, (Wochenboard,) Tagesplan, Pinnwand,
          Markdown; only the week board stands first here, as the start. r14-ph (ME20): Fotos at the end (/fotos) */}
      <Tabs.Screen name="index" />
      <Tabs.Screen name="calendar" />
      <Tabs.Screen name="tagesplan" />
      <Tabs.Screen name="pinnwand" />
      <Tabs.Screen name="dateien" />
      <Tabs.Screen name="fotos" />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  scene: { flex: 1 },
});
