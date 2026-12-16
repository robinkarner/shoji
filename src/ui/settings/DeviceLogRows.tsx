// r14-gl5 (Auftrag runde14-1.1-grundlagen Paket GL5 requirement 5; G-E13, Robin confirmed: open): the very bottom of the settings –
// the switch „Protokoll für die Fehlersuche“ (memory only, until the restart, no titles) and „Protokoll kopieren“ (the app: „Protokoll
// teilen …“, platform/clipboard COPY_WORDS, GF17). The rows look like the settings' other switches (SettingsRow, Segmented Aus/An,
// a Chip as the Sync-Bericht's). The switch is a module value of the writer (src/dev/deviceLog.ts) – this row keeps its own state, no
// store, so the log costs nothing while it is off.

import { useState } from 'react';
import { Platform } from 'react-native';

import { deviceLogOn, deviceLogText, setDeviceLog } from '@/dev/deviceLog';
import { COPY_WORDS, copyText } from '@/platform/clipboard';
import { Chip } from '@/ui/common/Chip';
import { Section } from '@/ui/common/Section';
import { Segmented } from '@/ui/common/Segmented';
import { useTheme } from '@/ui/theme/useTheme';

import { answered, copyAnswer } from './copyAnswer';
import { SettingsRow } from './IcsExportRow';

export const DEVICE_LOG_LABEL = 'Protokoll für die Fehlersuche';
export const DEVICE_LOG_HINT = 'Nur bis zum Neustart, ohne Titel – an die Entwicklung weitergeben';

const ON_OFF: { value: 'off' | 'on'; label: string; accessibilityLabel: string }[] = [
  { value: 'off', label: 'Aus', accessibilityLabel: `${DEVICE_LOG_LABEL}: Aus` },
  { value: 'on', label: 'An', accessibilityLabel: `${DEVICE_LOG_LABEL}: An` },
];

export function DeviceLogRows({ stacked }: { stacked: boolean }) {
  const theme = useTheme();
  const [on, setOn] = useState(deviceLogOn);
  const [copied, setCopied] = useState<boolean | undefined>(undefined);
  const turn = (next: 'on' | 'off') => {
    setDeviceLog(next === 'on');
    setOn(next === 'on');
    setCopied(undefined);
  };
  return (
    <Section theme={theme} title="Fehlersuche">
      <SettingsRow theme={theme} label={DEVICE_LOG_LABEL} hint={DEVICE_LOG_HINT} stacked={stacked}>
        <Segmented theme={theme} value={on ? 'on' : 'off'} options={ON_OFF} onChange={turn} />
      </SettingsRow>
      {on ? (
        <SettingsRow theme={theme} label="Protokoll" hint="Was seit dem Einschalten aufgezeichnet wurde" stacked={stacked}>
          <Chip
            label={copyAnswer(copied, `Protokoll ${COPY_WORDS.verb}`, 'Nicht kopiert')}
            theme={theme}
            onPress={() => void copyText(deviceLogText(`${Platform.OS} ${String(Platform.Version ?? '')}`.trim())).then(answered(setCopied))}
          />
        </SettingsRow>
      ) : null}
    </Section>
  );
}
