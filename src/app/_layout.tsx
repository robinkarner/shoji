// Kaltstart-Marke 'jsStart' (Plan §10.1): MUSS der erste Import bleiben – Importe laufen in Quellreihenfolge vor dem Modulkörper.
import '@/dev/markJsStart';

import { Stack } from 'expo-router';
import { useEffect } from 'react';
import { Platform, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { FOCUSED_RING_WIDTH, SELECT_RING } from '@/core/layout/choiceSign';
import { PerfHud } from '@/dev/PerfHud';
import { onLeave } from '@/platform/lifecycle';
import { saveOpenDrafts } from '@/ui/state/openDrafts';
import { DbGate } from '@/ui/common/DbGate';
import { HomeScreenTop } from '@/ui/app/HomeScreenTop';
import { useDropGuard } from '@/ui/common/dropGuard';
import { useGhostClickShield } from '@/ui/common/ghostClickShield';
import { useSecondTapGuard } from '@/ui/common/secondTapGuard';
import { ToastHost } from '@/ui/common/Toast';
import { useKeyboardShortcuts } from '@/ui/common/useKeyboardShortcuts';
import { useScrollAreaStyle } from '@/ui/common/scrollArea';
import { useAppStore } from '@/ui/state/appStore';
import { ROOT_TOUCH_PROPS } from '@/ui/board/cardTap';
import { DragLayer } from '@/ui/drag/DragLayer';
import { ItemDialogsHost } from '@/ui/app/ItemDialogs';
import { ColumnMenuHost, ItemMenuHost } from '@/ui/app/ItemMenu';
import { MoveSheetHost } from '@/ui/app/MoveSheet';
import { pageEnterOptions } from '@/ui/app/pageEnter';
import { ViewMenuHost } from '@/ui/app/ViewMenu';
import { DocChipDragLayer, DocTakeLayer } from '@/ui/library/DocChipDragLayer';
import { DocumentDialogsHost } from '@/ui/library/DocumentDialogs';
import { CanvasCardMenuHost } from '@/ui/canvas/CanvasCardMenu';
import { DragProvider } from '@/ui/drag/DragContext';
import { StoreBoot } from '@/ui/app/StoreBoot';
import { useDeliveryUpdates } from '@/ui/app/deliveryUpdates';
import { useSyncAutoRun } from '@/ui/settings/SyncSection';
import { useAppFonts } from '@/ui/theme/fonts';
import { SystemTheme } from '@/ui/theme/SystemTheme';
import { ThemeProvider, useBootPalette, useTheme, useThemeName } from '@/ui/theme/useTheme';
import { useThemeColorMeta } from '@/ui/theme/useThemeColorMeta';

/**
 * Routen über den Ansichten (Einstellungen, Details am Handy): im Web als durchsichtige Darstellung. Der Web-Stack setzt
 * sonst die Ansicht darunter auf display: none – alle onLayout-Hörer melden 0 × 0, die Scroll-Lage geht verloren, und nach
 * der Rückkehr federt das Board neu ein und springt (Prüfung 11: ipad-hoch-board-bewegt-sich-nach-rueckkehr). So bleibt sie
 * gelayoutet; die Route deckt sie mit ihrem eigenen Grund ab, und die Reiter-Szene darunter ist verborgen und inert
 * (src/app/(tabs)/_layout.tsx). Nativ bleibt es ein normaler Bildschirm (dort hält der Stack die Ansicht ohnehin).
 */
const OVER_VIEWS = Platform.OS === 'web' ? ({ presentation: 'transparentModal' } as const) : {};
/** r14-kr3 (E60): the element's, the document's and the picture's page – natively with the stack's entrance (web: in the page). */
const PAGE = Platform.OS === 'web' ? OVER_VIEWS : pageEnterOptions;

/** Web: App-Oberfläche nicht markierbar (Ziehen über Köpfe markierte sonst Text); Eingaben bleiben editierbar, das Lesen gibt Text frei. */
const NO_SELECT = (Platform.OS === 'web' ? { userSelect: 'none' } : {}) as object;

/**
 * Web: ein Tastatur-Fokusring für alle bedienbaren Elemente (Pressable = div mit tabindex), Farbe aus dem Theme (accent).
 * Nur bei :focus-visible – Maus und Touch zeigen keinen Ring. Eingaben (input/textarea) behalten den eigenen Ring aus Field.
 * Im inversen Toast (data-toast="inverse", Toast.tsx) in toastAction: accent auf toastBg lag unter 3:1 (Deep 2,62, Lite 2,90).
 */
function useFocusRingStyle(accent: string, onToast: string, selection: string, selectionInk: string) {
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    let el = document.getElementById('app-focus') as HTMLStyleElement | null;
    if (!el) {
      el = document.createElement('style');
      el.id = 'app-focus';
      document.head.appendChild(el);
    }
    el.textContent = [
      // [data-focustarget]: focus targets outside the tab order (tabindex -1, e.g. the current week's KW label, WeekRow)
      ':is([tabindex]:not([tabindex="-1"]), button, a[href], [data-focustarget]):not(input):not(textarea):focus-visible {',
      `  outline: 2px solid ${accent}; outline-offset: 2px;`,
      '}',
      // [data-focusinside] (ToolButton `ringInside`, R13-GK2-G5): the ring inside the button's own rounded edge – a pinboard
      // island has 4 px around its buttons, a ring 2 px apart covered the island's round edge with a square frame. R13-GK2-B6: the
      // ring is the face's (the button's first child), drawn over its fill – on the button it lay under the chosen tool's face
      // (accentSoft) and could not be seen; a button without a face of its own keeps the ring on itself
      ':is([tabindex]:not([tabindex="-1"]), button)[data-focusinside]:not(input):not(textarea):focus-visible { outline-offset: -2px; }',
      ':is([tabindex]:not([tabindex="-1"]), button)[data-focusinside]:not(input):not(textarea):focus-visible:has(> [data-focusface]) { outline: none; }',
      `:is([tabindex]:not([tabindex="-1"]), button)[data-focusinside]:focus-visible > [data-focusface] { outline: 2px solid ${accent}; outline-offset: -2px; }`,
      // R14-KO-G2 (IconButton `ringOnFace`): a small sign's ring 2 px around its face, as with the mouse – at the touch the 44-px
      // target's ring lay on the text beside it and reached past the form's edge
      ':is([tabindex]:not([tabindex="-1"]), button)[data-focusinside]:focus-visible > [data-focusface="out"] { outline-offset: 2px; }',
      // r14-ma1 (1a, N283): a chosen element (card, block, chip; selectionSign
      // ringedMark) with the focus shows ONE ring from the place of its selection's ring outwards, never two around each other (at
      // the board's card the outer one a box with sharp corners). Sammelrunde Los 1.0.2-D (R14-MA1-G2): as strong as without the
      // focus – Enter or Esc in an open title gives the focus back to its element, and one state had two strengths; 1 px stronger
      // only where Tab or an arrow brought the focus (`data-keyfocus`, useKeyboardShortcuts). !important: at block and chip the
      // selection's ring is an inline outline
      `[data-ringed]:focus-visible { outline: ${SELECT_RING.width}px solid ${accent} !important; outline-offset: ${SELECT_RING.offset}px !important; }`,
      `[data-ringed][data-keyfocus]:focus-visible { outline-width: ${FOCUSED_RING_WIDTH}px !important; }`,
      // Sammelrunde Los 1.0.2-D (R14-MA1-B1): the empty place of a pulled element shows its dashes, no ring around them
      '[data-emptyplace]:focus-visible { outline: none !important; }',
      `[data-toast="inverse"] :is([tabindex]:not([tabindex="-1"]), button, a[href]):focus-visible { outline-color: ${onToast}; }`,
      ':focus:not(:focus-visible) { outline: none; }',
      // r14-gf5 (R14-GF5-G3): the marked title (a new item's „Neue Aufgabe“) in the palette's tone instead of the system blue – as
      // the title fields' native selectionColor (InlineTitle TITLE_SELECTION)
      `[data-titlefield]::selection { background-color: ${selection}; color: ${selectionInk}; }`,
    ].join('\n');
  }, [accent, onToast, selection, selectionInk]);
}

/** Tastenkürzel als eigenes Blatt: es folgt der Adresse (usePathname) – ein Ansichtswechsel rendert so nur dieses Blatt, nicht den Root samt Stack. */
function KeyboardShortcuts() {
  useKeyboardShortcuts();
  return null;
}

function Themed() {
  const theme = useTheme();
  const name = useThemeName();
  const hud = useAppStore((s) => s.settings.hud);
  // Web: Kompatibilitäts-Klicks nach einem Tipp treffen keinen eben geöffneten Schirm (Entscheidung D1)
  useGhostClickShield();
  // r12s/p08: a second tap shortly after a card tap belongs to that card, whatever glided under the pointer (web)
  useSecondTapGuard();
  // r13-g15 (G15-E4): a file or link let go where nothing takes it never makes the browser leave the app (web)
  useDropGuard();
  // r14-gf14 (requirement 1, Z-2): leaving the foreground (and on the web closing the tab) saves every open field, the field stays
  useEffect(() => onLeave(saveOpenDrafts), []);
  // sync (§8.2, r13-s2): a run at the start, on the way back into the foreground and shortly after a change – once at the root
  useSyncAutoRun();
  // Los 1.1-W W3 (web): service worker and the hint „Neue Version da“ of a delivered version (natively nothing)
  useDeliveryUpdates();
  useFocusRingStyle(theme.c.accent, theme.c.toastAction, theme.c.accentLine, theme.c.ink);
  // r13-gk1 (N187 R9): the wanted scroll areas draw thin bars in the border's tone (web)
  useScrollAreaStyle(theme.c.borderStrong);
  // Browser-/PWA-Rahmen folgt der obersten Fläche (Kopfzeile auf bar), nicht dem Grund
  useThemeColorMeta(theme.c.bar, name);
  return (
    // r14-gf5 (requirement 6): natively every touch start passes the root first – the mark „Tipp daneben“ lapses there (cardTap)
    <View style={[{ flex: 1, backgroundColor: theme.c.bg }, NO_SELECT]} {...ROOT_TOUCH_PROPS}>
      {/* r14-fs (E1): the choice for keyboard, sheets, alerts and the status bar */}
      <SystemTheme />
      <KeyboardShortcuts />
      <Stack screenOptions={{ headerShown: false, animation: 'none', contentStyle: { backgroundColor: theme.c.bg } }}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="settings" options={OVER_VIEWS} />
        {/* r13-s2: „Sync & Geräte“ over the views like the settings */}
        <Stack.Screen name="sync" options={OVER_VIEWS} />
        <Stack.Screen name="item/[id]" options={PAGE} />
        <Stack.Screen name="doc/[id]" options={PAGE} />
        {/* r13-s6 (R13-S6-B8): an image card's details below 768 px */}
        <Stack.Screen name="image/[id]" options={PAGE} />
      </Stack>
      {/* r12c/p16b2: the mark of a Shift-drop lies below the lifted card, a dragged document chip has its own layer above */}
      <DocTakeLayer />
      <DragLayer />
      <DocChipDragLayer />
      <ItemMenuHost />
      {/* r14-mw (E25): the sheet „Verschieben nach“ of the item menu and the pinboard's card menu */}
      <MoveSheetHost />
      <ItemDialogsHost />
      <ColumnMenuHost />
      <ViewMenuHost />
      <DocumentDialogsHost />
      <CanvasCardMenuHost />
      {hud ? <PerfHud /> : null}
      <ToastHost />
    </View>
  );
}

// r14-gf14 (requirement 3, Z-7): what no route's own boundary catches (the providers, the topbar of a tab's error page) shows the
// error page alone instead of ending the app natively or leaving an empty page on the web
export { RouteErrorBoundary as ErrorBoundary } from '@/ui/app/ErrorPage';

export default function RootLayout() {
  const fontsLoaded = useAppFonts();
  const bootPalette = useBootPalette();
  // Im Web nicht blockieren (Fallback-Schrift, dann swap); nativ warten, damit Maße stimmen.
  if (!fontsLoaded && Platform.OS !== 'web') return <View style={{ flex: 1, backgroundColor: bootPalette.bg }} />;
  return (
    // N422: in a web app on Apple's home screen every reader of the top inset gets the reserve below the status bar (natively
    // and in a browser tab a pass-through)
    <HomeScreenTop>
      <GestureHandlerRootView style={{ flex: 1 }}>
        <DbGate>
          <StoreBoot>
            <DragProvider>
              {/* Hell/Dunkel im Hintergrund nachzeichnen (D3): erst hier, nach dem Laden der Einstellungen – sonst begänne die
                  App in der Systemdarstellung und wechselte gleich darauf */}
              <ThemeProvider>
                <Themed />
              </ThemeProvider>
            </DragProvider>
          </StoreBoot>
        </DbGate>
      </GestureHandlerRootView>
    </HomeScreenTop>
  );
}
