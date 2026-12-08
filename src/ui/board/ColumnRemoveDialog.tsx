// Confirmation of a column head's X in the edit mode (r12s/p12, req. 1; Robin N025: „x entfernen (mit bestätigungspopup)“; E-05
// default A). Under the X: „Spalte „<Name>“ entfernen?“ – an empty column with „Abbrechen“ and „Entfernen“; one with elements
// asks „wohin?“ as the column manager does (ColumnDeleteChoices: a target column, „mit löschen“ or „Abbrechen“). Removing goes
// through the store's deleteColumn: toast „Spalte gelöscht · Rückgängig“, undo brings back the column, its place, its colour and
// its elements. Keyboard: „Abbrechen“ has the focus (the safe choice), Tab stays in the dialog (RN-Web's modal), Esc closes (top
// Esc layer, D18), afterwards the X has the focus again. Clicks inside belong to the edit mode (data-coleditor).

import { useRef } from 'react';
import { Modal, Platform, StyleSheet, useWindowDimensions, View } from 'react-native';

import { removalTargets } from '@/core/domain/columns';
import type { Id } from '@/core/domain/types';
import { placeMenuAtAnchor } from '@/core/layout/menuPlacement';
import { Text } from '@/ui/common/AppText';
import { Chip } from '@/ui/common/Chip';
import { ColumnDeleteChoices } from '@/ui/common/ColumnDeleteChoices';
import { useScrimGuard } from '@/ui/common/ghostClickShield';
import { ALL_ORIENTATIONS, EDITOR_MARK } from '@/ui/common/platformProps';
import { Scrim } from '@/ui/common/Scrim';
import { useEscapeLayer } from '@/ui/common/useKeyboardShortcuts';
import { useAppStore } from '@/ui/state/appStore';
import { useColumnPopover } from '@/ui/state/itemUi';
import { FONT, LINE, RADIUS, TYPE } from '@/ui/theme/tokens';
import { useTheme } from '@/ui/theme/useTheme';

import { usePopupFocus } from './popupFocus';

const WIDTH = 320;
/** Height for the placement before the first layout: title, text or choices, buttons. */
const HEIGHT_EMPTY = 132;
const HEIGHT_CHOICES = 200;
const TITLE_ID = 'column-remove-title';

/** Elements in a column (all weeks, done ones too – they go with it or move with it). */
function countIn(items: Record<Id, { columnId: Id }>, columnId: Id): number {
  let n = 0;
  for (const id in items) if (items[id].columnId === columnId) n++;
  return n;
}

export function ColumnRemoveDialog() {
  const theme = useTheme();
  const { width: vw, height: vh } = useWindowDimensions();
  const request = useColumnPopover((s) => (s.request?.kind === 'remove' ? s.request : undefined));
  const hide = useColumnPopover((s) => s.hide);
  const column = useAppStore((s) => (request ? s.columns.find((c) => c.id === request.columnId) : undefined));
  const columns = useAppStore((s) => s.columns);
  const hiddenIds = useAppStore((s) => s.settings.hiddenColumnIds);
  const count = useAppStore((s) => (request ? countIn(s.items, request.columnId) : 0));
  const open = !!request && !!column;
  const panelRef = useRef<View>(null);
  useEscapeLayer(open, hide);
  usePopupFocus(open, panelRef, { initial: '[data-initial="1"] [role="button"]', returnTo: request?.returnTo ?? null });
  const closeFromScrim = useScrimGuard(open, hide);
  if (!request || !column) return null;

  const width = Math.min(WIDTH, vw - 16);
  const { left, top } = placeMenuAtAnchor(request.anchor, { width, height: count > 0 ? HEIGHT_CHOICES : HEIGHT_EMPTY }, { width: vw, height: vh });
  // hidden columns marked as such: their elements would vanish from the board (P12-B5)
  const others = removalTargets(columns, hiddenIds, column.id);
  const remove = (moveTo?: Id) => {
    hide();
    void useAppStore.getState().deleteColumn(column.id, moveTo);
  };
  const cancelMark = (Platform.OS === 'web' ? { dataSet: { initial: '1' } } : {}) as object;

  return (
    <Modal visible transparent animationType="none" supportedOrientations={ALL_ORIENTATIONS} onRequestClose={hide}>
      <Scrim onPress={closeFromScrim} label="Rückfrage schließen" mark={EDITOR_MARK} />
      <View
        ref={panelRef}
        role="alertdialog"
        aria-modal
        aria-labelledby={TITLE_ID}
        {...EDITOR_MARK}
        style={[styles.panel, { left, top, width, backgroundColor: theme.c.surface, borderColor: theme.c.border, boxShadow: theme.c.shadow2 }]}
      >
        <Text nativeID={TITLE_ID} style={[styles.title, { fontFamily: FONT.uiSemibold, color: theme.c.ink }]}>{`Spalte „${column.name}“ entfernen?`}</Text>
        {count > 0 ? (
          <ColumnDeleteChoices others={others} count={count} theme={theme} onMoveTo={(id) => remove(id)} onDeleteAll={() => remove()} onCancel={hide} markCancel />
        ) : (
          <>
            <Text style={[styles.text, { fontFamily: FONT.ui, color: theme.c.muted }]}>Die Spalte ist leer.</Text>
            <View style={styles.buttons}>
              <View {...cancelMark}>
                <Chip label="Abbrechen" theme={theme} onPress={hide} />
              </View>
              <Chip label="Entfernen" theme={theme} tone="danger" onPress={() => remove()} />
            </View>
          </>
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  panel: { position: 'absolute', padding: 14, gap: 10, borderWidth: 1, borderRadius: RADIUS.surface },
  title: { fontSize: TYPE.control, lineHeight: LINE.control },
  text: { fontSize: TYPE.chip, lineHeight: LINE.chip },
  buttons: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8 },
});
