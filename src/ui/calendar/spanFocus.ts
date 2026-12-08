// Where the keyboard stands after a day's head opened its day (r14-kr3, R14-KR3-B4): „Tag“ takes the head's press layer away, and with
// it the focus – the next Tab began at the top of the page. It goes on to „Tag“ in the span's switch, the way back to the week.

import { Platform } from 'react-native';

import { HEAD_TEXT } from '@/core/layout/calendarHead';

/** Web: focuses „Tag“ in the shown switch Tag | 3 Tage | Woche – only while the focus is lost (elsewhere it stays where it is). */
export function focusDaySpan(): void {
  if (Platform.OS !== 'web') return;
  if (document.activeElement && document.activeElement !== document.body) return;
  for (const track of document.querySelectorAll('[data-segmented]')) {
    const faces = Array.from(track.querySelectorAll<HTMLElement>('[role="button"]'));
    const spans = faces.length === HEAD_TEXT.views.length && faces.every((face, i) => face.textContent === HEAD_TEXT.views[i]);
    if (!spans || faces[0].getClientRects().length === 0) continue;
    faces[0].focus({ preventScroll: true });
    return;
  }
}
