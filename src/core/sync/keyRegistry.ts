// The key store entries of this installation (r13-sic1 requirement 4, P-SIC1-3, G6). The iOS keychain keeps its items when the
// app is deleted (from knowledge, not verified) and cannot list them – a new installation could not name, let alone delete, a
// data key a former one stored under its workspace id. So the store keeps a registry item with the names it wrote:
// - Before the first restart (installations that never ran it, the web) nothing changes: no registry, every item reads as before.
// - restart(known) – the cleanup at the first start of an installation – deletes every registered item and the `known` ones (the
//   connection, the bound workspace's items), then writes an empty registry.
// - From then on an item whose name is not registered reads as nothing: whatever an earlier installation left under a name
//   nobody could name stays unreadable. Every write registers its name first (a crash between the two leaves a registered name
//   without a value – harmless – never a value without a name); removing a head takes its name out. Parts of a chunked secret
//   (`<name>.part<i>`) count under their head's name.
// - discardRegistry (r13-rb1): the registry of an old prefix is read once, everything it names goes, then the registry itself.
// Pure TypeScript over the platform's three slot functions (SecretSlots); the registry's own writes run one after another.

import { removeChunkedSecret, type SecretSlots } from './chunkedSecret';

export interface RegisteredSlots extends SecretSlots {
  /** Deletes every registered item and the `known` ones, then starts an empty registry (only this installation's items count). */
  restart(known: readonly string[]): Promise<void>;
}

const PART = /\.part\d+$/;
const headOf = (name: string) => name.replace(PART, '');

/** The registry's names; anything unreadable is an empty registry (nothing of before counts – G6 errs on that side). */
function parseRegistry(raw: string | undefined): Set<string> | null {
  if (raw === undefined) return null;
  try {
    const v = JSON.parse(raw) as { names?: unknown };
    return new Set(Array.isArray(v.names) ? v.names.filter((n): n is string => typeof n === 'string') : []);
  } catch {
    return new Set();
  }
}

/**
 * r13-rb1 (R6-E6): the end of a registry under a name no longer used – the items an installation before 1.0 wrote under the old
 * prefix (legacyNames.ts). Reads that registry once over the bare `slots`, deletes every item it names and the `known` ones (parts
 * of chunked secrets too), then the registry itself. Without it only the `known` names go – no error, nothing else touched.
 */
export async function discardRegistry(slots: SecretSlots, registryName: string, known: readonly string[] = []): Promise<void> {
  const raw = await slots.get(registryName);
  for (const name of new Set([...(parseRegistry(raw) ?? []), ...known])) await removeChunkedSecret(slots, name);
  if (raw !== undefined) await slots.remove(registryName);
}

/** `slots` with the registry `registryName` (a name no other item can have). */
export function registeredSlots(slots: SecretSlots, registryName: string): RegisteredSlots {
  let cached: Set<string> | null | undefined;
  let chain: Promise<unknown> = Promise.resolve();

  const read = async (): Promise<Set<string> | null> => {
    if (cached === undefined) cached = parseRegistry(await slots.get(registryName));
    return cached;
  };
  const write = async (names: Set<string>): Promise<void> => {
    await slots.set(registryName, JSON.stringify({ v: 1, names: [...names].sort() }));
    cached = names;
  };
  /** The registry's changes one after another (two writes must not lose each other's name). */
  const serial = <T>(fn: () => Promise<T>): Promise<T> => {
    const run = chain.then(fn, fn);
    chain = run.catch(() => undefined);
    return run;
  };

  return {
    async get(name) {
      const names = await read();
      if (names && !names.has(headOf(name))) return undefined;
      return slots.get(name);
    },
    set: (name, value) =>
      serial(async () => {
        const names = await read();
        const head = headOf(name);
        if (names && !names.has(head)) await write(new Set([...names, head]));
        await slots.set(name, value);
      }),
    remove: (name) =>
      serial(async () => {
        await slots.remove(name);
        const names = await read();
        if (names?.has(name) && !PART.test(name)) {
          const next = new Set(names);
          next.delete(name);
          await write(next);
        }
      }),
    restart: (known) =>
      serial(async () => {
        cached = undefined;
        const names = await read();
        for (const name of new Set([...(names ?? []), ...known])) await removeChunkedSecret(slots, name);
        await write(new Set());
      }),
  };
}
