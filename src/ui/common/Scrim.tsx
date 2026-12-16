// The click-outside layer under a popup (menus, lists, the palette, confirmations): a press beside the panel closes it.
// Web (Sammel-Nachbesserung Los B, P12-B6): no button and no tab stop. A Pressable with focusable={false} still got
// tabindex="-1" – focusable by script –, and RN-Web's modal focus trap, cycling with Tab past the panel's last control, landed on
// it („Rückfrage schließen“ outside the alertdialog). Here a plain view without a role, hidden from assistive tech, that takes the
// press through the responder system (mouse and touch alike); Esc closes as before (each popup's Esc layer). Natively the
// Pressable with its label stays: there is no tab order, and a screen reader keeps a way out.

import { Platform, Pressable, StyleSheet, View } from 'react-native';

export interface ScrimProps {
  onPress: () => void;
  /** Natively the label of the close button (VoiceOver); on the web the layer is hidden from assistive tech. */
  label: string;
  /** Web marks passed on (e.g. `dataSet: { coleditor: '1' }`: a press here belongs to the columns edit mode). */
  mark?: object;
}

const HIDDEN = { 'aria-hidden': true } as object;

export function Scrim({ onPress, label, mark }: ScrimProps) {
  if (Platform.OS === 'web') {
    return <View style={StyleSheet.absoluteFill} onStartShouldSetResponder={() => true} onResponderRelease={onPress} {...HIDDEN} {...mark} />;
  }
  return <Pressable style={StyleSheet.absoluteFill} onPress={onPress} accessibilityRole="button" accessibilityLabel={label} {...mark} />;
}
