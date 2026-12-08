// Native variant of CanvasImagePlaceholders.web.tsx (r13-g15): the app decodes nothing ahead (canDecodeAhead false) – no
// placeholders; pictures come by „Bild einfügen …“ as before.

import type { Id } from '@/core/domain/types';
import type { Theme } from '@/ui/theme/useTheme';

export const PLACEHOLDER_TEXT = 'wird eingefügt …';

export function CanvasImagePlaceholders(_props: { canvasId: Id; theme: Theme }) {
  return null;
}
