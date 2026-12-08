// Stundenhöhe zoomen (Plan §6.4: Stundenraster 48–96 px, Pinch am Touch, Strg+Rad am Web): Raster, Klemme, Rad-Stufen
// und Scroll-Anker. Gemeinsam für useHourZoom.ts (nativ, Pinch im UI-Thread) und useHourZoom.web.ts (Strg+Rad).
// Die Worklets schließen nur über Argumente (Plan §4.2); die Grenzen stehen im Rumpf als Literale, die Konstanten
// darüber nennen dieselben Zahlen für die Aufrufer (tests/unit/hourZoom.test.ts hält beide gleich).

/** Kleinste und größte Stundenhöhe im Stundenraster (Plan §6.4). */
export const HOUR_HEIGHT_MIN = 48;
export const HOUR_HEIGHT_MAX = 96;
/** Der Zoom rastet in 4-px-Stufen (eine Stufe je 30 px Rad-Weg bzw. beim Loslassen des Pinchs). */
export const HOUR_HEIGHT_STEP = 4;
/** Rad-Weg (deltaY in px) je Stufe: Maus-Rast ≈ 100 px → 3 Stufen, Trackpad-Pinch (ctrlKey) feinstufig. */
export const WHEEL_PX_PER_STEP = 30;

/** Stundenhöhe auf das 4-px-Raster runden und auf 48–96 klemmen; NaN → 48. */
export function clampHourHeight(px: number): number {
  'worklet';
  if (Number.isNaN(px)) return 48;
  const snapped = Math.round(px / 4) * 4;
  return Math.max(48, Math.min(96, snapped));
}

/** Vorschau während des Pinchs: nur geklemmt (48–96), gerastet wird erst beim Loslassen (clampHourHeight); NaN → 48. */
export function previewHourHeight(px: number): number {
  'worklet';
  if (Number.isNaN(px)) return 48;
  return Math.max(48, Math.min(96, px));
}

/** Minute unter der Viewport-Höhe `anchorY` (px ab Oberkante des Tageskörpers) bei Scroll `scrollY` und Stundenhöhe. */
export function minuteAt(scrollY: number, anchorY: number, hourHeight: number): number {
  'worklet';
  return ((scrollY + anchorY) * 60) / Math.max(1, hourHeight);
}

/** Scroll nach dem Zoom: die Minute `minute` bleibt an der Viewport-Höhe `anchorY` stehen (nie negativ). */
export function anchoredScrollY(minute: number, anchorY: number, hourHeight: number): number {
  'worklet';
  return Math.max(0, (minute * hourHeight) / 60 - anchorY);
}

/**
 * Erreichbarer Anker-Scroll nach dem Zoom: anchoredScrollY, geklemmt auf den größten Scroll des Stundenrasters
 * (Inhalt 24 · Stundenhöhe, Viewport `viewportH`). Unten herausgezoomt kann die Minute nicht mehr unter dem Anker
 * stehen; dann steht der Inhalt am unteren Rand, und der Wert ist genau der Scroll, den die ScrollView meldet.
 */
export function zoomScrollTarget(minute: number, anchorY: number, hourHeight: number, viewportH: number): number {
  'worklet';
  const maxY = Math.max(0, 24 * hourHeight - Math.max(0, viewportH));
  return Math.min(maxY, anchoredScrollY(minute, anchorY, hourHeight));
}

/**
 * The scroll the hour grid opens at – `leadMin` minutes above `firstMin` (the first range's start, else 07:00). r13-kf2 (Anf. 5d):
 * without the room below the drag's auto-scroll zone of r13-kd8 (R13-KD8-B5) – the hour grid has no range targets any more. Never
 * negative.
 */
export function hourGridOpenY(firstMin: number, pxPerMin: number, leadMin: number): number {
  return Math.max(0, (firstMin - leadMin) * pxPerMin);
}

/** So viele UI-Frames setzt der native Zoom den Anker-Scroll höchstens erneut (zoomSettleStep). */
export const ZOOM_SETTLE_MAX_FRAMES = 6;

/**
 * Ein Frame des nativen Anker-Scrolls nach dem Zoom. Android führt einen Scroll-Befehl vor den Mount-Items desselben
 * Frames aus und klemmt ihn auf die alte Inhaltshöhe, solange die neue Höhe nicht montiert ist; darum setzt der
 * UI-Thread das Ziel Frame für Frame neu, bis der Scroll-Handler es meldet.
 * 0 = erreicht (gemeldeter Scroll auf 1 px am Ziel), 1 = Ziel erneut setzen (`frame` Versuche bisher), 2 = aufgeben.
 */
export function zoomSettleStep(scrollY: number, targetY: number, frame: number): 0 | 1 | 2 {
  'worklet';
  if (Math.abs(scrollY - targetY) < 1) return 0;
  return frame < 6 ? 1 : 2;
}

/** Rad-Weg in px aus einem WheelEvent: deltaMode 0 = Pixel, 1 = Zeilen (16 px), 2 = Seiten (`pageHeight`). */
export function wheelDeltaPx(deltaY: number, deltaMode: number, pageHeight: number): number {
  if (deltaMode === 1) return deltaY * 16;
  if (deltaMode === 2) return deltaY * pageHeight;
  return deltaY;
}

/**
 * Rad-Weg sammeln und in ganze Stufen umsetzen: nach oben (deltaY < 0) = größer. Liefert die Stufen (mit Vorzeichen)
 * und den Rest, der beim nächsten Ereignis weiterzählt – Richtungswechsel zehren den Rest erst auf.
 */
export function wheelZoomSteps(acc: number, deltaPx: number): { steps: number; acc: number } {
  const next = acc - deltaPx;
  const steps = Math.trunc(next / WHEEL_PX_PER_STEP) || 0;
  return { steps, acc: next - steps * WHEEL_PX_PER_STEP };
}
