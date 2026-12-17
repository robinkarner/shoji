// Details beside a view (r12s/p08): the ONE hull every view uses – a row with the panel, the view and, at 768–1327 px (r12s/p10:
// from 768, before 1024), the overlay above the view. The edge comes from sideEdge – the element panel of board, calendar and
// pinboard (its overlay only) at the device's choice for the view (r13-kl1: board left, calendar and pinboard right by default;
// on the right the hull after the view, the overlay at the right edge – r13-g5 to g7), the library („Editor & Dateien“) on the
// left. The hull takes the panel's glide width (useSidePanel)
// and slides per CSS transition (webTransition, 260 ms, nothing per frame from React); its content is aligned to the window edge
// the panel stands at and clipped, so it stands still while the hull glides – on the left the view slides right of it, on the
// right the view's right edge slides over it (the exact mirror). Two states only: closed (width 0) and open – no collapsed
// strip, one button „Schließen“ (X) in the details head (N038 Punkt 8). Below 768 px the details are a route (item/[id]); the
// hull is then absent and the view fills the row.
// r12c/p15a (Anf. 3): the content comes from the view (renderContent) – the shell (ViewShell) puts this hull around every view;
// a persistent panel (the library, 16a) shows its content without a selection.
// r13-g5 (G5-E6): a right panel stands after the view in the DOM as well – Tab reaches it after the view's content.
// r13-kl1 (KL1-E1, KL1-E5): the side is the device's choice per view (panelSidePref.ts, the board left by default). A switch while
// the panel is open puts it on the new side without a glide across the view: the hull stands in its other slot (its content
// mounts once more – nothing is lost, the selection stays), the overlay is a new one keyed by its edge (a transform transition
// from beyond one edge to beyond the other would fly across the view).
// r14-gf13 (Auftrag runde14-1.0.1 Paket GF13; Systemanalyse navigation N1, gleichheit F-1): natively no full-area scrim lies over
// the view any more – the row watches the touches while the overlay stands open (useTapBeside, the responder is never taken): a tap
// beside closes the details and acts at its target, an element of keepOpen keeps them, a scroll, pan or zoom beside goes on.
// r14-sl1 (Auftrag runde14-1.0.2-teil-b Paket SL1, E17, E19): the panel's width in stages (useSidePanel `panelWidth`); the content
// gets its width and the switch through context (PanelContentWidthContext, PanelSwitchContext – the Inspector's head shows the
// switch). A stage change glides like the opening: the hull's (or the overlay's) width per CSS transition, the content keeps the
// wider of old and new width until the glide has ended (it is clipped, never relaid per frame). Compact „wide“ (`full`): the hull
// lies over the view with the whole width (absolute, at its edge), a spacer keeps the narrow stage's room in the row – the view
// beside does not relayout; the hull stays absolute until it has glided back.
// r14-sz (Auftrag runde14-1.0.2-teil-b Paket SZ requirement 1): the element panel's edge (PanelEdge) – in the row at the inner edge
// of the hull or the overlay, while it stands open and only where a mouse points; not at compact „wide“ (the whole view, E17 c).

import { type ReactNode, useEffect, useMemo } from 'react';
import { Platform, type StyleProp, StyleSheet, View, type ViewStyle } from 'react-native';

import type { Id } from '@/core/domain/types';
import type { SideEdge } from '@/core/layout/breakpoints';
import { useRenderProbe } from '@/dev/renderProbe';
import { isTouchPointer } from '@/ui/common/IconButton';
import { useTheme } from '@/ui/theme/useTheme';
import { useLingerWhileGliding, useValueAfterPaint, useWiderWhileGliding, webTransition } from '@/ui/theme/webTransition';

import { Inspector } from './Inspector';
import { InspectorOverlay } from './InspectorOverlay';
import { PanelEdge } from './PanelEdge';
import { PanelContentWidthContext, type PanelSwitch, PanelSwitchContext } from './PanelWidthToggle';
import { SideBesideRightContext, SideCoverContext, SideCoverLeftContext } from './sideCover';
import type { SidePanel } from './useSidePanel';
import { useTapBeside } from './useTapBeside';

/** The hull glides open and shut (web only); lanes, heads and day columns share the duration and curve. */
const SIDE_SLIDE = webTransition('width');


/** Web: `data-side="details"`, `data-sidestate="open|closed"` and `data-sideedge="left|right"` on the hull for tests and measurement. */
function sideMark(open: boolean, edge: SideEdge): object {
  return Platform.OS === 'web' ? { dataSet: { side: 'details', sidestate: open ? 'open' : 'closed', sideedge: edge } } : {};
}

/**
 * Web: the row carries `data-siderow="right|left"` – a panel on the right its clip rule (see ensureClipRule); 1.1-WN-GP1/GP2: the
 * board finds the hull beside it through it (Board, glidesFromWhereDrawn).
 */
function rowMark(edge: SideEdge): object {
  return Platform.OS === 'web' ? { dataSet: { siderow: edge } } : {};
}

/**
 * Web: the gliding hull clips with `overflow: clip`, not `hidden` – a hidden box can still be scrolled programmatically (focus
 * into the clipped part, scrollIntoView): while the hull was 337 px wide the browser scrolled it 9 px to reveal the „⋯“ button,
 * and snapped back when the hull reached its width – the item menu stood 9 px beside its button. `clip` forbids that.
 * r13-g5: the row of a right panel clips sideways the same way – the overlay waits beyond the window's right edge while it
 * slides in and out, and a focus into it (the title of a new item) must not scroll an ancestor sideways (a left overlay waits
 * at negative x, where nothing can scroll). Only x: the overlay's shadow keeps falling over the topbar's lower edge.
 */
let clipRuleAdded = false;
function ensureClipRule(): void {
  if (clipRuleAdded || Platform.OS !== 'web' || typeof document === 'undefined') return;
  clipRuleAdded = true;
  const style = document.createElement('style');
  style.textContent = '[data-side="details"] { overflow: clip !important; } [data-siderow="right"] { overflow-x: clip; }';
  document.head.appendChild(style);
}

/** Where the content stands: in the in-flow hull or in the overlay. */
export type SideWhere = 'inflow' | 'overlay';

/** The overlay stands open over the view (its slide in and out takes the same commit). */
export function overlayStandsOpen(panel: SidePanel): boolean {
  return !!panel.overlayItemId && panel.open && panel.overlayIn;
}

/**
 * Content of the panel for the shown id (r12c/p15a, Anf. 3): board and calendar give the Inspector (inspectorContent), the
 * pinboard its card or note, the library its list (persistent: the id may be undefined – nothing highlighted). `edge` is the
 * window edge the panel stands at (r13-g5): the content draws its edge line towards the view.
 */
export type SideContent = (id: Id | undefined, where: SideWhere, edge: SideEdge) => ReactNode;

/** The details of an item (board, calendar): native in-flow the panel shields itself against the second tap of a double tap. */
export function inspectorContent(onClose: () => void): SideContent {
  return function renderInspector(id, where, edge) {
    return id ? <Inspector itemId={id} onClose={onClose} edge={edge} shield={where === 'inflow' && Platform.OS !== 'web'} /> : null;
  };
}

export interface DetailsSideProps {
  panel: SidePanel;
  /** Closes the details: clears the selection (X and Esc do the same). */
  onClose: () => void;
  /** What the panel shows (r12c/p15a: the shell's one panel for every view). */
  renderContent: SideContent;
  /** Style of the row (background, safe-area padding). */
  style?: StyleProp<ViewStyle>;
  /** The view itself (board, calendar, …). */
  children: ReactNode;
}

export function DetailsSide({ panel, onClose, renderContent, style, children }: DetailsSideProps) {
  useRenderProbe('DetailsSide');
  useEffect(() => {
    ensureClipRule();
  }, []);
  const persistent = panel.mode === 'persistent';
  const edge = panel.edge;
  const right = edge === 'right';
  // r14-sl1: the content's width (the wider one while the panel glides narrower) and the switch for the head
  const contentWidth = useWiderWhileGliding(panel.panelWidth);
  const { stage, toggle, full, wideFull } = panel;
  const panelSwitch = useMemo<PanelSwitch | undefined>(() => (toggle ? { stage, toggle, full, wideFull } : undefined), [stage, toggle, full, wideFull]);
  // compact „wide“: the hull over the view (absolute) – also while it glides back to the narrow stage; its width one painted frame
  // after the switch (the content's relayout is painted first, then the glide starts, as at the opening). GP1: the same while a new
  // card's title is written (writeOver) – there the spacer stays 0 until the writing ends, then glides to the hull's width
  const over = useLingerWhileGliding((panel.full || !!panel.writeOver) && panel.placement === 'inflow');
  const overWidth = useValueAfterPaint(!panel.open ? 0 : panel.full ? panel.panelWidth : panel.width);
  const content = (where: SideWhere, id: Id | undefined) =>
    persistent ? (
      renderContent(id, where, edge)
    ) : (
      <PanelContentWidthContext.Provider value={contentWidth}>
        <PanelSwitchContext.Provider value={panelSwitch}>
          <View style={[styles.content, { width: contentWidth }]}>{id ? renderContent(id, where, edge) : null}</View>
        </PanelSwitchContext.Provider>
      </PanelContentWidthContext.Provider>
    );
  const hull =
    panel.placement === 'inflow' ? (
      <View style={[styles.side, right && styles.sideRight, over ? [styles.over, right ? styles.overRight : styles.overLeft, { width: overWidth }] : { width: panel.width }, SIDE_SLIDE]} {...sideMark(panel.open, edge)}>
        {/* native: no glide – the view jumps under the finger, the panel shields itself against the second tap of a double tap */}
        {panel.itemId || persistent ? content('inflow', panel.itemId) : null}
      </View>
    ) : null;
  // the narrow stage's room in the row while the hull lies over the view (compact „wide“)
  const spacer = over ? <View style={[styles.spacer, { width: panel.writeOver || !panel.open ? 0 : panel.width }, SIDE_SLIDE]} /> : null;
  // G5-E5: the part of the view's right edge the overlay covers while it stands open (its slide in and out takes the same commit);
  // r13-gk2: on the left the same for the view's left edge (the pinboard's island with its name)
  const overlayOpen = overlayStandsOpen(panel);
  // r14-sl1: compact „wide“ covers the whole view – nothing beside it to step aside (the „+“ pair, the islands, the grid's shift)
  const covered = overlayOpen && !panel.full ? panel.panelWidth : 0;
  // Nacharbeit Los 1.0.2-B: the panel open in the flow on the right – the view's right edge stands near the window's middle
  const besideRight = right && panel.placement === 'inflow' && panel.open && !over ? panel.width : 0;
  // natively: a tap beside the open overlay closes it and acts at its target (the web listens at the document, InspectorOverlay);
  // the topbar above the row has its own listener (ViewShell, R14-GF13-B1)
  const tapBeside = useTapBeside(overlayOpen, onClose);
  // r14-sz: the edge at the panel's inner edge – in the flow at the hull's width, over the view at the overlay's (only once it stands)
  const theme = useTheme();
  const edgeAt = panel.placement === 'inflow' ? (panel.open && !over ? panel.width : 0) : overlayOpen && !panel.full ? panel.panelWidth : 0;
  const resize = panel.resize;
  const panelEdge =
    resize && edgeAt > 0 && !persistent && !isTouchPointer() ? (
      <PanelEdge edge={edge} at={edgeAt} snaps={resize.snaps} width={panel.edgeWidth ?? panel.panelWidth} onCommit={resize.commit} label="Breite der Leiste" theme={theme} mark="details" />
    ) : null;
  return (
    <View style={[styles.row, style]} {...rowMark(edge)} {...tapBeside}>
      {right ? null : hull}
      {right ? null : panelEdge}
      {right ? null : spacer}
      <View style={styles.main}>
        <SideCoverContext.Provider value={right ? covered : 0}>
          <SideCoverLeftContext.Provider value={right ? 0 : covered}>
            <SideBesideRightContext.Provider value={besideRight}>{children}</SideBesideRightContext.Provider>
          </SideCoverLeftContext.Provider>
        </SideCoverContext.Provider>
      </View>
      {right ? spacer : null}
      {right ? panelEdge : null}
      {right ? hull : null}
      {panel.overlayItemId ? (
        <InspectorOverlay key={edge} open={overlayOpen} edge={edge} width={panel.panelWidth} full={panel.full} onClose={onClose}>
          {content('overlay', panel.overlayItemId)}
        </InspectorOverlay>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flex: 1, flexDirection: 'row' },
  main: { flex: 1, minWidth: 0 },
  // the growing hull clips its content instead of wrapping it; the content keeps its own width and stays at the window edge
  side: { height: '100%', overflow: 'hidden' },
  // a right hull: the content is right-aligned – it overflows (and is clipped) on the side towards the view while the hull glides
  sideRight: { alignItems: 'flex-end' },
  // r14-sl1: compact „wide“ – the hull over the view, from its edge; above the view's own layers (the touch „+“ pair, the ghost's
  // place stays the drag layer's at the root)
  over: { position: 'absolute', top: 0, bottom: 0, zIndex: 20 },
  overLeft: { left: 0 },
  overRight: { right: 0 },
  spacer: { height: '100%' },
  // the content in its own width (the Inspector, the pinboard's document and image panes alike)
  content: { height: '100%' },
});
