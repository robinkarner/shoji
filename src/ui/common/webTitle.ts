// Web tooltip on a pressable (r12fs/fs6, G3: every pure symbol carries a tooltip and an accessible name). react-native-web 0.21
// does not forward `title`, so the attribute is set on the DOM node through the ref; a ref the caller passes is served as well.
// Without a title the attribute is removed (a button that shows its text again needs no tooltip). Native: nothing.

import { type Ref, type RefCallback, useCallback } from 'react';
import { Platform } from 'react-native';

/** Set or remove the web tooltip of a host node (a View or Pressable host). */
export function setWebTitle(node: unknown, title: string | undefined): void {
  if (Platform.OS !== 'web' || !node) return;
  const el = node as HTMLElement;
  if (typeof el.setAttribute !== 'function') return;
  if (title) el.setAttribute('title', title);
  else el.removeAttribute('title');
}

/** Hand a node to a ref of either form (callback or object). */
function assignRef<T>(ref: Ref<T> | undefined, node: T | null): void {
  if (typeof ref === 'function') ref(node);
  else if (ref) (ref as { current: T | null }).current = node;
}

/** A ref that sets the web tooltip and forwards the node to `ref`. */
export function useWebTitleRef<T>(ref: Ref<T> | undefined, title: string | undefined): RefCallback<T> {
  return useCallback(
    (node: T | null) => {
      setWebTitle(node, title);
      assignRef(ref, node);
    },
    [ref, title],
  );
}
