// Blocks of the page „Sync & Geräte“ (r13-s2; from r13-s1/s1b's section „Sync (experimentell)“): the first-sync choice (two
// steps – choose „Zusammenführen“, „übernehmen“ or „hochladen“ with one preselected (r13-sr1), then confirm, like „Alles
// löschen“; a failed backup before asks to go on without), the recovery key after creating a workspace
// (Kopieren – in the app „Teilen …“, r14-gf17 –, „Ich habe ihn sicher aufbewahrt“; Esc is swallowed – it is shown this once), joining with the recovery key (field
// with its message), another workspace in the target („neu verbinden“), a changed manifest (R13-S1-B1, „Erneut prüfen“), an
// empty folder of a cloud client (r13-su1: „Neu anlegen“ only on yes), waiting for the store (r13-su1: after 10 minutes
// „Weiter warten“ / „Trotzdem hochladen“ / „Anderen Ordner wählen“) and the plain lists (devices, „Nicht übernommen“).
// Esc (D18): every question block is an Esc layer of the settings stack.

import { useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { APP_NAME } from '@/core/domain/appName';
import { CREATE_EMPTY_TEXT, MANIFEST_CHANGED_TEXT, WAITING_TEXT, WORKSPACE_GONE_TEXT } from '@/core/sync/workspace';
import { COPY_WORDS, copyText } from '@/platform/clipboard';
import { Text } from '@/ui/common/AppText';
import { Chip } from '@/ui/common/Chip';
import { Field } from '@/ui/common/Field';
import { type FirstSyncChoice, type FirstSyncMode, type SyncCounts, type SyncOutcome, type SyncStatus, type SyncWaiting } from '@/ui/state/syncStore';
import { FONT, LINE, RADIUS, TYPE } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

import { withoutBackupQuestion } from './backupText';
import { answered, copyAnswer } from './copyAnswer';
import { useEscapeLayer } from './escapeLayers';

const pad = (n: number) => (n < 10 ? `0${n}` : String(n));

/** „14:32“ heute, sonst „8.10. 14:32“ — nur Anzeige, gespeichert sind Millisekunden. */
export function formatWhen(ms: number): string {
  const d = new Date(ms);
  const hhmm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return d.toDateString() === new Date().toDateString() ? hhmm : `${d.getDate()}.${d.getMonth() + 1}. ${hhmm}`;
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function describeCounts(c: SyncCounts): string {
  const parts = [count(c.items, 'Element', 'Elemente'), count(c.columns, 'Spalte', 'Spalten')];
  if (c.timeRanges > 0) parts.push(count(c.timeRanges, 'Zeitbereich', 'Zeitbereiche'));
  if (c.documents > 0) parts.push(count(c.documents, 'Dokument', 'Dokumente'));
  // r12c/p17a: pinboards only beyond the default one every device has; cards when there are any
  if (c.canvases > 1) parts.push(count(c.canvases, 'Pinnwand', 'Pinnwände'));
  if (c.canvasCards > 0) parts.push(count(c.canvasCards, 'Karte', 'Karten'));
  return parts.join(', ');
}

export function lastRunHint(status: SyncStatus | undefined, running: boolean): string {
  if (running) return 'Gleicht ab …';
  if (!status) return 'Noch nicht abgeglichen';
  const parts = [`Zuletzt ${formatWhen(status.at)}`];
  if (status.changes > 0) parts.push(`${status.changes} übernommen`);
  if (status.appended > 0) parts.push(`${status.appended} hochgeladen`);
  return parts.join(' · ');
}

/** Einleitung der Wahl — je nach Anlass, mit beiden Ständen. */
function choiceIntro(choice: FirstSyncChoice): string {
  const both = `Im Ordner: ${describeCounts(choice.folder)}. Auf diesem Gerät: ${describeCounts(choice.local)}.`;
  switch (choice.reason) {
    case 'unknown-folder':
      return `Der Ordner kennt dieses Gerät nicht mehr — er wurde geleert, neu angelegt oder ist ein anderer. ${both} Welcher Stand gilt?`;
    case 'mass-removal':
      return `Der Abgleich würde den Großteil des Bestands auf diesem Gerät löschen. ${both} Welcher Stand gilt?`;
    case 'first': {
      const others = choice.devices === 1 ? 'dem anderen Gerät' : `${choice.devices} anderen Geräten`;
      return `Im Ordner liegt schon ein Stand${choice.devices > 0 ? ` von ${others}` : ''}: ${describeCounts(choice.folder)}. Auf diesem Gerät: ${describeCounts(choice.local)}. Welcher gilt?`;
    }
  }
}

/** r13-sr1: the three ways of the choice, always in this order – the preselected one stands out, its place stays. */
const CHOICE_WAYS: readonly { mode: FirstSyncMode; label: string; yes: string }[] = [
  { mode: 'merge', label: 'Zusammenführen', yes: 'Ja, zusammenführen' },
  { mode: 'adopt', label: 'Stand aus dem Ordner übernehmen', yes: 'Ja, übernehmen' },
  { mode: 'upload', label: 'Diesen Stand hochladen', yes: 'Ja, hochladen' },
];

/** What a way does, in one line (under the chips for the preselected one, in the confirmation for the chosen one). */
export function choiceWayHint(mode: FirstSyncMode): string {
  if (mode === 'merge') return 'Beide Stände kommen zusammen, auf allen Geräten – was gleich ist, nur einmal; bei Unterschieden gewinnt die jüngere Änderung.';
  if (mode === 'adopt') return 'Der Bestand auf diesem Gerät wird durch den Ordner ersetzt.';
  return 'Der Stand im Ordner wird durch diesen ersetzt — auch auf den anderen Geräten.';
}

/** P-SR1-5: the line on the workspace this device was bound to before, with the number of its items here. */
export function previousWorkspaceText(name: string, items: number): string {
  const head = `Dieses Gerät war bisher mit „${name}“ verbunden`;
  if (items === 0) return `${head}.`;
  return `${head} – ${items === 1 ? 'das Element hier stammt' : `die ${items} Elemente hier stammen`} von dort.`;
}

/** R14-WN2-B3: before „Zusammenführen“ what of this device's state does not fit next to the folder's and where it goes. */
function MergeFitLines({ theme, lines }: { theme: Theme; lines: readonly string[] | undefined }) {
  if (!lines?.length) return null;
  return (
    <>
      {lines.map((line) => (
        <Text key={line} testID="sync-merge-fit" style={[syncStyles.hint, { fontFamily: FONT.ui, color: theme.c.ink2 }]}>
          {line}
        </Text>
      ))}
    </>
  );
}

/** The line under the chips: which way is preselected and what it does. */
export function presetText(choice: FirstSyncChoice): string {
  const way = CHOICE_WAYS.find((w) => w.mode === choice.preset) ?? CHOICE_WAYS[1];
  return `Vorgewählt: „${way.label}“. ${choiceWayHint(way.mode)}`;
}

/**
 * Wahl: Stufe 1 wählen, Stufe 2 bestätigen (wie „Alles löschen“). r13-sr1 (requirements 4 to 6, P-SR1-5): three ways –
 * „Zusammenführen“, „Stand aus dem Ordner übernehmen“, „Diesen Stand hochladen“ –, the preselected one drawn chosen (its line says
 * so, its name ends in „vorgewählt“ for screen readers, `data-preset` for the tests); the workspace this device held before is
 * named. Before „Zusammenführen“ and „übernehmen“ the store takes a backup; if that fails the block says why and offers to go on
 * without it (ADR 0008 „Ohne Sicherung …“).
 */
export function ChoiceBlock({
  theme,
  choice,
  onResolve,
  onCancel,
}: {
  theme: Theme;
  choice: FirstSyncChoice;
  onResolve: (mode: FirstSyncMode, withoutBackup?: boolean) => Promise<SyncOutcome | undefined> | void;
  onCancel: () => void;
}) {
  const [confirm, setConfirm] = useState<FirstSyncMode | undefined>(undefined);
  const [unsaved, setUnsaved] = useState<{ mode: FirstSyncMode; reason: string } | undefined>(undefined);
  // R13-SR1-B4: while the backup and the run of a chosen way go on, the block's buttons are locked (like the import's and the
  // restore's) – a second tap never starts a second backup and run; the ref also catches a tap before the next render
  const [busy, setBusy] = useState(false);
  const working = useRef(false);
  const back = () => {
    setUnsaved(undefined);
    setConfirm(undefined);
  };
  // Esc: aus der Bestätigung (oder der Frage ohne Sicherung) zurück zur Wahl, aus der Wahl abbrechen; während der Arbeit nichts
  useEscapeLayer(true, () => (working.current ? undefined : confirm === undefined && unsaved === undefined ? onCancel() : back()));
  const resolve = async (mode: FirstSyncMode, withoutBackup = false) => {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    try {
      const outcome = await onResolve(mode, withoutBackup);
      if (outcome?.kind === 'skipped' && outcome.reason === 'backup-failed') setUnsaved({ mode, reason: outcome.message });
    } finally {
      working.current = false;
      setBusy(false);
    }
  };
  const ink = { fontFamily: FONT.ui, color: theme.c.ink };
  const way = (mode: FirstSyncMode) => CHOICE_WAYS.find((w) => w.mode === mode) ?? CHOICE_WAYS[0];
  return (
    <View testID="sync-choice" style={[syncStyles.block, { borderColor: theme.c.border, backgroundColor: theme.c.surface2 }]}>
      <Text style={[syncStyles.body, ink]}>{choiceIntro(choice)}</Text>
      {choice.previous ? <Text style={[syncStyles.body, ink]}>{previousWorkspaceText(choice.previous, choice.local.items)}</Text> : null}
      {unsaved ? (
        <View style={syncStyles.chips}>
          <Text style={[syncStyles.confirm, { fontFamily: FONT.uiMedium, color: theme.c.ink }]}>{withoutBackupQuestion(unsaved.reason)}</Text>
          <Chip label={`Ohne Sicherung ${unsaved.mode === 'merge' ? 'zusammenführen' : 'übernehmen'}`} theme={theme} tone="danger" disabled={busy} onPress={() => void resolve(unsaved.mode, true)} />
          <Chip label="Zurück" theme={theme} disabled={busy} onPress={back} />
        </View>
      ) : confirm === undefined ? (
        <>
          <View style={syncStyles.chips}>
            {CHOICE_WAYS.map((w) => {
              const preset = w.mode === choice.preset;
              return (
                <Chip
                  key={w.mode}
                  label={w.label}
                  theme={theme}
                  filled={preset}
                  accessibilityLabel={preset ? `${w.label} (vorgewählt)` : undefined}
                  webData={preset ? { preset: w.mode } : undefined}
                  onPress={() => setConfirm(w.mode)}
                />
              );
            })}
            <Chip label="Abbrechen" theme={theme} onPress={onCancel} />
          </View>
          <Text style={[syncStyles.hint, { fontFamily: FONT.ui, color: theme.c.ink2 }]}>{presetText(choice)}</Text>
          {choice.preset === 'merge' ? <MergeFitLines theme={theme} lines={choice.mergeFit} /> : null}
        </>
      ) : (
        <>
          <View style={syncStyles.chips}>
            <Text style={[syncStyles.confirm, { fontFamily: FONT.uiMedium, color: theme.c.ink }]}>
              {confirm === 'upload' ? choiceWayHint(confirm) : `${choiceWayHint(confirm)} Vorher sichert ${APP_NAME} den Stand dieses Geräts.`}
            </Text>
            <Chip label={way(confirm).yes} theme={theme} tone={confirm === 'merge' ? 'default' : 'danger'} disabled={busy} onPress={() => void resolve(confirm)} />
            <Chip label="Zurück" theme={theme} disabled={busy} onPress={back} />
          </View>
          {confirm === 'merge' ? <MergeFitLines theme={theme} lines={choice.mergeFit} /> : null}
        </>
      )}
    </View>
  );
}

/** Nach dem Anlegen: der Wiederherstellungsschlüssel, nur dieses eine Mal (er liegt nur im Speicher des Stores). */
export function RecoveryKeyBlock({ theme, code, onDone }: { theme: Theme; code: string; onDone: () => void }) {
  const [copied, setCopied] = useState<boolean | undefined>(undefined);
  // Esc schluckt: der Schlüssel verschwindet nur über „Ich habe ihn sicher aufbewahrt“
  useEscapeLayer(true, () => undefined);
  return (
    <View testID="sync-recovery-key" style={[syncStyles.block, { borderColor: theme.c.border, backgroundColor: theme.c.surface2 }]}>
      <Text style={[syncStyles.listTitle, { fontFamily: FONT.uiMedium, color: theme.c.ink }]}>Dein Wiederherstellungsschlüssel</Text>
      <Text style={[syncStyles.body, { fontFamily: FONT.ui, color: theme.c.ink2 }]}>
        Der Sync-Ordner ist Ende-zu-Ende verschlüsselt. Mit diesem Schlüssel verbindest du weitere Geräte – er wird nur jetzt angezeigt.
        Bewahre ihn sicher auf (Passwort-Manager oder Ausdruck). Ohne ihn kann niemand die Daten im Ordner lesen, auch du nicht.
      </Text>
      <Text selectable testID="sync-recovery-code" style={[syncStyles.code, { fontFamily: FONT.mono, color: theme.c.ink }]}>
        {code}
      </Text>
      <View style={syncStyles.chips}>
        <Chip label={copyAnswer(copied, COPY_WORDS.button)} theme={theme} onPress={() => void copyText(code).then(answered(setCopied))} />
        <Chip label="Ich habe ihn sicher aufbewahrt" theme={theme} onPress={onDone} />
      </View>
      {copied === false ? (
        <Text style={[syncStyles.hint, { fontFamily: FONT.ui, color: theme.c.bad }]}>Kopieren ging nicht – bitte den Schlüssel markieren und kopieren.</Text>
      ) : null}
    </View>
  );
}

/**
 * Beitreten: Wiederherstellungsschlüssel eingeben; Tippfehler und falscher Schlüssel mit Meldung am Feld. `locked` (r13-ad1, the demo
 * version): „Beitreten“ stays visible and disabled.
 */
export function JoinBlock({ theme, error, busy, locked = false, onSubmit, onCancel }: { theme: Theme; error?: string; busy: boolean; locked?: boolean; onSubmit: (code: string) => void; onCancel: () => void }) {
  const [code, setCode] = useState('');
  useEscapeLayer(true, onCancel);
  const submit = busy || locked ? undefined : () => onSubmit(code);
  return (
    <View testID="sync-join" style={[syncStyles.block, { borderColor: theme.c.border, backgroundColor: theme.c.surface2 }]}>
      <Text style={[syncStyles.body, { fontFamily: FONT.ui, color: theme.c.ink }]}>
        Dieser Sync-Ordner ist verschlüsselt. Gib den Wiederherstellungsschlüssel ein, der beim Anlegen auf dem ersten Gerät angezeigt
        wurde.
      </Text>
      <Field
        theme={theme}
        mono
        value={code}
        onChangeText={setCode}
        onSubmitEditing={submit}
        autoCapitalize="characters"
        autoCorrect={false}
        autoComplete="off"
        spellCheck={false}
        placeholder="XXXX-XXXX-XXXX-…"
        accessibilityLabel="Wiederherstellungsschlüssel"
        testID="sync-join-input"
      />
      {error ? <Text style={[syncStyles.body, { fontFamily: FONT.ui, color: theme.c.bad }]}>{error}</Text> : null}
      <View style={syncStyles.chips}>
        <Chip label={busy ? 'Prüft …' : 'Beitreten'} theme={theme} onPress={submit} disabled={locked} />
        <Chip label="Abbrechen" theme={theme} onPress={onCancel} />
      </View>
    </View>
  );
}

/**
 * Ziel gehört zu einem anderen Arbeitsbereich als dem gebundenen: nie mischen – neu verbinden (beitreten) oder abbrechen.
 * r13-sr2 (P-SR2-4): or „Trennen“ – the sync ends here, the data on this device and in the folder stay as they are.
 */
export function ForeignBlock({ theme, onReconnect, onDisconnect, onCancel }: { theme: Theme; onReconnect?: () => void; onDisconnect?: () => void; onCancel: () => void }) {
  useEscapeLayer(true, onCancel);
  return (
    <View testID="sync-foreign" style={[syncStyles.block, { borderColor: theme.c.border, backgroundColor: theme.c.surface2 }]}>
      <Text style={[syncStyles.body, { fontFamily: FONT.ui, color: theme.c.ink }]}>
        Dieser Ordner gehört zu einem anderen Arbeitsbereich als bisher. Zwei Bestände werden nie gemischt. Neu verbinden heißt: mit dem
        Wiederherstellungsschlüssel dieses Ordners beitreten und dann wählen, welcher Stand gilt. Trennen beendet den Abgleich; die Daten
        hier und im Ordner bleiben, wie sie sind.
      </Text>
      <View style={syncStyles.chips}>
        <Chip label="Mit diesem Ordner neu verbinden" theme={theme} onPress={onReconnect} />
        {onDisconnect ? <Chip label="Trennen" theme={theme} onPress={onDisconnect} /> : null}
        <Chip label="Abbrechen" theme={theme} onPress={onCancel} />
      </View>
    </View>
  );
}

/** R13-S1-B1 („Aktion nötig“): the manifest no longer fits this device's key – nothing is synced. */
export function TamperedBlock({ theme, onRetry, onClose }: { theme: Theme; onRetry?: () => void; onClose: () => void }) {
  useEscapeLayer(true, onClose);
  return (
    <View testID="sync-tampered" accessibilityRole="alert" style={[syncStyles.block, { borderColor: theme.c.border, backgroundColor: theme.c.surface2 }]}>
      <Text style={[syncStyles.body, { fontFamily: FONT.ui, color: theme.c.bad }]}>{MANIFEST_CHANGED_TEXT}</Text>
      <View style={syncStyles.chips}>
        <Chip label="Erneut prüfen" theme={theme} onPress={onRetry} />
        <Chip label="Schließen" theme={theme} onPress={onClose} />
      </View>
    </View>
  );
}

/**
 * r13-su1 (V-4): a folder kept in step by a cloud client looked empty twice, ten seconds apart – a new workspace only on yes;
 * „Erneut prüfen“ looks once more (the other device's files may still be on their way), „Anderen Ordner wählen“ picks again.
 */
export function CreateBlock({
  theme,
  gone,
  onCreate,
  onRetry,
  onPickOther,
  onDisconnect,
  onCancel,
}: {
  theme: Theme;
  /** r13-sr2 (P-SR2-4): this device was bound to the workspace that is no longer there. */
  gone?: boolean;
  onCreate?: () => void;
  onRetry?: () => void;
  onPickOther?: () => void;
  onDisconnect?: () => void;
  onCancel: () => void;
}) {
  useEscapeLayer(true, onCancel);
  return (
    <View testID="sync-create" style={[syncStyles.block, { borderColor: theme.c.border, backgroundColor: theme.c.surface2 }]}>
      <Text style={[syncStyles.listTitle, { fontFamily: FONT.uiMedium, color: theme.c.ink }]}>{gone ? WORKSPACE_GONE_TEXT : CREATE_EMPTY_TEXT}</Text>
      <Text style={[syncStyles.body, { fontFamily: FONT.ui, color: theme.c.ink2 }]}>
        {gone
          ? `Neu anlegen legt einen neuen Arbeitsbereich mit den Daten dieses Geräts an; andere Geräte verbinden sich danach neu. Trennen beendet den Abgleich, die Daten hier bleiben. Kommen die Dateien gerade erst an, prüfe erneut.`
          : `Nutzt du ${APP_NAME} schon auf einem anderen Gerät mit diesem Ordner, sind dessen Dateien vielleicht noch nicht ganz hier angekommen. Dann warte kurz und prüfe erneut, statt neu anzulegen.`}
      </Text>
      <View style={syncStyles.chips}>
        {/* r13-st1 (R13-L-1): the harmless key first – a folder iCloud still loads looks empty; „Neu anlegen“ is never the first */}
        <Chip label="Erneut prüfen" theme={theme} onPress={onRetry} />
        <Chip label="Neu anlegen" theme={theme} onPress={onCreate} />
        {onPickOther ? <Chip label="Anderen Ordner wählen" theme={theme} onPress={onPickOther} /> : null}
        {gone && onDisconnect ? <Chip label="Trennen" theme={theme} onPress={onDisconnect} /> : null}
      </View>
    </View>
  );
}

/**
 * r13-su1 (V-4): the sync waits for the store – nothing goes up. After WAIT_CHOICE_MS the choice: „Weiter warten“, „Trotzdem
 * hochladen“ (two steps, like the first-sync choice; only where a workspace is there) and „Anderen Ordner wählen“.
 */
/**
 * r13-sic2 (P-SIC2-2): the text while a run waits for other devices' files – who and how many; nothing is uploaded, the changes
 * here wait on this device.
 */
export function waitingDevicesText(devices: readonly { name: string; files: number }[], place: string): string {
  const who = devices.map((d) => `„${d.name}“ (${d.files} ${d.files === 1 ? 'Datei' : 'Dateien'})`).join(', ');
  return `Wartet auf ${place}: Die Dateien von ${devices.length === 1 ? 'Gerät' : 'den Geräten'} ${who} sind noch nicht ganz da. Deine Änderungen bleiben bis dahin auf diesem Gerät.`;
}

export function WaitingBlock({
  theme,
  waiting,
  place = 'iCloud',
  onWait,
  onUpload,
  onPickOther,
  onSkip,
}: {
  theme: Theme;
  waiting: SyncWaiting;
  /** r13-sic2: the cloud in the text („iCloud“, „den Cloud-Dienst“). */
  place?: string;
  onWait: () => void;
  onUpload?: () => void;
  onPickOther?: () => void;
  /** r13-sic2 (P-SIC2-2): „Ohne Gerät <Name> weiter“. */
  onSkip?: (deviceId: string) => void;
}) {
  const [confirm, setConfirm] = useState(false);
  const devices = waiting.devices ?? [];
  return (
    <View testID="sync-waiting" style={[syncStyles.block, { borderColor: theme.c.border, backgroundColor: theme.c.surface2 }]}>
      <Text style={[syncStyles.body, { fontFamily: FONT.ui, color: theme.c.ink }]}>{devices.length ? waitingDevicesText(devices, place) : WAITING_TEXT}</Text>
      {waiting.long && devices.length ? (
        <>
          <Text style={[syncStyles.hint, { fontFamily: FONT.ui, color: theme.c.muted }]}>{`Wartet seit ${formatWhen(waiting.since)}.`}</Text>
          <View style={syncStyles.chips}>
            <Chip label="Weiter warten" theme={theme} onPress={onWait} />
            {onSkip ? devices.map((d) => <Chip key={d.deviceId} label={`Ohne Gerät „${d.name}“ weiter`} theme={theme} onPress={() => onSkip(d.deviceId)} />) : null}
          </View>
        </>
      ) : null}
      {waiting.long && !devices.length ? (
        confirm ? (
          <View style={syncStyles.chips}>
            <Text style={[syncStyles.confirm, { fontFamily: FONT.uiMedium, color: theme.c.ink }]}>
              Der Stand dieses Geräts geht in den Ordner – was vom anderen Gerät noch fehlt, kommt danach dazu.
            </Text>
            <Chip label="Ja, hochladen" theme={theme} tone="danger" onPress={onUpload} />
            <Chip label="Zurück" theme={theme} onPress={() => setConfirm(false)} />
          </View>
        ) : (
          <>
            <Text style={[syncStyles.hint, { fontFamily: FONT.ui, color: theme.c.muted }]}>{`Wartet seit ${formatWhen(waiting.since)}.`}</Text>
            <View style={syncStyles.chips}>
              <Chip label="Weiter warten" theme={theme} onPress={onWait} />
              {waiting.canUpload && onUpload ? <Chip label="Trotzdem hochladen" theme={theme} onPress={() => setConfirm(true)} /> : null}
              {onPickOther ? <Chip label="Anderen Ordner wählen" theme={theme} onPress={onPickOther} /> : null}
            </View>
          </>
        )
      ) : null}
    </View>
  );
}

export function ListBlock({ theme, title, lines, more }: { theme: Theme; title?: string; lines: { key: string; text: string; tone?: 'muted' | 'bad' }[]; more?: number }) {
  return (
    <View style={syncStyles.list}>
      {title ? <Text style={[syncStyles.listTitle, { fontFamily: FONT.uiMedium, color: theme.c.ink }]}>{title}</Text> : null}
      {lines.map((l) => (
        <Text key={l.key} style={[syncStyles.listLine, { fontFamily: FONT.ui, color: l.tone === 'bad' ? theme.c.bad : theme.c.ink2 }]}>
          {l.text}
        </Text>
      ))}
      {more ? <Text style={[syncStyles.listLine, { fontFamily: FONT.ui, color: theme.c.muted }]}>{`+ ${more} weitere`}</Text> : null}
    </View>
  );
}

export const syncStyles = StyleSheet.create({
  hint: { fontSize: TYPE.eyebrow, lineHeight: LINE.eyebrow },
  body: { fontSize: TYPE.body, lineHeight: LINE.body },
  chips: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  confirm: { fontSize: TYPE.body, lineHeight: LINE.body, marginRight: 4 },
  block: { borderWidth: 1, borderRadius: RADIUS.surface, padding: 12, gap: 10 },
  code: { fontSize: TYPE.body, lineHeight: LINE.body, letterSpacing: 0.5 },
  list: { gap: 2 },
  listTitle: { fontSize: TYPE.cardTitle, lineHeight: LINE.cardTitle, marginBottom: 2 },
  listLine: { fontSize: TYPE.eyebrow, lineHeight: LINE.eyebrow },
});
