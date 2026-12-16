// When a card of the pinboard changes its gestures for the tool „Pfeil“ (Sammelrunde Los 1.0.2-D, R14-PT-B2). Gesture Handler
// finishes attaching a card's gestures one frame late (its ghQueueMicrotask is requestAnimationFrame in the web). Gestures replaced
// before that frame make it ask for a handler that is already gone („No handler for tag“), and the card could not be dragged any
// more: delete all cards, undo, at once P. So a card that has just appeared, or has just changed, keeps its gestures until that
// frame is over and changes then. At any other time it changes at once, with one render as before.
// No React, no React Native (tests/unit/canvasToolGate.test.ts).

export interface ToolGate {
  /** Whether the card's gestures are those of the tool „Pfeil“ now. */
  get: () => boolean;
  /** For useSyncExternalStore: from its mount on, the card follows the tool. Returns the end. */
  subscribe: (changed: () => void) => () => void;
}

/** `read`: whether the tool is „Pfeil“ now; `watch`: calls back when it may have changed; `frame`: runs its function in the next frame. */
export function createToolGate(read: () => boolean, watch: (changed: () => void) => () => void, frame: (fn: () => void) => unknown): ToolGate {
  let tool = read();
  return {
    get: () => tool,
    subscribe: (changed) => {
      let ended = false;
      // the gestures attached at the mount wait for their frame
      let attaching = true;
      const follow = () => {
        if (ended || attaching || read() === tool) return;
        tool = read();
        attach();
        changed();
      };
      const attach = () => {
        attaching = true;
        frame(() => {
          attaching = false;
          follow();
        });
      };
      attach();
      const end = watch(follow);
      return () => {
        ended = true;
        end();
      };
    },
  };
}
