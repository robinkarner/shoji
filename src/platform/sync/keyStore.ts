// Key storage natively (r13-s1 requirement 8): expo-secure-store – iOS keychain, Android keystore-encrypted preferences.
// Item `keys.<workspace id>`, value { keyId, key: base64 }, readable after the first unlock and only on this device
// (no keychain backup: a restored device joins with the recovery key; the iCloud keychain follows with S4).
// r13-s2: other secrets (the connection with its credentials, the recovery key) as items `keys.secret.<name>`.
// r13-s3a (G2): a secret above 1,800 bytes (a connection with OAuth tokens) goes into parts `…<name>.part<i>` and a head with
// count and checksum, written last (core/sync/chunkedSecret.ts) – the iOS keychain refuses values of about 2 KB (SNC-40).
// r13-sic1 (requirement 4, G6): every item goes through the registry of this installation (core/sync/keyRegistry.ts, item
// `keys.registry`); `discardEarlier` – the cleanup at the first start of an installation – deletes what an earlier one
// left, and from then on an item nobody registered reads as nothing (the keychain keeps items over deleting the app and cannot
// list them).
// r13-rb1 (Robin N191; R6-E4, R6-E6): the prefix is neutral and fixed (`keys.`, never from APP_FILE); until 1.0 it was
// `boardy-keys.` (legacyNames.ts). The probe app under the same bundle id left items there – `discardEarlier` also reads that old
// registry once and deletes what it names, the known old names and the old registry itself (no move: 1.0 is installed fresh).
// R13-RB1-B2: 1.0 installed over the probe app without deleting it keeps the install marker, so `discardEarlier` never runs –
// `discardLegacy` clears the old registry's items at every start until it is gone (one read).

import * as SecureStore from 'expo-secure-store';

import { LEGACY_KEY_ITEM_PREFIX, LEGACY_KEY_REGISTRY_ITEM } from '@/core/domain/legacyNames';
import { KEY_ID_RE, type WorkspaceKey } from '@/core/sync/aesGcm';
import { base64Decode, base64Encode } from '@/core/sync/bytes';
import { readChunkedSecret, removeChunkedSecret, type SecretSlots, writeChunkedSecret } from '@/core/sync/chunkedSecret';
import { discardRegistry, registeredSlots } from '@/core/sync/keyRegistry';

import { recoverySecretName, SECRET_CONNECTION, type SyncKeyStore } from './types';

/** Stored name (S-E4, tests/unit/storedNames.test.ts); r13-rb1: neutral and fixed. */
export const KEY_ITEM_PREFIX = 'keys.';
/** r13-sic1: the registry of this installation's items (stored name, S-E4; never a workspace id). */
export const KEY_REGISTRY_ITEM = `${KEY_ITEM_PREFIX}registry`;
const itemName = (workspaceId: string, prefix = KEY_ITEM_PREFIX) => `${prefix}${workspaceId}`;
/** Item of another secret (stored name, S-E4). */
const secretItem = (name: string, prefix = KEY_ITEM_PREFIX) => `${prefix}secret.${name}`;
/** The items a workspace and the connection use under `prefix` (the names an installation knows without a registry). */
const knownItems = (workspaceIds: readonly string[], prefix = KEY_ITEM_PREFIX) => [
  secretItem(SECRET_CONNECTION, prefix),
  ...workspaceIds.flatMap((ws) => [itemName(ws, prefix), secretItem(recoverySecretName(ws), prefix)]),
];
const OPTIONS: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY };

/** The secure store itself, without a registry. */
const RAW: SecretSlots = {
  get: async (name) => (await SecureStore.getItemAsync(name, OPTIONS)) ?? undefined,
  set: (name, value) => SecureStore.setItemAsync(name, value, OPTIONS),
  remove: (name) => SecureStore.deleteItemAsync(name, OPTIONS),
};

/** The secure store as the chunk helper sees it, through the registry of this installation. */
const SLOTS = registeredSlots(RAW, KEY_REGISTRY_ITEM);

export const syncKeyStore: SyncKeyStore = {
  async get(workspaceId) {
    const raw = await SLOTS.get(itemName(workspaceId));
    if (!raw) return undefined;
    try {
      const v = JSON.parse(raw) as { keyId?: unknown; key?: unknown };
      if (typeof v.keyId !== 'string' || !KEY_ID_RE.test(v.keyId) || typeof v.key !== 'string') return undefined;
      const key = base64Decode(v.key);
      return key ? ({ keyId: v.keyId, key } satisfies WorkspaceKey) : undefined;
    } catch {
      return undefined;
    }
  },
  async put(workspaceId, k) {
    await SLOTS.set(itemName(workspaceId), JSON.stringify({ keyId: k.keyId, key: base64Encode(k.key) }));
  },
  async remove(workspaceId) {
    await SLOTS.remove(itemName(workspaceId));
  },
  getSecret: (name) => readChunkedSecret(SLOTS, secretItem(name)),
  putSecret: (name, value) => writeChunkedSecret(SLOTS, secretItem(name), value),
  removeSecret: (name) => removeChunkedSecret(SLOTS, secretItem(name)),
  async discardEarlier(workspaceIds) {
    // r13-rb1: first what an installation before 1.0 left under the old prefix, then this prefix's registry starts empty
    await discardRegistry(RAW, LEGACY_KEY_REGISTRY_ITEM, knownItems(workspaceIds, LEGACY_KEY_ITEM_PREFIX));
    await SLOTS.restart(knownItems(workspaceIds));
  },
  async discardLegacy() {
    // R13-RB1-B2: every start, only while the old registry is there (1.0 over the probe app: the install marker stays)
    if ((await RAW.get(LEGACY_KEY_REGISTRY_ITEM)) === undefined) return;
    await discardRegistry(RAW, LEGACY_KEY_REGISTRY_ITEM);
  },
};
