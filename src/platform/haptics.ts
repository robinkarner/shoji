// Haptik (Plan §8.1): Lift = light impact, Drop = success, Wochenwechsel = selection. Web-Variante ist still.

import * as Haptics from 'expo-haptics';
import { Platform } from 'react-native';

async function safe(fn: () => Promise<void>) {
  try {
    await fn();
  } catch {
    // kein Taptic (Simulator, Low Power Mode) — bewusst still
  }
}

export const haptics = {
  light(): void {
    if (Platform.OS === 'android') void safe(() => Haptics.performAndroidHapticsAsync(Haptics.AndroidHaptics.Drag_Start));
    else void safe(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light));
  },
  success(): void {
    void safe(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success));
  },
  warning(): void {
    void safe(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning));
  },
  tick(): void {
    void safe(() => Haptics.selectionAsync());
  },
};
