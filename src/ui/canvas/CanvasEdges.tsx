// The connections between pinboard cards (r13-z0 requirements 2 and 3; Auftrag runde13-zeichnen Z-E2, Z-E6; Robin N069 „Pfeile“):
// two layers in the surface's world view, below the card shapes and every card (Z-E2 „Verbindungen liegen unter allen Karten“).
//
// Resting layer (CanvasEdgeLayer): every connection whose two cards rest, drawn in ONE drawing in world units – a straight line
// from side to side, the arrow heads, the label as a small pill in the middle (none below 40 % zoom). Stroke 2 and heads 10 world
// units scale with the zoom, so pan and zoom compute nothing per connection. It draws again only when the data change (a
// connection, a card's place or drawn height), the culling's area changes (the line's surrounding rectangle meets it – a line
// between two cards outside the view that crosses it stays drawn), the zoom level changes (labels) or a lift starts or ends. Web:
// one SVG string written into the layer's element outside React, in the setters of its stores (useEdgeScene from the surface's
// commit, the connections, useMovingCards) – the pattern of the shapes layer (SketchLayer): no render of its own; natively
// react-native-svg, rendered from the same stores.
//
// Live layer (CanvasEdgeLive): the connections of moving cards (lifted, carried in a group, landing, springing back, vanishing into
// the delete zone, resized) – from the lift until the last of them has landed (edgeMotion). Per connection a few views whose
// transform (translate and rotate, scaleX for the line, translate for heads and label) and opacity follow the place, size and look
// of its two cards from their SharedValues – each taken one by one (Projektteil „Technik“, rule 3); an end whose card is not
// mounted takes its rectangle from the data. One render when the cards are lifted and one after they landed, none per frame;
// the per-frame work is one derived value per connection (core edgeGeometry). At most LIVE_EDGES_MAX of them; the rest stay where
// they were until the landing. Neither layer takes a pointer (hits are the core's, Z-E4: edgeAtWorld reads the last drawing).
// r13-z0 rest: the chosen connection in `accent` with the stroke 3 (both layers); each write of the web's drawing counts under
// EDGE_DRAW_PROBE (R13-Z0-B3); the ends' marks of the tests only in a dev build (R13-Z0-B2); natively the resting layer renders
// only when the SET of live connections changes (a press on a card without connections renders nothing, R13-Z0-B1).

import { memo, useLayoutEffect, useMemo, useRef } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import Animated, { type SharedValue, useAnimatedStyle, useDerivedValue } from 'react-native-reanimated';
import Svg, { G, Path } from 'react-native-svg';

import {
  type DrawnEdge,
  EDGE_HEAD,
  EDGE_HEAD_HALF,
  EDGE_LABEL_MIN_ZOOM,
  EDGE_STROKE,
  EDGE_STROKE_CHOSEN,
  edgeAt,
  edgeGeometry,
  headAtEnd,
  headAtStart,
  headCorners,
  headLength,
  labelFits,
  liftedScale,
  liveEdges,
  restingEdges,
  scaledAbout,
  trimmedLine,
} from '@/core/canvas/edges';
import type { Rect } from '@/core/canvas/geometry';
import type { CanvasEdge, Id } from '@/core/domain/types';
import { countProbe, useRenderProbe } from '@/dev/renderProbe';
import { Text } from '@/ui/common/AppText';
import { useAppStore } from '@/ui/state/appStore';
import { FONT } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

import { useCanvasUi } from './canvasUi';
import { type CardMotion, cardMotion, type EdgeScene, useEdgeScene, useMovingCards } from './edgeMotion';

const WEB = Platform.OS === 'web';
const NO_EDGES: ReadonlyMap<Id, CanvasEdge> = new Map();
/** The label pill (world units): type size, line, padding; at most 80 characters in one line (Z-E2). */
const LABEL = { size: 12, line: 16, padX: 6, padY: 1 } as const;
/** The box a label is centred in (wider than 80 characters at 12 world units). */
const LABEL_BOX = { width: 720, height: 40 } as const;
/** Room around a line for its label when the culling asks whether it meets the area (half a long label, world units). */
const LABEL_MARGIN = 120;

/** The colour of a connection (Z-E2): `muted`, or the tone of its colour like a note's. */
export function edgeColor(edge: Pick<CanvasEdge, 'colorKey'>, theme: Theme): string {
  return edge.colorKey ? theme.cat(edge.colorKey) : theme.c.muted;
}

/** The ids of the live connections joined by „|“ (a connection id never contains one, canvasEdgeId): equal sets, equal strings. */
function liveKeyOf(edges: ReadonlyMap<Id, CanvasEdge>, has: (id: Id) => boolean, moving: ReadonlySet<Id>): string {
  return edges.size === 0 || moving.size === 0 ? '' : liveEdges(edges.values(), has, moving).map((e) => e.id).join('|');
}
const liveIdsOf = (key: string): ReadonlySet<Id> => (key === '' ? NO_IDS : new Set(key.split('|')));
const NO_IDS: ReadonlySet<Id> = new Set();

/**
 * The connections of the pinboard and which of them the live layer draws now (both layers ask the same, so each line is in one).
 * A layer renders only when that set changes: a lift of a card without connections renders neither (grobes Kriterium c).
 */
function useEdgeSplit(canvasId: Id, has: (id: Id) => boolean): { edges: ReadonlyMap<Id, CanvasEdge>; live: readonly CanvasEdge[] } {
  const edges = useAppStore((s) => s.canvasEdges.get(canvasId)) ?? NO_EDGES;
  const key = useMovingCards((s) => liveKeyOf(edges, has, s.ids));
  const live = useMemo(() => {
    if (key === '') return NO_LIVE;
    const ids = liveIdsOf(key);
    return [...edges.values()].filter((e) => ids.has(e.id));
  }, [key, edges]);
  return { edges, live };
}
const NO_LIVE: readonly CanvasEdge[] = [];

/** The resting drawing from the stores: the connections that rest (not `live`), with their geometry, and whether labels show. */
function restingNow(scene: EdgeScene, edges: ReadonlyMap<Id, CanvasEdge>, live: ReadonlySet<Id>): { drawn: DrawnEdge<CanvasEdge>[]; labels: boolean } {
  if (edges.size === 0) return { drawn: [], labels: scene.labels };
  const byId = new Map(scene.rects.map((r) => [r.id, r] as const));
  return { drawn: restingEdges(edges.values(), (id) => byId.get(id), live, scene.area.width > 0 ? scene.area : undefined, LABEL_MARGIN), labels: scene.labels };
}

/** The live ids now (web, outside React): from the moving cards and the scene's rectangles. */
function liveNow(scene: EdgeScene, edges: ReadonlyMap<Id, CanvasEdge>): ReadonlySet<Id> {
  const moving = useMovingCards.getState().ids;
  if (moving.size === 0 || edges.size === 0) return NO_IDS;
  const byId = new Set(scene.rects.map((r) => r.id));
  return liveIdsOf(liveKeyOf(edges, (id) => byId.has(id), moving));
}

/**
 * The resting lines as last drawn (r13-z0 requirement 5): what a press or the mouse over the surface hits (core edgeAt). Written
 * by the layer whenever it draws; the lines of moving cards are not in it (no press reaches a line while a card moves).
 */
let lastDrawn: readonly DrawnEdge<CanvasEdge>[] = [];

/** The resting connection at a world point within `tolerance` world units (Z-E4: 8 screen px with the mouse, 22 at touch). */
export function edgeAtWorld(x: number, y: number, tolerance: number): CanvasEdge | undefined {
  return edgeAt(lastDrawn, x, y, tolerance)?.edge;
}

/** R13-Z0-B3: every write of the web's resting drawing counts under this probe name (the layer never renders there). */
export const EDGE_DRAW_PROBE = 'CanvasEdgesDraw';

/**
 * The resting connections (see the head of this file). The surface hands it the pinboard, the drawn rectangles, the area and the
 * zoom level through useEdgeScene. Web: no render of its own after mounting – the drawing follows the stores in their setters.
 */
export const CanvasEdgeLayer = memo(function CanvasEdgeLayer({ theme }: { theme: Theme }) {
  useRenderProbe('CanvasEdges');
  return WEB ? <EdgeLayerWeb theme={theme} /> : <EdgeLayerNative theme={theme} />;
});

const num = (v: number) => String(Math.round(v * 100) / 100);
const attr = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** The rectangle around the drawn lines (world units). */
function boundsOf(drawn: readonly DrawnEdge<CanvasEdge>[]): Rect {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const { geometry: g } of drawn) {
    x0 = Math.min(x0, g.x1, g.x2);
    y0 = Math.min(y0, g.y1, g.y2);
    x1 = Math.max(x1, g.x1, g.x2);
    y1 = Math.max(y1, g.y1, g.y2);
  }
  const m = EDGE_HEAD + EDGE_HEAD_HALF;
  return { x: Math.floor(x0 - m), y: Math.floor(y0 - m), width: Math.ceil(x1 - x0 + 2 * m), height: Math.ceil(y1 - y0 + 2 * m) };
}

/** A label is drawn when there is one and it fits on its line (core labelFits). */
function showsLabel(edge: CanvasEdge, length: number): edge is CanvasEdge & { label: string } {
  return !!edge.label && labelFits(length, Array.from(edge.label).length);
}

/** One connection's paths in world units: the line between the heads and the heads (SVG path data). */
function edgePaths(e: CanvasEdge, g: DrawnEdge<CanvasEdge>['geometry']): { line: string; heads: string } {
  const start = headAtStart(e.ends);
  const end = headAtEnd(e.ends);
  const t = trimmedLine(g, start, end);
  const line = t.length > 0 ? `M${num(t.x1)} ${num(t.y1)}L${num(t.x2)} ${num(t.y2)}` : '';
  let heads = '';
  const size = headLength(g.length, (start ? 1 : 0) + (end ? 1 : 0));
  const head = (c: number[]) => `M${num(c[0])} ${num(c[1])}L${num(c[2])} ${num(c[3])}L${num(c[4])} ${num(c[5])}Z`;
  if (end && size > 0) heads += head(headCorners(g.x2, g.y2, g.angle, size));
  if (start && size > 0) heads += head(headCorners(g.x1, g.y1, g.angle + Math.PI, size));
  return { line, heads };
}

/** A connection's look (Z-E2): its colour and stroke – chosen, `accent` with the stroke 3. */
function lookOf(edge: CanvasEdge, chosen: Id | undefined, theme: Theme): { color: string; stroke: number } {
  return edge.id === chosen ? { color: theme.c.accent, stroke: EDGE_STROKE_CHOSEN } : { color: edgeColor(edge, theme), stroke: EDGE_STROKE };
}

/** The web drawing: one SVG with a group per connection (`data-edge`, its two ends in `data-ends` for the tests), labels as pills. */
function webDrawing(drawn: readonly DrawnEdge<CanvasEdge>[], labels: boolean, chosen: Id | undefined, theme: Theme): { html: string; bounds: Rect | null } {
  if (drawn.length === 0) return { html: '', bounds: null };
  const b = boundsOf(drawn);
  const groups: string[] = [];
  const pills: string[] = [];
  for (const { edge, geometry: g } of drawn) {
    const { color, stroke } = lookOf(edge, chosen, theme);
    const p = edgePaths(edge, g);
    groups.push(
      `<g data-edge="${attr(edge.id)}" data-ends="${num(g.x1)} ${num(g.y1)} ${num(g.x2)} ${num(g.y2)}"${edge.id === chosen ? ' data-edgechosen="1"' : ''}>` +
        (p.line ? `<path d="${p.line}" stroke="${color}" stroke-width="${stroke}" fill="none"/>` : '') +
        (p.heads ? `<path d="${p.heads}" fill="${color}"/>` : '') +
        '</g>',
    );
    if (labels && showsLabel(edge, g.length)) pills.push(`<div data-edgelabel="${attr(edge.id)}" class="app-edge-label" style="left:${num(g.mx - b.x)}px;top:${num(g.my - b.y)}px">${attr(edge.label)}</div>`);
  }
  const css = pills.length
    ? `<style>.app-edge-label{position:absolute;transform:translate(-50%,-50%);white-space:nowrap;font-family:${FONT.ui};font-size:${LABEL.size}px;line-height:${LABEL.line}px;padding:${LABEL.padY}px ${LABEL.padX}px;border-radius:999px;background:${theme.c.surface};color:${theme.c.ink2};border:1px solid ${theme.c.border}}</style>`
    : '';
  return { html: `${css}<svg width="${b.width}" height="${b.height}" viewBox="${b.x} ${b.y} ${b.width} ${b.height}" style="position:absolute;left:0;top:0;overflow:visible">${groups.join('')}</svg>${pills.join('')}`, bounds: b };
}

/**
 * Web: the drawing is written into the layer's element outside React (the shapes layer's pattern, Z-E6) – in the setter of the
 * store that changed: the surface's commit (rectangles, area, level), a change of the connections, the start and end of a move. So
 * a lift draws the resting lines without the lifted card's in the same microtask as the live layer's render, before the frame is
 * painted; an unchanged drawing (a drop whose lines are all live) writes nothing.
 */
function EdgeLayerWeb({ theme }: { theme: Theme }) {
  const ref = useRef<View>(null);
  useLayoutEffect(() => {
    const el = ref.current as unknown as HTMLElement | null;
    if (!el) return;
    let last: string | null = null;
    const draw = () => {
      const scene = useEdgeScene.getState();
      const edges = (scene.canvasId ? useAppStore.getState().canvasEdges.get(scene.canvasId) : undefined) ?? NO_EDGES;
      const { drawn, labels } = restingNow(scene, edges, liveNow(scene, edges));
      lastDrawn = drawn;
      const { html, bounds } = webDrawing(drawn, labels, useCanvasUi.getState().edge, theme);
      if (html === last) return;
      last = html;
      // R13-Z0-B3: the drawing's own count (a lift and a landing write once each, a frame never)
      countProbe(EDGE_DRAW_PROBE);
      el.dataset.canvasedges = String(drawn.length);
      el.style.left = `${bounds?.x ?? 0}px`;
      el.style.top = `${bounds?.y ?? 0}px`;
      el.style.width = `${bounds?.width ?? 0}px`;
      el.style.height = `${bounds?.height ?? 0}px`;
      el.innerHTML = html;
    };
    draw();
    const offScene = useEdgeScene.subscribe(draw);
    const offMoving = useMovingCards.subscribe(draw);
    const offEdges = useAppStore.subscribe((s, prev) => {
      if (s.canvasEdges !== prev.canvasEdges) draw();
    });
    // r13-z0 (Z-E2): the chosen connection in `accent` with the stroke 3
    const offChosen = useCanvasUi.subscribe((s, prev) => {
      if (s.edge !== prev.edge) draw();
    });
    return () => {
      offScene();
      offMoving();
      offEdges();
      offChosen();
    };
  }, [theme]);
  return <View ref={ref} style={styles.layer} {...({ dataSet: { canvasedges: '0' }, 'aria-hidden': true } as object)} />;
}

/**
 * Native: the same drawing with react-native-svg paths and the labels as views – it renders when the drawing's inputs change: the
 * scene, the connections, the chosen one and the SET of live connections (a press on a card without connections renders nothing,
 * R13-Z0-B1).
 */
function EdgeLayerNative({ theme }: { theme: Theme }) {
  const scene = useEdgeScene();
  const edges = useAppStore((s) => (scene.canvasId ? s.canvasEdges.get(scene.canvasId) : undefined)) ?? NO_EDGES;
  const has = useMemo(() => {
    const ids = new Set(scene.rects.map((r) => r.id));
    return (id: Id) => ids.has(id);
  }, [scene.rects]);
  const key = useMovingCards((s) => liveKeyOf(edges, has, s.ids));
  const chosen = useCanvasUi((s) => s.edge);
  const { drawn, labels } = useMemo(() => restingNow(scene, edges, liveIdsOf(key)), [scene, edges, key]);
  useLayoutEffect(() => {
    lastDrawn = drawn;
  }, [drawn]);
  if (drawn.length === 0) return null;
  const b = boundsOf(drawn);
  return (
    <View style={[styles.layer, { left: b.x, top: b.y, width: b.width, height: b.height }]}>
      <Svg width={b.width} height={b.height} viewBox={`${b.x} ${b.y} ${b.width} ${b.height}`}>
        {drawn.map(({ edge, geometry: g }) => {
          const { color, stroke } = lookOf(edge, chosen, theme);
          const p = edgePaths(edge, g);
          return (
            <G key={edge.id}>
              {p.line ? <Path d={p.line} stroke={color} strokeWidth={stroke} fill="none" /> : null}
              {p.heads ? <Path d={p.heads} fill={color} /> : null}
            </G>
          );
        })}
      </Svg>
      {labels
        ? drawn.map(({ edge, geometry: g }) =>
            showsLabel(edge, g.length) ? (
              <View key={edge.id} style={[styles.labelAt, { left: g.mx - b.x - LABEL_BOX.width / 2, top: g.my - b.y - LABEL_BOX.height / 2 }]}>
                <EdgePill text={edge.label} theme={theme} />
              </View>
            ) : null,
          )
        : null}
    </View>
  );
}

function EdgePill({ text, theme }: { text: string; theme: Theme }) {
  return (
    <View style={[styles.pill, { backgroundColor: theme.c.surface, borderColor: theme.c.border }]}>
      <Text numberOfLines={1} style={[styles.pillText, { color: theme.c.ink2, fontFamily: FONT.ui }]}>
        {text}
      </Text>
    </View>
  );
}

export interface CanvasEdgeLiveProps {
  canvasId: Id;
  /** A card's drawn rectangle from the data (an end whose card is not mounted, and whether a card is there at all). */
  rectOf: (id: Id) => Rect | undefined;
  zoom: SharedValue<number>;
  theme: Theme;
}

/** The connections of the moving cards (see the head of this file). */
export const CanvasEdgeLive = memo(function CanvasEdgeLive({ canvasId, rectOf, zoom, theme }: CanvasEdgeLiveProps) {
  useRenderProbe('CanvasEdgesLive');
  const has = useMemo(() => (id: Id) => rectOf(id) !== undefined, [rectOf]);
  const { live } = useEdgeSplit(canvasId, has);
  // the chosen connection keeps its look while its cards move (one render when the choice changes – never during a move)
  const chosen = useCanvasUi((s) => (s.edge && live.some((e) => e.id === s.edge) ? s.edge : undefined));
  if (live.length === 0) return null;
  return (
    <View style={styles.live} {...(WEB ? ({ dataSet: { canvasedgeslive: String(live.length) }, 'aria-hidden': true } as object) : {})}>
      {live.map((e) => (
        <LiveEdge key={e.id} edge={e} chosen={e.id === chosen} a={cardMotion(e.fromCardId)} b={cardMotion(e.toCardId)} ra={rectOf(e.fromCardId)!} rb={rectOf(e.toCardId)!} zoom={zoom} theme={theme} />
      ))}
    </View>
  );
});

interface LiveEdgeProps {
  edge: CanvasEdge;
  chosen: boolean;
  /** The cards' moving values while mounted; else their rectangles from the data (`ra`, `rb`). */
  a: CardMotion | undefined;
  b: CardMotion | undefined;
  ra: Rect;
  rb: Rect;
  zoom: SharedValue<number>;
  theme: Theme;
}

/** One live connection: its geometry per frame from the two cards' values (taken one by one), only transform and opacity change. */
function LiveEdge({ edge, chosen, a, b, ra, rb, zoom, theme }: LiveEdgeProps) {
  // rule 3: every SharedValue on its own (an end that is not mounted has none – its rectangle stays as in the data)
  const aPx = a?.px;
  const aPy = a?.py;
  const aW = a?.w;
  const aH = a?.h;
  const aLift = a?.lift;
  const aOver = a?.over;
  const aVanish = a?.vanish;
  const bPx = b?.px;
  const bPy = b?.py;
  const bW = b?.w;
  const bH = b?.h;
  const bLift = b?.lift;
  const bOver = b?.over;
  const bVanish = b?.vanish;
  const { x: ax, y: ay, width: aw, height: ah } = ra;
  const { x: bx, y: by, width: bw, height: bh } = rb;
  const startHead = headAtStart(edge.ends);
  const endHead = headAtEnd(edge.ends);
  const heads = (startHead ? 1 : 0) + (endHead ? 1 : 0);
  const chars = edge.label ? Array.from(edge.label).length : 0;
  const geo = useDerivedValue<LiveFrame>(() => {
    const sa = aLift && aOver && aVanish ? liftedScale(aLift.value, aOver.value, aVanish.value) : 1;
    const sb = bLift && bOver && bVanish ? liftedScale(bLift.value, bOver.value, bVanish.value) : 1;
    const aw0 = aW ? aW.value : aw;
    const ah0 = aH ? aH.value : ah;
    const bw0 = bW ? bW.value : bw;
    const bh0 = bH ? bH.value : bh;
    const g = edgeGeometry(
      scaledAbout(aPx ? aPx.value : ax, aw0, sa, 0),
      scaledAbout(aPy ? aPy.value : ay, ah0, sa, 0),
      scaledAbout(0, aw0, sa, 1),
      scaledAbout(0, ah0, sa, 1),
      scaledAbout(bPx ? bPx.value : bx, bw0, sb, 0),
      scaledAbout(bPy ? bPy.value : by, bh0, sb, 0),
      scaledAbout(0, bw0, sb, 1),
      scaledAbout(0, bh0, sb, 1),
    );
    const t = trimmedLine(g, startHead, endHead);
    const fade = (aVanish ? 1 - aVanish.value : 1) * (bVanish ? 1 - bVanish.value : 1);
    return { x1: g.x1, y1: g.y1, x2: g.x2, y2: g.y2, angle: g.angle, cx: (t.x1 + t.x2) / 2, cy: (t.y1 + t.y2) / 2, len: t.length, head: headLength(g.length, heads), fits: labelFits(g.length, chars) ? 1 : 0, mx: g.mx, my: g.my, fade };
  });
  // the line: a view 1 × stroke about its centre – placed at the middle between the heads, turned, stretched to its length
  const stroke = chosen ? EDGE_STROKE_CHOSEN : EDGE_STROKE;
  const line = useAnimatedStyle(() => {
    const v = geo.value;
    return { opacity: v.len > 0 ? v.fade : 0, transform: [{ translateX: v.cx - 0.5 }, { translateY: v.cy - stroke / 2 }, { rotateZ: `${v.angle}rad` }, { scaleX: Math.max(0.001, v.len) }] };
  });
  // a head: a box HEAD × 2·HALF whose right middle is the tip, its centre half a head before the tip, scaled to the head's length
  // (shorter on a short line, core headLength)
  const endStyle = useAnimatedStyle(() => {
    const v = geo.value;
    const cx = v.x2 - (Math.cos(v.angle) * v.head) / 2;
    const cy = v.y2 - (Math.sin(v.angle) * v.head) / 2;
    return { opacity: v.head > 0 ? v.fade : 0, transform: [{ translateX: cx - EDGE_HEAD / 2 }, { translateY: cy - EDGE_HEAD_HALF }, { rotateZ: `${v.angle}rad` }, { scale: v.head / EDGE_HEAD }] };
  });
  const startStyle = useAnimatedStyle(() => {
    const v = geo.value;
    const back = v.angle + Math.PI;
    const cx = v.x1 - (Math.cos(back) * v.head) / 2;
    const cy = v.y1 - (Math.sin(back) * v.head) / 2;
    return { opacity: v.head > 0 ? v.fade : 0, transform: [{ translateX: cx - EDGE_HEAD / 2 }, { translateY: cy - EDGE_HEAD_HALF }, { rotateZ: `${back}rad` }, { scale: v.head / EDGE_HEAD }] };
  });
  const color = chosen ? theme.c.accent : edgeColor(edge, theme);
  const headLook = { borderLeftColor: color };
  return (
    <>
      <Animated.View style={[styles.line, { height: stroke, backgroundColor: color }, line]} {...(WEB ? ({ dataSet: { edgelive: edge.id } } as object) : {})} />
      {endHead ? <Animated.View style={[styles.head, headLook, endStyle]} /> : null}
      {startHead ? <Animated.View style={[styles.head, headLook, startStyle]} /> : null}
      {edge.label ? <LiveLabel text={edge.label} geo={geo} zoom={zoom} theme={theme} /> : null}
      {/* R13-Z0-B2: the marks serve the tests only – the test build (a dev export) has them, the measured and the checked build not */}
      {WEB && __DEV__ ? <EndMarks id={edge.id} geo={geo} /> : null}
    </>
  );
}

/** A live connection per frame: its ends, angle, the line between the heads (middle, length), the label's place, the fade. */
interface LiveFrame {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  angle: number;
  cx: number;
  cy: number;
  len: number;
  /** Length of each arrow head (core headLength) and whether the label fits (1) or not (0). */
  head: number;
  fits: number;
  mx: number;
  my: number;
  fade: number;
}
type LiveGeometry = SharedValue<LiveFrame>;

/** The label of a live connection at its middle (none below 40 % zoom). */
function LiveLabel({ text, geo, zoom, theme }: { text: string; geo: LiveGeometry; zoom: SharedValue<number>; theme: Theme }) {
  const at = useAnimatedStyle(() => {
    const v = geo.value;
    return { opacity: zoom.value >= EDGE_LABEL_MIN_ZOOM ? v.fade * v.fits : 0, transform: [{ translateX: v.mx }, { translateY: v.my }] };
  });
  return (
    <Animated.View style={[styles.labelAt, at]}>
      <EdgePill text={text} theme={theme} />
    </Animated.View>
  );
}

/** Web: two empty views at the ends (`data-edgeend`) – where a test reads in every frame where the ends are drawn. */
function EndMarks({ id, geo }: { id: Id; geo: LiveGeometry }) {
  const from = useAnimatedStyle(() => ({ transform: [{ translateX: geo.value.x1 }, { translateY: geo.value.y1 }] }));
  const to = useAnimatedStyle(() => ({ transform: [{ translateX: geo.value.x2 }, { translateY: geo.value.y2 }] }));
  return (
    <>
      <Animated.View style={[styles.mark, from]} {...({ dataSet: { edgeend: 'from', edgeof: id } } as object)} />
      <Animated.View style={[styles.mark, to]} {...({ dataSet: { edgeend: 'to', edgeof: id } } as object)} />
    </>
  );
}

const styles = StyleSheet.create({
  layer: { position: 'absolute', left: 0, top: 0, pointerEvents: 'none' },
  live: { position: 'absolute', left: 0, top: 0, width: 0, height: 0, pointerEvents: 'none' },
  line: { position: 'absolute', left: 0, top: 0, width: 1, height: EDGE_STROKE },
  // a triangle pointing right: the left border in the line's colour, top and bottom borders clear
  head: {
    position: 'absolute',
    left: 0,
    top: 0,
    width: 0,
    height: 0,
    borderLeftWidth: EDGE_HEAD,
    borderTopWidth: EDGE_HEAD_HALF,
    borderBottomWidth: EDGE_HEAD_HALF,
    borderTopColor: 'transparent',
    borderBottomColor: 'transparent',
  },
  // a wide box centred on the middle of the line: the pill sits in its middle at the width of its text (both platforms)
  labelAt: { position: 'absolute', left: -LABEL_BOX.width / 2, top: -LABEL_BOX.height / 2, width: LABEL_BOX.width, height: LABEL_BOX.height, alignItems: 'center', justifyContent: 'center' },
  pill: { borderWidth: 1, borderRadius: 999, paddingHorizontal: LABEL.padX, paddingVertical: LABEL.padY },
  pillText: { fontSize: LABEL.size, lineHeight: LABEL.line },
  mark: { position: 'absolute', left: 0, top: 0, width: 0, height: 0 },
});
