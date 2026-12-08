// Inspector als Overlay (Plan §6.5, 768–1327 px – r12s/p10, E-06 A: also the iPad in portrait, before only from 1024 –, wenn die
// Spalten neben einer In-flow-Leiste zu schmal würden), mit shadow2 und Rundung zum Inhalt hin. Element-Leiste rechts (Robin N083,
// N095, V408; r13-g5, r13-g6, r13-g7): the edge comes from sideEdge – on the board, in the calendar and on the pinboard the panel
// stands at the right edge and slides in from there (translateX width → 0), rounded on its left (r12s/p08: one side per view, no
// switching when the chosen card lies beneath – the pinboard's camera frees such a card beside it, core/canvas/camera.ts).
// Runde 11 D11: kein blockierender Scrim. Ein Tipp außerhalb des Panels schließt es UND wirkt am Ziel (Google Kalender, Notion):
// ein anderes Kasterl wechselt direkt die Auswahl (das Panel bleibt und zeigt es), freie Fläche, Kopfzeile oder Knöpfe schließen
// und tun zugleich ihr Eigenes. Gelauscht wird in der Capture-Phase auf pointerdown, ohne preventDefault. In den ersten 300 ms
// nach dem Öffnen zählt kein Tipp als „daneben“ (Rest der öffnenden Geste, D1). Esc schließt über die Tastatur-Ebenen.
// r14-gf13 (Auftrag runde14-1.0.1 Paket GF13; überholt: „Nativ bleibt ein durchsichtiger Scrim, dessen Tipp schließt“): natively
// the same rule without a document – no full-area Pressable over the view any more (its tap only closed, a second card or the
// „+“ took two taps, nothing beside could scroll); the panel's row watches the touch (useTapBeside), what keeps the details open
// carries keepOpen's mark (the panel itself too), VoiceOver's escape on the panel is „Details schließen“.
// Nur offen oder zu (r12s/p08): kein eingeklappter Streifen mehr; Schließen (X, Esc, Tipp daneben) hebt die Auswahl auf.
// r12fs/fs5 (Robin N056 point 2): the overlay of a hidden view stays open (its view keeps its selection) and ignores every tap
// while hidden – a tap on the board does not close the pinboard's overlay left open behind it.
// Same opening feel as the in-flow hull (r12s/p08 requirement 5): the panel slides in from its edge with the one duration
// and curve (webTransition on transform, web only) – `open` turns true one painted frame after the mount (useSidePanel) and
// false while it slides out again; the host keeps it mounted until the slide-out is done.

import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { type AccessibilityActionEvent, Platform, StyleSheet, View } from 'react-native';

import type { SideEdge } from '@/core/layout/breakpoints';
import { useRenderProbe } from '@/dev/renderProbe';
import { inHiddenScene } from '@/ui/common/useKeyboardShortcuts';
import { RADIUS } from '@/ui/theme/tokens';
import { useTheme } from '@/ui/theme/useTheme';
import { webTransition } from '@/ui/theme/webTransition';

import { KEEP_OPEN, KEEP_OPEN_TOUCH } from './keepOpen';

/** So lange nach dem Öffnen gilt ein Druck außerhalb noch als Teil der öffnenden Geste (D1). */
export const OVERLAY_ARM_MS = 300;

/** The name of closing the details beside the X (r14-gf13 requirement 4; until then the native scrim said „Inspector schließen“). */
export const DETAILS_CLOSE_LABEL = 'Details schließen';

/** Web: Markierung des Overlay-Panels (data-overlay="details", data-overlaystate="open|closed") für Tests und Hilfen. */
function overlayMark(open: boolean, edge: SideEdge): object {
  return Platform.OS === 'web' ? { dataSet: { overlay: 'details', overlaystate: open ? 'open' : 'closed', overlayedge: edge } } : {};
}

/** Natively: VoiceOver's escape (two-finger scrub) anywhere in the panel closes the details – the name „Details schließen“. */
const CLOSE_ACTIONS = [{ name: 'escape', label: DETAILS_CLOSE_LABEL }];

/**
 * The panel slides in and out (web only; same duration and curve as the in-flow hull). r14-sl1: and glides to a new stage's width
 * (its content keeps its own width at the window edge, DetailsSide).
 */
const SLIDE = webTransition('transform, width');

/**
 * R13-GK3-B5, R13-GK3-G3 (SPEZ N187 §2.5 „ändert … keinen Ton“): the panel's shadow (shadow2, up to 16 px above it) fell over the
 * top bar's hairline and its lowest rows and darkened them. Web: cut at the panel's top edge – the shadow stays at its side and
 * below (40 px of room is more than shadow2 reaches).
 */
const SHADOW_BELOW_BAR = (Platform.OS === 'web' ? { clipPath: 'inset(0px -40px -40px -40px)' } : {}) as object;

export interface InspectorOverlayProps {
  onClose: () => void;
  /** true: slid in (set one painted frame after the mount); false: slides out, the host unmounts it afterwards. */
  open: boolean;
  /** The window edge the panel stands at and slides in from (sideEdge, r13-g5). */
  edge: SideEdge;
  /**
   * r14-sl1 (E17): the panel's width – its stage in the window's class, clamped over the view (useSidePanel `panelWidth`; überholt:
   * inspectorWidthFor, 320 up to 1332 px); compact „wide“ the whole view.
   */
  width: number;
  /** r14-sl1 (E17 e): compact „wide“ – the panel fills the view, square (no rounded edge towards a view it no longer leaves free). */
  full?: boolean;
  children: ReactNode;
}

export function InspectorOverlay({ onClose, open, edge, width, full = false, children }: InspectorOverlayProps) {
  useRenderProbe('InspectorOverlay');
  const theme = useTheme();
  const panelRef = useRef<View | null>(null);
  const right = edge === 'right';

  // Tipp daneben schließt und wirkt am Ziel (kein Scrim im Web)
  const onCloseRef = useRef(onClose);
  useLayoutEffect(() => {
    onCloseRef.current = onClose;
  });
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    const openedAt = Date.now();
    const onDown = (e: PointerEvent) => {
      if (Date.now() - openedAt < OVERLAY_ARM_MS) return;
      const target = e.target as Element | null;
      const panel = panelRef.current as unknown as HTMLElement | null;
      // an overlay left open in a hidden view (r12fs/fs5, W10: the view keeps its state) takes no part in the shown view's taps
      if (panel && inHiddenScene(panel)) return;
      if (!target || (panel && panel.contains(target))) return;
      if (target.closest?.(KEEP_OPEN)) return;
      onCloseRef.current();
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => document.removeEventListener('pointerdown', onDown, true);
  }, []);
  // natively: a touch in the panel is no tap beside it (keepOpen), and VoiceOver's escape closes
  const nativeProps = useMemo<object>(
    () =>
      Platform.OS === 'web'
        ? {}
        : {
            ...KEEP_OPEN_TOUCH,
            accessibilityActions: CLOSE_ACTIONS,
            onAccessibilityAction: (e: AccessibilityActionEvent) => {
              if (e.nativeEvent.actionName === 'escape') onCloseRef.current();
            },
          },
    [],
  );

  return (
    <View
      ref={panelRef}
      {...overlayMark(open, edge)}
      {...nativeProps}
      // while sliding out the panel takes no taps (they belong to whatever lies beneath); closed it waits just beyond its edge
      style={[
        styles.panel,
        right ? styles.right : styles.left,
        full && styles.square,
        SHADOW_BELOW_BAR,
        SLIDE,
        { width, transform: [{ translateX: open ? 0 : right ? width : -width }], boxShadow: theme.c.shadow2, backgroundColor: theme.c.surface2 },
        !open && styles.leaving,
      ]}
    >
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { position: 'absolute', top: 0, bottom: 0, overflow: 'hidden' },
  // rounded towards the view (the edge it stands at stays square); r14-sl1: a right panel's content stands at the window edge (it is
  // clipped on the view's side while the panel glides to a new width)
  left: { left: 0, borderTopRightRadius: RADIUS.surface, borderBottomRightRadius: RADIUS.surface },
  right: { right: 0, alignItems: 'flex-end', borderTopLeftRadius: RADIUS.surface, borderBottomLeftRadius: RADIUS.surface },
  leaving: { pointerEvents: 'none' },
  // r14-bf (P35): each corner by name – `borderRadius: 0` lost against the named corners of `left` / `right`, a round corner stayed
  square: { borderTopLeftRadius: 0, borderTopRightRadius: 0, borderBottomLeftRadius: 0, borderBottomRightRadius: 0 },
});
