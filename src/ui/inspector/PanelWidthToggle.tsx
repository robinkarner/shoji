// The switch „Leiste breiter / schmaler“ in the head of a side panel (r14-sl1, Auftrag runde14-1.0.2-teil-b Paket SL1 requirement 3,
// E17; Robin N222 „das Seitenboard etwas horizontal quasi verschieben lassen, um das ein bisschen customizable auch zu machen“, N235
// Wahl B). An IconButton like the bin and the X beside it, left of the bin: UnfoldHorizontal („Leiste breiter“) at the narrow stage,
// FoldHorizontal („Leiste schmaler“) at the wide one; on every device from 768 px (the phone's details are a page – no switch).
// DetailsSide hands the panel's stage and switch down (PanelSwitchContext) – a panel content outside a side panel (the item's page,
// the library's editor) finds none and shows nothing. The width the content lays out for comes the same way (PanelContentWidth).

import { FoldHorizontal, UnfoldHorizontal } from 'lucide-react-native';
import { createContext, useContext } from 'react';

import { type PanelStage, panelToggleLabel } from '@/core/layout/panelWidth';
import { IconButton } from '@/ui/common/IconButton';
import type { Theme } from '@/ui/theme/useTheme';

/** The panel's stage and its switch (DetailsSide); undefined outside a side panel with stages. */
export interface PanelSwitch {
  stage: PanelStage;
  toggle: () => void;
  /** r14-bf (P35): the panel fills the view (compact „wide“) – no edge line towards a view that is not there. */
  full?: boolean;
}

/** The side panel this content stands in fills the whole view. */
export function usePanelFull(): boolean {
  return !!useContext(PanelSwitchContext)?.full;
}

export const PanelSwitchContext = createContext<PanelSwitch | undefined>(undefined);

/** The width a side panel's content lays out for (DetailsSide); undefined outside a side panel. */
export const PanelContentWidthContext = createContext<number | undefined>(undefined);

/** The width of the side panel this content stands in (undefined: none – a page, a test). */
export function usePanelContentWidth(): number | undefined {
  return useContext(PanelContentWidthContext);
}

/**
 * The symbol's size: the X's (18) – Nachbesserung R14-SL1-G5 (G1 „gleicher Rang, gleiche Bauart“): at the bin's 16 px the dashed
 * middle line and the small arrow heads read lighter than bin and X beside it (Attrappe B: about as heavy as the bin).
 */
const TOGGLE_ICON = 18;

/** Web: `data-panelwidth="narrow|wide"` on the switch (tests read the stage it shows). */
const markOf = (stage: PanelStage): Record<string, string> => ({ panelwidth: stage });

export function PanelWidthToggle({ theme, size, surface }: { theme: Theme; size?: number; surface?: 'chrome' | 'surface' }) {
  const panelSwitch = useContext(PanelSwitchContext);
  if (!panelSwitch) return null;
  const { stage, toggle } = panelSwitch;
  const label = panelToggleLabel(stage);
  return (
    <IconButton onPress={toggle} label={label} title={label} theme={theme} size={size} surface={surface} webData={markOf(stage)}>
      {(c) => (stage === 'wide' ? <FoldHorizontal size={TOGGLE_ICON} color={c} /> : <UnfoldHorizontal size={TOGGLE_ICON} color={c} />)}
    </IconButton>
  );
}
