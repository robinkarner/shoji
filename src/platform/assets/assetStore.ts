// Media bytes on iOS/Android (r13-s6 requirement 2): files under the documents folder – `assets/<id>.<ending>` for the stored
// image, `previews/<id>.<ending>` for its preview – over the File/Paths API of expo-file-system (like the backups), never as
// SQLite BLOBs (DMG-16). The module is loaded on first use: if it is missing in a native build, only media fail, not the start.
// A file is opened directly by its name (R13-S6-B5): the stored types are JPEG and PNG, so at most two names are tried – no
// listing of a folder with hundreds of pictures per lookup. The web takes assetStore.web.ts.

import type { Id } from '@/core/domain/types';
import { extensionOf, mimeOfExtension } from '@/core/media/assets';

import type { AssetByteStore, AssetVariant, StoredBytes, StoredEntry } from './types';

type FileSystemModule = typeof import('expo-file-system');

let mod: FileSystemModule | undefined;

function fileSystem(): FileSystemModule {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  if (!mod) mod = require('expo-file-system') as FileSystemModule;
  return mod;
}

const FOLDER: Readonly<Record<AssetVariant, string>> = { full: 'assets', preview: 'previews' };

/** Endings a stored file may have, the common first (imageRules stores JPEG or PNG). */
const ENDINGS = ['jpg', 'png', 'webp', 'gif'] as const;

/** Ending of the last file found per medium and variant (the next lookup tries it first). */
const known = new Map<string, string>();

function folder(variant: AssetVariant) {
  const { Directory, Paths } = fileSystem();
  const dir = new Directory(Paths.document, FOLDER[variant]);
  if (!dir.exists) dir.create({ idempotent: true, intermediates: true });
  return dir;
}

/** The file of a medium in a variant: opened by name, its ending tried from the known one, then JPEG, PNG and the others. */
function findFile(id: Id, variant: AssetVariant) {
  const { File } = fileSystem();
  const dir = folder(variant);
  const key = `${variant}:${id}`;
  const first = known.get(key);
  for (const ext of first ? [first, ...ENDINGS.filter((e) => e !== first)] : ENDINGS) {
    const file = new File(dir, `${id}.${ext}`);
    if (file.exists) {
      known.set(key, ext);
      return file;
    }
  }
  known.delete(key);
  return undefined;
}

/** `file://` address of a stored medium (the reader shows it), or undefined when this device does not have it. */
export async function assetUrl(id: Id, variant: AssetVariant): Promise<string | undefined> {
  return findFile(id, variant)?.uri;
}

/** r13-sr1 requirement 3: a `file://` address holds no bytes in memory – nothing to free here (the web frees its `blob:` ones). */
export function releaseAssetUrls(_keep: ReadonlySet<Id>): number {
  return 0;
}

export const assetStore: AssetByteStore = {
  async put(id, variant, bytes, mime) {
    const { File } = fileSystem();
    const ext = extensionOf(mime);
    const target = new File(folder(variant), `${id}.${ext}`);
    if (target.exists) return; // the id is the hash of the bytes: the same file is already there
    const temp = new File(folder(variant), `${id}.tmp`);
    if (temp.exists) temp.delete();
    temp.write(bytes);
    await temp.move(target);
    known.set(`${variant}:${id}`, ext);
  },
  async get(id, variant): Promise<StoredBytes | undefined> {
    const file = findFile(id, variant);
    if (!file) return undefined;
    const ext = file.name.slice(file.name.lastIndexOf('.') + 1);
    return { bytes: await file.bytes(), mime: mimeOfExtension(ext) ?? 'application/octet-stream' };
  },
  async has(id, variant) {
    return findFile(id, variant) !== undefined;
  },
  async remove(id) {
    for (const variant of ['full', 'preview'] as const) findFile(id, variant)?.delete();
  },
  async inventory() {
    const { File } = fileSystem();
    const out: StoredEntry[] = [];
    for (const variant of ['full', 'preview'] as const) {
      for (const entry of folder(variant).list()) {
        if (!(entry instanceof File) || entry.name.endsWith('.tmp')) continue;
        const id = entry.name.slice(0, entry.name.lastIndexOf('.'));
        out.push({ id, variant, size: entry.size ?? undefined });
      }
    }
    return out;
  },
};
