// The registry of this installation's key store entries (r13-sic1 requirement 4, P-SIC1-3, G6): a keychain that keeps everything
// over deleting the app and cannot list its items – after the first start's cleanup nothing of an earlier installation reads,
// not even under a name the new installation could not know; before it, nothing changes.
// r13-rb1 (Robin N191; R6-E6): the native prefix is neutral (`keys.`); a probe app before 1.0 left items under `boardy-keys.`
// with its own registry. The first start reads that old registry once and deletes what it names, the known old names and the old
// registry itself (discardRegistry; natively keyStore.discardEarlier over a stand-in of expo-secure-store).

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { LEGACY_KEY_ITEM_PREFIX, LEGACY_KEY_REGISTRY_ITEM } from '../../src/core/domain/legacyNames';
import { readChunkedSecret, type SecretSlots, writeChunkedSecret } from '../../src/core/sync/chunkedSecret';
import { discardRegistry, registeredSlots } from '../../src/core/sync/keyRegistry';
import { KEY_ITEM_PREFIX, KEY_REGISTRY_ITEM } from '../../src/platform/sync/keyStore';
import type { SyncKeyStore } from '../../src/platform/sync/types';

/** The device's keychain behind the stand-in of expo-secure-store (kept over every „installation“ of the app). */
const mockKeychain = vi.hoisted(() => new Map<string, string>());
vi.mock('expo-secure-store', () => ({
  AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 0,
  getItemAsync: async (name: string) => mockKeychain.get(name) ?? null,
  setItemAsync: async (name: string, value: string) => void mockKeychain.set(name, value),
  deleteItemAsync: async (name: string) => void mockKeychain.delete(name),
}));

const P = KEY_ITEM_PREFIX;
const REGISTRY = KEY_REGISTRY_ITEM;
const OLD = LEGACY_KEY_ITEM_PREFIX;

/** A keychain that keeps every item, whatever happens to the app. */
function keychain(items = new Map<string, string>()): SecretSlots & { items: Map<string, string> } {
  return {
    items,
    get: async (name) => items.get(name),
    set: async (name, value) => void items.set(name, value),
    remove: async (name) => void items.delete(name),
  };
}

describe('key registry (r13-sic1)', () => {
  it('without a restart nothing changes: every item reads, writes create no registry', async () => {
    const chain = keychain();
    chain.items.set(`${P}ws-old`, 'old key');
    const slots = registeredSlots(chain, REGISTRY);
    expect(await slots.get(`${P}ws-old`)).toBe('old key');
    await slots.set(`${P}ws-a`, 'key a');
    expect(await slots.get(`${P}ws-a`)).toBe('key a');
    expect(chain.items.has(REGISTRY)).toBe(false);
  });

  it('restart deletes the registered and the known items (chunk parts too) and starts an empty registry', async () => {
    const chain = keychain();
    const slots = registeredSlots(chain, REGISTRY);
    await slots.restart([]);
    await slots.set(`${P}ws-a`, 'key a');
    await writeChunkedSecret(slots, `${P}secret.connection`, 'x'.repeat(4000));
    expect(chain.items.has(`${P}secret.connection.part2`)).toBe(true);
    expect(JSON.parse(chain.items.get(REGISTRY)!).names).toEqual([`${P}secret.connection`, `${P}ws-a`]);
    chain.items.set(`${P}secret.recovery.ws-b`, 'code b'); // known from the bound workspace, never registered
    await slots.restart([`${P}secret.recovery.ws-b`]);
    expect([...chain.items.keys()]).toEqual([REGISTRY]);
    expect(JSON.parse(chain.items.get(REGISTRY)!).names).toEqual([]);
  });

  it('a new installation over a keychain that kept everything: nothing of the earlier one reads, not even unnamed items', async () => {
    const chain = keychain();
    chain.items.set(`${P}ws-pre`, 'from a build before the registry');
    const first = registeredSlots(chain, REGISTRY);
    await first.restart([]);
    await first.set(`${P}ws-a`, 'key a');
    await writeChunkedSecret(first, `${P}secret.recovery.ws-a`, 'CODE-A');
    expect(await readChunkedSecret(first, `${P}secret.recovery.ws-a`)).toBe('CODE-A');
    expect(await first.get(`${P}ws-pre`)).toBeUndefined(); // unregistered: unreadable after the restart

    // the app deleted and installed again: the keychain kept every item, the new installation knows no workspace
    const second = registeredSlots(chain, REGISTRY);
    await second.restart([]);
    expect(await second.get(`${P}ws-a`)).toBeUndefined();
    expect(await readChunkedSecret(second, `${P}secret.recovery.ws-a`)).toBeUndefined();
    expect(await second.get(`${P}ws-pre`)).toBeUndefined();
    expect(chain.items.has(`${P}ws-a`)).toBe(false);
    // what this installation writes reads again
    await second.set(`${P}ws-a`, 'key a, joined again');
    expect(await second.get(`${P}ws-a`)).toBe('key a, joined again');
  });

  it('removing takes the name out; writes at the same time lose no name; an unreadable registry lets nothing through', async () => {
    const chain = keychain();
    const slots = registeredSlots(chain, REGISTRY);
    await slots.restart([]);
    await Promise.all([slots.set(`${P}ws-a`, 'a'), slots.set(`${P}ws-b`, 'b'), slots.set(`${P}ws-c`, 'c')]);
    expect(JSON.parse(chain.items.get(REGISTRY)!).names).toEqual([`${P}ws-a`, `${P}ws-b`, `${P}ws-c`]);
    await slots.remove(`${P}ws-b`);
    expect(JSON.parse(chain.items.get(REGISTRY)!).names).toEqual([`${P}ws-a`, `${P}ws-c`]);
    chain.items.set(REGISTRY, '{not json');
    expect(await registeredSlots(chain, REGISTRY).get(`${P}ws-a`)).toBeUndefined();
  });
});

/** What a probe app before 1.0 left: its registry under the old prefix with a data key, a recovery key and a chunked connection. */
async function probeAppLeftovers(chain: SecretSlots): Promise<void> {
  const before = registeredSlots(chain, LEGACY_KEY_REGISTRY_ITEM);
  await before.restart([]);
  await before.set(`${OLD}ws-probe`, '{"keyId":"0123456789abcdef","key":"AAAA"}');
  await writeChunkedSecret(before, `${OLD}secret.recovery.ws-probe`, 'ABCD-EFGH');
  await writeChunkedSecret(before, `${OLD}secret.connection`, 'x'.repeat(4000));
}

const under = (items: Map<string, string>, prefix: string) => [...items.keys()].filter((k) => k.startsWith(prefix)).sort();

describe('r13-rb1: the old prefix of the probe app (discardRegistry)', () => {
  it('the old registry is read once: every item it names goes, with the parts of a chunked secret, then the registry itself', async () => {
    const chain = keychain();
    await probeAppLeftovers(chain);
    expect(under(chain.items, OLD)).toEqual([
      `${OLD}registry`,
      `${OLD}secret.connection`,
      `${OLD}secret.connection.part1`,
      `${OLD}secret.connection.part2`,
      `${OLD}secret.connection.part3`,
      `${OLD}secret.recovery.ws-probe`,
      `${OLD}ws-probe`,
    ]);
    chain.items.set(`${P}ws-new`, 'an item of today stays');
    await discardRegistry(chain, LEGACY_KEY_REGISTRY_ITEM);
    expect(under(chain.items, OLD)).toEqual([]);
    expect([...chain.items.keys()]).toEqual([`${P}ws-new`]);
  });

  it('without the old registry: no error; only the known old names go, nothing else is touched', async () => {
    const chain = keychain();
    await expect(discardRegistry(chain, LEGACY_KEY_REGISTRY_ITEM)).resolves.toBeUndefined();
    expect(chain.items.size).toBe(0);
    // a build before the registry (r13-sic1) wrote no registry: the names this installation knows still go
    chain.items.set(`${OLD}secret.connection`, '{"provider":"webdav"}');
    chain.items.set(`${OLD}ws-bound`, 'key of the bound workspace');
    chain.items.set(`${P}ws-new`, 'an item of today stays');
    await discardRegistry(chain, LEGACY_KEY_REGISTRY_ITEM, [`${OLD}secret.connection`, `${OLD}ws-bound`]);
    expect([...chain.items.keys()]).toEqual([`${P}ws-new`]);
  });
});

describe('r13-rb1: natively the first start of 1.0 cleans the old prefix (keyStore.discardEarlier over expo-secure-store)', () => {
  /** One installation of the app: the module fresh (its registry cache too), the keychain stays. */
  async function installation(): Promise<SyncKeyStore> {
    vi.resetModules();
    return (await import('../../src/platform/sync/keyStore')).syncKeyStore;
  }

  beforeEach(() => {
    mockKeychain.clear();
  });

  it('after the first start 0 items under the old prefix; what 1.0 writes lies under the new one and reads', async () => {
    await probeAppLeftovers(keychain(mockKeychain));
    expect(under(mockKeychain, OLD)).toHaveLength(7);
    const keys = await installation();
    await keys.discardEarlier!([]);
    expect(under(mockKeychain, OLD)).toEqual([]);
    expect([...mockKeychain.keys()]).toEqual([REGISTRY]);
    // nothing of the probe app reads under the new names either
    expect(await keys.get('ws-probe')).toBeUndefined();
    expect(await keys.getSecret('connection')).toBeUndefined();
    // 1.0 writes and reads under `keys.`
    await keys.put('ws-1', { keyId: '0123456789abcdef', key: new Uint8Array(32).fill(7) });
    await keys.putSecret('recovery.ws-1', 'CODE-1');
    expect(await keys.get('ws-1')).toMatchObject({ keyId: '0123456789abcdef' });
    expect(await keys.getSecret('recovery.ws-1')).toBe('CODE-1');
    expect([...mockKeychain.keys()].sort()).toEqual([REGISTRY, `${P}secret.recovery.ws-1`, `${P}ws-1`]);
    expect(under(mockKeychain, OLD)).toEqual([]);
  });

  it('R13-RB1-B2: 1.0 over the probe app (the install marker kept, no first start): discardLegacy clears the old prefix at a start, then only reads', async () => {
    await probeAppLeftovers(keychain(mockKeychain));
    mockKeychain.set(`${P}ws-1`, 'an item of 1.0 stays');
    const keys = await installation();
    await keys.discardLegacy!();
    expect(under(mockKeychain, OLD)).toEqual([]);
    expect([...mockKeychain.keys()]).toEqual([`${P}ws-1`]);
    // the next start: nothing old left – one read, nothing deleted
    await expect((await installation()).discardLegacy!()).resolves.toBeUndefined();
    expect([...mockKeychain.keys()]).toEqual([`${P}ws-1`]);
  });

  it('without anything old: no error, an empty registry under the new prefix; a bound workspace’s old items go by name', async () => {
    const keys = await installation();
    await expect(keys.discardEarlier!([])).resolves.toBeUndefined();
    expect([...mockKeychain.keys()]).toEqual([REGISTRY]);
    // restored from a backup: the database names the bound workspace – its old items go without a registry
    mockKeychain.clear();
    mockKeychain.set(`${OLD}ws-b`, 'old key');
    mockKeychain.set(`${OLD}secret.recovery.ws-b`, 'old code');
    await (await installation()).discardEarlier!(['ws-b']);
    expect(under(mockKeychain, OLD)).toEqual([]);
  });
});
