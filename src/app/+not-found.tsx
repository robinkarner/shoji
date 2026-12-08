// Unbekannte Adresse (Routen-Check): statt Expo Routers Entwicklerseite eine ruhige Leerseite mit Weg zurück zu Board und Kalender.

import { router, usePathname } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { VIEW_PATH } from '@/ui/app/views';
import { Text } from '@/ui/common/AppText';
import { Chip } from '@/ui/common/Chip';
import { Eyebrow } from '@/ui/common/Eyebrow';
import { FONT, LINE, RADIUS, TYPE } from '@/ui/theme/tokens';
import { useTheme } from '@/ui/theme/useTheme';

export default function NotFoundScreen() {
  const theme = useTheme();
  const pathname = usePathname();
  const insets = useSafeAreaInsets();
  return (
    <View
      style={[
        styles.wrap,
        { backgroundColor: theme.c.bg, paddingTop: PAD + insets.top, paddingBottom: PAD + insets.bottom, paddingLeft: PAD + insets.left, paddingRight: PAD + insets.right },
      ]}
    >
      <View style={[styles.card, { backgroundColor: theme.c.surface, borderColor: theme.c.border }]}>
        <Eyebrow theme={theme}>Nicht gefunden</Eyebrow>
        <Text style={[styles.title, { fontFamily: FONT.display, color: theme.c.ink }]}>Diese Seite gibt es nicht.</Text>
        <Text numberOfLines={2} style={[styles.path, { fontFamily: FONT.mono, color: theme.c.muted }]}>
          {pathname}
        </Text>
        <View style={styles.actions}>
          <Chip label="Zum Board" theme={theme} onPress={() => router.replace(VIEW_PATH.board)} />
          <Chip label="Zum Kalender" theme={theme} onPress={() => router.replace(VIEW_PATH.calendar)} />
        </View>
      </View>
    </View>
  );
}

/** Rand um die Karte; Safe-Area kommt oben drauf (iPhone quer: Notch links/rechts). */
const PAD = 16;

const styles = StyleSheet.create({
  wrap: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  card: { width: '100%', maxWidth: 420, borderWidth: 1, borderRadius: RADIUS.surface, padding: 20, gap: 8 },
  title: { fontSize: TYPE.h3, lineHeight: LINE.h3 },
  path: { fontSize: TYPE.eyebrow, lineHeight: LINE.eyebrow },
  actions: { flexDirection: 'row', gap: 8, marginTop: 8 },
});
