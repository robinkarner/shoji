// The shade slider of a category (r13-g20, Auftrag runde13-los-m Paket G20 requirement 1, G20-E2; Robin N096 V413 „Regler Stufe
// 1–10 (Empfehlung)“, N091 V399 „vorsicht was hier für farbtöne zugelassen werden, alle sollten noch zum gesamtdesign fürs
// wochenboard passen, gleichzeitg aber dem nutzer flexiblität gewähren“): ten fields in the real tones of the shades 1–10 of the
// column's colour (theme.catShade, G19's ladder – nothing else can be chosen), the chosen one with a ring in `accent`, a dot under
// each field where another category of the column stands, and at the left a narrow field „ohne“ in the tone without a category that
// cannot be chosen. The whole band (28 px with the mouse, 44 at the touch) is the target (core/layout/shadeSlider.ts).
// Choosing: a click or tap on a field (Gesture.Tap), a drag along the band (Gesture.Pan: activeOffsetX starts it, failOffsetY gives a
// vertical move to the page – on the web `touch-action: pan-y` lets the browser scroll vertically and keeps a horizontal move
// here, so the column manager's page never scrolls sideways or along with a horizontal drag), the keys of a WAI-ARIA slider (← → ↑ ↓
// one shade, Pos1, Ende; `aria-valuetext` „Stufe 6 von 10“). A drag reports each new shade to `onPreview` (only when the shade
// under the pointer changes – never a render per frame; the worklets hold single SharedValues and the JS callbacks) and, released,
// the last one to `onChange` (the drop rule: the last shade the move showed, never read anew from the end position); a click, a tap
// and every key go to `onChange` at once. Natively the slider is `adjustable` with increment and decrement.
// The band carries its own GestureHandlerRootView: inside a Modal (the board's window of a column) Android has no root view of
// the app around it; nested in the app's root it is a plain view.

import { type Ref, useMemo } from 'react';
import { type AccessibilityActionEvent, type LayoutChangeEvent, Platform, StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView, PointerType } from 'react-native-gesture-handler';
import { useSharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { LABEL_SHADES } from '@/core/domain/labels';
import { LABEL_SHADE } from '@/core/domain/limits';
import type { CategoryColorKey } from '@/core/domain/types';
import { dragShadeAtX, SHADE_SLIDER, shadeAtX, shadeKeyStep, shadeValueText } from '@/core/layout/shadeSlider';
import { TAP_ANY_DURATION_MS } from '@/core/physics/springs';
import { useRenderProbe } from '@/dev/renderProbe';
import { useWebTitleRef } from '@/ui/common/webTitle';
import { RADIUS } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

export interface ShadeSliderProps {
  /** The shade shown (1–10): the stored one, or the one a drag or a key just chose. */
  value: number;
  /** The shades of the column's other categories (core peerShades): a dot under each. */
  peers: readonly number[];
  colorKey: CategoryColorKey;
  theme: Theme;
  /** The category's name (the slider's name: „Stufe von „Prüfung““). */
  name: string;
  touch: boolean;
  /** A drag shows a new shade (null: the drag ended). Stable for a drag's life (the gesture is built with it). */
  onPreview: (shade: number | null) => void;
  /** A shade is chosen: released after a drag, a click or tap, a key. Stable as `onPreview`. */
  onChange: (shade: number) => void;
  /** The band (it takes the focus where the field opens). */
  ref?: Ref<View>;
}

/** Natively: the screen reader's swipe up and down. */
const ACTIONS = [{ name: 'increment' }, { name: 'decrement' }];

export function ShadeSlider({ value, peers, colorKey, theme, name, touch, onPreview, onChange, ref }: ShadeSliderProps) {
  useRenderProbe('ShadeSlider');
  const g = touch ? SHADE_SLIDER.touch : SHADE_SLIDER.mouse;
  // the band's width (measured) and the shade a running drag shows (0: none) – single SharedValues for the worklets
  const width = useSharedValue(0);
  const live = useSharedValue(0);
  // built once per pair of callbacks – the caller keeps them stable (a new gesture in the middle of a drag would end it)
  const gesture = useMemo(() => {
    const preview = (s: number) => onPreview(s);
    const choose = (s: number) => onChange(s);
    const ended = () => onPreview(null);
    // a key's press (Gesture Handler's web keyboard manager) is the slider's keys' business, never a tap or a drag
    const noKey = (e: { pointerType: PointerType }, manager: { fail: () => void }) => {
      'worklet';
      if (e.pointerType === PointerType.KEY) manager.fail();
    };
    const pan = Gesture.Pan()
      .maxPointers(1)
      .activeOffsetX([-SHADE_SLIDER.slideSlop, SHADE_SLIDER.slideSlop])
      .failOffsetY([-SHADE_SLIDER.failY, SHADE_SLIDER.failY])
      .onTouchesDown(noKey)
      .onStart((e) => {
        'worklet';
        const s = dragShadeAtX(e.x, width.get());
        live.set(s);
        scheduleOnRN(preview, s);
      })
      .onUpdate((e) => {
        'worklet';
        const s = dragShadeAtX(e.x, width.get());
        if (s === live.get()) return;
        live.set(s);
        scheduleOnRN(preview, s);
      })
      .onEnd((_e, success) => {
        'worklet';
        const s = live.get();
        if (success && s > 0) scheduleOnRN(choose, s);
      })
      .onFinalize(() => {
        'worklet';
        if (live.get() === 0) return;
        live.set(0);
        scheduleOnRN(ended);
      });
    // r14-gf5 (requirement 8): no time limit – the slide starts by its way, no hold competes
    const tap = Gesture.Tap()
      .maxDuration(TAP_ANY_DURATION_MS)
      .maxDistance(SHADE_SLIDER.tapSlop)
      .onTouchesDown(noKey)
      .onEnd((e, success) => {
        'worklet';
        if (!success) return;
        const s = shadeAtX(e.x, width.get());
        if (s > 0) scheduleOnRN(choose, s);
      });
    return Gesture.Race(pan, tap);
  }, [width, live, onPreview, onChange]);

  const onLayout = (e: LayoutChangeEvent) => width.set(e.nativeEvent.layout.width);
  const step = (next: number | undefined) => {
    if (next !== undefined && next !== value) onChange(next);
  };
  const label = `Stufe von „${name}“`;
  const text = shadeValueText(value);
  const a11y =
    Platform.OS === 'web'
      ? ({
          role: 'slider',
          tabIndex: 0,
          'aria-label': label,
          'aria-orientation': 'horizontal',
          'aria-valuemin': LABEL_SHADE.min,
          'aria-valuemax': LABEL_SHADE.max,
          'aria-valuenow': value,
          'aria-valuetext': text,
          onKeyDown: (e: { key: string; altKey?: boolean; ctrlKey?: boolean; metaKey?: boolean; preventDefault: () => void; stopPropagation: () => void }) => {
            if (e.altKey || e.ctrlKey || e.metaKey) return;
            const next = shadeKeyStep(e.key, value);
            if (next === undefined) return;
            // the slider's key: no scrolling of the window (Pos1, Ende, arrows), no shortcut of the board
            e.preventDefault();
            e.stopPropagation();
            step(next);
          },
        } as object)
      : {
          accessible: true,
          accessibilityRole: 'adjustable' as const,
          accessibilityLabel: label,
          accessibilityValue: { min: LABEL_SHADE.min, max: LABEL_SHADE.max, now: value, text },
          accessibilityActions: ACTIONS,
          onAccessibilityAction: (e: AccessibilityActionEvent) => step(shadeKeyStep(e.nativeEvent.actionName === 'increment' ? 'ArrowRight' : 'ArrowLeft', value)),
        };
  const field = { height: g.cell, borderRadius: RADIUS.control, borderColor: theme.c.border };
  return (
    <GestureHandlerRootView style={styles.root}>
      <GestureDetector gesture={gesture} touchAction="pan-y" userSelect="none">
        <View ref={ref} testID="shade-slider" onLayout={onLayout} {...a11y} style={[styles.band, Platform.OS === 'web' ? styles.pointer : null, { height: g.height, paddingTop: g.top }]}>
          <NoneField style={[styles.cell, field, { width: SHADE_SLIDER.none, backgroundColor: theme.catShade(colorKey, 0) }]} />
          {LABEL_SHADES.map((s) => (
            <View key={s} testID={`shade-cell-${s}`} style={[styles.cell, styles.grow, field, { backgroundColor: theme.catShade(colorKey, s) }]}>
              {s === value ? <View testID="shade-ring" style={[styles.ring, { borderColor: theme.c.accent }]} /> : null}
            </View>
          ))}
          {/* the dots under the fields, in the same columns (a spacer under „ohne“) */}
          <View style={[styles.dots, { top: g.dotTop, height: g.dot }]}>
            <View style={{ width: SHADE_SLIDER.none }} />
            {LABEL_SHADES.map((s) => (
              <View key={s} style={[styles.grow, styles.dotCell]}>
                {peers.includes(s) ? <View testID={`shade-peer-${s}`} style={{ width: g.dot, height: g.dot, borderRadius: g.dot / 2, backgroundColor: theme.c.ink2 }} /> : null}
              </View>
            ))}
          </View>
        </View>
      </GestureDetector>
    </GestureHandlerRootView>
  );
}

/** The narrow field „ohne“ (decorative; the mouse names it as a tooltip). */
function NoneField({ style }: { style: object }) {
  const ref = useWebTitleRef<View>(undefined, 'ohne Kategorie – nicht wählbar');
  return <View ref={ref} testID="shade-none" aria-hidden style={style} />;
}

const R = SHADE_SLIDER.ringOut;
const styles = StyleSheet.create({
  root: { flexGrow: 0 },
  band: { flexDirection: 'row', alignItems: 'flex-start', gap: SHADE_SLIDER.gap },
  pointer: { cursor: 'pointer' } as object,
  cell: { borderWidth: StyleSheet.hairlineWidth },
  grow: { flex: 1, minWidth: 0 },
  // the ring outside a step: the step's corner plus the gap (from the same token)
  ring: { position: 'absolute', left: -R, right: -R, top: -R, bottom: -R, borderWidth: SHADE_SLIDER.ring, borderRadius: RADIUS.control + R },
  dots: { position: 'absolute', left: 0, right: 0, flexDirection: 'row', gap: SHADE_SLIDER.gap, pointerEvents: 'none' },
  dotCell: { alignItems: 'center' },
});
