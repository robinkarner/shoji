// The pinboard's islands (r13-gk2, Robin N187 „Also die Menüleiste oben ist Katastrophe … Dieses ganze Design ist hässlich“;
// docs/runde13/n187/SPEZ.md §6.1): what only the pinboard can do lives on its surface, as on FigJam and Miro – three small raised
// islands over the cards instead of a full tab in the top bar:
//   - the pinboard's name with its list at the top left (choose, new, rename, delete) – from 768 px on; on the phone the bar
//     keeps its chip until GK3;
//   - the tools at the bottom, in the middle: [Auswählen] │ [Notiz] [Dokument] [Bild] – with the mouse and 1024 px of free
//     width with their words, else as symbols with tooltips; role toolbar „Werkzeuge der Pinnwand“ (it stands after the top bar
//     in the DOM: the Esc chain's `focusTopbar` takes the scene's first toolbar). On the phone it replaces the floating „+“
//     (R5-E7). r13-gk4 adds the tool „Pfeil“ (below);
//   - the zoom at the bottom right: [−] 100 % [+], the value opens the zoom's menu (50 / 100 / 200 %, Einpassen) – not on the
//     phone (pinch) and not in „Liste“.
// One recipe (SPEZ §6.1): surface, 1 px border, corner RADIUS.surface (6), shadow2, 4 px padding, 2 px between the buttons; the
// buttons 36 px with the mouse and 44 at the touch (ToolButton: corner 4, padding 0 10, gap 7, Inter 500 14/20 in ink2, symbol
// 18; r14-fm1, N309 – überholt: 11 and 8); the chosen tool
// like a chosen chip (accentSoft, a line in accentLine, ink semibold, the symbol in accent); a divider 1 × 22 in border.
// What a button does is the pinboard's logic as before (canvasActions, canvasPicker, CanvasTabActions' menus): only the place
// changed. Beside an open details overlay the islands stand in the free room and glide with it (on the right the tools and the
// zoom, on the left the pinboard's name and the tools). Where that room is too narrow for the tools in its middle AND the zoom
// (the iPad upright, a 768-px window: R13-GK2-B1, they overlapped by up to 52 px), the tools step left just far enough, and the
// zoom steps back where even that does not fit – the rule and every width it reckons with: core/canvas/islands (islandsLayout).
// In „Liste“ the tools are only the three that put a new card there; while
// a card is lifted the tools give their place to the delete zone (only opacity, a worklet with one SharedValue). „Einpassen“ and
// „Alles zeigen“ keep 78 px free at the top and the bottom (core/canvas/geometry FIT_ISLANDS), so no card lies under an island
// afterwards; otherwise an island may cover a card at the edge, as on FigJam.
// At the touch „Auswählen“ is the plain tool; „Mehrere auswählen“ (every tap adds or takes out a card, 17b requirement 6) is a row
// of the menu „Ansicht“ – while it is on, a small bar above the tools says so and ends it („Fertig“).
// r13-gk4 (Robin N187 „Die Pfeile sind eher als optionales Tool irgendwo aufzufinden“; SPEZ §6.1, §6.4): the fifth tool „Pfeil“
// behind a second divider – [Auswählen] │ [Notiz] [Dokument] [Bild] │ [Pfeil P] – with its key P after the word (with the mouse),
// chosen like „Auswählen“; on, it stays on for several arrows (P, Esc, V or „Auswählen“ end it; a new card too). While it is on a
// hint 10 px above the tools says what it does: „↗ Pfeil · von Karte zu Karte ziehen · [Esc] beendet“ (at the touch without the
// key); Esc goes to it first (an Esc layer).

import { FileText, Image as ImageIcon, Minus, MousePointer2, MoveUpRight, Plus, StickyNote } from 'lucide-react-native';
import { useEffect } from 'react';
import { Platform, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { type SharedValue, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { zoomLabel } from '@/core/canvas/camera';
import { ISLAND, islandButton, islandHeight, type IslandTool, islandsLayout, toolsIslandWidth, zoomIslandWidth } from '@/core/canvas/islands';
import type { Id } from '@/core/domain/types';
import { EXISTING_DOCUMENT } from '@/core/domain/viewNames';
import { useIsShownView } from '@/ui/app/viewMemory';
import { PinboardIcon } from '@/ui/app/ViewIcons';
import { Text } from '@/ui/common/AppText';
import { isTouchPointer } from '@/ui/common/IconButton';
import { setToastBottomInset } from '@/ui/common/toastInset';
import { usePhoneLayout } from '@/ui/common/usePhoneLayout';
import { ToolButton } from '@/ui/common/ToolButton';
import { useEscapeLayer } from '@/ui/common/useKeyboardShortcuts';
import { KEEP_OPEN_TOUCH } from '@/ui/inspector/keepOpen';
import { useSideCoverLeft, useSideCoverRight } from '@/ui/inspector/sideCover';
import { useAppStore } from '@/ui/state/appStore';
import { canProcessImages } from '@/ui/state/mediaActions';
import { TOUCH_TARGET_MIN } from '@/ui/state/density';
import { FONT, LINE, RADIUS, TYPE } from '@/ui/theme/tokens';
import { type Theme, useTheme } from '@/ui/theme/useTheme';
import { webTransition } from '@/ui/theme/webTransition';

import { chooseTool, createNoteAt, pickImagesOntoCanvas, zoomStepOn } from './canvasActions';
import { openCanvasPicker } from './canvasPicker';
import { openPageMenu } from './CanvasTabActions';
import { useCanvasUi, writesText } from './canvasUi';
import { useCanvasView } from './canvasViewStore';

/** The tools' words (the accessible names stay with the buttons): one list for what is drawn and for the width the rule reckons. */
const TOOL_WORD = { select: 'Auswählen', note: 'Notiz', doc: 'Dokument', image: 'Bild', arrow: 'Pfeil' } as const;
/** r13-gk4: the key of the tool „Pfeil“, shown after its word. */
const ARROW_KEY = 'P';

/** The toolbar's groups as the rule sees them: [Auswählen] │ [Notiz] [Dokument] [Bild] │ [Pfeil P]; „Liste“ has no tool to choose. */
function toolGroups(list: boolean, words: boolean): IslandTool[][] {
  const tool = (label: string, choosable?: boolean, key?: string): IslandTool => ({ label: words ? label : undefined, choosable, key: words ? key : undefined });
  return [list ? [] : [tool(TOOL_WORD.select, true)], [tool(TOOL_WORD.note), tool(TOOL_WORD.doc), tool(TOOL_WORD.image)], list ? [] : [tool(TOOL_WORD.arrow, true, ARROW_KEY)]];
}

const WEB = Platform.OS === 'web';
/** The islands' marks: web `data-canvasisland` (KEEP_OPEN, tests); natively they keep the open details too (keepOpen, r14-gf13). */
const mark = (name: string): object => (WEB ? { dataSet: { canvasisland: name } } : KEEP_OPEN_TOUCH);
/** Web: the keyboard's focus ring inside the button's edge (as ToolButton `ringInside`, _layout.tsx). */
const RING_INSIDE: object = WEB ? { dataSet: { focusinside: '1' } } : {};
/** The tools and the zoom glide with the details overlay beside them. */
const GLIDE = webTransition('transform');
/** Between the tools and a toast above them. */
const TOAST_GAP = 12;

export interface CanvasIslandsProps {
  canvasId: Id;
  /** „Liste“: no surface – the pinboard's name and the tools stay (new cards), the zoom goes. */
  list?: boolean;
  /** The surface's delete zone is shown (a card is lifted): the tools give it their place. */
  lifted?: SharedValue<number>;
}

export function CanvasIslands({ canvasId, list, lifted }: CanvasIslandsProps) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  // r14-fo (E11): the phone's islands also across below 500 px high
  const phone = usePhoneLayout();
  const touch = isTouchPointer();
  const cover = useSideCoverRight();
  // the details on the left („Ansicht“ › „Details links“): the pinboard's name steps beside the overlay, the tools into the free room
  const coverLeft = useSideCoverLeft();
  // the free room beside an open details overlay; the words only with the mouse and room for them beside the zoom (about 413 px
  // of tools – with GK4's „Pfeil P“ about 505 –, the zoom 142)
  const free = width - cover - coverLeft;
  const words = !touch && free >= ISLAND.wordsFrom;
  // R13-GK2-B1: tools and zoom never overlap – in a narrow room the tools step left of its middle, then the zoom steps back
  const zoomHere = !phone && !list;
  const lay = islandsLayout({ free, toolsWidth: toolsIslandWidth(toolGroups(!!list, words), touch), zoomWidth: zoomHere ? zoomIslandWidth(touch) : null });
  const none = useSharedValue(0);
  const up = lifted ?? none;
  // the delete zone and the tools change places in the zone's own 160 ms (the constant inside the worklet, L-01)
  const fade = useAnimatedStyle(() => ({ opacity: withTiming(up.value > 0 ? 0 : 1, { duration: 160 }) }));
  const bottom = ISLAND.edge + insets.bottom;
  // a toast stands above the tools while the pinboard is the shown view (the hidden pinboard stays mounted under the other views)
  const shown = useIsShownView('canvas');
  useEffect(() => {
    if (!shown) return;
    setToastBottomInset(ISLAND.edge + islandHeight(touch) + TOAST_GAP);
    return () => setToastBottomInset(null);
  }, [shown, touch]);
  // while a note or a document is written in its card, the pinboard's name and the tools step back: the card's own toolbar floats
  // above it (a card at the top left: right where the name stands) and its text may reach down to the tools. Hidden, not
  // unmounted – nothing mounts or takes the focus on the way into the writing (the lesson of CanvasEdgeTools); the zoom stays
  const writing = useCanvasUi((s) => writesText(s.editing?.kind));
  return (
    <View style={styles.layer}>
      {phone ? null : (
        <View style={[styles.picker, { transform: [{ translateX: coverLeft }] }, GLIDE, writing && styles.away]}>
          <PickerIsland theme={theme} touch={touch} canvasId={canvasId} />
        </View>
      )}
      {/* the row takes no press of its own (a plain View: an animated one writes its styles inline, where `box-none` is no CSS – the
          whole strip beside the tools would swallow presses on the cards and list rows under it); the animated part is as wide
          as the tools */}
      <View style={[styles.middle, { bottom }, writing && styles.away]}>
        <Animated.View style={[styles.middleInner, { transform: [{ translateX: (coverLeft - cover) / 2 - lay.toolsShift }] }, GLIDE, fade]}>
          <SelectModeBar theme={theme} />
          {list ? null : <ArrowHint theme={theme} touch={touch} shown={shown} />}
          <ToolsIsland theme={theme} touch={touch} words={words} list={!!list} />
        </Animated.View>
      </View>
      {!lay.zoom ? null : (
        <View style={[styles.corner, { bottom, right: ISLAND.edge, transform: [{ translateX: -cover }] }, GLIDE]}>
          <ZoomIsland theme={theme} touch={touch} canvasId={canvasId} />
        </View>
      )}
    </View>
  );
}

function islandStyle(theme: Theme) {
  return [styles.island, { backgroundColor: theme.c.surface, borderColor: theme.c.border, boxShadow: theme.c.shadow2 }];
}

/** The pinboard's name with its list (CanvasTabActions' menu „Pinnwände“). Hidden while a target is chosen („Verbinden mit …“). */
function PickerIsland({ theme, touch, canvasId }: { theme: Theme; touch: boolean; canvasId: Id }) {
  const title = useAppStore((s) => s.canvases.find((c) => c.id === canvasId)?.title ?? 'Pinnwand');
  const open = useCanvasUi((s) => s.pageMenu?.kind === 'canvas');
  // the target mode's bar stands at the top (ConnectHint): the pinboard is not changed while a target is chosen
  const connecting = useCanvasUi((s) => s.connecting !== undefined);
  if (connecting) return null;
  return (
    <View style={islandStyle(theme)} {...mark('picker')}>
      <ToolButton
        theme={theme}
        height={islandButton(touch)}
        padLeft={ISLAND.buttonPad}
        padRight={ISLAND.buttonPad - 2}
        gap={ISLAND.buttonGap}
        icon={(c) => <PinboardIcon size={16} color={c} />}
        label={title}
        labelMax={ISLAND.nameMax}
        chevron={14}
        popup={{ open }}
        // „Pinnwände“: the button opens the list of pinboards; its name never repeats the view tab „Pinnwand“ (getByRole matches parts)
        accessibilityLabel={`Pinnwände: ${title}`}
        title={title}
        webData={{ canvaschip: '1' }}
        ringInside
        onPress={(node) => openPageMenu('canvas', node)}
      />
    </View>
  );
}

function Divider({ theme }: { theme: Theme }) {
  return <View style={[styles.divider, { backgroundColor: theme.c.border }]} />;
}

/**
 * [Auswählen] │ [Notiz] [Dokument] [Bild] │ [Pfeil P]; in „Liste“ only what puts a new card there (no surface, no tool to choose).
 * A press on Notiz, Dokument or Bild ends the arrow first (the new card is written in).
 */
function ToolsIsland({ theme, touch, words, list }: { theme: Theme; touch: boolean; words: boolean; list: boolean }) {
  const h = islandButton(touch);
  const arrow = useCanvasUi((s) => s.tool === 'arrow');
  // the focus ring inside every island button (R13-GK2-G5: 4 px around the buttons leave no room for a ring 2 px apart)
  const tool = { theme, height: h, tone: 'quiet' as const, padLeft: ISLAND.buttonPad, padRight: ISLAND.buttonPad, gap: ISLAND.buttonGap, ringInside: true };
  const size = ISLAND.icon;
  return (
    <View accessibilityRole="toolbar" accessibilityLabel="Werkzeuge der Pinnwand" style={islandStyle(theme)} {...mark('tools')}>
      {/* the plain tool: chosen on the surface; a press ends „Mehrere auswählen“ and the arrow */}
      {list ? null : (
        <>
          <ToolButton
            {...tool}
            icon={(c) => <MousePointer2 size={size} color={c} />}
            label={words ? TOOL_WORD.select : undefined}
            selected={!arrow}
            accessibilityLabel="Auswählen"
            title="Auswählen (V)"
            onPress={() => {
              chooseTool('press-select');
              useCanvasUi.getState().setSelectMode(false);
            }}
          />
          <Divider theme={theme} />
        </>
      )}
      {/* the accessible names stay „+ Notiz“ and „+ Dokument“ (they contain the visible word, fs6) */}
      <ToolButton
        {...tool}
        icon={(c) => <StickyNote size={size} color={c} />}
        label={words ? TOOL_WORD.note : undefined}
        accessibilityLabel="+ Notiz"
        title="Neue Notiz (N)"
        onPress={() => {
          chooseTool('create');
          void createNoteAt();
        }}
      />
      <ToolButton
        {...tool}
        icon={(c) => <FileText size={size} color={c} />}
        label={words ? TOOL_WORD.doc : undefined}
        accessibilityLabel="+ Dokument"
        title={EXISTING_DOCUMENT}
        onPress={() => {
          chooseTool('create');
          openCanvasPicker();
        }}
      />
      <ToolButton
        {...tool}
        icon={(c) => <ImageIcon size={size} color={c} />}
        label={words ? TOOL_WORD.image : undefined}
        accessibilityLabel="Bild einfügen"
        title="Bild einfügen …"
        disabled={!canProcessImages}
        onPress={() => {
          chooseTool('create');
          void pickImagesOntoCanvas();
        }}
      />
      {/* r13-gk4: the tool „Pfeil“ (P) – on, the card under the pointer shows its four points and a pull from it draws */}
      {list ? null : (
        <>
          <Divider theme={theme} />
          <ToolButton
            {...tool}
            icon={(c) => <MoveUpRight size={size} color={c} />}
            label={words ? TOOL_WORD.arrow : undefined}
            keyHint={ARROW_KEY}
            selected={arrow}
            accessibilityLabel="Pfeil"
            title="Pfeil (P)"
            webData={{ canvastool: 'arrow' }}
            onPress={() => chooseTool('press-arrow')}
          />
        </>
      )}
    </View>
  );
}

/**
 * r13-gk4 (SPEZ §6.4): the hint while the tool „Pfeil“ is on, 10 px above the tools – 28 high, corner RADIUS.surface (6; überholt: the pill of 14), `surface` with a 1-px
 * edge and `shadow1`, Inter 500 13/18 in `ink2`, the symbol 14 in `accent`: „↗ Pfeil · von Karte zu Karte ziehen · [Esc] beendet“
 * (at the touch without the key: there „Auswählen“ or „Pfeil“ ends it). Esc goes to the tool first (a passive layer: the
 * pinboard's other keys stay) – only while the pinboard is the shown view (R13-GK4-B1: the hidden pinboard stays mounted under the
 * other views, and its layer took the first Esc of the calendar or the board; the tool stays on until one comes back).
 */
function ArrowHint({ theme, touch, shown }: { theme: Theme; touch: boolean; shown: boolean }) {
  const on = useCanvasUi((s) => s.tool === 'arrow');
  useEscapeLayer(on && shown, () => chooseTool('escape'), { passive: true });
  if (!on) return null;
  const text = { color: theme.c.ink2, fontFamily: FONT.uiMedium };
  return (
    <View
      style={[styles.hint, { backgroundColor: theme.c.surface, borderColor: theme.c.border, boxShadow: theme.c.shadow1 }]}
      {...mark('arrowhint')}
      {...(WEB ? { role: 'status', 'aria-label': touch ? 'Pfeil: von Karte zu Karte ziehen' : 'Pfeil: von Karte zu Karte ziehen, Esc beendet' } : { accessibilityLiveRegion: 'polite' as const })}
    >
      <MoveUpRight size={14} color={theme.c.accent} />
      <Text numberOfLines={1} style={[styles.hintText, text]}>
        <Text style={{ color: theme.c.ink, fontFamily: FONT.uiSemibold }}>Pfeil</Text> · von Karte zu Karte ziehen
      </Text>
      {touch ? null : (
        <>
          <Text style={[styles.hintText, text]}>·</Text>
          <Text style={[styles.hintKey, { color: theme.c.muted, borderColor: theme.c.border, fontFamily: FONT.mono }]}>Esc</Text>
          <Text style={[styles.hintText, text]}>beendet</Text>
        </>
      )}
    </View>
  );
}

/** [−] 100 % [+]: the steps of the keys + and −; the value opens the zoom's menu. */
function ZoomIsland({ theme, touch, canvasId }: { theme: Theme; touch: boolean; canvasId: Id }) {
  const zoom = useCanvasView((s) => s.views[canvasId]?.zoom ?? 1);
  const open = useCanvasUi((s) => s.pageMenu?.kind === 'zoom');
  const h = islandButton(touch);
  const value = zoomLabel(zoom);
  return (
    <View style={islandStyle(theme)} {...mark('zoom')}>
      <ToolButton theme={theme} height={h} tone="quiet" ringInside icon={(c) => <Minus size={ISLAND.icon} color={c} />} accessibilityLabel="Verkleinern" title="Verkleinern (−)" onPress={() => zoomStepOn(-1)} />
      <ToolButton
        theme={theme}
        height={h}
        label={value}
        mono
        small
        padLeft={8}
        padRight={8}
        minWidth={ISLAND.zoomMin}
        popup={{ open }}
        accessibilityLabel={`Zoom ${value}`}
        title="Zoom: Einpassen, 50 %, 100 %, 200 %"
        webData={{ canvaszoom: '1' }}
        ringInside
        onPress={(node) => openPageMenu('zoom', node)}
      />
      <ToolButton theme={theme} height={h} tone="quiet" ringInside icon={(c) => <Plus size={ISLAND.icon} color={c} />} accessibilityLabel="Vergrößern" title="Vergrößern (+)" onPress={() => zoomStepOn(1)} />
    </View>
  );
}

/** „Mehrere auswählen“ is on (touch): a small bar above the tools says so and ends it. */
function SelectModeBar({ theme }: { theme: Theme }) {
  const on = useCanvasUi((s) => s.selectMode);
  if (!on) return null;
  return (
    <View style={[styles.modeBar, { backgroundColor: theme.c.surface, borderColor: theme.c.border, boxShadow: theme.c.shadow1 }]} {...mark('mode')}>
      <Text style={[styles.modeText, { color: theme.c.ink2, fontFamily: FONT.uiMedium }]}>Mehrere auswählen</Text>
      <Pressable onPress={() => useCanvasUi.getState().setSelectMode(false)} accessibilityRole="button" accessibilityLabel="Fertig" {...RING_INSIDE} style={({ pressed }) => [styles.modeDone, { backgroundColor: pressed ? theme.c.controlPressed : 'transparent' }]}>
        <Text style={[styles.modeText, { color: theme.c.ink, fontFamily: FONT.uiSemibold }]}>Fertig</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  // over the surface, taking no press of its own: only the islands do
  layer: { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, pointerEvents: 'box-none' },
  island: { flexDirection: 'row', alignItems: 'center', gap: ISLAND.gap, padding: ISLAND.pad, borderWidth: 1, borderRadius: RADIUS.surface },
  picker: { position: 'absolute', left: ISLAND.edge, top: ISLAND.edge },
  away: { display: 'none' },
  middle: { position: 'absolute', left: 0, right: 0, alignItems: 'center', pointerEvents: 'box-none' },
  middleInner: { alignItems: 'center', gap: 10 },
  corner: { position: 'absolute' },
  divider: { width: 1, height: 22, marginHorizontal: 4 },
  // the mode's bar: 44 px high at the touch it is made for (its „Fertig“ is a full target)
  modeBar: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingLeft: 14, paddingRight: 4, borderWidth: 1, borderRadius: RADIUS.surface },
  modeText: { fontSize: TYPE.chip, lineHeight: LINE.chip },
  // r13-gk4: the hint of the tool „Pfeil“ (SPEZ §6.4): 28 high (26 inside the edge), padding 0 12, 8 between its parts
  hint: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 28, paddingHorizontal: 12, borderWidth: 1, borderRadius: RADIUS.surface },
  hintText: { fontSize: TYPE.chip, lineHeight: LINE.chip },
  hintKey: { fontSize: TYPE.eyebrow, lineHeight: LINE.eyebrow, paddingHorizontal: 4, borderWidth: 1, borderRadius: RADIUS.part, overflow: 'hidden' },
  modeDone: { minHeight: TOUCH_TARGET_MIN, minWidth: TOUCH_TARGET_MIN, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 12, borderRadius: RADIUS.control },
});
