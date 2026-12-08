// The small loops of the kinds of compartments (r13-u10, U10 requirement 2; Robin N061 V355 „mit kleiner schönen animation“): per kind a
// scene of about 3 s – „Projekt“: a card walks by its arrow from „Plan“ through „Do“ to „Done“ and is checked there; „Wochentage“:
// a lifted card falls into „Mi 28.“; „Eigene“: a card is lifted from the free area into a compartment of its own; „Heute“
// (r13-g23, G23-E3): a card lands in „Heute · Mo“ and gets today's day, the day turns to „Di“ and the card stays with „seit Mo“.
// Each moving part is a keyframe table per channel (position, scale, opacity – the loops move by transform and opacity only; a
// changing name is two names cross-fading), read by `keyAt` in a worklet from ONE clock 0…1 (the UI's SharedValue): no React
// render per frame. Every table ends where it starts, so the loop joins without a jump (the card returns while invisible).
// `KIND_LOOP_STILL` is the moment drawn as a still image when the system asks for reduced motion („bei „Bewegung reduzieren“
// stehende Bilder“).

import type { SlotModeView } from '../domain/slots';

/** One loop's length (requirement 2: „etwa 3 s“). */
export const KIND_LOOP_MS = 3200;

/** The scene's geometry in px: rows of compartments as in the board (U9: an empty compartment is a row with its name across). */
export const KIND_SCENE = {
  width: 140,
  height: 82,
  /** Distance of the rows from the scene's edge. */
  pad: 4,
  rowH: 22,
  rowGap: 4,
  /** Where a row's name starts. */
  labelLeft: 8,
  /** The card's place in a compartment (right of the names). */
  cardLeft: 56,
  cardW: 78,
  cardH: 16,
} as const;

/** Top of row `i` (0 = the first). */
export function sceneRowTop(i: number): number {
  return KIND_SCENE.pad + i * (KIND_SCENE.rowH + KIND_SCENE.rowGap);
}

/** Top of the card resting in row `i` (centred in the row). */
export function sceneCardTop(i: number): number {
  return sceneRowTop(i) + (KIND_SCENE.rowH - KIND_SCENE.cardH) / 2;
}

/** A channel: values `v` at the times `at` (0…1, increasing, first 0, last 1), eased between two keys. */
export interface LoopKeys {
  at: readonly number[];
  v: readonly number[];
}

/** The channels of a scene: the card (transform, opacity), its ring (press: scale; arrow and check: opacity) and the target row. */
export interface KindLoopTracks {
  x: LoopKeys;
  y: LoopKeys;
  scale: LoopKeys;
  opacity: LoopKeys;
  /** The ring's scale – the arrow is pressed. */
  press: LoopKeys;
  /** The arrow in the ring (an open stage). */
  arrow: LoopKeys;
  /** The check fill (done in the last stage). */
  done: LoopKeys;
  /** The accent edge of the target row while the card hovers over it (as the board marks a drop target). */
  target: LoopKeys;
  /** r13-g23: the card's day shows (the first of `cardDays`, opacity). */
  meta: LoopKeys;
  /** r13-g23: the day turns – 0 the first names, 1 the next (a row's `next`, the second of `cardDays`), cross-fading. */
  swap: LoopKeys;
}

/** A row of a scene: a compartment with its name, or the free area („Allgemein“: no fill, no name – as in the board at rest). */
export interface SceneRow {
  /** The compartment's name; for „Wochentage“ the UI writes the day with its date in the current week (`weekday`). */
  label: string;
  weekday?: 1 | 2 | 3 | 4 | 5 | 6 | 7;
  free?: boolean;
  /** r13-g23: the name after the day turned (the `swap` channel). */
  next?: string;
  /** r13-g23: the rows the compartment covers from its own on (its name in the first; default 1). */
  span?: number;
}

export interface KindScene {
  rows: readonly SceneRow[];
  /** Index of the row the card ends in (the target edge sits there). */
  target: number;
  tracks: KindLoopTracks;
  /** r13-g23: the card's width when it is not KIND_SCENE.cardW. */
  cardW?: number;
  /** r13-g23: the card's day before and after the day turns („Mo“, „seit Mo“; the `meta` and `swap` channels). */
  cardDays?: readonly [string, string];
}

const still = (v: number): LoopKeys => ({ at: [0, 1], v: [v, v] });

/** Height of a compartment row covering `span` rows (r13-g23). */
export function sceneRowHeight(span = 1): number {
  return span * KIND_SCENE.rowH + (span - 1) * KIND_SCENE.rowGap;
}

/** The card's width in a scene (r13-g23: „Heute“ has a wide card under its name). */
export function sceneCardW(scene: Pick<KindScene, 'cardW'>): number {
  return scene.cardW ?? KIND_SCENE.cardW;
}

/** The channels r13-g23 added, at rest for the scenes that turn no day. */
const NO_DAY = { meta: still(0), swap: still(0) };

/** „Projekt“: Plan → Do → Done by the arrow, checked in Done; fades out, returns invisibly to Plan. */
const STAGES: KindScene = {
  rows: [{ label: 'Plan' }, { label: 'Do' }, { label: 'Done' }],
  target: 2,
  tracks: {
    x: still(KIND_SCENE.cardLeft),
    y: { at: [0, 0.24, 0.36, 0.52, 0.64, 0.95, 1], v: [sceneCardTop(0), sceneCardTop(0), sceneCardTop(1), sceneCardTop(1), sceneCardTop(2), sceneCardTop(2), sceneCardTop(0)] },
    scale: still(1),
    opacity: { at: [0, 0.06, 0.88, 0.95, 1], v: [0, 1, 1, 0, 0] },
    press: { at: [0, 0.16, 0.2, 0.24, 0.44, 0.48, 0.52, 1], v: [1, 1, 1.35, 1, 1, 1.35, 1, 1] },
    arrow: { at: [0, 0.64, 0.7, 0.95, 1], v: [1, 1, 0, 0, 1] },
    done: { at: [0, 0.64, 0.7, 0.95, 1], v: [0, 0, 1, 1, 0] },
    target: still(0),
    ...NO_DAY,
  },
};

/** „Wochentage“: a lifted card falls from above into Wednesday's compartment, the edge marks it on the way. */
const WEEKDAYS: KindScene = {
  rows: [
    { label: 'Di', weekday: 2 },
    { label: 'Mi', weekday: 3 },
    { label: 'Do', weekday: 4 },
  ],
  target: 1,
  tracks: {
    x: { at: [0, 0.22, 0.46, 0.94, 1], v: [58, 58, KIND_SCENE.cardLeft, KIND_SCENE.cardLeft, 58] },
    y: { at: [0, 0.22, 0.46, 0.94, 1], v: [-2, -2, sceneCardTop(1), sceneCardTop(1), -2] },
    scale: { at: [0, 0.4, 0.5, 0.94, 1], v: [1.08, 1.08, 1, 1, 1.08] },
    opacity: { at: [0, 0.1, 0.86, 0.94, 1], v: [0, 1, 1, 0, 0] },
    press: still(1),
    arrow: still(0),
    done: still(0),
    target: { at: [0, 0.28, 0.4, 0.5, 0.58, 1], v: [0, 0, 1, 1, 0, 0] },
    ...NO_DAY,
  },
};

/** „Eigene“: a card is lifted from the free area into the compartment „Einkauf“. */
const FREE: KindScene = {
  rows: [{ label: '', free: true }, { label: 'Ideen' }, { label: 'Einkauf' }],
  target: 2,
  tracks: {
    x: { at: [0, 0.22, 0.48, 0.94, 1], v: [KIND_SCENE.labelLeft, KIND_SCENE.labelLeft, KIND_SCENE.cardLeft, KIND_SCENE.cardLeft, KIND_SCENE.labelLeft] },
    y: { at: [0, 0.22, 0.48, 0.94, 1], v: [sceneCardTop(0), sceneCardTop(0), sceneCardTop(2), sceneCardTop(2), sceneCardTop(0)] },
    scale: { at: [0, 0.14, 0.22, 0.42, 0.5, 1], v: [1, 1, 1.06, 1.06, 1, 1] },
    opacity: { at: [0, 0.08, 0.86, 0.94, 1], v: [0, 1, 1, 0, 0] },
    press: still(1),
    arrow: still(0),
    done: still(0),
    target: { at: [0, 0.3, 0.4, 0.5, 0.58, 1], v: [0, 0, 1, 1, 0, 0] },
    ...NO_DAY,
  },
};

/** The rows „Heute“ covers (r13-g23): its name in the first, the card in the second; below it the free area („Allgemein“). */
const TODAY_SPAN = 2;

/**
 * „Heute“ (r13-g23, G23-E3; was a still image since r13-g17): the compartment covers two rows, its name „Heute · Mo“ on top, the
 * free area below it. A card is lifted from the free area into „Heute“ and gets today's day („Mo“); the day turns – the name
 * cross-fades to „Heute · Di“ – and the card stays with „seit Mo“ (as G21-E2 shows it). The card is wide (the name stands above
 * it, not beside it). It fades out in „Heute“ and returns invisibly; the name turns back meanwhile.
 */
const TODAY: KindScene = {
  rows: [{ label: 'Heute · Mo', next: 'Heute · Di', span: TODAY_SPAN }],
  target: 0,
  cardW: KIND_SCENE.width - 2 * KIND_SCENE.labelLeft,
  cardDays: ['Mo', 'seit Mo'],
  tracks: {
    x: still(KIND_SCENE.labelLeft),
    y: { at: [0, 0.16, 0.4, 0.94, 1], v: [sceneCardTop(TODAY_SPAN), sceneCardTop(TODAY_SPAN), sceneCardTop(1), sceneCardTop(1), sceneCardTop(TODAY_SPAN)] },
    scale: { at: [0, 0.1, 0.16, 0.36, 0.42, 1], v: [1, 1, 1.04, 1.04, 1, 1] },
    opacity: { at: [0, 0.08, 0.86, 0.94, 1], v: [0, 1, 1, 0, 0] },
    press: still(1),
    arrow: still(0),
    done: still(0),
    target: { at: [0, 0.2, 0.28, 0.42, 0.5, 1], v: [0, 0, 1, 1, 0, 0] },
    meta: { at: [0, 0.42, 0.48, 0.94, 1], v: [0, 0, 1, 1, 0] },
    swap: { at: [0, 0.58, 0.64, 0.94, 1], v: [0, 0, 1, 1, 0] },
  },
};

/** The scenes in the order of the kind cards. */
export const KIND_SCENES: Readonly<Record<SlotModeView, KindScene>> = { stages: STAGES, weekdays: WEEKDAYS, free: FREE, today: TODAY };

/**
 * The moment of the still image (reduced motion): Projekt – the card in „Do“ with its arrow (the arrow moves it on); Wochentage –
 * the card in Wednesday's compartment; Eigene – the card in „Einkauf“; Heute – the day turned: „Heute · Di“, the card with „seit Mo“.
 */
export const KIND_LOOP_STILL: Readonly<Record<SlotModeView, number>> = { stages: 0.42, weekdays: 0.7, free: 0.7, today: 0.75 };

/** A channel's value at `t` (0…1): the value of the key before, eased (smoothstep) to the next key; clamped outside. */
export function keyAt(t: number, keys: LoopKeys): number {
  'worklet';
  const at = keys.at;
  const v = keys.v;
  const n = at.length;
  if (n === 0) return 0;
  if (t <= at[0]) return v[0];
  if (t >= at[n - 1]) return v[n - 1];
  let i = 1;
  while (i < n - 1 && t > at[i]) i++;
  const span = at[i] - at[i - 1];
  const u = span > 0 ? (t - at[i - 1]) / span : 1;
  const e = u * u * (3 - 2 * u);
  return v[i - 1] + (v[i] - v[i - 1]) * e;
}

/** Every channel of a scene at `t` (tests and still images; the UI reads the channels one by one in its worklets). */
export function kindLoopPose(kind: SlotModeView, t: number): Record<keyof KindLoopTracks, number> {
  const tr = KIND_SCENES[kind].tracks;
  return {
    x: keyAt(t, tr.x),
    y: keyAt(t, tr.y),
    scale: keyAt(t, tr.scale),
    opacity: keyAt(t, tr.opacity),
    press: keyAt(t, tr.press),
    arrow: keyAt(t, tr.arrow),
    done: keyAt(t, tr.done),
    target: keyAt(t, tr.target),
    meta: keyAt(t, tr.meta),
    swap: keyAt(t, tr.swap),
  };
}
