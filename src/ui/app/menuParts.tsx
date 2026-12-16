// Parts the item menus share (r12c/p18; r13-u12 split them out of moveMenu.tsx so the board's multiple choice can build its menu
// without the router that moveMenu brings along – the board renders without one in tests/components/BoardNative.test.tsx).

import { View } from 'react-native';

import { weekLabel, weekRangeText } from '@/core/domain/isoWeek';
import { NEEDS_DAY_TEXT } from '@/core/domain/menuText';
import type { IsoWeek } from '@/core/domain/types';
import { textWidth } from '@/core/layout/textWidth';
import { type MenuIcon, WEEK_LABEL_ROOM } from '@/ui/common/ContextMenu';
import { RADIUS, TYPE } from '@/ui/theme/tokens';

const swatchIcons = new Map<string, MenuIcon>();

/** A column's colour as a menu symbol: a rounded square in its category colour (one component per colour, so rows keep their identity). */
export function swatchIcon(color: string): MenuIcon {
  let Icon = swatchIcons.get(color);
  if (!Icon) {
    const Swatch: MenuIcon = ({ size = 16 }) => (
      <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
        <View style={{ width: size - 6, height: size - 6, borderRadius: RADIUS.part, backgroundColor: color }} />
      </View>
    );
    swatchIcons.set(color, Swatch);
    Icon = Swatch;
  }
  return Icon;
}

/** Hint of a row that needs a day first (dimmed, never hidden); the text lives in core/domain/menuText (r14-gf17). */
export const MOVE_NEEDS_DAY = NEEDS_DAY_TEXT;

/**
 * A row of a week list („Verschieben nach … › Woche“, the multiple choice's „Woche“; r14-gf15 requirement 3): „KW 49 · 30. Nov –
 * 6. Dez“ with the first stage of the range that stands whole in the submenu (WEEK_LABEL_ROOM, R14-KW-G2; the menus' face TYPE.chip
 * medium) – across the turn of a year „KW 53 · 28. Dez – 3. Jän 2027“, never „…“ inside a date.
 */
export function weekMenuLabel(week: IsoWeek): string {
  const kw = weekLabel(week);
  return `${kw} · ${weekRangeText(week, (range) => textWidth(`${kw} · ${range}`, 'medium', TYPE.chip) <= WEEK_LABEL_ROOM - 1)}`;
}
