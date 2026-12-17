// The message in place of the app when the data already belong to a newer version (Los 1.1-W Paket W3, W3-3; texts and decision:
// src/core/store/newerData.ts) – at the start (the gate did not open the database) and when another tab lifted it (this tab closed
// it). Web only (DbGate.tsx). The same form as the gate's other message (UpgradeBackupFailed: boot palette, at most 520 px, its
// button). „Neu laden“ fetches the newer version (src/platform/delivery: past a waiting or older service worker).
// r14-wn3 (RV-W34-3): after another tab's lift, what this tab could not store any more stands under „Nicht gespeichert“ – one line
// per record with what changed where known (core/store/unsavedNames.ts), so the person checks and changes it again in the newer
// version; never dropped without a word.

import { View } from 'react-native';

import { NEWER_DATA_BODY, NEWER_DATA_HINT, NEWER_DATA_RELOAD, NEWER_DATA_TITLE, NEWER_DATA_UNSAVED_BODY, NEWER_DATA_UNSAVED_PENDING, NEWER_DATA_UNSAVED_TITLE } from '@/core/store/newerData';
import { Text } from '@/ui/common/AppText';
import { GateButton } from '@/ui/common/UpgradeBackupFailed';
import { FONT, LINE, type Palette, TYPE } from '@/ui/theme/tokens';

export function NewerDataBlocked({ palette, onReload, unsaved = [], pending = false }: { palette: Palette; onReload: () => void; unsaved?: readonly string[]; pending?: boolean }) {
  const lost = unsaved.length > 0 || pending;
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 16, backgroundColor: palette.bg }}>
      {/* both blocks one column wide (at most 520), so their texts start on the same edge */}
      <View accessibilityRole="alert" style={{ width: '100%', maxWidth: 520, gap: 8 }}>
        <Text style={{ color: palette.ink, fontFamily: FONT.uiSemibold, fontSize: TYPE.body, lineHeight: LINE.body }}>{NEWER_DATA_TITLE}</Text>
        <Text style={{ color: palette.ink2, fontSize: TYPE.body, lineHeight: LINE.body }}>{NEWER_DATA_BODY}</Text>
        <Text style={{ color: palette.muted, fontSize: TYPE.body, lineHeight: LINE.body }}>{NEWER_DATA_HINT}</Text>
      </View>
      {lost ? (
        <View accessibilityRole="alert" aria-label={NEWER_DATA_UNSAVED_TITLE} style={{ width: '100%', maxWidth: 520, gap: 8 }}>
          <Text style={{ color: palette.bad, fontFamily: FONT.uiSemibold, fontSize: TYPE.body, lineHeight: LINE.body }}>{NEWER_DATA_UNSAVED_TITLE}</Text>
          {unsaved.length > 0 ? <Text style={{ color: palette.ink2, fontSize: TYPE.body, lineHeight: LINE.body }}>{NEWER_DATA_UNSAVED_BODY}</Text> : null}
          {unsaved.map((line, i) => (
            <Text key={`${i}-${line}`} style={{ color: palette.ink, fontSize: TYPE.body, lineHeight: LINE.body, paddingLeft: 12 }}>
              {`· ${line}`}
            </Text>
          ))}
          {pending ? <Text style={{ color: palette.ink2, fontSize: TYPE.body, lineHeight: LINE.body }}>{NEWER_DATA_UNSAVED_PENDING}</Text> : null}
        </View>
      ) : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8 }}>
        <GateButton label={NEWER_DATA_RELOAD} palette={palette} onPress={onReload} />
      </View>
    </View>
  );
}
