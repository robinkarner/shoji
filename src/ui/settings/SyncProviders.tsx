// „Speicherort verbinden“ on the page „Sync & Geräte“ (r13-s2 requirement 5): the list of providers – iCloud, OneDrive,
// Dropbox and Google Drive marked „bald“ and not selectable (S3, S4), GitHub, Nextcloud/WebDAV, and the folder only where the
// platform can (File System Access API, Chromium at the desktop). GitHub and WebDAV open a short form in place with help text;
// the form checks the input first (core/sync/connections.ts, message at the field), then „Verbinden“ checks login and place at
// the provider (syncStore.connect) and shows its message under the form. The same form renews an expired login („Verbindung
// erneuern“: filled in except the secret). The folder row opens the system's folder picker right from the tap (the browser
// needs the gesture). Esc (D18) closes an open form; Esc in a field does the same (onCancel). Rows ≥ 44 px; colours as tokens.
// r13-s3a (A12): OneDrive, Dropbox and Google Drive are rows of their own – a tap opens a short explanation under the row (what
// happens, that the app sees only its app folder and stores only encrypted data) with „Mit <Anbieter> verbinden“, which leaves
// for the provider's sign-in. Without a client id for this platform the row says „noch nicht freigeschaltet“ instead of „bald“
// and the explanation names the ways that work until then, without a button – no request, no crash.
// r13-s3b (B7): Google Drive is a real row too; in the browser its explanation adds that Google asks for a short confirmation
// about once an hour of use (the token model, S3-E4) – in the app it does not.
// r13-sic1: in the iOS app with the switch „iCloud-Ordner“ on (`icloudFolder`) the folder row is „iCloud-Ordner“ (the folder
// picker of the Files app) and stands in the place of „iCloud – bald“. R13-SIC1-B4: without HTTP providers (`remote` false, the
// iOS app of 1.0, R3-E1) only the folder rows stay.
// Los 1.1-W W2: „Ordner auf diesem Server“ – only in the browser and only where the page's own server offers the sync folder
// (`serverFolder`, the probe in platform/sync/serverFolder.web.ts): the first row; a tap opens a short explanation with
// „Verbinden“ (no address, no login).

import { ChevronRight, Cloud, Folder, GitBranch, HardDrive, Server } from 'lucide-react-native';
import { type ComponentType, type ReactNode, useState } from 'react';
import { Platform, Pressable, type PressableStateCallbackType, StyleSheet, View } from 'react-native';

import { APP_FILE, APP_NAME } from '@/core/domain/appName';
import { checkConnectionInput, type ConnectionInput, type ConnectionSpec, emptyConnectionInput, type FormProvider, SERVER_FOLDER_LABEL } from '@/core/sync/connections';
import type { OAuthProviderId } from '@/core/sync/oauth';
import { signInAvailable } from '@/platform/sync';
import { Text } from '@/ui/common/AppText';
import { Chip } from '@/ui/common/Chip';
import { Field } from '@/ui/common/Field';
import { TOUCH_TARGET_MIN } from '@/ui/state/density';
import { FONT, LINE, RADIUS, TYPE } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

import { useEscapeLayer } from './escapeLayers';

type HoverState = PressableStateCallbackType & { hovered?: boolean };
type IconComponent = ComponentType<{ size?: number; color?: string; strokeWidth?: number }>;

/** A row of the list: a form provider, an OAuth provider, the folder, iCloud („bald“) or the folder on this server (W2). */
export type ProviderKey = FormProvider | OAuthProviderId | 'folder' | 'icloud' | 'server';
/** What a tap on a row with an explanation or a form opens. */
export type OpenableProvider = FormProvider | OAuthProviderId | 'server';

interface ProviderRowSpec {
  key: ProviderKey;
  label: string;
  hint: string;
  Icon: IconComponent;
  soon?: boolean;
  /** Signed in over OAuth: real row when switched on for this platform, else „noch nicht freigeschaltet“. */
  oauth?: OAuthProviderId;
}

/** The list in its order (DEVELOPER §2.6): the clouds the person has, then the ones that need no app registration. */
export const PROVIDER_ROWS: readonly ProviderRowSpec[] = [
  { key: 'icloud', label: 'iCloud', hint: 'Auf deinen Apple-Geräten', Icon: Cloud, soon: true },
  { key: 'onedrive', label: 'OneDrive', hint: 'Microsoft-Konto', Icon: Cloud, oauth: 'onedrive' },
  { key: 'dropbox', label: 'Dropbox', hint: 'Dropbox-Konto', Icon: Cloud, oauth: 'dropbox' },
  { key: 'gdrive', label: 'Google Drive', hint: 'Google-Konto', Icon: Cloud, oauth: 'gdrive' },
  { key: 'github', label: 'GitHub', hint: 'Privates Repo mit Zugriffsschlüssel – jeder Abgleich ein Commit', Icon: GitBranch },
  { key: 'webdav', label: 'Nextcloud / WebDAV', hint: 'Nextcloud, ownCloud, Koofr, Synology und andere', Icon: Server },
  { key: 'folder', label: 'Ordner', hint: 'Ein Ordner im OneDrive-, Dropbox- oder Google-Drive-Programm am Computer', Icon: Folder },
];

/** r13-sic1: the folder row in the iOS app (switch „iCloud-Ordner“ on), in the place of „iCloud – bald“. */
const ICLOUD_FOLDER_ROW: ProviderRowSpec = { key: 'folder', label: 'iCloud-Ordner', hint: 'Ein Ordner in iCloud Drive, auf jedem Gerät derselbe', Icon: Cloud };

/** W2: the sync folder of the page's own server (the Pi), first where it is offered. */
export const SERVER_FOLDER_ROW: ProviderRowSpec = { key: 'server', label: SERVER_FOLDER_LABEL, hint: 'Ohne Konto, direkt auf dem Server dieser Seite', Icon: HardDrive };

const WEB = Platform.OS === 'web';

export interface ProviderListProps {
  theme: Theme;
  /** Folder target possible here (else the row is left out). */
  folderAvailable: boolean;
  /** r13-sic1: the folder is the iOS app's iCloud folder – its row comes first as „iCloud-Ordner“, „iCloud – bald“ goes. */
  icloudFolder?: boolean;
  /** R13-SIC1-B4: providers over HTTP (OneDrive, Dropbox, Google Drive, GitHub, WebDAV) here; false in the iOS app of 1.0. */
  remote?: boolean;
  /** W2: the page's own server offers the sync folder (browser only) – the row „Ordner auf diesem Server“ comes first. */
  serverFolder?: boolean;
  busy: boolean;
  /** A form provider, an OAuth provider or the folder on this server: its form resp. explanation opens (or closes) under the row. */
  onOpen: (provider: OpenableProvider) => void;
  /** Called right from the tap (the folder picker needs the gesture). */
  onPickFolder: () => void;
  /** The row whose form or explanation is open. */
  open?: ProviderKey;
  form?: ReactNode;
  /** Test switch: which OAuth providers count as switched on (default: client id of this platform). */
  enabled?: (provider: OAuthProviderId) => boolean;
  /**
   * R13-AD1-B2: the demo version (syncStore `blocked`, AD-E10) – every row drawn muted, without the arrow, and takes no press: a
   * locked row must not look like one that opens.
   */
  locked?: boolean;
}

/** „noch nicht freigeschaltet“ resp. „bald“ next to a row's name. */
const pillOf = (r: ProviderRowSpec, on: boolean): string | undefined => (r.soon ? 'bald' : r.oauth && !on ? 'noch nicht freigeschaltet' : undefined);

export function ProviderList({ theme, folderAvailable, icloudFolder = false, remote = true, serverFolder = false, busy, onOpen, onPickFolder, open, form, enabled = signInAvailable, locked = false }: ProviderListProps) {
  const listed = icloudFolder
    ? [ICLOUD_FOLDER_ROW, ...PROVIDER_ROWS.filter((r) => r.key !== 'folder' && r.key !== 'icloud')]
    : PROVIDER_ROWS.filter((r) => r.key !== 'folder' || folderAvailable);
  const rows = remote ? [...(serverFolder && WEB ? [SERVER_FOLDER_ROW] : []), ...listed] : listed.filter((r) => r.key === 'folder' || r.key === 'icloud');
  return (
    <View accessibilityRole="list" accessibilityLabel="Speicherorte">
      {rows.map((r, i) => {
        const on = !locked && (r.oauth ? enabled(r.oauth) : !r.soon);
        const pill = locked ? undefined : pillOf(r, on);
        // a provider that is not switched on still opens its explanation (what works until then)
        const press = r.soon || busy || locked ? undefined : r.key === 'folder' ? onPickFolder : () => onOpen(r.key as OpenableProvider);
        const isOpen = open === r.key;
        const expandable = r.key !== 'folder' && !r.soon;
        return (
          <View key={r.key}>
            <Pressable
              testID={`sync-provider-${r.key}`}
              onPress={press}
              disabled={!press}
              accessibilityRole="button"
              accessibilityLabel={pill ? `${r.label} – ${pill}` : r.label}
              accessibilityHint={r.hint}
              accessibilityState={{ disabled: !press, expanded: expandable ? isOpen : undefined }}
              {...(WEB ? { 'aria-disabled': !press || undefined, 'aria-expanded': expandable ? isOpen : undefined } : {})}
              style={({ hovered, pressed }: HoverState) => [
                styles.row,
                i > 0 && { borderTopWidth: 1, borderTopColor: theme.c.border },
                press && (pressed ? { backgroundColor: theme.c.controlPressed } : hovered ? { backgroundColor: theme.c.controlHover } : null),
              ]}
            >
              <r.Icon size={18} color={on ? theme.c.ink2 : theme.c.muted} strokeWidth={2} />
              <View style={styles.rowText}>
                <Text style={[styles.label, { fontFamily: FONT.uiMedium, color: on ? theme.c.ink : theme.c.muted }]}>{r.label}</Text>
                <Text style={[styles.hint, { fontFamily: FONT.ui, color: theme.c.muted }]}>{r.hint}</Text>
              </View>
              {pill ? (
                <Text style={[styles.soon, { fontFamily: FONT.uiMedium, color: theme.c.muted, borderColor: theme.c.border }]}>{pill}</Text>
              ) : locked ? null : (
                <ChevronRight size={16} color={theme.c.muted} style={isOpen ? styles.chevronOpen : undefined} />
              )}
            </Pressable>
            {isOpen ? form : null}
          </View>
        );
      })}
    </View>
  );
}

/** One labelled input of a form; the message of a failed check stands under it. */
function FormField({
  theme,
  label,
  value,
  onChange,
  error,
  secret,
  placeholder,
  testID,
  onSubmit,
  onCancel,
}: {
  theme: Theme;
  label: string;
  value: string;
  onChange: (v: string) => void;
  error?: string;
  secret?: boolean;
  placeholder?: string;
  testID: string;
  onSubmit?: () => void;
  onCancel: () => void;
}) {
  return (
    <View style={styles.field}>
      <Text style={[styles.fieldLabel, { fontFamily: FONT.uiMedium, color: theme.c.ink2 }]}>{label}</Text>
      <Field
        theme={theme}
        value={value}
        onChangeText={onChange}
        onSubmitEditing={onSubmit}
        onCancel={onCancel}
        secureTextEntry={secret}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="off"
        spellCheck={false}
        placeholder={placeholder}
        accessibilityLabel={label}
        testID={testID}
        {...(WEB && error ? { 'aria-invalid': true } : {})}
      />
      {error ? (
        <Text style={[styles.error, { fontFamily: FONT.ui, color: theme.c.bad }]} accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}
    </View>
  );
}

const HELP: Record<FormProvider, string[]> = {
  github: [
    `Auf github.com ein privates Repo anlegen, zum Beispiel „${APP_FILE}-sync“.`,
    'Unter Settings › Developer settings › Fine-grained tokens einen Zugriffsschlüssel erzeugen: nur dieses Repo, Recht „Contents: Read and write“.',
    'Repo und Schlüssel hier eintragen. Der Schlüssel bleibt nur auf diesem Gerät; jedes weitere Gerät bekommt seinen eigenen.',
  ],
  webdav: [
    'Die WebDAV-Adresse steht bei Nextcloud unter Dateien › Dateien-Einstellungen (unten links) › WebDAV.',
    'Ein App-Passwort legst du unter Persönliche Einstellungen › Sicherheit an – nicht das Hauptpasswort verwenden.',
    `${APP_NAME} legt darin den Ordner an und speichert nur verschlüsselt.`,
  ],
};

export interface ConnectFormProps {
  theme: Theme;
  provider: FormProvider;
  /** Filled in (renewal: everything but the secret). */
  initial?: ConnectionInput;
  /** Renewal of an expired login: the place is fixed, only the secret is new. */
  renew?: boolean;
  busy: boolean;
  /** Message of the provider after „Verbinden“ (wrong token, repo missing, CORS …). */
  error?: string;
  onSubmit: (spec: ConnectionSpec) => void;
  onCancel: () => void;
}

/** Short form of a provider: check the input, then hand the connection to the store. */
export function ConnectForm({ theme, provider, initial, renew, busy, error, onSubmit, onCancel }: ConnectFormProps) {
  const [input, setInput] = useState<ConnectionInput>(initial ?? emptyConnectionInput(provider));
  const [check, setCheck] = useState<{ field: string; message: string } | undefined>(undefined);
  useEscapeLayer(true, onCancel);
  const set = (patch: Partial<Record<string, string>>) => {
    setInput((prev) => ({ ...prev, ...patch }) as ConnectionInput);
    setCheck(undefined);
  };
  const submit = () => {
    if (busy) return;
    const r = checkConnectionInput(input);
    if (!r.ok) return setCheck({ field: r.field, message: r.message });
    onSubmit(r.spec);
  };
  const fieldError = (field: string) => (check?.field === field ? check.message : undefined);
  const common = { theme, onSubmit: submit, onCancel };
  return (
    <View testID={`sync-form-${provider}`} style={[styles.form, { borderColor: theme.c.border, backgroundColor: theme.c.surface2 }]}>
      {renew ? (
        <Text style={[styles.body, { fontFamily: FONT.uiMedium, color: theme.c.ink }]}>
          {provider === 'github' ? 'Neuen Zugriffsschlüssel eintragen – Repo und Ordner bleiben.' : 'Neues App-Passwort eintragen – Adresse und Ordner bleiben.'}
        </Text>
      ) : (
        <View style={styles.help}>
          {HELP[provider].map((line, i) => (
            <Text key={line} style={[styles.hint, { fontFamily: FONT.ui, color: theme.c.ink2 }]}>{`${i + 1}. ${line}`}</Text>
          ))}
          {provider === 'webdav' && WEB ? (
            <Text style={[styles.hint, { fontFamily: FONT.ui, color: theme.c.muted }]}>Im Browser muss der Server Zugriffe von dieser Seite erlauben (CORS); in der App ist das nicht nötig.</Text>
          ) : null}
        </View>
      )}
      {input.provider === 'github' ? (
        <>
          {renew ? null : <FormField {...common} label="Repo" value={input.repo} onChange={(v) => set({ repo: v })} error={fieldError('repo')} placeholder={`name/${APP_FILE}-sync`} testID="sync-github-repo" />}
          <FormField {...common} label="Zugriffsschlüssel" value={input.token} onChange={(v) => set({ token: v })} error={fieldError('token')} secret placeholder="github_pat_…" testID="sync-github-token" />
          {renew ? null : <FormField {...common} label="Ordner im Repo" value={input.dir} onChange={(v) => set({ dir: v })} error={fieldError('dir')} testID="sync-github-dir" />}
        </>
      ) : (
        <>
          {renew ? null : (
            <FormField {...common} label="WebDAV-Adresse" value={input.url} onChange={(v) => set({ url: v })} error={fieldError('url')} placeholder="https://cloud.example.org/remote.php/dav/files/name/" testID="sync-webdav-url" />
          )}
          {renew ? null : <FormField {...common} label="Benutzer" value={input.user} onChange={(v) => set({ user: v })} error={fieldError('user')} testID="sync-webdav-user" />}
          <FormField {...common} label="App-Passwort" value={input.password} onChange={(v) => set({ password: v })} error={fieldError('password')} secret testID="sync-webdav-password" />
          {renew ? null : <FormField {...common} label="Ordner" value={input.dir} onChange={(v) => set({ dir: v })} error={fieldError('dir')} testID="sync-webdav-dir" />}
        </>
      )}
      {error ? (
        <Text testID="sync-form-error" accessibilityRole="alert" style={[styles.body, { fontFamily: FONT.ui, color: theme.c.bad }]}>
          {error}
        </Text>
      ) : null}
      <View style={styles.chips}>
        <Chip label={busy ? 'Prüft …' : renew ? 'Erneuern' : 'Verbinden'} theme={theme} onPress={busy ? undefined : submit} />
        <Chip label="Abbrechen" theme={theme} onPress={onCancel} />
      </View>
    </View>
  );
}

/** What each OAuth provider's explanation says (A12); the app folder's name follows the provider's wording. */
const OAUTH_TEXT: Record<OAuthProviderId, { label: string; account: string; folder: string; webNote?: string }> = {
  onedrive: { label: 'OneDrive', account: 'Microsoft', folder: `den Ordner „Apps/${APP_NAME}“ in deinem OneDrive` },
  dropbox: { label: 'Dropbox', account: 'Dropbox', folder: `den Ordner „Apps/${APP_NAME}“ in deiner Dropbox` },
  gdrive: {
    label: 'Google Drive',
    account: 'Google',
    folder: 'einen unsichtbaren App-Bereich in deinem Google Drive',
    webNote: 'Im Browser fragt Google etwa einmal pro Stunde Nutzung nach einer kurzen Bestätigung: ein Tipp auf „Verbindung erneuern“. In der App nicht.',
  },
};

export interface OAuthPanelProps {
  theme: Theme;
  provider: OAuthProviderId;
  /** Switched on for this platform (client id); else the explanation names what works until then, without a button. */
  enabled: boolean;
  busy: boolean;
  /** Why leaving for the sign-in did not start (no session storage …). */
  error?: string;
  onConnect: () => void;
  onCancel: () => void;
  /** The page runs in the browser (default: the platform; tests set it) – Google's note on its hourly confirmation (B7). */
  browser?: boolean;
}

/** The explanation under an OAuth provider's row with „Mit <Anbieter> verbinden“ (A12). */
export function OAuthPanel({ theme, provider, enabled, busy, error, onConnect, onCancel, browser = WEB }: OAuthPanelProps) {
  const t = OAUTH_TEXT[provider];
  useEscapeLayer(true, onCancel);
  return (
    <View testID={`sync-oauth-${provider}`} style={[styles.form, { borderColor: theme.c.border, backgroundColor: theme.c.surface2 }]}>
      {enabled ? (
        <View style={styles.help}>
          <Text style={[styles.body, { fontFamily: FONT.ui, color: theme.c.ink }]}>{`Du meldest dich bei ${t.account} an und kommst danach hierher zurück.`}</Text>
          <Text style={[styles.hint, { fontFamily: FONT.ui, color: theme.c.ink2 }]}>{`${APP_NAME} sieht nur ${t.folder} und legt dort nur Verschlüsseltes ab. Jedes weitere Gerät meldet sich selbst an.`}</Text>
          {browser && t.webNote ? (
            <Text testID={`sync-oauth-note-${provider}`} style={[styles.hint, { fontFamily: FONT.ui, color: theme.c.muted }]}>
              {t.webNote}
            </Text>
          ) : null}
        </View>
      ) : (
        <Text style={[styles.body, { fontFamily: FONT.ui, color: theme.c.ink2 }]}>{`${t.label} ist in dieser Version noch nicht freigeschaltet. Bis dahin gehen GitHub, Nextcloud oder ein Ordner.`}</Text>
      )}
      {error ? (
        <Text testID="sync-form-error" accessibilityRole="alert" style={[styles.body, { fontFamily: FONT.ui, color: theme.c.bad }]}>
          {error}
        </Text>
      ) : null}
      <View style={styles.chips}>
        {enabled ? <Chip label={busy ? 'Leitet weiter …' : `Mit ${t.label} verbinden`} theme={theme} onPress={busy ? undefined : onConnect} /> : null}
        <Chip label={enabled ? 'Abbrechen' : 'Schließen'} theme={theme} onPress={onCancel} />
      </View>
    </View>
  );
}

export interface ServerPanelProps {
  theme: Theme;
  busy: boolean;
  /** Why the check of the folder failed. */
  error?: string;
  onConnect: () => void;
  onCancel: () => void;
}

/** W2: the explanation under „Ordner auf diesem Server“ with „Verbinden“ – nothing to type. */
export function ServerPanel({ theme, busy, error, onConnect, onCancel }: ServerPanelProps) {
  useEscapeLayer(true, onCancel);
  return (
    <View testID="sync-server" style={[styles.form, { borderColor: theme.c.border, backgroundColor: theme.c.surface2 }]}>
      <View style={styles.help}>
        <Text style={[styles.body, { fontFamily: FONT.ui, color: theme.c.ink }]}>Der Abgleich-Ordner liegt auf dem Server, von dem diese Seite kommt – kein Konto, kein Passwort.</Text>
        <Text style={[styles.hint, { fontFamily: FONT.ui, color: theme.c.ink2 }]}>{`${APP_NAME} legt dort nur Verschlüsseltes ab. Jedes weitere Gerät öffnet dieselbe Adresse und wählt hier denselben Ordner.`}</Text>
      </View>
      {error ? (
        <Text testID="sync-form-error" accessibilityRole="alert" style={[styles.body, { fontFamily: FONT.ui, color: theme.c.bad }]}>
          {error}
        </Text>
      ) : null}
      <View style={styles.chips}>
        <Chip label={busy ? 'Prüft …' : 'Verbinden'} theme={theme} onPress={busy ? undefined : onConnect} />
        <Chip label="Abbrechen" theme={theme} onPress={onCancel} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // r14-fm1: the list has neither edge nor ground, so no corner of its own; a row in it is an inner part (its top line stays almost
  // straight)
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: TOUCH_TARGET_MIN + 8, paddingVertical: 8, paddingHorizontal: 8, borderRadius: RADIUS.part },
  rowText: { flex: 1, minWidth: 0, gap: 1 },
  label: { fontSize: TYPE.cardTitle, lineHeight: LINE.cardTitle },
  hint: { fontSize: TYPE.eyebrow, lineHeight: LINE.eyebrow },
  body: { fontSize: TYPE.body, lineHeight: LINE.body },
  soon: { fontSize: TYPE.eyebrow, lineHeight: LINE.eyebrow, borderWidth: 1, borderRadius: RADIUS.control, paddingHorizontal: 8, paddingVertical: 1 },
  chevronOpen: { transform: [{ rotate: '90deg' }] },
  // DURCHSICHT §3 Kleinigkeit c: the form hangs at the grey row above it – 2 at the top (no notch there), 6 below
  form: { borderWidth: 1, borderRadius: RADIUS.surface, borderTopLeftRadius: RADIUS.part, borderTopRightRadius: RADIUS.part, padding: 12, gap: 10, marginBottom: 8 },
  help: { gap: 4 },
  field: { gap: 4 },
  fieldLabel: { fontSize: TYPE.eyebrow, lineHeight: LINE.eyebrow },
  error: { fontSize: TYPE.eyebrow, lineHeight: LINE.eyebrow },
  chips: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
});
