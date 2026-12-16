// A new element of the calendar's tray comes into view in its list (r14-kr2, E57; the rule: core/layout/trayGroups trayRevealY). The
// web's title field takes the focus without scrolling (InlineTitle), natively nothing scrolls by itself; „+ Aufgabe“ of a column with
// many elements – or of an empty one at the list's end, whose group then moves up – would open a title outside the view. At once, not
// gliding: the detail card beside the chip is placed right after. Rectangles in the window give the scroll position, so the drag
// controller's own offsets (useSortDrag) are not read here.

import { createContext, type RefObject } from 'react';
import { Platform, type ScrollView, type View } from 'react-native';

import { trayRevealY } from '@/core/layout/trayGroups';
import { measureView } from '@/ui/common/useColumnPartWindow';

/** The head of the group a chip lies in (TrayColumnGroup; a ref, so it never renders a chip): a group's first chip brings it into view. */
export const TrayGroupHead = createContext<RefObject<View | null> | null>(null);

/** The list's content view (RN's ScrollView has the method; its types name only getInnerViewNode, a node handle). */
function contentOf(list: ScrollView): View | null {
  if (Platform.OS === 'web') return (list.getScrollableNode() as unknown as HTMLElement | null)?.firstElementChild as unknown as View | null;
  return (list as unknown as { getInnerViewRef?: () => View | null }).getInnerViewRef?.() ?? null;
}

/** Scrolls `list` so that `chip` is whole in view, its group's first chip with the group's `head` (nothing where a view is gone). */
export function revealInTray(list: ScrollView | null, chip: View | null, head: View | null): void {
  if (!list || !chip) return;
  const frame = Platform.OS === 'web' ? (list.getScrollableNode() as unknown as View | null) : (list as unknown as View);
  measureView(frame, (view) =>
    measureView(contentOf(list), (content) =>
      measureView(chip, (at) => {
        const scroll = (headAt: { y: number; height: number } | null) => {
          const y = trayRevealY({ top: at.y - content.y, height: at.height }, headAt && { top: headAt.y - content.y, height: headAt.height }, view.y - content.y, view.height);
          if (y !== null) list.scrollTo({ y, animated: false });
        };
        if (head) measureView(head, scroll);
        else scroll(null);
      }),
    ),
  );
}
