// Page shell of a view (r12c/p15a, Auftrag runde12-los-c Paket 15a Anf. 3, C-E3; N037
// ): what every view is made of, once – the topbar
// (compact below 768 px), the body on the table tone (`ground`, safe-area insets at the sides; the route pads only the top) and
// ONE side panel (DetailsSide/useSidePanel from Los B P8+9): `selection` (board, calendar, pinboard: closed without a selection,
// the details' placement rule, same width, glide and X everywhere) or `persistent` (the library of „Editor & Dateien“, 16a). The
// shell sets no boundary of its own – placement comes from inspectorPlacement/sidePlacement, the edge from sideEdge: Element-Leiste
// rechts (N083, N095, V408; r13-g5, r13-g6, r13-g7) – the details of board, calendar and pinboard on the right, the library
// on the left (Robin's earlier, N037, holds for the library only).
// The view brings its tab actions (a component that calls useViewActions) and its double action: the second tap of a double
// tap belongs to the element tapped first, also where the view glided away under the pointer (secondTapAction, guard of B P8+9) –
// board and calendar edit the title as built; the pinboard brings its own (17b Anf. 6).

import { type ReactNode, useContext, useEffect, useMemo } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useRenderProbe } from '@/dev/renderProbe';
import { useHomeScreenTopReserve } from '@/ui/app/HomeScreenTop';
import { Topbar } from '@/ui/app/Topbar';
import { ViewKeyContext } from '@/ui/app/viewScene';
import { type SecondTapAction, setSecondTapAction } from '@/ui/common/secondTapAction';
import { DetailsSide, overlayStandsOpen, type SideContent } from '@/ui/inspector/DetailsSide';
import type { SidePanel } from '@/ui/inspector/useSidePanel';
import { useTapBeside } from '@/ui/inspector/useTapBeside';
import { useTheme } from '@/ui/theme/useTheme';

/** No side panel: nothing to close. */
const NO_CLOSE = () => undefined;

/** The side panel of a view: its state (useSidePanel, with its edge), how it closes, what it shows. */
export interface ShellSide {
  panel: SidePanel;
  /** Closing (X, Esc, a tap beside the overlay) clears the selection – only open or closed (N038 point 8). */
  onClose: () => void;
  renderContent: SideContent;
}

export interface ViewShellProps {
  /** Phone (below 768 px): compact topbar. */
  compact: boolean;
  /** The side panel; absent while the view has nothing to show in it yet. */
  side?: ShellSide;
  /** The view's tab actions: a component that declares them (useViewActions) and renders nothing. */
  actions?: ReactNode;
  /** The view's double action for the second tap of a double tap (secondTapGuard). */
  onSecondTap?: SecondTapAction;
  children: ReactNode;
}

export function ViewShell({ compact, side, actions, onSecondTap, children }: ViewShellProps) {
  useRenderProbe('ViewShell');
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const view = useContext(ViewKeyContext) ?? 'board';
  useEffect(() => {
    if (!onSecondTap) return;
    setSecondTapAction(view, onSecondTap);
    return () => setSecondTapAction(view, undefined);
  }, [view, onSecondTap]);
  // the topbar renders only for its own changes (a focus or selection change of the shell does not reach it)
  const topbar = useMemo(() => <Topbar compact={compact} />, [compact]);
  // R14-GF13-B1 (Entscheid der Leitung 2026-11-19: „wie im Browser“): natively a tap on the topbar closes the open details overlay
  // and acts there, as the web's press beside does – the bar lies outside the panel's row, so it watches its touches itself (the
  // same rule, useTapBeside); the view switch keeps the details (KEEP_OPEN_TOUCH, the web's data-viewswitch). Web: nothing (the
  // overlay listens at the document).
  const barTapBeside = useTapBeside(!!side && overlayStandsOpen(side.panel), side?.onClose ?? NO_CLOSE);
  // safe area: the route pads the top, the topbar itself and the body the sides – the strips of an iPhone held sideways lie in
  // the table tone (ground)
  const bodyStyle = { backgroundColor: theme.c.ground, paddingLeft: insets.left, paddingRight: insets.right };
  // N422: in a web app on Apple's home screen the band above the bar (status bar and the reserve below it, HomeScreenTop) takes
  // the bar's tone – the bar reaches up to the screen's edge and the system's blur lies over one plain tone
  const topTone = useHomeScreenTopReserve() > 0 ? theme.c.bar : theme.c.bg;
  return (
    <View style={[styles.screen, { backgroundColor: topTone, paddingTop: insets.top }]}>
      {Platform.OS === 'web' ? topbar : <View {...barTapBeside}>{topbar}</View>}
      {actions}
      {side ? (
        <DetailsSide panel={side.panel} onClose={side.onClose} renderContent={side.renderContent} style={bodyStyle}>
          {children}
        </DetailsSide>
      ) : (
        <View style={[styles.body, bodyStyle]}>{children}</View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  body: { flex: 1 },
});
