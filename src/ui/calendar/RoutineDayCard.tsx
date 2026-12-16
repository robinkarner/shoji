// The card of a routine day in the calendar (r13-w5, W5 requirement 3; U2's detail card, N069; W-E6). A routine day is computed,
// never stored (routineDays.ts): a tap on it opens this card in its own layer beside the item's detail card, with the same frame
// (useCardFrame: below the day, else beside it, else in the middle; Esc, a press beside, scrolling, a drag and a view switch close
// it), at every width. It shows the whole title, day and time (moved: from where), the column, the rule in short with the flame
// and the day's state; its actions: „Abhaken“ / „Wieder offen“ (not on a future day), „Diesen Tag auslassen“, „Als Termin“ (asks
// „Ab hier · Ganze Routine“), „Details“ (the week item's details at „Wiederholen“) and „Löschen …“ (three ways).
// It renders on open, switch and close and when its day changes (useRoutineDay keeps the object while it looks the same), never
// per frame.

import { CalendarX2, Check, Flame, Repeat, RotateCcw, Trash2, X } from 'lucide-react-native';
import { type RefObject, useRef } from 'react';
import { Platform, ScrollView, StyleSheet, View } from 'react-native';
import { Text } from '@/ui/common/AppText';
import { SCROLL_AREA } from '@/ui/common/scrollArea';
import { struckStyle } from '@/ui/common/struckText';

import { ruleLabel } from '@/core/recurrence/editor';
import { weekSection } from '@/core/recurrence/face';
import { useRenderProbe } from '@/dev/renderProbe';
import { anchorOf } from '@/ui/board/popupFocus';
import { Checkbox } from '@/ui/common/Checkbox';
import { controlSize, IconButton, isTouchPointer } from '@/ui/common/IconButton';
import { useAppStore } from '@/ui/state/appStore';
import { dayDots } from '@/ui/state/recurrenceSlice';
import { useRoutineSigns } from '@/ui/state/routineView';
import { FONT, LINE, TYPE } from '@/ui/theme/tokens';
import { type Theme, useTheme } from '@/ui/theme/useTheme';

import { cardMark, cardStyles, cardWhenLabel, HEAD_BUTTON, HeadTextButton, useCardFrame } from './DetailCard';
import { closeRoutineCard, useRoutineCardId } from './detailCardState';
import { askRoutineDelete, askRoutineKind, openRoutineDetails, routineDaySkips, routineDayToggles, skipRoutineDay, toggleRoutineDay } from './routineDayActions';
import { type RoutineDayItem, useRoutineDay } from './routineDays';

/** The day's state in words (the circle beside it shows it too). */
function stateWord(d: RoutineDayItem['routineDay']): string {
  if (d.event) return 'Termin';
  switch (d.state) {
    case 'done':
      return 'Geschafft';
    case 'missed':
      return 'Verpasst';
    case 'open':
      return 'Heute offen';
    default:
      return 'Kommt noch';
  }
}

/** The layer of the routine day's card (beside DetailCardLayer, the same place over the calendar). */
export function RoutineCardLayer() {
  useRenderProbe('RoutineCardLayer');
  const id = useRoutineCardId();
  const day = useRoutineDay(id);
  const layerRef = useRef<View>(null);
  return (
    <View ref={layerRef} style={cardStyles.layer}>
      {id && day ? <RoutineDayCard key={id} item={day} layerRef={layerRef} /> : null}
    </View>
  );
}

function RoutineDayCard({ item, layerRef }: { item: RoutineDayItem; layerRef: RefObject<View | null> }) {
  useRenderProbe('RoutineDayCard');
  const theme = useTheme();
  const touch = isTouchPointer();
  const d = item.routineDay;
  const column = useAppStore((s) => s.columns.find((c) => c.id === d.columnId));
  const timeRanges = useAppStore((s) => s.timeRanges);
  const section = useAppStore((s) => {
    const sections = s.seriesSections.get(d.seriesId);
    return sections ? weekSection(sections, d.week) : undefined;
  });
  const signs = useRoutineSigns(d.seriesId);
  const { cardRef, nativeStyle, onNativeLayout, onNativeHead, onNativeBody } = useCardFrame(item.id, layerRef, closeRoutineCard);
  const deleteRef = useRef<View>(null);
  const kindRef = useRef<View>(null);
  const done = d.state === 'done';
  const when = `${cardWhenLabel(item, timeRanges)}${d.movedFrom ? ` · verschoben von ${dayDots(d.movedFrom)}` : ''}`;
  const rule = section ? ruleLabel(section) : '';
  const toggles = routineDayToggles(d);
  const web = Platform.OS === 'web';
  return (
    <View
      ref={cardRef}
      role="dialog"
      aria-label={`${d.counts ? 'Routine' : 'Wiederholung'}: ${d.title}`}
      {...cardMark(item.id)}
      {...(web ? { dataSet: { detailcard: item.id, routinecard: item.id } } : null)}
      onLayout={onNativeLayout}
      style={[cardStyles.card, { backgroundColor: theme.c.surface2, borderColor: theme.c.border, boxShadow: theme.c.shadow2 }, web ? cardStyles.cardWeb : null, nativeStyle]}
    >
      <View style={cardStyles.head} onLayout={onNativeHead}>
        {/* r14-bf (P07): as the element's card – 8 px apart, the left edge the content's */}
        <View style={cardStyles.headLead}>
          <HeadTextButton theme={theme} label="Details" hint="Details der Woche am Abschnitt Wiederholen öffnen" onPress={() => openRoutineDetails(d)} touch={touch} />
          <View ref={kindRef} collapsable={false}>
            <HeadTextButton theme={theme} label={d.event ? 'Als Aufgabe' : 'Als Termin'} hint="Ab hier oder für die ganze Routine" onPress={() => askRoutineKind(d, kindRef.current as unknown as HTMLElement | null)} touch={touch} />
          </View>
        </View>
        <View style={cardStyles.headGap} />
        <IconButton
          ref={deleteRef}
          onPress={() => anchorOf(deleteRef.current, (rect, el) => askRoutineDelete(d, { rect, el }))}
          label="Routine-Tag löschen"
          title="Löschen …"
          theme={theme}
          surface="surface"
          rest="ink2"
          size={HEAD_BUTTON}
        >
          {(color) => <Trash2 size={17} color={color} />}
        </IconButton>
        <IconButton onPress={closeRoutineCard} label="Detailkarte schließen" title="Schließen" theme={theme} surface="surface" rest="ink2" size={HEAD_BUTTON}>
          {(color) => <X size={18} color={color} />}
        </IconButton>
      </View>
      <ScrollView style={cardStyles.body} contentContainerStyle={cardStyles.bodyContent} keyboardShouldPersistTaps="handled" onContentSizeChange={onNativeBody} {...SCROLL_AREA}>
        <View style={cardStyles.bodyInner} {...(web ? { dataSet: { cardbody: '' } } : null)}>
          <Text style={[cardStyles.title, { fontFamily: FONT.uiMedium, color: done ? theme.c.ink2 : theme.c.ink }, done ? struckStyle(d.title) : null]} {...(web ? { dataSet: { cardtitle: '' } } : null)}>
            {d.title}
          </Text>
          {item.note ? (
            // r13-g24 (G24-E7): the note its week's item shows (its own, else the series'), read only – second as in the item's card
            <Text selectable style={[styles.note, { fontFamily: FONT.ui, color: theme.c.ink }]} {...(web ? { dataSet: { routinenote: '' } } : null)}>
              {item.note}
            </Text>
          ) : null}
          <Text style={[cardStyles.meta, { fontFamily: FONT.ui, color: theme.c.ink2 }]} {...(web ? { dataSet: { cardwhen: '' } } : null)}>
            {when}
          </Text>
          {column ? (
            <View style={cardStyles.row}>
              <View style={[cardStyles.swatch, { backgroundColor: theme.cat(column.colorKey) }]} />
              <Text style={[cardStyles.meta, cardStyles.shrink, { fontFamily: FONT.ui, color: theme.c.ink2 }]} numberOfLines={2}>
                {column.name}
              </Text>
            </View>
          ) : null}
          {rule ? (
            // the rule in short, the flame with the streak (W-E4: from 2, only „Als Routine zählen“)
            <View style={cardStyles.row} {...(web ? { dataSet: { cardrule: '' } } : null)}>
              <Repeat size={14} color={theme.c.ink2} strokeWidth={1.75} absoluteStrokeWidth />
              <Text style={[cardStyles.meta, cardStyles.shrink, { fontFamily: FONT.ui, color: theme.c.ink2 }]} numberOfLines={2}>
                {rule}
              </Text>
              {signs.streak ? (
                <View style={styles.flame} accessibilityLabel={`Serie ${signs.streak}`} {...(web ? { dataSet: { cardstreak: String(signs.streak) } } : null)}>
                  <Flame size={14} color={theme.c.ink2} strokeWidth={1.75} absoluteStrokeWidth />
                  <Text style={[cardStyles.meta, { fontFamily: FONT.ui, color: theme.c.ink2 }]}>{signs.streak}</Text>
                </View>
              ) : null}
            </View>
          ) : null}
          <View style={cardStyles.doneRow} {...(web ? { dataSet: { cardstate: d.state } } : null)}>
            <View style={[cardStyles.markBox, { width: controlSize(28, touch), height: controlSize(28, touch) }]}>
              {d.event ? null : <Checkbox checked={done} theme={theme} size={18} tone="panel" />}
            </View>
            <Text style={[cardStyles.meta, { fontFamily: FONT.ui, color: theme.c.ink2 }]}>{stateWord(d)}</Text>
          </View>
          <View style={styles.actions}>
            {toggles ? <ActionButton theme={theme} touch={touch} label={done ? 'Wieder offen' : 'Abhaken'} icon={done ? 'reopen' : 'check'} onPress={() => toggleRoutineDay(d)} /> : null}
            {routineDaySkips(d) ? <ActionButton theme={theme} touch={touch} label="Diesen Tag auslassen" icon="skip" onPress={() => skipRoutineDay(d)} /> : null}
          </View>
        </View>
      </ScrollView>
    </View>
  );
}

/** A text button of the card's body with its sign (the head's quiet style). */
function ActionButton({ theme, touch, label, icon, onPress }: { theme: Theme; touch: boolean; label: string; icon: 'check' | 'reopen' | 'skip'; onPress: () => void }) {
  const Icon = icon === 'check' ? Check : icon === 'reopen' ? RotateCcw : CalendarX2;
  return (
    <View style={styles.action}>
      <HeadTextButton theme={theme} label={label} hint={label} onPress={onPress} touch={touch} icon={<Icon size={15} color={theme.c.ink2} />} />
    </View>
  );
}

const styles = StyleSheet.create({
  // the short note in the type of the item card's note (NoteText „card“)
  note: { fontSize: TYPE.body, lineHeight: LINE.body },
  flame: { flexDirection: 'row', alignItems: 'center', gap: 2, marginLeft: 4 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 2 },
  action: { flexShrink: 0 },
});
