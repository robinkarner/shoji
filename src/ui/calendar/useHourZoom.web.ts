// Stundenhöhe per Strg+Rad (Web; Plan §6.1 „Strg+Rad: web-only nicht-passiver wheel-Listener“, §6.4 48–96 px).
// Der Listener hängt am Tageskörper (nicht passiv, sonst zoomt der Browser die ganze Seite): je 30 px Rad-Weg eine
// 4-px-Stufe, die Minute unter dem Zeiger bleibt stehen (Anker). Die Höhe gilt sofort (lokaler Zustand) und wird nach
// 250 ms Ruhe einmal gespeichert. Trackpad-Pinch meldet der Browser ebenfalls als Rad mit ctrlKey.
// Rad-Stufen, Klemme, Raster und Anker rechnet der Kern (src/core/layout/hourZoom.ts).
// Gegenstück nativ: useHourZoom.ts (Pinch). Ohne Stundenraster (Zeitbereiche an) bleibt Strg+Rad beim Browser.

import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { View } from 'react-native';
import type { NativeGesture, PinchGesture } from 'react-native-gesture-handler';
import Animated, { type AnimatedRef, type SharedValue, useAnimatedStyle } from 'react-native-reanimated';

import { clampHourHeight, HOUR_HEIGHT_STEP, minuteAt, wheelDeltaPx, wheelZoomSteps, zoomScrollTarget } from '@/core/layout/hourZoom';
import { isDragBusy, useDragShared } from '@/ui/drag/DragContext';

/** Ruhezeit nach dem letzten Rad-Ereignis, dann wird die Stundenhöhe gespeichert (ein Schreibvorgang statt je Rast). */
const ZOOM_COMMIT_DELAY_MS = 250;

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
  /** Natively only (the pinch, useHourZoom.ts). */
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
  const { enabled, viewportHeight, scrollRef, scrollY, targetRef } = o;
  const { phase } = useDragShared();
  const [live, setLive] = useState<number | null>(null);
  const hourHeight = live ?? o.hourHeight;
  const commitRef = useRef(o.onCommit);
  commitRef.current = o.onCommit;
  const current = useRef(hourHeight);
  current.current = hourHeight;
  const pending = useRef<Anchor | null>(null);
  const acc = useRef(0);
  const commitTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prevHour = useRef(hourHeight);

  useEffect(() => {
    if (!enabled) return;
    const el = targetRef.current as unknown as HTMLElement | null;
    if (!el || typeof el.addEventListener !== 'function') return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      // nie während eines Drags (der Snap-Geist hängt am Raster, wie beim Pinch nativ); der Browser zoomt trotzdem nicht
      if (isDragBusy(phase.value)) return;
      // nach oben (deltaY < 0) = größer; der Rest unter einer Stufe zählt beim nächsten Ereignis weiter
      const { steps, acc: rest } = wheelZoomSteps(acc.current, wheelDeltaPx(e.deltaY, e.deltaMode, el.clientHeight));
      acc.current = rest;
      if (steps === 0) return;
      const from = current.current;
      const next = clampHourHeight(from + steps * HOUR_HEIGHT_STEP);
      if (next === from) return;
      // Anker: Minute unter dem Zeiger, gemessen an der zuletzt gezeichneten Höhe (bis zum Rendern gilt der erste Anker).
      // Kehren Stufen vor dem Rendern zur gezeichneten Höhe zurück (Pinch kehrt an der Grenze um), rendert React ohne
      // Höhenänderung und der Layout-Effekt läuft nicht: dann den Anker hier verwerfen, sonst zöge er den nächsten Zoom
      // auf die alte Uhrzeit zurück.
      if (next === prevHour.current) {
        pending.current = null;
      } else if (!pending.current) {
        const anchorY = e.clientY - el.getBoundingClientRect().top;
        pending.current = { minute: minuteAt(scrollY.value, anchorY, prevHour.current), anchorY };
      }
      current.current = next;
      setLive(next);
      if (commitTimer.current) clearTimeout(commitTimer.current);
      commitTimer.current = setTimeout(() => {
        commitTimer.current = null;
        commitRef.current(current.current);
        setLive(null);
      }, ZOOM_COMMIT_DELAY_MS);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [enabled, targetRef, scrollY, phase]);

  // Kalender verlässt die Ansicht innerhalb der Ruhezeit: die zuletzt gezoomte Höhe noch speichern, nicht verwerfen
  useEffect(
    () => () => {
      if (!commitTimer.current) return;
      clearTimeout(commitTimer.current);
      commitTimer.current = null;
      commitRef.current(current.current);
    },
    [],
  );

  // Nach dem Rendern mit neuer Höhe (vor dem Zeichnen): Scroll auf den Anker. Ohne Rad-Anker (Einstellungen) bleibt die
  // Minute an der Oberkante stehen. Im Web ist die neue Inhaltshöhe im Layout-Effekt schon im DOM, der Scroll greift
  // sofort; das Ziel ist auf den größten Scroll geklemmt, also genau der Wert, den der Browser einstellt.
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
    scrollRef.current?.scrollTo({ y, animated: false });
    scrollY.value = y;
    // viewportHeight bewusst nicht in den Abhängigkeiten: nur eine neue Stundenhöhe scrollt
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hourHeight, enabled, scrollRef, scrollY]);

  // Web zoomt ohne Vorschau (die Höhe gilt sofort); gleiche Form wie nativ
  const contentStyle = useAnimatedStyle<ZoomTransform>(() => ({ transform: [{ translateY: 0 }, { scaleY: 1 }] }));

  return { hourHeight, pinch: null, contentStyle };
}
