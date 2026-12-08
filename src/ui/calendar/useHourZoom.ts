// Stundenhöhe per Pinch (nativ; Plan §6.4 „48–96, Pinch am Touch“): Gesture.Pinch simultan zum Scroll des Tageskörpers.
// Während des Pinchs nur eine Vorschau als transform (scaleY um den Anker, kein Layout je Frame); beim Loslassen rastet die
// Höhe auf 4 px, wird über onCommit gespeichert und der Scroll hält die Minute unter den Fingern (Anker).
// Klemme, Raster und Anker rechnet der Kern (src/core/layout/hourZoom.ts).
// Gegenstück im Web: useHourZoom.web.ts (Strg+Rad). Ohne Stundenraster (Zeitbereiche an) ist der Zoom aus.

import { type RefObject, useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import type { View } from 'react-native';
import { Gesture, type NativeGesture, type PinchGesture } from 'react-native-gesture-handler';
import Animated, {
  type AnimatedRef,
  scrollTo,
  type SharedValue,
  useAnimatedReaction,
  useAnimatedStyle,
  useFrameCallback,
  useSharedValue,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { clampHourHeight, minuteAt, previewHourHeight, zoomScrollTarget, zoomSettleStep } from '@/core/layout/hourZoom';
import { isDragBusy, useDragShared } from '@/ui/drag/DragContext';

export interface HourZoomOptions {
  /** Nur im Stundenraster (Zeitbereiche aus). */
  enabled: boolean;
  /** Gespeicherte Stundenhöhe (Einstellungen). */
  hourHeight: number;
  /** Höhe des Scroll-Viewports (Tageskörper); klemmt den Anker-Scroll auf den größten erreichbaren Wert. */
  viewportHeight: number;
  scrollRef: AnimatedRef<Animated.ScrollView>;
  scrollY: SharedValue<number>;
  scrollNative: NativeGesture;
  /** Tageskörper (Scroll-Viewport); im Web hängt dort der wheel-Listener. */
  targetRef: RefObject<View | null>;
  /** Neue Stundenhöhe speichern (updateSettings). */
  onCommit: (hourHeightPx: number) => void;
  /** The pinch begins to scale the grid (R14-AK-B1: a chosen place goes – its ring would scale away from its bar). */
  onPinchBegin?: () => void;
}

export interface HourZoom {
  /** Stundenhöhe für das Rendering (im Web während Strg+Rad schon vor dem Speichern). */
  hourHeight: number;
  /** Pinch für den Detektor am Tageskörper (nur nativ). */
  pinch: PinchGesture | null;
  /** Vorschau am Rasterinhalt (nur transform; Ursprung oben). */
  contentStyle: ReturnType<typeof useAnimatedStyle<ZoomTransform>>;
}

/** Vorschau-Transform des Rasterinhalts (Ursprung oben). */
type ZoomTransform = { transform: [{ translateY: number }, { scaleY: number }] };

interface Anchor {
  minute: number;
  anchorY: number;
}

export function useHourZoom(o: HourZoomOptions): HourZoom {
  // nur die Phase in die Gesten-Worklets (nicht den ganzen Drag-Kontext)
  const { phase } = useDragShared();
  const { enabled, hourHeight, viewportHeight, scrollRef, scrollY, scrollNative } = o;
  const commitRef = useRef(o.onCommit);
  commitRef.current = o.onCommit;
  const beginRef = useRef(o.onPinchBegin);
  beginRef.current = o.onPinchBegin;
  const pinchBegan = useCallback(() => beginRef.current?.(), []);
  const base = useSharedValue(hourHeight);
  const scale = useSharedValue(1);
  const anchorContentY = useSharedValue(0);
  const active = useSharedValue(0);
  const pending = useRef<Anchor | null>(null);
  const prevHour = useRef(hourHeight);
  // Anker-Scroll, den der UI-Thread noch setzt (−1 = keiner), und die Zahl der Versuche (zoomSettleStep)
  const settleY = useSharedValue(-1);
  const settleFrame = useSharedValue(0);

  useEffect(() => {
    base.value = hourHeight;
  }, [base, hourHeight]);

  const commit = useCallback(
    (px: number, minute: number, anchorY: number) => {
      pending.current = { minute, anchorY };
      commitRef.current(px);
    },
    [],
  );

  // Anker-Scroll auf dem UI-Thread, bis der Scroll-Handler das Ziel meldet. Android führt den Scroll-Befehl des
  // Layout-Effekts vor den Mount-Items desselben Frames aus und klemmt ihn auf die alte Inhaltshöhe: Liegt das Ziel
  // darüber (Hineinzoomen weit unten), bliebe der Scroll stehen, und ohne onScroll bliebe auch scrollY falsch. scrollY
  // schreibt deshalb nur der Scroll-Handler; nach ZOOM_SETTLE_MAX_FRAMES Versuchen gilt, was er gemeldet hat.
  const onSettleFrame = useCallback(() => {
    'worklet';
    const y = settleY.value;
    if (y < 0) return;
    const step = zoomSettleStep(scrollY.value, y, settleFrame.value);
    if (step !== 1) {
      settleY.value = -1;
      return;
    }
    settleFrame.value += 1;
    scrollTo(scrollRef, 0, y, false);
  }, [settleY, settleFrame, scrollY, scrollRef]);
  const settle = useFrameCallback(onSettleFrame, false);
  const setSettleActive = settle.setActive;
  // die Frame-Schleife läuft nur, solange ein Anker-Scroll offen ist
  useAnimatedReaction(
    () => settleY.value >= 0,
    (on, prev) => {
      if (on !== prev && prev !== null) scheduleOnRN(setSettleActive, on);
    },
    [setSettleActive],
  );

  // Nach dem Rendern mit neuer Höhe: Scroll auf den Anker, Vorschau zurück. Ohne Pinch-Anker (Einstellungen) bleibt
  // die Minute an der Oberkante stehen.
  useLayoutEffect(() => {
    const from = prevHour.current;
    prevHour.current = hourHeight;
    if (from === hourHeight || !enabled) {
      // ohne Höhenänderung (Zoom ein/aus) gehört ein liegengebliebener Anker zu keinem Zoom mehr
      pending.current = null;
      return;
    }
    const a = pending.current ?? { minute: minuteAt(scrollY.value, 0, from), anchorY: 0 };
    pending.current = null;
    const y = zoomScrollTarget(a.minute, a.anchorY, hourHeight, viewportHeight);
    // erster Versuch sofort (trifft im Regelfall, Ziel unter der alten Inhaltshöhe); den Rest prüft der UI-Thread
    scrollRef.current?.scrollTo({ y, animated: false });
    settleFrame.value = 0;
    settleY.value = y;
    setSettleActive(true);
    // Vorschau zurück im selben Takt wie der erste Versuch (Regelfall: neuer Inhalt, Scroll und Maßstab im selben Frame).
    // Im Klemmfall greift der Scroll ein bis zwei Frames später; die Vorschau so lange zu halten, zeigte den schon
    // montierten neuen Inhalt doppelt skaliert.
    scale.value = 1;
    // viewportHeight bewusst nicht in den Abhängigkeiten: nur eine neue Stundenhöhe scrollt
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hourHeight, enabled, scrollRef, scrollY, scale, settleY, settleFrame, setSettleActive]);

  const pinch = useMemo(() => {
    if (!enabled) return null;
    return Gesture.Pinch()
      .simultaneousWithExternalGesture(scrollNative)
      .onStart((e) => {
        'worklet';
        // nie während eines Drags (der Ghost hängt am Raster); bloßes Drücken eines Kasterls zählt nicht
        active.value = isDragBusy(phase.value) ? 0 : 1;
        scheduleOnRN(pinchBegan);
        // ein noch offener Anker-Scroll des vorigen Zooms gibt den Scroll an die Finger ab
        settleY.value = -1;
        anchorContentY.value = scrollY.value + e.focalY;
      })
      .onUpdate((e) => {
        'worklet';
        if (active.value !== 1) return;
        scale.value = previewHourHeight(base.value * e.scale) / base.value;
      })
      .onEnd((_e, success) => {
        'worklet';
        if (active.value !== 1) return;
        active.value = 0;
        const final = clampHourHeight(base.value * scale.value);
        if (!success || final === base.value) {
          scale.value = 1;
          return;
        }
        // Anker = Inhaltspunkt unter den Fingern beim Start; die Vorschau hält ihn an seiner Stelle im Inhalt
        const anchorY = anchorContentY.value - scrollY.value;
        scheduleOnRN(commit, final, minuteAt(scrollY.value, anchorY, base.value), anchorY);
      });
  }, [enabled, scrollNative, phase, active, settleY, anchorContentY, scrollY, base, scale, commit, pinchBegan]);

  // Inhaltspunkt A bleibt stehen: y' = y·s + A·(1 − s) bei Ursprung oben
  const contentStyle = useAnimatedStyle<ZoomTransform>(() => {
    const s = scale.value;
    return { transform: [{ translateY: anchorContentY.value * (1 - s) }, { scaleY: s }] };
  });

  return { hourHeight, pinch, contentStyle };
}
