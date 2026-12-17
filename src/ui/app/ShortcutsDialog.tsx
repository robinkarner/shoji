// Tastenkürzel (Design-Runde 7): aus dem Profil-Menü erreichbar. Ruhige Karte über einem Scrim, Tasten als eckige Kappen in
// Mono, daneben die Wirkung. Die Liste spiegelt keyboardCommand (appStore) und die Maus-Bedienung der Kasterl.
// Prüfung 11: Esc als oberste Ebene (D18, schließt nur den Dialog), Strg/Cmd+Y steht bei Wiederholen, der Scrim schließt erst
// nach der Schonfrist; beim Öffnen liegt der Fokus auf „Schließen“, danach gibt das Konto-Menü ihn an den Avatar zurück.
// Gruppe „Kalender“ (KAL-07): spiegelt calendarKeyboardCommand (calendarCommands.ts) und Enter/Entf/Esc im Kalender.
// Prüfung 11c: Titel und Gruppentitel sind Überschriften (Ebene 2 bzw. 3, im Web h2/h3 mit role=heading); die Gruppentitel
// stehen normal geschrieben im Text und im Namen, versal nur per Stil (textTransform) – Bedienhilfen buchstabierten sonst
// „KALENDER“. Gruppe „Am Touch“: ohne Rechtsklick tragen die Details die Wege des Element-Menüs (r12fs/fs8; vorher „⋯“, KAL-08), seit r14-kl
// auch die Karte des Kalenders (ihr „⋯“ entfiel, N224 Frage 9). Der Fokus kommt
// auch dann auf „Schließen“, wenn ihn das eben geschlossene Konto-Menü noch an den Avatar zurückgibt (onShow); `onDismiss`
// meldet das Ende der Ausblende – erst dann kann das Konto-Menü den Fokus zurückgeben (vorher hält ihn die Fokus-Falle).
// r12s/p06: the group "Bearbeiten (Spalten)" mirrors the mode behind the button "Bearbeiten" in the top bar (Topbar.tsx; the
// fields themselves live in ColumnHeader); the column menu no longer adds a column but leads into this mode. In the mode Tab
// goes name → eye ("ausblenden") → next name, so the sheet says "next field" (Prüfung 1, P06-B4). r12s/p12: no eye any more –
// colour dot → name → X → next column; dragging a head reorders the columns. r12fs/fs4: the compartments button under the head
// follows the X (colour dot → name → X → Fächer → next column); r13-fk1 (FK1-E1): its half „Kategorien“ after it.

import { X } from 'lucide-react-native';
import { useEffect, useRef } from 'react';
import { ACTION_NAMES } from '@/core/domain/menuText';
import { IN_LIBRARY, LIBRARY_NAME } from '@/core/domain/viewNames';
import { VIEW_MENU_WAY } from '@/core/layout/viewMenu';
import { Modal, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Text } from '@/ui/common/AppText';
import { SCROLL_AREA } from '@/ui/common/scrollArea';

import { useScrimGuard } from '@/ui/common/ghostClickShield';
import { ALL_ORIENTATIONS, MOD_KEY as MOD, SHIFT_KEY as SHIFT } from '@/ui/common/platformProps';
import { IconButton } from '@/ui/common/IconButton';
import { useEscapeLayer } from '@/ui/common/useKeyboardShortcuts';
import { FONT, LINE, RADIUS, TRACKING, TYPE } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

/** Between two ways to the same command („Strg Y oder Strg Umschalt Z“) – a word, no key (r14-bf, P33). */
const OR = 'oder';
/** Between the ends of a row of keys („1 bis 7“). */
const TO = 'bis';

/** Web: a key's box (tests). */
const KEY_MARK = (Platform.OS === 'web' ? { dataSet: { shortcutkey: '1' } } : {}) as object;

/** The ways of a row: its keys split at „oder“. */
export function waysOf(keys: readonly string[]): string[][] {
  const ways: string[][] = [[]];
  for (const k of keys) {
    if (k === OR) ways.push([]);
    else ways[ways.length - 1].push(k);
  }
  return ways;
}

/** r14-bf (P33): one box per key, SHIFT written out as in the menus and tooltips, every line begins with a capital letter. */
export const SHORTCUT_GROUPS: { title: string; rows: { keys: string[]; text: string }[] }[] = [
  {
    title: 'Allgemein',
    rows: [
      { keys: [MOD, 'Z'], text: 'Rückgängig' },
      { keys: [MOD, 'Y', OR, MOD, SHIFT, 'Z'], text: 'Wiederholen' },
      { keys: ['Esc'], text: 'Schließen oder abbrechen' },
      // r12c/p18 Anf. 3b: board and calendar (the library has its own N below)
      { keys: ['N'], text: 'Neue Aufgabe: im Board in der Zelle des gewählten Elements, im Kalender ganztägig am gewählten Tag' },
      // r13-g11 (G11-E6): the board's second way, as its „+ Termin“; r13-kd4 (requirement 5): the calendar's too
      { keys: [SHIFT, 'N'], text: 'Neuer Termin: im Board in der Zelle des gewählten Elements, im Kalender am gewählten Tag zur nächsten vollen Stunde' },
      // r13-u13 (U13 requirement 4): the menu „Ansicht“ – its switches act in the open menu. R13-U13-B2: the menu has no key of its
      // own, so the row shows the keys that work inside it; r14-gf17 (K15): its way, not the overruled chip „Ansicht ▾“
      { keys: ['↑', '↓', 'Enter'], text: `Im ${VIEW_MENU_WAY} (Board und Kalender): wandern und schalten – Erledigte anzeigen, Spalten ein- und ausblenden; Esc schließt` },
    ],
  },
  {
    title: 'Ausgewähltes Element',
    rows: [
      { keys: ['Enter'], text: 'Öffnen' },
      // r13-u2: the panel on request (the calendar shows a card first)
      { keys: ['I'], text: 'Details in der Seitenleiste öffnen' },
      { keys: ['D'], text: 'Erledigt umschalten' },
      // r13-u8 (U8 requirement 9): one stage on in a project column (D jumps into the last stage)
      { keys: ['W'], text: 'Eine Stufe weiter (Projekt-Spalten)' },
      // r13-u6 (U-E10): task or appointment (an appointment is never done: D does nothing there)
      { keys: ['K'], text: 'Aufgabe oder Termin' },
      // r13-u4 (U-E9): Entf asks like the bin (the Rücktaste too on a focused card); the second Entf confirms; in the open title the
      // Rücktaste deletes letters (N421), in the written title both do
      { keys: ['Entf'], text: 'Löschen (mit Rückfrage)' },
      // r13-u13 (U13 requirement 4): where it comes back – the menu „Ansicht“ in the top bar (r14-gf17, K15: its way)
      { keys: ['H'], text: `Spalte ausblenden (wieder einblenden: ${VIEW_MENU_WAY})` },
      { keys: [MOD, SHIFT, '↑', '↓'], text: 'Eine Woche früher oder später' },
      { keys: [MOD, SHIFT, '←', '→'], text: 'In die Nachbarspalte' },
      // r12c/p18: the weekday by Alt+digit (the physical key, also where Option+digit types a character)
      { keys: ['Alt', '1', TO, '7'], text: 'Wochentag setzen (Montag bis Sonntag)' },
      { keys: ['Alt', '0'], text: 'Wochentag entfernen' },
      { keys: [MOD, 'D'], text: 'Duplizieren: direkt darunter, der Titel ist markiert' },
      { keys: [SHIFT, 'D'], text: 'In die nächste Woche duplizieren' },
    ],
  },
  {
    title: 'Kalender',
    rows: [
      { keys: ['←', '→'], text: 'Zurück oder vor (Woche, 3 Tage oder Tag)' },
      // r13-kk1 (V090): the same as the button ‹ Aktuelle KW ›
      { keys: ['T'], text: 'Zur aktuellen KW (in Tag und 3 Tagen: heute)' },
      { keys: ['1', '3', '7'], text: 'Tag, 3 Tage oder Woche' },
      // r14-bg (E31): the calendar's element and its detail card – no „Block“, no bare „Karte“ (the pinboard's word)
      { keys: ['Enter'], text: 'Detailkarte des Elements öffnen (ganzer Titel, Zeit, Notiz)' },
      { keys: ['I'], text: 'Details des Elements in der Seitenleiste öffnen' },
      { keys: ['Entf'], text: 'Ausgewähltes Element löschen (mit Rückfrage)' },
      { keys: ['Esc'], text: 'Detailkarte schließen, Auswahl aufheben, Ziehen oder Anlegen abbrechen' },
    ],
  },
  {
    // r12c/p16a requirements 3 and 4b: the keys of the library (useLibraryKeys.web.ts) and of the Markdown editor in every variant
    // (core/domain/markdownEdit.ts editorKeyCommand)
    title: LIBRARY_NAME,
    rows: [
      { keys: ['N'], text: 'Neues Dokument' },
      { keys: ['F'], text: 'Suchen (Titel und Inhalt)' },
      { keys: ['↑', '↓', 'Enter'], text: 'Dokument wählen, mit Enter schreiben' },
      { keys: [MOD, 'D'], text: 'Dokument duplizieren' },
      { keys: ['Entf'], text: 'Dokument löschen (an Aufgaben: mit Rückfrage)' },
      { keys: ['Esc'], text: 'Suche leeren, dann Dokument schließen' },
    ],
  },
  {
    // r12c/p17b requirement 7: the keys of the pinboard (canvasCommands.ts, useCanvasDom.web.ts); r13-gk4: the tools V and P first
    title: 'Pinnwand',
    rows: [
      { keys: ['V'], text: 'Werkzeug „Auswählen“' },
      { keys: ['N'], text: 'Neue Notiz am Zeiger' },
      { keys: ['P'], text: 'Werkzeug „Pfeil“: von Karte zu Karte ziehen verbindet; P oder Esc beendet' },
      { keys: ['+', '−'], text: 'Hinein- oder herauszoomen' },
      { keys: ['0', '1'], text: '100 % oder alles einpassen' },
      { keys: ['Tab', OR, SHIFT, 'Tab'], text: 'Karten in Lesereihenfolge wählen' },
      { keys: ['←', '→', '↑', '↓'], text: `Gewählte Karten um 8 px verschieben (mit ${SHIFT} 64 px)` },
      { keys: ['Enter'], text: 'Notiz an Ort und Stelle schreiben, Element-Titel bearbeiten' },
      { keys: ['Entf'], text: `Von der Pinnwand entfernen (bleibt ${IN_LIBRARY})` },
      { keys: [MOD, 'A'], text: 'Alle Karten wählen' },
      { keys: [MOD, 'D'], text: 'Notiz oder Dokument duplizieren' },
      { keys: [MOD, 'C', OR, MOD, 'V'], text: 'Karten kopieren oder einfügen; Text einfügen legt eine Notiz an' },
      { keys: [SHIFT, 'F10'], text: 'Kartenmenü' },
      { keys: ['Leertaste'], text: 'Gedrückt halten und ziehen verschiebt die Ansicht' },
      { keys: ['Esc'], text: 'Auswahl aufheben, dann zur Kopfzeile' },
    ],
  },
  {
    // r14-ze (ME19): „Text schreiben“ – the heading above is „Markdown“ now (the view), two groups must not share the word
    title: 'Text schreiben',
    rows: [
      { keys: [MOD, 'E', OR, MOD, SHIFT, 'E'], text: 'Lesen oder Schreiben' },
      { keys: [MOD, 'B'], text: 'Fett' },
      { keys: [MOD, 'I'], text: 'Kursiv' },
      { keys: [MOD, 'K'], text: 'Link um die Auswahl' },
      { keys: ['Enter'], text: 'In einer Liste: nächster Punkt, im leeren Punkt: Liste beenden' },
      { keys: ['Tab', OR, SHIFT, 'Tab'], text: 'Listenzeile ein- oder ausrücken' },
      { keys: ['Esc'], text: 'Speichern und Schreiben beenden (verwirft nie)' },
    ],
  },
  {
    // board top bar "Bearbeiten" (r12s/p06): column names as fields, "+" between the columns adds one
    title: 'Bearbeiten (Spalten)',
    rows: [
      // r12s/p12: per head the colour dot, the name and the X; a head is dragged to reorder
      { keys: ['Tab'], text: 'Zum nächsten Feld: Farbe, Name, Entfernen, Fächer, Kategorien, dann die nächste Spalte' },
      { keys: ['Ziehen'], text: 'Spaltenkopf waagrecht ziehen: Reihenfolge ändern (Esc bricht ab)' },
      { keys: ['Enter'], text: 'Namen übernehmen' },
      { keys: ['Esc'], text: 'Im Feld: Eingabe verwerfen, sonst Bearbeiten beenden' },
    ],
  },
  {
    title: 'Mit der Maus',
    rows: [
      { keys: ['Klick'], text: 'Element wählen, Details öffnen und den Titel im Element bearbeiten' },
      { keys: ['Doppelklick'], text: 'Im Titel: Wort markieren' },
      { keys: ['Doppelklick'], text: 'Auf einen Spaltenkopf: umbenennen' },
      { keys: ['Rechtsklick'], text: 'Menü: öffnen, erledigt, verschieben nach …, duplizieren, löschen' },
      // r14-kg1 (ME15): the column menu's rows „Fächer bearbeiten“ and „Kategorien bearbeiten“
      { keys: ['Rechtsklick'], text: 'Auf einen Spaltenkopf: umbenennen, ausblenden, Fächer, Kategorien, Spalten bearbeiten' },
    ],
  },
  {
    title: 'Am Touch',
    // r12fs/fs8 (N056 point 11, V293): no „⋯“ in the details any more – their own sections carry the menu's ways
    // r14-gf17 (K16): the actions by the one table of their names
    // r14-kl (N224 question 9, E4): the calendar's detail card neither – the same sections („Wiederholen“, „Aktionen“)
    // r14-bg (E31): the calendar's floating card is the „Detailkarte“
    rows: [{ keys: ['Details', 'Detailkarte'], text: `${ACTION_NAMES.duplicate} · ${ACTION_NAMES.duplicateNextWeek} · ${ACTION_NAMES.placeOnCanvas} · Wiederholen · Woche wählen (statt Rechtsklick)` }],
  },
  {
    title: 'Mit der Tastatur ziehen',
    rows: [
      { keys: ['Leertaste'], text: 'Heben, dann mit den Pfeilen bewegen' },
      { keys: ['Leertaste'], text: 'Ablegen (oder Enter)' },
      { keys: ['Esc'], text: 'Abbrechen, zurück an den Ursprung' },
    ],
  },
];

export interface ShortcutsDialogProps {
  theme: Theme;
  visible: boolean;
  onClose: () => void;
  /** Dialog ist ganz abgebaut (Ausblende vorbei, Fokus-Falle des Modals weg): jetzt darf der Auslöser den Fokus nehmen. */
  onDismiss?: () => void;
}

/** Überschrift für Bedienhilfen (nativ „header“, im Web h2/h3 mit role=heading). */
function headingProps(level: 2 | 3) {
  return { accessibilityRole: 'header' as const, ...(Platform.OS === 'web' ? { 'aria-level': level } : {}) };
}

/** Web: Fokus auf „Schließen“ in der Kopfzeile; mit `onlyIfOutside` nur, wenn er nicht schon im Dialog steht. */
function focusCloseButton(head: View | null, card: View | null, onlyIfOutside: boolean): void {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return;
  if (onlyIfOutside && (card as unknown as HTMLElement | null)?.contains(document.activeElement)) return;
  (head as unknown as HTMLElement | null)?.querySelector<HTMLElement>('[role="button"]')?.focus();
}

export function ShortcutsDialog({ theme, visible, onClose, onDismiss }: ShortcutsDialogProps) {
  // Esc schließt nur den Dialog (oberste Ebene, D18) – direkt nach dem Konto-Menü kam onRequestClose im Web nicht an
  useEscapeLayer(visible, onClose);
  const closeFromScrim = useScrimGuard(visible, onClose);
  // Web: Fokus in den Dialog auf „Schließen“ (sonst bliebe er auf body, und Tab begänne wieder in der Kopfzeile)
  const headRef = useRef<View>(null);
  const cardRef = useRef<View>(null);
  useEffect(() => {
    if (!visible || Platform.OS !== 'web') return;
    const raf = requestAnimationFrame(() => focusCloseButton(headRef.current, cardRef.current, false));
    return () => cancelAnimationFrame(raf);
  }, [visible]);
  // Ende der Einblende: das eben abgebaute Konto-Menü gab den Fokus inzwischen an den Avatar zurück, und die Fokus-Falle des
  // Modals zöge ihn gleich auf ihr erstes Kind (den Scrim) – also noch einmal auf „Schließen“, falls er nicht schon im Dialog ist
  const onShow = () => focusCloseButton(headRef.current, cardRef.current, true);
  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      supportedOrientations={ALL_ORIENTATIONS}
      onRequestClose={onClose}
      onShow={onShow}
      onDismiss={onDismiss}
    >
      <View style={styles.center}>
        <Pressable
          style={[StyleSheet.absoluteFill, { backgroundColor: theme.c.scrim }]}
          onPress={closeFromScrim}
          accessibilityRole="button"
          accessibilityLabel="Tastenkürzel schließen"
          focusable={false}
          tabIndex={-1}
        />
        <View
          ref={cardRef}
          role="dialog"
          aria-modal
          aria-label="Tastenkürzel"
          style={[styles.card, { backgroundColor: theme.c.surface, borderColor: theme.c.border, boxShadow: theme.c.shadow2 }]}
        >
          <View ref={headRef} style={styles.head}>
            <Text {...headingProps(2)} style={[styles.title, { fontFamily: FONT.display, color: theme.c.ink }]}>
              Tastenkürzel
            </Text>
            <IconButton onPress={onClose} label="Schließen" theme={theme} surface="surface" size={36}>
              {(c) => <X size={18} color={c} />}
            </IconButton>
          </View>
          <ScrollView style={styles.scroll} contentContainerStyle={styles.body} {...SCROLL_AREA} keyboardShouldPersistTaps="handled">
            {SHORTCUT_GROUPS.map((g) => (
              <View key={g.title} style={styles.group}>
                {/* wie Eyebrow, aber versal nur per Stil: Text und Name bleiben normal geschrieben */}
                <Text {...headingProps(3)} accessibilityLabel={g.title} numberOfLines={1} style={[styles.groupTitle, { fontFamily: FONT.display, color: theme.c.muted }]}>
                  {g.title}
                </Text>
                {g.rows.map((r, i) => (
                  <View key={i} style={[styles.row, { borderBottomColor: theme.c.border }]}>
                    <Text style={[styles.text, { fontFamily: FONT.ui, color: theme.c.ink }]}>{r.text}</Text>
                    <View style={styles.keys}>
                      {waysOf(r.keys).map((way, w) => (
                        <View key={w} style={styles.way}>
                          {w > 0 ? <Text style={[styles.word, { fontFamily: FONT.ui, color: theme.c.muted }]}>{OR}</Text> : null}
                          {way.map((k, j) =>
                            k === TO ? (
                              <Text key={j} style={[styles.word, { fontFamily: FONT.ui, color: theme.c.muted }]}>
                                {k}
                              </Text>
                            ) : (
                              <Text key={j} style={[styles.key, { fontFamily: FONT.mono, color: theme.c.ink2, backgroundColor: theme.c.bg, borderColor: theme.c.border }]} {...KEY_MARK}>
                                {k}
                              </Text>
                            ),
                          )}
                        </View>
                      ))}
                    </View>
                  </View>
                ))}
              </View>
            ))}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 16 },
  card: { width: '100%', maxWidth: 460, maxHeight: '90%', borderWidth: 1, borderRadius: RADIUS.surface, overflow: 'hidden' },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingLeft: 20, paddingRight: 10, paddingTop: 12, paddingBottom: 4 },
  title: { fontSize: TYPE.h3, lineHeight: LINE.h3 },
  scroll: { flexGrow: 0 },
  body: { paddingHorizontal: 20, paddingBottom: 20, gap: 18 },
  group: { gap: 4 },
  groupTitle: { fontSize: TYPE.eyebrow, lineHeight: LINE.eyebrow, letterSpacing: TRACKING.eyebrow, textTransform: 'uppercase' },
  // r14-bf (P10): 8 px over and under a text of several lines (one line keeps the row's 38)
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 38, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth },
  text: { flex: 1, fontSize: TYPE.chip, lineHeight: LINE.chip },
  // the ways beside each other, in a narrow window under each other; the text keeps at least a third of the row
  keys: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', alignItems: 'center', columnGap: 6, rowGap: 4, maxWidth: '66%' },
  way: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  word: { fontSize: TYPE.eyebrow, lineHeight: LINE.eyebrow, marginHorizontal: 2 },
  key: { fontSize: TYPE.eyebrow, lineHeight: LINE.eyebrow, paddingHorizontal: 7, paddingVertical: 2, borderWidth: 1, borderRadius: RADIUS.part, overflow: 'hidden', minWidth: 24, textAlign: 'center' },
});
