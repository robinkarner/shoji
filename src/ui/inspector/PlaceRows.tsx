// „Stufe“/„Fach“ and „Kategorie“ in the details (r14-kg1, Auftrag runde14-1.1-marke-2 Paket KG1, ME13 form E; Robin N321 „ja
// gegenentwurf“, N319 „von der Stufe her gefällt mir die A-Variante am besten“ · „einfach ein Plus als immer letztes Symbol“ · „das
// Farbige gefällt auf gar keinen Fall“, N314 „nur hinzufügen und auswählen“). One building block for the four places of the details
// (week board, the calendar's side panel, pinboard, the phone's page – all through Inspector):
// - the row „Stufe“ (or „Fach“) as the rows from „Zeit“ on: its name left in the form's column, the choice right of it (TimeForm,
//   FormRow), only where the column has a choice (never in „Wochentage“ or „Heute“). A switch only where all its cells are equally
//   wide and every word keeps 10 px on both sides (core slotsAsSwitch), else chips like the categories (ChoiceChips, no „+“).
//   Stages an item may not take are dimmed and take no press (an appointment never „Done“, a routine with points).
// - under a line the heading „KATEGORIE“ over the whole width (Section), under it the chips over the whole width: „Ohne“, the
//   column's categories in their order, „+“ last. Each category a chip with its small tile (ToneTile); the chip itself uncoloured.
// - lines in borderStrong over the block, between „Stufe“ and „KATEGORIE“ and under it (the line of „Woche“); 12 px over and under
//   each line. At the touch the chips' faces are 32 in 44-px targets that reach 6 px into the gaps around them (visibly 12 apart).
// Überholt: the sections „STUFE“/„FACH“ with chips and „KATEGORIE“ with the links „Fächer …“ and „Kategorien …“ (r14-kf E33 –
// the column's windows now open from the column head's menu, ME15) and „+ Kategorie“ with its word (E32).
// From the mock-up branch varianten/n314 (218fa17a, PlaceRows.tsx, only its form E).

import { View } from 'react-native';

import { labelsFullText } from '@/core/domain/labels';
import { effectiveSlotId, slotChoiceShown, slotsOf } from '@/core/domain/slots';
import { isStageSource, stageLockOf, stageRange } from '@/core/domain/stages';
import type { Column, Id, Item } from '@/core/domain/types';
import { slotsAsSwitch } from '@/core/layout/choiceRows';
import type { FormLayout } from '@/core/layout/detailsForm';
import { type CategoryItem, menuRows, TILE, ToneTile, useCategories, useCategoryField } from '@/ui/common/CategoryChoice';
import { type Choice, ChoiceChips } from '@/ui/common/ChoiceChips';
import { TOUCH_TARGET_MIN } from '@/ui/state/density';
import { NewLabelField } from '@/ui/common/LabelChips';
import { Section } from '@/ui/common/Section';
import { Segmented } from '@/ui/common/Segmented';
import { useAppStore } from '@/ui/state/appStore';
import { weekLocked } from '@/ui/state/recurrenceSlice';
import { TYPE } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

import { FormRow, TimeForm } from './DetailsForm';
import { DETAILS_ROW_H } from './detailsRow';

interface SlotOption {
  id: Id | null;
  label: string;
  disabled: boolean;
}

export interface Slots {
  word: 'Stufe' | 'Fach';
  options: SlotOption[];
  current: number;
  put: (id: Id | null) => void;
}

/**
 * The compartments an item may take (the rules of the former SlotChips: r12fs/fs8, V289c, r13-u8): „Allgemein“ and the compartments,
 * in a project column „Stufe“ with the stages only, those it may not take disabled; undefined where the column has no choice.
 */
export function useSlotOptions(item: Item, column: Column): Slots | undefined {
  const slots = slotsOf(column);
  const stages = isStageSource(column);
  const pointsLocked = useAppStore((s) => stages && weekLocked(s, item));
  if (!slotChoiceShown(column)) return undefined;
  const [lo, hi] = stages ? stageRange(slots.length, stageLockOf(item, pointsLocked)) : [0, slots.length];
  const currentId = effectiveSlotId(item, column) ?? null;
  const options: SlotOption[] = [
    ...(stages ? [] : [{ id: null, label: 'Allgemein', disabled: false }]),
    ...slots.map((s, i) => ({ id: s.id as Id | null, label: s.label, disabled: stages && (i < lo || i > hi) })),
  ];
  return {
    word: stages ? 'Stufe' : 'Fach',
    options,
    current: Math.max(0, options.findIndex((o) => o.id === currentId)),
    put: (id) => {
      if (id !== currentId) void useAppStore.getState().placeInSlot(item.id, id);
    },
  };
}

const keyOf = (id: Id | null) => id ?? 'none';

/** A chip's face of 32 in its touch target of 44: the target reaches this far into the gaps around the chips, px. */
const TOUCH_REACH = (TOUCH_TARGET_MIN - DETAILS_ROW_H) / 2;

/**
 * r14-kg2 (ME14): the calendar's detail card takes the same parts with its own height – chips and switch 28 with a mouse; at the touch
 * its rows are 44 (a switch 44, chips 28 in their 44-px targets, which do not reach into the gaps: `reach` false).
 */
export interface ChoiceSize {
  height: number;
  reach: boolean;
}
const DETAILS_SIZE: ChoiceSize = { height: DETAILS_ROW_H, reach: true };

export function SlotChoice({ theme, slots, touch, room, size = DETAILS_SIZE }: { theme: Theme; slots: Slots; touch: boolean; room: number; size?: ChoiceSize }) {
  if (slotsAsSwitch(slots.options.map((o) => o.label), TYPE.chip, touch, room)) {
    return (
      <Segmented
        theme={theme}
        size="s"
        height={touch ? TOUCH_TARGET_MIN : size.height}
        stretch
        widthHint={room}
        value={keyOf(slots.options[slots.current].id)}
        options={slots.options.map((o) => ({ value: keyOf(o.id), label: o.label, accessibilityLabel: `${slots.word}: ${o.label}`, disabled: o.disabled }))}
        onChange={(v) => slots.put(v === 'none' ? null : v)}
      />
    );
  }
  const choices: Choice[] = slots.options.map((o, i) => ({ key: keyOf(o.id), label: o.label, active: i === slots.current, disabled: o.disabled, onPress: () => slots.put(o.id) }));
  return (
    <View style={touch && size.reach ? { marginVertical: -TOUCH_REACH } : undefined}>
      <ChoiceChips
        theme={theme}
        name={slots.word}
        plural={slots.word === 'Stufe' ? 'Stufen' : 'Fächer'}
        choices={choices}
        menu={choices.map((c) => ({ key: c.key, label: c.label, accessibilityLabel: `${slots.word}: ${c.label}`, checked: c.active, onPress: c.disabled ? undefined : c.onPress }))}
        height={size.height}
        room={room}
      />
    </View>
  );
}

export function CategoryChoice({ theme, item, room, touch, answer, size = DETAILS_SIZE }: { theme: Theme; item: CategoryItem; room: number; touch: boolean; answer?: boolean; size?: ChoiceSize }) {
  const c = useCategories(item);
  const field = useCategoryField(item.id, c.full, answer);
  const choices: Choice[] = [
    { key: 'none', label: 'Ohne', active: !c.current, onPress: () => c.put(null) },
    ...c.labels.map((l) => ({
      key: l.id,
      label: l.name,
      active: c.current?.id === l.id,
      sign: <ToneTile theme={theme} colorKey={c.colorKey} shade={c.shadeOf(l.id)} icon={l.icon} />,
      signSize: TILE,
      onPress: () => c.put(l.id),
    })),
  ];
  return (
    <View style={touch && size.reach ? { marginVertical: -TOUCH_REACH } : undefined}>
      <ChoiceChips
        theme={theme}
        name="Kategorie"
        plural="Kategorien"
        choices={choices}
        menu={menuRows(c, theme)}
        height={size.height}
        room={room}
        group
        addRef={field.addRef}
        add={{
          name: c.full ? `Neue Kategorie – ${labelsFullText()}` : 'Neue Kategorie',
          open: field.open,
          disabled: c.full,
          start: field.start,
          field: (width) => <NewLabelField key={item.id} itemId={item.id} theme={theme} height={size.height} width={width} onClose={field.close} />,
        }}
      />
    </View>
  );
}

export interface DetailsPlaceProps {
  theme: Theme;
  item: Item;
  column: Column;
  touch: boolean;
  /** The section's width and the form's layout there (the rows from „Zeit“ on). */
  width: number;
  form: FormLayout;
  /** The details of the shown view: they answer the menus' „Neue Kategorie …“. */
  active: boolean;
}

/** The details' part between the columns and „Woche“: the row „Stufe“/„Fach“ and „KATEGORIE“ with its chips. */
export function DetailsPlace({ theme, item, column, touch, width, form, active }: DetailsPlaceProps) {
  const slots = useSlotOptions(item, column);
  const chips = !!slots && !slotsAsSwitch(slots.options.map((o) => o.label), TYPE.chip, touch, form.control);
  return (
    <View>
      {slots ? (
        // the name centred on the chips' face (32) where they are chips at the touch; beside a switch on its 44
        <TimeForm theme={theme} layout={form} touch={touch} rowHeight={chips ? DETAILS_ROW_H : undefined} mark="placeform">
          <FormRow theme={theme} name={slots.word}>
            <SlotChoice theme={theme} slots={slots} touch={touch} room={form.control} />
          </FormRow>
        </TimeForm>
      ) : null}
      <Section theme={theme} title="Kategorie" strong>
        <CategoryChoice theme={theme} item={item} room={width} touch={touch} answer={active} />
      </Section>
    </View>
  );
}
