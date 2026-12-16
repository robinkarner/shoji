// The plus sign before a word where a „+“ was typed (r14-kg2, Auftrag runde14-1.1-marke-2 Paket KG2, ME17; R14-BF-B4): „+ Kategorie“,
// „+ Fach“, „+ Stufe“, „+ Spalte“, „+ Fächer“, „+ Kategorien“, „+ Zeitbereich“, „+ Notiz“, „+ Dokument“ show the app's sign (lucide
// `Plus`) instead of the character, the words and what is read out stay. Counters („+3“, „+ 2 weitere“) stay characters.
// Sammelrunde 1.1-M (R14-KG2-G1, G1 Einheit): one sign everywhere – the tray's („+ Aufgabe“, TrayColumnGroup): 13 px, its stroke
// 2.2 of lucide's 24 units (1.2 px), 4 px to the word. Before, 12 px only 2 px before the word read almost like a typed „+“ beside
// the tray's. The chip keeps its width: the 3 px more come out of its left padding (the sign's own inset of 2.7 px stays as air).

import { Plus } from 'lucide-react-native';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

/** The sign's box, px – the tray's ICON_PX. */
export const PLUS_SIGN_PX = 13;
/** Its stroke in the 24-unit box of lucide (the tray's): 2.2 × 13 / 24 ≈ 1.2 px. */
const STROKE = 2.2;
/** From the sign's box to its word (the tray's gap). */
export const PLUS_SIGN_GAP = 4;
/** What the bigger sign and gap add against r14-kg2's (12 px, 2 px), taken back from the chip's left padding. */
const PAD_BACK = 3;

/** A Chip's `glyph` (its gap `gap`: 6, 5 at size 's'): the sign with PLUS_SIGN_GAP after it, PAD_BACK into the left padding. */
export function plusGlyph(gap = 6): (color: string) => ReactNode {
  return function plusSign(color: string) {
    return (
      <View style={{ marginLeft: -PAD_BACK, marginRight: PLUS_SIGN_GAP - gap }}>
        <Plus size={PLUS_SIGN_PX} color={color} strokeWidth={STROKE} />
      </View>
    );
  };
}

/** The sign before a word in a text row of its own (the column head's halves in „Bearbeiten“). */
export function PlusWord({ color, size = PLUS_SIGN_PX, children }: { color: string; size?: number; children: ReactNode }) {
  return (
    <View style={styles.row}>
      <Plus size={size} color={color} strokeWidth={STROKE} />
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: PLUS_SIGN_GAP, minWidth: 0 },
});
