// Foot of the account menu (r13-k4, Auftrag runde13-kleinpaket Paket K4 requirements 1 and 2; K-E4): the version line
// („<APP_NAME> 0.2.0 (2) · Stand 1746014 · 1.11.2026“) and below it the sync part, as one quiet entry. A tap copies the version line
// (copyText: the web's clipboard, natively the share sheet) and the menu stays open: on the web the second line says
// „Versionszeile kopiert“ (or that copying failed) for two seconds, the copy sign turns into a check; natively the share sheet is
// the answer. Keyboard: a menu item like the rows above (arrows reach it, Enter copies). At the touch it is at least 44 px high.
// Two texts rather than one: the menu is at most 288 px wide, version line and sync part never fit on one line at eyebrow size,
// and a fixed break keeps the sync part whole instead of breaking it mid-phrase (decision of the build, r13-k4 proof). The version
// line itself wraps to two lines at that width, the clean one too (R13-K4-B1), so the foot reserves three lines from the first
// frame: the menu neither grows when the version arrives nor sticks out of a low window.

import { Check, Copy } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Platform, Pressable, type PressableStateCallbackType, StyleSheet, View } from 'react-native';

import { copyText } from '@/platform/clipboard';
import { Text } from '@/ui/common/AppText';
import { TOUCH_TARGET_MIN } from '@/ui/state/density';
import { FONT, LINE, RADIUS, TYPE } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

type HoverState = PressableStateCallbackType & { hovered?: boolean };

export const COPIED_TEXT = 'Versionszeile kopiert';
export const COPY_FAILED_TEXT = 'Kopieren ging nicht – bitte abschreiben';
/** How long the answer to a tap stays. */
export const COPY_FEEDBACK_MS = 2000;
const PAD_V = 5;
/** Lines the foot reserves: two for the version line (it wraps at the menu's width), one for the sync part (R13-K4-B1). */
const FOOT_LINES = 3;

/** Height of the foot for the menu's placement and its minimum: three lines (58 px), at the touch at least 44 px. */
export function versionFooterHeight(touch: boolean): number {
  const lines = FOOT_LINES * LINE.eyebrow + 2 * PAD_V;
  return touch ? Math.max(TOUCH_TARGET_MIN, lines) : lines;
}

export interface VersionFooterProps {
  theme: Theme;
  /** The version line (useVersionLine). */
  line: string;
  /** The sync part below it (syncFooterText). */
  syncText: string;
  touch: boolean;
  /** Copies the line; true when it went through (default copyText). */
  copy?: (text: string) => Promise<boolean>;
  /** Answer in the second line (default on the web; natively the share sheet answers). */
  answerInline?: boolean;
}

export function VersionFooter({ theme, line, syncText, touch, copy = copyText, answerInline = Platform.OS === 'web' }: VersionFooterProps) {
  const [answer, setAnswer] = useState<'copied' | 'failed' | null>(null);
  useEffect(() => {
    if (!answer) return;
    const t = setTimeout(() => setAnswer(null), COPY_FEEDBACK_MS);
    return () => clearTimeout(t);
  }, [answer]);

  const onPress = () => {
    // synchronously inside the press: the browser's clipboard wants the user's gesture
    void copy(line).then((ok) => {
      if (ok) setAnswer('copied');
      else if (answerInline) setAnswer('failed');
    });
  };
  const second = answerInline && answer === 'copied' ? COPIED_TEXT : answerInline && answer === 'failed' ? COPY_FAILED_TEXT : syncText;
  const Sign = answer === 'copied' ? Check : Copy;

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="menuitem"
      accessibilityLabel={`Versionszeile kopieren: ${line}`}
      style={({ hovered, pressed }: HoverState) => [
        styles.foot,
        { minHeight: versionFooterHeight(touch), backgroundColor: pressed ? theme.c.controlPressed : hovered ? theme.c.controlHover : 'transparent' },
      ]}
    >
      <View style={styles.texts}>
        <Text style={[styles.line, { fontFamily: FONT.ui, color: theme.c.muted }]}>{line}</Text>
        <Text accessibilityLiveRegion="polite" style={[styles.line, { fontFamily: FONT.ui, color: answer === 'failed' && answerInline ? theme.c.bad : theme.c.muted }]}>
          {second}
        </Text>
      </View>
      <Sign size={13} color={answer === 'copied' ? theme.c.ink2 : theme.c.muted} strokeWidth={2.2} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  foot: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 10, paddingVertical: PAD_V, borderRadius: RADIUS.part },
  texts: { flex: 1, minWidth: 0 },
  line: { fontSize: TYPE.eyebrow, lineHeight: LINE.eyebrow },
});
