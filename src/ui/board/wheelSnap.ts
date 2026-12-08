// Gentle snap after the mouse wheel (r13-g14; web variant wheelSnap.web.ts): natively there is no mouse wheel – a finger scrolls
// exactly where it lets go, so nothing snaps here (G14-E1).

export interface WheelSnapHost {
  node: () => HTMLElement | null;
  rowTops: () => readonly number[] | null;
  insetTop: number;
  idle: () => boolean;
  allowed: () => boolean;
  onGlide?: (target: number) => void;
}

export interface WheelSnapControl {
  cancel: (reason: string) => void;
}

const NONE: WheelSnapControl = { cancel: () => {} };

export function useWheelSnap(_enabled: boolean, _host: WheelSnapHost): WheelSnapControl {
  return NONE;
}
