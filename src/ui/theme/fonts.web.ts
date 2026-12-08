// Schriften im Web (Plan §7.5): dieselben Schlüssel wie nativ, aber mit font-display: swap – bis zur Google-Font zeigt der
// Browser die Sans-Fallback-Kette aus tokens.ts (nie Serif) und der erste Render blockiert nicht.

import { Inter_400Regular } from '@expo-google-fonts/inter/400Regular';
import { Inter_500Medium } from '@expo-google-fonts/inter/500Medium';
import { Inter_600SemiBold } from '@expo-google-fonts/inter/600SemiBold';
import { JetBrainsMono_400Regular } from '@expo-google-fonts/jetbrains-mono/400Regular';
import { JetBrainsMono_600SemiBold } from '@expo-google-fonts/jetbrains-mono/600SemiBold';
import { SpaceGrotesk_700Bold } from '@expo-google-fonts/space-grotesk/700Bold';
import { FontDisplay, useFonts } from 'expo-font';
import { useEffect } from 'react';

const swap = (uri: number | string) => ({ uri, display: FontDisplay.SWAP });

/** true, sobald die Schriften geladen sind – oder ihr Laden scheiterte: dann mit System-Schrift weiter statt leerem Schirm. */
export function useAppFonts(): boolean {
  const [loaded, error] = useFonts({
    Inter_400Regular: swap(Inter_400Regular),
    Inter_500Medium: swap(Inter_500Medium),
    Inter_600SemiBold: swap(Inter_600SemiBold),
    JetBrainsMono_400Regular: swap(JetBrainsMono_400Regular),
    JetBrainsMono_600SemiBold: swap(JetBrainsMono_600SemiBold),
    SpaceGrotesk_700Bold: swap(SpaceGrotesk_700Bold),
  });
  useEffect(() => {
    if (error) console.warn('Schriften nicht geladen, weiter mit System-Schrift:', error);
  }, [error]);
  return loaded || error != null;
}
