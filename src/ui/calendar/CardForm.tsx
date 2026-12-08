// The form of the calendar's detail card (r14-kg2, Auftrag runde14-1.1-marke-2 Paket KG2, ME14; Robin N319 „wieso so ein krasser
// Unterschied zwischen Handy und normal, verstehe ich auch nicht. Warum habe ich da keine Trenner?“, N321 „keine ahnung entscheide
// selbst“): the same form as the details' panel and the phone – the names left in one column, every choice at one edge, the same
// lines in borderStrong, the same order. One build for every item of the card (task, appointment, a routine's or a series' week item):
//   Spalte · line · Stufe/Fach · line · KATEGORIE (heading, the chips over the whole width) · line · Tag · line · Zeitangabe (with the
//   „+“ of KO), Dauer, Wiederholen (a routine's week line under its rule), Dokumente (only with documents) · line · AKTIONEN.
// Stufe/Fach and Kategorie are the details' own parts (PlaceRows: SlotChoice, CategoryChoice – rows, „n weitere“, the field never
// over a chip, making one, reading out), 28 px with a mouse; Spalte, Tag, Zeitangabe, Dauer and Wiederholen stay the card's light
// chips with their signs and lists, as wide as their words (no wide dark fields). Distances with a mouse: 8 around each line, 6
// between rows, 4 under a heading; at the touch rows of 44 with chips of 28 inside (ANFORDERUNGEN 36: the card never scrolls there).
// From the mock-up branch varianten/n314 (218fa17a, CardForm.tsx), with the heading „KATEGORIE“ instead of the name left.

import { Paperclip } from 'lucide-react-native';
import type { ReactNode, RefObject } from 'react';
import { Platform, StyleSheet, View } from 'react-native';

import type { Column, Item, TimeRange } from '@/core/domain/types';
import { slotsAsSwitch } from '@/core/layout/choiceRows';
import { DETAIL_CARD } from '@/core/layout/detailCardPlacement';
import { FORM_GAP, type FormLayout } from '@/core/layout/detailsForm';
import { Text } from '@/ui/common/AppText';
import { Section } from '@/ui/common/Section';
import { ActionChips } from '@/ui/inspector/ActionChips';
import { drawnNameColumn, type FormSpacing, FormRow, TimeForm } from '@/ui/inspector/DetailsForm';
import { CategoryChoice, type ChoiceSize, SlotChoice, useSlotOptions } from '@/ui/inspector/PlaceRows';
import { TOUCH_TARGET_MIN } from '@/ui/state/density';
import { FONT, LINE, TYPE } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

import { CARD_CHIP_H, DayChip, DurationChip, PlaceChip, StageRow } from './CardChips';
import { CardRepeatRow } from './CardSections';

/** Every name of the card's form: the column is as wide as the longest (a row that comes or goes never moves a choice). */
export const CARD_FORM_NAMES = ['Spalte', 'Stufe', 'Fach', 'Tag', 'Zeitangabe', 'Dauer', 'Wiederholen', 'Dokumente'] as const;
/** The card's frame (1 + 1) and padding (16 + 16): the content's width in the widest card. */
const CARD_PAD = 2 * 16 + 2;
/** Distances with a mouse (ME14): around a line, between rows. */
const LINE_GAP = 8;
const ROW_GAP = 6;
/** Stufe, Fach and Kategorie in the card: 28 px, at the touch in rows of 44 whose targets stay in their row. */
const CARD_CHOICE: ChoiceSize = { height: CARD_CHIP_H, reach: false };

/** The names left in their column at every width of the card (the controls take the rest). */
function cardLayout(): FormLayout {
  // Sammelrunde 1.1-M (NATIV-7): the names as the device draws them (on the web nameColumnWidth, as before)
  const column = drawnNameColumn(CARD_FORM_NAMES);
  const indent = column + FORM_GAP;
  return { place: 'left', column, gap: FORM_GAP, control: DETAIL_CARD.maxWidth - CARD_PAD - indent, indent };
}

/** A chip as wide as its words at the controls' edge. */
function Hug({ children }: { children: ReactNode }) {
  return <View style={styles.hug}>{children}</View>;
}

const webMark = (data: Record<string, string>): object => (Platform.OS === 'web' ? { dataSet: data } : {});

export interface CardFormProps {
  item: Item;
  column: Column;
  theme: Theme;
  timeRanges: readonly TimeRange[];
  touch: boolean;
  /** The card (the window of „+“ beside „Zeitangabe“ stands beside it). */
  panel: RefObject<View | null>;
  /** The titles of the item's documents (none: no row „Dokumente“). */
  docTitles: readonly string[];
}

export function CardForm({ item, column, theme, timeRanges, touch, panel, docTitles }: CardFormProps) {
  const layout = cardLayout();
  const rowHeight = touch ? TOUCH_TARGET_MIN : CARD_CHIP_H;
  // at the touch a row of 44 keeps its face of 28 8 px inside: those are the 8 px around the line (ANFORDERUNGEN 36 – the card whole)
  const pad = touch ? 0 : LINE_GAP;
  const spacing: FormSpacing = { rowGap: touch ? 0 : ROW_GAP, padTop: pad, padBottom: pad };
  const form = { theme, layout, touch, rowHeight, spacing };
  const slots = useSlotOptions(item, column);
  return (
    <View {...webMark({ cardform: '' })}>
      <TimeForm {...form} mark="cardpart" spacing={{ ...spacing, line: false, padTop: 0 }}>
        <FormRow theme={theme} name="Spalte">
          <Hug>
            <PlaceChip item={item} column={column} theme={theme} />
          </Hug>
        </FormRow>
      </TimeForm>
      {slots ? (
        // a switch fills its row of 44 at the touch: there the block keeps its 8 px around the lines
        <TimeForm {...form} mark="placeform" spacing={touch && slotsAsSwitch(slots.options.map((o) => o.label), TYPE.chip, touch, layout.control) ? { ...spacing, padTop: LINE_GAP, padBottom: LINE_GAP } : spacing}>
          <FormRow theme={theme} name={slots.word}>
            <SlotChoice theme={theme} slots={slots} touch={touch} room={layout.control} size={CARD_CHOICE} />
          </FormRow>
        </TimeForm>
      ) : null}
      <Section theme={theme} title="Kategorie" strong tight={touch ? 'touch' : true}>
        <CategoryChoice theme={theme} item={item} room={DETAIL_CARD.maxWidth - CARD_PAD} touch={touch} size={CARD_CHOICE} />
      </Section>
      <TimeForm {...form} mark="cardpart">
        <FormRow theme={theme} name="Tag">
          <Hug>
            <DayChip item={item} theme={theme} />
          </Hug>
        </FormRow>
      </TimeForm>
      <TimeForm {...form} mark="cardpart">
        {item.date ? (
          <FormRow theme={theme} name="Zeitangabe">
            <StageRow item={item} theme={theme} timeRanges={timeRanges} panel={panel} />
          </FormRow>
        ) : null}
        {item.start && item.end ? null : (
          <FormRow theme={theme} name="Dauer">
            <Hug>
              <DurationChip item={item} theme={theme} />
            </Hug>
          </FormRow>
        )}
        <CardRepeatRow item={item} theme={theme} rowHeight={rowHeight} />
        {docTitles.length > 0 ? (
          <FormRow theme={theme} name="Dokumente">
            <View style={[styles.docs, { paddingTop: (rowHeight - LINE.control) / 2, paddingBottom: touch ? LINE_GAP : 0 }]} {...webMark({ carddocs: '' })}>
              <View style={styles.clip}>
                <Paperclip size={14} color={theme.c.ink2} />
              </View>
              <Text style={[styles.docText, { fontFamily: FONT.ui, color: theme.c.ink2 }]} numberOfLines={2}>
                {docTitles.join(' · ')}
              </Text>
            </View>
          </FormRow>
        ) : null}
      </TimeForm>
      <ActionChips theme={theme} item={item} touch={touch} height={CARD_CHIP_H} fromDetails={false} />
    </View>
  );
}

const styles = StyleSheet.create({
  hug: { flexDirection: 'row' },
  docs: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  // the clip on the first line's middle
  clip: { height: LINE.control, justifyContent: 'center' },
  docText: { flexShrink: 1, fontSize: TYPE.control, lineHeight: LINE.control },
});
