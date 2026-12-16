// A chosen connection between pinboard cards and what acts on it (r13-z0 requirement 5; Auftrag runde13-zeichnen Z-E3, Z-E4):
//
// - EdgeChoice: the chosen connection carries a „⋯“ beside its middle (drawn at screen size, 24 px with a mouse, 44 at touch; on
//   the side of the line that points up, past its label); it opens the connection menu. While its label is written, a field stands
//   at the middle instead (one line, at most 80 characters): Enter, Esc or a press beside it saves (like U-E1), empty = no label.
//   Hidden while one of its cards moves. It renders when the choice, the connection or the cards' rectangles change – never per
//   frame (its place and size follow the zoom in one mapper).
// - ConnectHint: the bar of the target mode „Verbinden mit …“ – „Karte wählen, die verbunden wird · Abbrechen“; Esc ends it (a
//   passive Esc layer: Tab, the arrows and Enter keep working on the cards).
// - CanvasEdgeMenuHost: the connection menu (mounted with the card menu at the app root): Beschriftung …, Pfeilspitzen (→ · ↔ ·
//   ohne), Richtung umkehren, Farbe, Verbindung löschen (Entf) – each one undo entry (canvasSlice).

import { ArrowRightLeft, Ellipsis, MoveRight, Palette, Trash2, Type, X } from 'lucide-react-native';
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import Animated, { makeMutable, type SharedValue, useAnimatedStyle } from 'react-native-reanimated';
import { useShallow } from 'zustand/react/shallow';

import { edgeBetween, labelFits } from '@/core/canvas/edges';
import type { Point } from '@/core/canvas/geometry';
import { CANVAS_EDGE_LABEL_MAX_CHARS } from '@/core/domain/limits';
import { CATEGORY_COLOR_KEYS, type CanvasEdge, type CanvasEdgeEnds, type Id } from '@/core/domain/types';
import { useViewSceneActive } from '@/ui/app/viewScene';
import { Text, TextInput } from '@/ui/common/AppText';
import { ContextMenu, type ContextMenuItem, ContextMenuTitle } from '@/ui/common/ContextMenu';
import { IconButton } from '@/ui/common/IconButton';
import { useEscapeLayer } from '@/ui/common/useKeyboardShortcuts';
import { useAppStore } from '@/ui/state/appStore';
import { CATEGORY, FONT, LINE, RADIUS, TYPE } from '@/ui/theme/tokens';
import { type Theme, useTheme } from '@/ui/theme/useTheme';

import { cardTitleOf, removeChosenEdge, stopConnecting } from './canvasActions';
import { useCanvasUi } from './canvasUi';
import { useEdgeScene, useMovingCards } from './edgeMotion';

const WEB = Platform.OS === 'web';
/** The „⋯“ of a chosen connection, screen px: its size (mouse; touch 44) and its distance from the line (past a label's half). */
const DOTS = { mouse: 24, touch: 44 } as const;
const DOTS_OFF = { mouse: 20, touch: 30 } as const;
/** Half the label pill's height (world units, CanvasEdges LABEL line 16 + padding 2 + border 2). */
const PILL_HALF = 10;
/** The label field, screen px (EDGE_FIELD_HALF is its half). */
const FIELD = { width: 240, height: 32 } as const;

/** The middle of a connection, its direction and whether its label shows (world units), from the cards' drawn rectangles. */
function placeOf(edge: CanvasEdge, rects: readonly { id: Id; x: number; y: number; width: number; height: number }[]): { mx: number; my: number; nx: number; ny: number; pill: boolean } | undefined {
  const a = rects.find((r) => r.id === edge.fromCardId);
  const b = rects.find((r) => r.id === edge.toCardId);
  if (!a || !b) return undefined;
  const g = edgeBetween(a, b);
  // the normal of the line that points up (or right on a vertical line): the „⋯“ stands on that side
  let nx = -Math.sin(g.angle);
  let ny = Math.cos(g.angle);
  if (ny > 0 || (Math.abs(ny) < 1e-9 && nx < 0)) {
    nx = -nx;
    ny = -ny;
  }
  return { mx: g.mx, my: g.my, nx, ny, pill: !!edge.label && labelFits(g.length, Array.from(edge.label).length) };
}

/** The chosen connection and its place now (state of the stores). */
function chosenPlace(): { edge: CanvasEdge; mx: number; my: number; nx: number; ny: number; pill: boolean } | undefined {
  const id = useCanvasUi.getState().edge;
  const scene = useEdgeScene.getState();
  if (!id || !scene.canvasId) return undefined;
  const edge = useAppStore.getState().canvasEdges.get(scene.canvasId)?.get(id);
  const place = edge && placeOf(edge, scene.rects);
  return edge && place ? { edge, ...place } : undefined;
}

/**
 * Does a press at this world point land on the chosen connection's „⋯“ or its label field? The surface's tap leaves it to them
 * (their own presses: a tap of the surface would otherwise choose again or let go meanwhile).
 */
export function edgeChoiceHit(p: Point, zoom: number, touch: boolean): boolean {
  const c = chosenPlace();
  if (!c) return false;
  if (useCanvasUi.getState().labelEdit === c.edge.id) return Math.abs(p.x - c.mx) <= FIELD.width / 2 / zoom && Math.abs(p.y - c.my) <= FIELD.height / 2 / zoom;
  const size = touch ? DOTS.touch : DOTS.mouse;
  const off = (touch ? DOTS_OFF.touch : DOTS_OFF.mouse) / zoom + (c.pill ? PILL_HALF : 0);
  return Math.hypot(p.x - (c.mx + c.nx * off), p.y - (c.my + c.ny * off)) <= size / 2 / zoom;
}

/** The label field's save, while one is open (a press beside it, Esc on the surface). */
let finishField: (() => void) | undefined;

/**
 * The open label field's middle in world units ([1, x, y]; [0, …] = none): the surface's marquee leaves a press on it to the field
 * (a mouse marks text there). Read in the marquee's worklet with the field's half size in screen px.
 */
export const edgeFieldAt = makeMutable<number[]>([0, 0, 0]);
export const EDGE_FIELD_HALF = { x: 120, y: 16 } as const;

/** Ends the writing of a label: what is typed is saved (U-E1 „Klick daneben speichert“). */
export function finishLabelEdit(): void {
  if (finishField) finishField();
  else useCanvasUi.getState().editEdgeLabel(undefined);
}

export interface EdgeChoiceProps {
  canvasId: Id;
  zoom: SharedValue<number>;
  theme: Theme;
  touch: boolean;
}

/** The chosen connection's „⋯“ or its label field (see the head of this file). */
export const EdgeChoice = memo(function EdgeChoice({ canvasId, zoom, theme, touch }: EdgeChoiceProps) {
  const chosen = useCanvasUi((s) => s.edge);
  const writing = useCanvasUi((s) => s.labelEdit !== undefined && s.labelEdit === s.edge);
  const edge = useAppStore((s) => (chosen ? s.canvasEdges.get(canvasId)?.get(chosen) : undefined));
  const rects = useEdgeScene((s) => (edge ? s.rects : undefined));
  const moving = useMovingCards((s) => !!edge && (s.ids.has(edge.fromCardId) || s.ids.has(edge.toCardId)));
  const place = useMemo(() => (edge && rects ? placeOf(edge, rects) : undefined), [edge, rects]);
  if (!edge || !place || moving) return null;
  return writing ? <LabelField edge={edge} place={place} zoom={zoom} theme={theme} /> : <DotsButton edge={edge} place={place} zoom={zoom} theme={theme} touch={touch} />;
});

type Place = NonNullable<ReturnType<typeof placeOf>>;

function DotsButton({ edge, place, zoom, theme, touch }: { edge: CanvasEdge; place: Place; zoom: SharedValue<number>; theme: Theme; touch: boolean }) {
  const ref = useRef<View>(null);
  const size = touch ? DOTS.touch : DOTS.mouse;
  const gap = touch ? DOTS_OFF.touch : DOTS_OFF.mouse;
  const { mx, my, nx, ny, pill } = place;
  const at = useAnimatedStyle(() => {
    const z = zoom.value;
    const off = gap / z + (pill ? PILL_HALF : 0);
    return { transform: [{ translateX: mx + nx * off - size / 2 }, { translateY: my + ny * off - size / 2 }, { scale: 1 / z }] };
  });
  const open = () => {
    const node = ref.current;
    if (!node) return;
    const show = (x: number, y: number, width: number, height: number) => useCanvasUi.getState().showEdgeMenu({ edgeId: edge.id, anchor: { button: { x, y, width, height } } });
    if (WEB) {
      const r = (node as unknown as HTMLElement).getBoundingClientRect?.();
      if (r) show(r.left, r.top, r.width, r.height);
      return;
    }
    node.measureInWindow(show);
  };
  return (
    <Animated.View style={[styles.dots, { width: size, height: size }, at]} {...(WEB ? { dataSet: { edgemenu: edge.id } } : {})}>
      <View style={[styles.dotsDisc, { backgroundColor: theme.c.surface, borderColor: theme.c.controlBorder, boxShadow: theme.c.shadow1 }]}>
        <IconButton ref={ref} label="Verbindungsmenü" theme={theme} surface="surface" size={24} onPress={open} popup={{ open: false }}>
          {(c) => <Ellipsis size={16} color={c} />}
        </IconButton>
      </View>
    </Animated.View>
  );
}

function LabelField({ edge, place, zoom, theme }: { edge: CanvasEdge; place: Place; zoom: SharedValue<number>; theme: Theme }) {
  const [text, setText] = useState(edge.label ?? '');
  const latest = useRef(edge.label ?? '');
  const done = useRef(false);
  const input = useRef<TextInput>(null);
  // web: the label is marked at once (RN-Web's selectTextOnFocus marks a task later – letters typed meanwhile were replaced);
  // Safari marks only a moment later: then too, unless something was typed meanwhile
  useLayoutEffect(() => {
    const el = input.current as unknown as HTMLInputElement | null;
    if (!WEB || !el) return;
    const initial = el.value;
    el.focus();
    el.select();
    const t = setTimeout(() => {
      if (document.activeElement === el && el.value === initial) el.select();
    }, 0);
    return () => clearTimeout(t);
  }, []);
  const change = (t: string) => {
    latest.current = t;
    setText(t);
  };
  const { mx, my } = place;
  const at = useAnimatedStyle(() => ({ transform: [{ translateX: mx - FIELD.width / 2 }, { translateY: my - FIELD.height / 2 }, { scale: 1 / zoom.value }] }));
  useEffect(() => {
    edgeFieldAt.value = [1, mx, my];
    return () => {
      edgeFieldAt.value = [0, 0, 0];
    };
  }, [mx, my]);
  useEffect(() => {
    done.current = false;
    const save = () => {
      if (done.current) return;
      done.current = true;
      void useAppStore.getState().setEdgeLabel(edge.id, latest.current);
      useCanvasUi.getState().editEdgeLabel(undefined);
    };
    finishField = save;
    return () => {
      if (finishField === save) finishField = undefined;
      // unmounted while open (the connection went away, another was chosen): what was typed is kept
      save();
    };
  }, [edge.id]);
  const finish = () => finishField?.();
  return (
    <Animated.View style={[styles.field, at]} {...(WEB ? { dataSet: { edgefield: edge.id } } : {})}>
      <TextInput
        ref={input}
        value={text}
        onChangeText={change}
        autoFocus
        selectTextOnFocus={!WEB}
        maxLength={CANVAS_EDGE_LABEL_MAX_CHARS}
        placeholder="Beschriftung"
        placeholderTextColor={theme.c.muted}
        accessibilityLabel="Beschriftung der Verbindung"
        returnKeyType="done"
        blurOnSubmit
        onSubmitEditing={finish}
        onBlur={finish}
        onKeyPress={(e) => {
          if (e.nativeEvent.key === 'Escape') finish();
        }}
        style={[styles.fieldInput, { color: theme.c.ink, backgroundColor: theme.c.surface, borderColor: theme.c.accent, fontFamily: FONT.ui }, (WEB ? { outlineStyle: 'none' } : {}) as object]}
      />
    </Animated.View>
  );
}

/** The bar of the target mode (see the head of this file). */
export function ConnectHint({ theme, compact }: { theme: Theme; compact: boolean }) {
  const from = useCanvasUi((s) => s.connecting);
  const title = useAppStore((s) => (from ? cardTitleOf(s, from) : undefined));
  useEscapeLayer(from !== undefined, stopConnecting, { passive: true });
  // r14-gl5 Sammelrunde (PW-14, SYNTHESE block C): the target mode belongs to the pinboard shown – leaving the view ends it, as
  // Esc there would (it never waits hidden for a card of another view's work)
  const shown = useViewSceneActive();
  useEffect(() => {
    if (!shown && from !== undefined) stopConnecting();
  }, [shown, from]);
  if (!from) return null;
  return (
    <View style={[styles.hint, compact ? styles.hintCompact : null, { backgroundColor: theme.c.surface, borderColor: theme.c.border, boxShadow: theme.c.shadow2 }]} {...(WEB ? { dataSet: { connecthint: '1' }, role: 'status' } : { accessibilityLiveRegion: 'polite' as const })}>
      <Text numberOfLines={2} style={[styles.hintText, { color: theme.c.ink, fontFamily: FONT.ui }]}>
        Karte wählen, die verbunden wird{title ? ` · von „${title}“` : ''}
      </Text>
      <Pressable onPress={stopConnecting} accessibilityRole="button" accessibilityLabel="Verbinden abbrechen" style={({ pressed }) => [styles.hintButton, { backgroundColor: pressed ? theme.c.hover2 : 'transparent' }]}>
        <Text style={[styles.hintText, { color: theme.c.accentInk, fontFamily: FONT.uiMedium }]}>Abbrechen</Text>
      </Pressable>
    </View>
  );
}

// R13-Z0-B8 (Z-E1): never „Pfeil“ as a menu word (the project arrow of U8 carries it) – the head sits at the end the line points to
const ENDS: { ends: CanvasEdgeEnds; label: string; hint: string }[] = [
  { ends: 'end', label: 'Am Ende', hint: '→' },
  { ends: 'both', label: 'Beide Seiten', hint: '↔' },
  { ends: 'none', label: 'Ohne Spitze', hint: '—' },
];

/** The connection menu (see the head of this file); mounted once with the card menu. */
export function CanvasEdgeMenuHost() {
  const theme = useTheme();
  const request = useCanvasUi((s) => s.edgeMenu);
  const edge = useAppStore((s) => {
    if (!request) return undefined;
    for (const m of s.canvasEdges.values()) {
      const e = m.get(request.edgeId);
      if (e) return e;
    }
    return undefined;
  });
  const [from, to] = useAppStore(useShallow((s) => (edge ? [cardTitleOf(s, edge.fromCardId), cardTitleOf(s, edge.toCardId)] : ['', ''])));
  const close = () => useCanvasUi.getState().showEdgeMenu(undefined);
  const entries = useMemo<ContextMenuItem[]>(() => {
    if (!edge) return [];
    const s = () => useAppStore.getState();
    const id = edge.id;
    return [
      { key: 'label', Icon: Type, label: 'Beschriftung …', hint: edge.label ? undefined : 'keine', onPress: () => useCanvasUi.getState().editEdgeLabel(id) },
      {
        key: 'ends',
        Icon: MoveRight,
        label: 'Pfeilspitzen',
        hint: ENDS.find((e) => e.ends === edge.ends)?.hint,
        submenu: ENDS.map((e) => ({ key: `ends-${e.ends}`, Icon: MoveRight, label: `${e.hint} ${e.label}`, checked: edge.ends === e.ends, onPress: () => void s().setEdgeEnds(id, e.ends) })),
      },
      { key: 'reverse', Icon: ArrowRightLeft, label: 'Richtung umkehren', onPress: () => void s().reverseEdge(id) },
      {
        key: 'color',
        Icon: Palette,
        label: 'Farbe',
        submenu: [
          { key: 'color-none', Icon: X, label: 'Keine', checked: !edge.colorKey, onPress: () => void s().setEdgeColor(id, undefined) },
          ...CATEGORY_COLOR_KEYS.map((k) => ({ key: `color-${k}`, Icon: Palette, label: CATEGORY[k].label, checked: edge.colorKey === k, onPress: () => void s().setEdgeColor(id, k) })),
        ],
      },
      { key: 'remove', Icon: Trash2, label: 'Verbindung löschen', hint: 'Entf', danger: true, ruleBefore: true, onPress: () => void removeChosenEdge(id) },
    ];
  }, [edge]);
  const title = edge ? `${from} → ${to}` : undefined;
  return (
    <ContextMenu
      open={!!request && !!edge}
      anchor={request?.anchor}
      onClose={close}
      label={title ? `Verbindung: ${title}` : 'Verbindung'}
      title={title ? <ContextMenuTitle text={title} swatch={edge ? (edge.colorKey ? theme.cat(edge.colorKey) : theme.c.muted) : undefined} /> : undefined}
      titleHeight={title ? 26 : 0}
      width={288}
      entries={entries}
    />
  );
}

const styles = StyleSheet.create({
  // a box at the „⋯“'s place, drawn at screen size (scaled by 1 / zoom about its centre)
  dots: { position: 'absolute', left: 0, top: 0, alignItems: 'center', justifyContent: 'center', zIndex: 4 },
  dotsDisc: { borderWidth: 1, borderRadius: 999, overflow: 'hidden' },
  field: { position: 'absolute', left: 0, top: 0, width: FIELD.width, height: FIELD.height, zIndex: 6 },
  fieldInput: { width: FIELD.width, height: FIELD.height, borderWidth: 1.5, borderRadius: 999, paddingHorizontal: 12, fontSize: TYPE.chip, lineHeight: LINE.chip, textAlign: 'center' },
  hint: { position: 'absolute', top: 12, alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 4, paddingLeft: 14, paddingRight: 4, minHeight: 44, borderWidth: 1, borderRadius: RADIUS.surface, maxWidth: 560 },
  hintCompact: { left: 12, right: 12, alignSelf: 'auto' },
  hintText: { fontSize: TYPE.chip, lineHeight: LINE.chip, flexShrink: 1 },
  hintButton: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 12, borderRadius: RADIUS.control },
});
