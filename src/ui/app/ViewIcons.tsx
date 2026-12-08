// Eigene Ansichts-Symbole im Strich der Lucide-Icons (24er-Raster, runde Enden), damit sie neben Columns3/CalendarDays/Files
// gleich schwer wirken.
// r14-ze (ME18; Robin N314 „das Pinnwand-Icon … muss aufs nächste Level“, N319 „Ja, da gefällt mir irgendwie das B ganz gut
// auch.“): the pinboard is symbol B „zwei Zettel“ – in front a slightly tilted sheet with a pin, a second one behind it; 24 grid,
// stroke 2, the pin's head filled in the stroke colour. Set from .werkstatt/n314/symbole/svg/pinnwand-b-zwei-zettel.svg as it is
// (not drawn anew). Überholt durch N314/N319: zwei hohe Zettel in halber Breite mit je einem Punkt (Runde 6, N016).

// VIEW_ICONS (r12c/p15a Anf. 1): the symbol of each view, kept apart from the data-only register views.ts.
// r13-gk3 (SPEZ N187 §2.3): Tagesplan `Timeline` (no sun in the navigation – the sun is light/dark), Markdown `FilePenLine`
// (before `Files`).
// r14-ph (ME20; Robin N319 „das Foto ist mir wurscht“): „Fotos“ is symbol 1 „Bild“ – Lucide `Image`, the same sign the pinboard's
// tool „Bild“ carries (.werkstatt/n314/symbole/blatt-4-foto-symbol.png).

import { CalendarDays, Columns3, FilePenLine, Image as ImageIcon, Timeline } from 'lucide-react-native';
import type { ComponentType } from 'react';
import Svg, { Circle, G, Path } from 'react-native-svg';

import type { ViewKey } from '@/ui/app/views';

export interface ViewIconProps {
  size?: number;
  color?: string;
  strokeWidth?: number;
}

/** Symbol of each view (topbar, empty states). */
export const VIEW_ICONS: Readonly<Record<ViewKey, ComponentType<ViewIconProps>>> = {
  dayplan: Timeline,
  calendar: CalendarDays,
  board: Columns3,
  canvas: PinboardIcon,
  library: FilePenLine,
  photos: ImageIcon,
};

/** The pinboard: symbol B, the paths of pinnwand-b-zwei-zettel.svg. */
export function PinboardIcon({ size = 24, color = 'currentColor', strokeWidth = 2 }: ViewIconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M14.500 21H5a2 2 0 0 1-2-2v-9" />
      <G transform="rotate(8 14 10)">
        <Path d="M10.400 4.500H9A1.500 1.500 0 0 0 7.500 6v9.500A1.500 1.500 0 0 0 9 17h10.200a1.500 1.500 0 0 0 1.500-1.500V6a1.500 1.500 0 0 0-1.500-1.500h-1.400" />
        <Circle cx={14.1} cy={4} r={2.5} fill={color} stroke="none" />
        <Path d="M14.100 5.500v4" />
      </G>
    </Svg>
  );
}
