// The message of the database gate when the backup before a lift failed (r12s/p13 requirement 0; runde12-los-c Paket 15-0
// requirement 2: „Scheitert die Sicherung, wird nicht gehoben: Meldung mit „Sicherung als Datei speichern“ und „Trotzdem
// öffnen““). Shared by the web gate (Dexie) and the native one (Drizzle migrations). P13-B4: the reason in one German line, and
// what „Trotzdem öffnen“ does is said before the click. Shown before the app's theme is up: colours of the boot palette.

import { Pressable, View } from 'react-native';

import { APP_FILE, APP_NAME } from '@/core/domain/appName';
import { readableGateReason } from '@/core/store/upgradeGate';
import { MIME, saveTextFile } from '@/platform/files';
import { Text } from '@/ui/common/AppText';
import { FONT, LINE, type Palette, RADIUS, TYPE } from '@/ui/theme/tokens';

export interface UpgradeBackupFailedProps {
  palette: Palette;
  /** Versions of the lift (data version before, code version). */
  from: number | undefined;
  to: number;
  /** The error of the backup (shown readable). */
  message: string;
  /** The backup as JSON when the data could be read – „Sicherung als Datei speichern“ offers it. */
  bundle?: string;
  onOpenAnyway: () => void;
}

export function UpgradeBackupFailed({ palette, from, to, message, bundle, onOpenAnyway }: UpgradeBackupFailedProps) {
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 16, backgroundColor: palette.bg }}>
      <View style={{ maxWidth: 520, gap: 8 }}>
        <Text style={{ color: palette.ink, fontFamily: FONT.uiSemibold, fontSize: TYPE.body, lineHeight: LINE.body }}>
          {`Deine Daten sollen auf Version ${Math.floor(to)} gehoben werden. Vorher legt ${APP_NAME} eine Sicherung an – das ist gescheitert, darum wurde nichts gehoben.`}
        </Text>
        <Text style={{ color: palette.muted, fontSize: TYPE.body, lineHeight: LINE.body }}>{`Grund: ${readableGateReason(message)}`}</Text>
        <Text style={{ color: palette.ink2, fontSize: TYPE.body, lineHeight: LINE.body }}>
          {bundle !== undefined ? '„Trotzdem öffnen“ hebt die Daten ohne Sicherung – speichere vorher die Datei.' : '„Trotzdem öffnen“ hebt die Daten ohne Sicherung; eine Datei ließ sich nicht erstellen.'}
        </Text>
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8 }}>
        {bundle !== undefined ? (
          <GateButton label="Sicherung als Datei speichern" palette={palette} onPress={() => void saveTextFile(`${APP_FILE}-vor-hebung-v${Math.floor(from ?? 0)}-v${Math.floor(to)}.json`, bundle, MIME.json)} />
        ) : null}
        <GateButton label="Trotzdem öffnen" palette={palette} onPress={onOpenAnyway} />
      </View>
    </View>
  );
}

/** A button of the gate's messages (also NewerDataBlocked, W3-3): at least 44 px high, surface with a strong border. */
export function GateButton({ label, onPress, palette }: { label: string; onPress: () => void; palette: Palette }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 16, borderRadius: RADIUS.control, borderWidth: 1, borderColor: palette.borderStrong, backgroundColor: palette.surface }}
    >
      <Text style={{ color: palette.ink, fontFamily: FONT.uiSemibold, fontSize: TYPE.body }}>{label}</Text>
    </Pressable>
  );
}
