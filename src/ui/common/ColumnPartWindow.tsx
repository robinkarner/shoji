// The window of one part of a column – its compartments („Fächer · Sport“, SlotEditor) or its categories („Kategorien · Sport“,
// LabelEditor) – in one frame for all places (PartWindowFrame, since r14-ko shared with the time ranges' window; r13-fk1, Auftrag
// runde13-feinschliff Paket FK1; Robin N159 V519: „fächer und kategorien in bearbeitung stärker trennen … gespaltene ansicht pro
// spalte.“, N161 V525; FK1-E2, FK1-E5):
// - the board's edit mode: under its half of the row under the heads (ColumnSlotsDialog); footer „Fertig“ (and „Alle entfernen“ at
//   its left, FS4-B2);
// - the phone's column manager (below 768 px): a sheet at the bottom edge over the full width;
// - r14-kf (E33; Robin N257 „nicht nur über die Lanes … das ist ja hirnrissig“): own hosts (useColumnPartWindow – never the edit
//   mode's): beside the calendar's tray by the menus' rule (`element`, r14-kr2), the phone's sheet in the phone's layout; footer
//   „Fertig“ as in the edit mode. r14-kg1 (ME15): the details' links are gone; the column head's menu opens the window under the head
//   (`anchor`) or as the phone's sheet.
// All have a fixed head – the title and the part's „+“ in one row with its link at the end („+ Fach“/„+ Stufe“ with „Wie
// funktionieren Fächer?“, R13-FK1-B2; „+ Kategorie“ with „Wie funktionieren Kategorien?“ and under it the suggestion
// „Prioritäten“) – and a list that scrolls under it, so „+ Kategorie“ is in view without scrolling whatever the window's height, the
// pictures or the number of entries (R13-G22-B2: the four pictures of the kinds pushed it under the footer in the shared window).
// The first field or button takes the focus (not the link, not „Schließen“). Clicks inside belong to the edit mode (data-coleditor).
// One window at a time: the place holds one request.

import { StyleSheet, View } from 'react-native';

import type { Column } from '@/core/domain/types';
import { type ColumnPart, columnPartTitle, partButtonLabel } from '@/core/layout/columnEditor';
import { LabelEditor } from '@/ui/common/LabelEditor';
import { type PartPlacement, PartWindowFrame } from '@/ui/common/PartWindowFrame';
import { EDITOR_MARK } from '@/ui/common/platformProps';
import { SlotEditor } from '@/ui/common/SlotEditor';
import { useTheme } from '@/ui/theme/useTheme';

export type { PartPlacement };

export interface ColumnPartWindowProps {
  part: ColumnPart;
  column: Column;
  placement: PartPlacement;
  /** Web: the trigger, which gets the focus back when the window closes. */
  returnTo: HTMLElement | null;
  onClose: () => void;
  /** The escape-layer hook of the place (stable for the component's life). */
  useEscape: (active: boolean, onEscape: () => void) => void;
}

/**
 * r13-u7, r13-u10: a fresh column's first kind card carries data-initial, else the first field or button – not the links, the
 * introduction's buttons, the heads' „+ Fach“ and the sheet's „Schließen“ (data-skipinitial); the categories: „+ Kategorie“.
 */
const FIRST_FOCUS = '[data-initial], input, [role="button"]:not([data-skipinitial])';

export function ColumnPartWindow({ part, column, placement, returnTo, onClose, useEscape }: ColumnPartWindowProps) {
  const theme = useTheme();
  const title = columnPartTitle(part);
  const titleId = `column-${part}-title`;
  return (
    <PartWindowFrame
      title={`${title} · ${column.name}`}
      titleId={titleId}
      scrimName={title}
      closeName={partButtonLabel(part, column.name, true)}
      placement={placement}
      returnTo={returnTo}
      onClose={onClose}
      useEscape={useEscape}
      initial={FIRST_FOCUS}
      mark={EDITOR_MARK}
    >
      {({ head, scroll, footer }) =>
        part === 'slots' ? (
          <SlotEditor
            columnId={column.id}
            theme={theme}
            useEscape={useEscape}
            frame={(body, removeAll, add) => (
              <>
                {head(add)}
                {scroll(body)}
                {footer(removeAll)}
              </>
            )}
          />
        ) : (
          <>
            {head(null)}
            <LabelEditor
              columnId={column.id}
              theme={theme}
              useEscape={useEscape}
              titleId={titleId}
              frame={(labelsHead, body) => (
                <>
                  <View style={styles.head}>{labelsHead}</View>
                  {scroll(body)}
                  {footer(null)}
                </>
              )}
            />
          </>
        )
      }
    </PartWindowFrame>
  );
}

const styles = StyleSheet.create({
  // the fixed head (FK1-E5): never shrinks; the list under it does
  head: { flexShrink: 0 },
});
