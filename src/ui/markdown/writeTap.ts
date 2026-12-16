// What a tap on read Markdown reports (r13-u1, U-E1): one shape for tapToWrite.web.ts and tapToWrite.ts.

import type { RenderedPoint } from '@/core/domain/markdownCaret';

export interface WriteTap {
  /** The rendered text around the point (web); undefined natively or where the browser names no text position. */
  point?: RenderedPoint;
  /** Share of the read area's height at the point (0 = top, 1 = bottom). */
  fraction: number;
  /** The point's distance from the read area's top, px. */
  offsetY: number;
  /** r13-g10 (web): the clicked line's centre from the read area's top, px – one field keeps the line itself in place. */
  lineY?: number;
}
