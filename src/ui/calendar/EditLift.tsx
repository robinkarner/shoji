// The views that let an edited item's sheet reach out over what follows (r13-k1, K-E1: the item's wrapper in the all-day row and in
// a section, the section, and in the calendar the all-day row's clip and header): r13-kd3 (Auftrag runde13-los-m Paket KD3, grobes
// Kriterium (c)) – since one click opens an item's title in the item (blockTap.ts), every click starts a title edit. Each such view
// subscribes to the edit itself and renders alone at its start and end; the day column and the calendar around it never render
// for it (before, Body, AllDay and Calendar subscribed – every click on an item in a section or the all-day row would have
// rendered its day or the whole calendar). Its children are the elements the parent rendered last: React keeps them as they are.

import type { ReactNode, Ref } from 'react';
import { type StyleProp, View, type ViewProps, type ViewStyle } from 'react-native';
import Animated from 'react-native-reanimated';

import type { Id } from '@/core/domain/types';
import { useTitleEdit } from '@/ui/state/itemUi';

export interface EditLiftProps extends Omit<ViewProps, 'style'> {
  /** The item it lifts for, or which items it holds (its section, the all-day row). */
  holds: Id | ReadonlySet<Id> | ((id: Id) => boolean);
  /** The style while one of them is edited (zIndex, overflow). */
  lifted: StyleProp<ViewStyle>;
  /** Its style; with `animated` it may hold an animated style (useAnimatedStyle). */
  style?: StyleProp<ViewStyle> | readonly unknown[];
  /** An Animated.View (an animated style in `style`), else a View. */
  animated?: boolean;
  ref?: Ref<View>;
  children?: ReactNode;
}

function holdsId(holds: EditLiftProps['holds'], id: Id): boolean {
  if (typeof holds === 'string') return holds === id;
  return typeof holds === 'function' ? holds(id) : holds.has(id);
}

/** A View (or Animated.View) that takes `lifted` while an item it holds has its title open. */
export function EditLift({ holds, lifted, style, animated, children, ...rest }: EditLiftProps) {
  const on = useTitleEdit((st) => st.editingId !== undefined && holdsId(holds, st.editingId));
  const shown = [style, on ? lifted : null] as StyleProp<ViewStyle>;
  return animated ? (
    <Animated.View {...rest} style={shown}>
      {children}
    </Animated.View>
  ) : (
    <View {...rest} style={shown}>
      {children}
    </View>
  );
}
