// The Shoji folder module (r13-sic1), iOS only: the sync folder from the Files app (picker, bookmark, coordinated reads and writes;
// Swift in ./ios). Loaded on first use only – the switch „iCloud-Ordner“ off never loads it (R3-E4, G3) – and absent on the web, on
// Android and in a build without the module (fallback b of R3-E4: the app says „nicht verfügbar“). The contract (calls, answers,
// error codes, queues, the 10 s limit) is FolderPort in src/core/sync/folderStore.ts; the store over it is folderTransport there.

import { requireOptionalNativeModule } from 'expo';

import type { FolderPort } from '@/core/sync/folderStore';

export type { FolderConflictVersion, FolderEntry, FolderErrorCode, FolderFile, FolderInfo, FolderPort, FolderWriteMode } from '@/core/sync/folderStore';

let loaded: FolderPort | null | undefined;

/** The native module, null where it is not built in; asked once, on first use. */
export function loadShojiFolder(): FolderPort | null {
  if (loaded === undefined) loaded = requireOptionalNativeModule<FolderPort>('ShojiFolder');
  return loaded;
}
