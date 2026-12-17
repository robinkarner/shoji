// „Sync & Geräte“ (r13-s2 requirement 5): its own screen over the views, like the settings – reached from the settings row
// „Sync & Geräte“, the account menu and the cloud at the avatar (requirement 6). Paper head with the title and „Schließen“, the
// page in one sheet (SyncPage). Esc and Android back through useScreenEscape (the top layer first, then back). Safe area: the
// route pads only at the top; head and content inset sideways themselves.

import type { ErrorBoundaryProps } from 'expo-router';
import { X } from 'lucide-react-native';
import { ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { crashProbe } from '@/dev/crashSwitch';
import { RouteErrorPage } from '@/ui/app/ErrorPage';
import { HomeScreenTopBand } from '@/ui/app/HomeScreenTop';
import { Text } from '@/ui/common/AppText';
import { IconButton } from '@/ui/common/IconButton';
import { SCROLL_AREA } from '@/ui/common/scrollArea';
import { SETTINGS_STACK_BELOW } from '@/ui/settings/IcsExportRow';
import { SyncPage } from '@/ui/settings/SyncPage';
import { closeScreen, useScreenEscape } from '@/ui/settings/useScreenEscape';
import { FONT, LINE, RADIUS, TRACKING, TYPE } from '@/ui/theme/tokens';
import { useTheme } from '@/ui/theme/useTheme';

/** r14-gf14 (requirement 3): a failure while drawing shows the error page instead of ending the app. */
export function ErrorBoundary(props: ErrorBoundaryProps) {
  return <RouteErrorPage {...props} where="Sync & Geräte" onClose={closeScreen} />;
}

export default function SyncScreen() {
  crashProbe('sync');
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  useScreenEscape();
  return (
    <View style={{ flex: 1, backgroundColor: theme.c.bg, paddingTop: insets.top }}>
      {/* N422: in a web app on Apple's home screen the band above the head takes its tone (as ViewShell does with its bar) */}
      <HomeScreenTopBand height={insets.top} color={theme.c.surface2} />
      <View style={[styles.head, { borderBottomColor: theme.c.border, backgroundColor: theme.c.surface2, paddingLeft: 16 + insets.left, paddingRight: 8 + insets.right }]}>
        <Text accessibilityRole="header" style={[styles.title, { fontFamily: FONT.display, color: theme.c.ink }]}>
          Sync & Geräte
        </Text>
        <View style={{ flex: 1 }} />
        <IconButton onPress={closeScreen} label="Schließen" theme={theme}>
          {(c) => <X size={20} color={c} />}
        </IconButton>
      </View>
      {/* R13-GK1-B5: a wanted scroll area like the settings – the thin bar, never Windows' 15-px bar with arrows */}
      <ScrollView {...SCROLL_AREA} automaticallyAdjustKeyboardInsets keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingLeft: insets.left, paddingRight: insets.right, paddingBottom: insets.bottom }}>
        <View style={styles.content}>
          <View style={[styles.sheet, { backgroundColor: theme.c.surface, borderColor: theme.c.border }]}>
            <SyncPage stacked={width < SETTINGS_STACK_BELOW} />
          </View>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  head: { minHeight: 56, flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1 },
  title: { fontSize: TYPE.h3, lineHeight: LINE.h3, letterSpacing: TRACKING.display },
  content: { padding: 16, paddingBottom: 48, maxWidth: 760, width: '100%', alignSelf: 'center' },
  sheet: { borderWidth: 1, borderRadius: RADIUS.surface, paddingHorizontal: 16, paddingVertical: 4 },
});
