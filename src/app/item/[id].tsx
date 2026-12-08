// Inspector als Vollbild-Route (< 768 px, the phone – r12s/p10, before < 1024 px; r14-fo E11: also below 500 px high, isPhoneLayout). Wird das Element hier gelöscht, geht die Route
// zurück statt in den Leerzustand. Ab 768 px (Fenster vergrößert, geteilter Link, iPad gedreht) gehört das Element ins Panel: mit Verlauf zurück auf die Herkunft (Board oder
// Kalender – dort steht die Auswahl schon im Store und das Panel geht auf), ohne Verlauf Weiterleitung auf /?item=<id>.
// Rückkehr (Schließen, Zurück, Esc – Prüfung 11, handy-15): die Auswahl endet mit der Route. Sonst blieb im Kalender der Block
// markiert (am Uhrzeit-Block mit Griffen), und der erste Tipp auf freie Fläche hob nur die Auswahl auf, statt anzulegen –
// Board und Kalender verhalten sich jetzt gleich. Nur die Weiterleitung ins Panel (≥ 768 px) behält die Auswahl.
// Im Web liegt die Route durchsichtig über der Ansicht (src/app/_layout.tsx): die Ansicht bleibt gelayoutet und steht nach der
// Rückkehr unverändert da.

import { type ErrorBoundaryProps, router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { inspectorPlacement, PHONE_PAGE_MAX_WIDTH } from '@/core/layout/breakpoints';
import { crashProbe } from '@/dev/crashSwitch';
import { RouteErrorPage } from '@/ui/app/ErrorPage';
import { PAGE_ENTER_MARK, PAGE_GROUND, usePageEnter } from '@/ui/app/pageEnter';
import { VIEW_PATH } from '@/ui/app/views';
import { keepPanelOnHandOver } from '@/ui/calendar/detailCardState';
import { openCardMenuBelow } from '@/ui/canvas/CanvasCardMenu';
import { useCloseWithCard } from '@/ui/canvas/useCardPage';
import { Inspector } from '@/ui/inspector/Inspector';
import { useAppStore } from '@/ui/state/appStore';
import { useTheme } from '@/ui/theme/useTheme';

/** Leave the details: back, or (opened directly, no history) to the board. */
function leaveItem(): void {
  if (router.canGoBack()) router.back();
  else router.replace(VIEW_PATH.board);
}

/** r14-gf14 (requirement 3): a failure while drawing shows the error page instead of ending the app; R14-GF14-B2: with „Schließen“. */
export function ErrorBoundary(props: ErrorBoundaryProps) {
  return <RouteErrorPage {...props} where="Details" onClose={leaveItem} />;
}

export default function ItemScreen() {
  crashProbe('details');
  // `card`: the route of a pinboard item card (its tap opens the route at once at the phone, so its menu comes along, Z12)
  const { id, card } = useLocalSearchParams<{ id: string; card?: string }>();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const exists = useAppStore((s) => !!s.items[id]);
  // Höchstens ein Wegnavigieren je Bildschirm: Weiterleitung und „Element verschwunden“ dürfen nicht beide zurückgehen
  const leaving = useRef(false);
  // true: die Route gibt das Element ans Panel weiter (Fenster ≥ 768 px) – die Auswahl bleibt
  const handOver = useRef(false);
  const close = useCallback(() => {
    if (leaving.current) return;
    leaving.current = true;
    // a card's page opened directly (no history) leads to its pinboard
    if (card && !router.canGoBack()) router.replace(VIEW_PATH.canvas);
    else leaveItem();
  }, [card]);
  // r14-fo (E11, AS-47): the phone's operation follows width and height – the page goes back to the panel once the window leaves it
  // (wider than 768 px and higher than 500 px); the view under it opens it again when the window turns back (useRoutedSelection)
  const { width, height } = useWindowDimensions();
  const wide = inspectorPlacement(width, height) !== 'route';
  useEffect(() => {
    if (!wide || !id || leaving.current) return;
    leaving.current = true;
    handOver.current = true;
    if (router.canGoBack()) {
      // Herkunft behalten: die Route darunter zeigt das Panel; Auswahl sicherheitshalber setzen (ohne URL-Sync, die Route ist unfokussiert)
      useAppStore.getState().select(id);
      // r13-u2 (R13-HALT-B1): the calendar shows a selection without its panel as the detail card – the open details stay the panel
      keepPanelOnHandOver();
      router.back();
    } else router.replace({ pathname: VIEW_PATH.board, params: { item: id } });
  }, [wide, id]);

  // Route verlassen (auch per Browser-Zurück oder Esc): Auswahl dieses Elements aufheben, außer bei der Übergabe ans Panel
  useEffect(
    () => () => {
      if (handOver.current) return;
      const s = useAppStore.getState();
      if (s.selectedItemId === id) s.select(undefined);
    },
    [id],
  );

  // Unbekannte Id beim Öffnen zeigt den Leerzustand mit Schließen; verschwindet das Element erst hier, schließt die Route (Befund 4).
  const seen = useRef(exists);
  useEffect(() => {
    if (exists) seen.current = true;
    else if (seen.current) close();
  }, [exists, close]);

  // R14-PT-B4: opened from a pinboard card, the page goes with that card (moved or taken off), as the picture's page does
  useCloseWithCard(card, close);

  // Der zweite Tipp eines schnellen Doppeltipps trifft die eben geöffneten Details nicht: die Schonfrist dafür trägt der
  // Inspector im Vollbild selbst (D12); den Geisterklick des ersten Tipps fängt der Schild am Root (D1).
  // r14-kr3 (E60): the one entrance of the phone's pages (replaces r12s/p08: the step from the left, web only)
  const enter = usePageEnter();
  // R14-FO-G1: in a wide low window (1440 × 480) the page stands in the middle at PHONE_PAGE_MAX_WIDTH, as the settings do; its
  // content's width is known before the first frame (the day choice's rows), the safe area left out
  const pageWidth = Math.min(width - insets.left - insets.right, PHONE_PAGE_MAX_WIDTH);
  return (
    // Safe-Area: das Vollbild-Panel ist ganz surface2 (Kopf und Abschnitte) – die Streifen am iPhone quer setzen genau diese Fläche fort
    <View style={[{ flex: 1, backgroundColor: theme.c.surface2, paddingTop: insets.top, paddingLeft: insets.left, paddingRight: insets.right }, PAGE_GROUND]}>
      <View {...PAGE_ENTER_MARK} style={[styles.page, enter]}>
        {/* a pinboard card's route (Z12): the tap opened it at once – the card menu stands in the head, never in the title row */}
        <Inspector itemId={id} fullscreen pageWidth={pageWidth} onClose={close} onCardMenu={card ? (anchor) => openCardMenuBelow(card, anchor) : undefined} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // R14-FO-G1: at most PHONE_PAGE_MAX_WIDTH wide, in the middle (a narrower window: its full width, as before)
  page: { flex: 1, width: '100%', maxWidth: PHONE_PAGE_MAX_WIDTH, alignSelf: 'center' },
});
