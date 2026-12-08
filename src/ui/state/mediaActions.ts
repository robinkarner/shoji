// Media in the app (r13-s6, ADR 0016): the glue between the store, the core (src/core/media/) and the platform
// (src/platform/assets/).
// - Adding images (requirements 2 and 3): an input (pasted, dropped, picked, imported) is made smaller by the platform, its bytes
//   go into the byte store (web IndexedDB ASSET_DB_NAME, never the main database), its record into the repository through the
//   write chain (no undo entry: a medium is content addressed and stays until its cleanup); the caller puts the Markdown link into
//   the text or an image card on the pinboard – that is the undoable action. The same picture twice is one medium.
// - Showing (requirements 4 and 5): the address of a variant for a reader – this device's bytes, else fetched from the sync
//   target (mediaRemote.ts), else none („Bild fehlt auf diesem Gerät“).
// - `data:` images and pictures of an import become media (requirements 3 and 7).
// - Cleanup and storage (requirement 8).

import { planAssetCleanup, assetIdsMentioned, parseOrphanMarks } from '@/core/media/cleanup';
import { altFromFileName, assetIdOf, assetLink, dataImagesIn, replaceDataImages } from '@/core/media/assets';
import { folderImageRefs, replaceFolderImages } from '@/core/media/folderImages';
import { collectPackageBytes, type PackageBytes } from '@/core/media/packageBytes';
import { base64Decode } from '@/core/sync/bytes';
import type { Asset, AssetSource, Id } from '@/core/domain/types';
import type { AssetFile, ImportSource } from '@/core/exchange/importPackage';
import { folderImagesInUse } from '@/core/exchange/importModes';
import { checkImageInput } from '@/core/media/imageRules';
import { assetStore, assetUrl, canDecodeAhead, canProcessImages, decodeImage, type ImageSourceInput, makePreview, pickImages, processImage, releaseAssetUrls, shownImageUrl } from '@/platform/assets';
import type { AssetVariant, DecodedImage } from '@/platform/assets/types';
import { persistStorage } from '@/platform/sync/http';

import { getRepository, undoEntriesJson, useAppStore } from './appStore';
import { assetBytesArrived, fetchRemoteAsset, hasRemoteAssets } from './mediaRemote';

export { canDecodeAhead, canProcessImages, decodeImage, pickImages, shownImageUrl };

/** One image made into a medium: its record and the link to put into a text. */
export interface AddedImage {
  asset: Asset;
  link: string;
}

let persistAsked = false;

/** Web: the first medium asks the browser to keep the storage (navigator.storage.persist, requirement 8) – media are not easy to bring back. */
function askPersist(): void {
  if (persistAsked) return;
  persistAsked = true;
  void persistStorage().catch(() => undefined);
}

/** File name of an input for its text alternative and its origin. */
const nameOf = (input: ImageSourceInput) => input.name;

/**
 * Why an input is refused before anything is decoded (r13-g15: a refused file gets no placeholder) – by what is known of its size
 * and type; undefined = it may be tried (decoding and processImage decide the rest).
 */
export function imageInputRefusal(input: ImageSourceInput): string | undefined {
  const size = 'blob' in input ? input.blob.size : 'bytes' in input ? input.bytes.byteLength : (input.size ?? 0);
  const mime = 'blob' in input ? input.blob.type : (input.mime ?? '');
  return checkImageInput(size, mime)?.message;
}

/**
 * One input → a medium (bytes stored, record written) and its link; or the German reason it was refused. `decoded` (r13-g15): the
 * input decoded ahead (decodeImage), handed on so it is not decoded twice.
 */
export async function addImage(input: ImageSourceInput, source: AssetSource, decoded?: DecodedImage): Promise<AddedImage | { refused: string }> {
  askPersist();
  const processed = await processImage(input, decoded);
  if ('reason' in processed) return { refused: processed.message };
  const { stored, preview, original } = processed;
  const id = assetIdOf(stored.bytes);
  await assetStore.put(id, 'full', stored.bytes, stored.mime);
  if (preview) await assetStore.put(id, 'preview', preview.bytes, preview.mime);
  const known = useAppStore.getState().assets.get(id) ?? (await getRepository().assets.get(id));
  const now = Date.now();
  const name = nameOf(input);
  const asset: Asset = known ?? {
    id,
    kind: 'image',
    mime: stored.mime,
    bytes: stored.bytes.byteLength,
    width: stored.width,
    height: stored.height,
    ...(preview ? { preview: { mime: preview.mime, bytes: preview.bytes.byteLength, width: preview.width, height: preview.height } } : {}),
    origin: { source, ...(name ? { name } : {}), originalBytes: original.bytes, ...(original.mime ? { originalMime: original.mime } : {}) },
    createdAt: now,
    updatedAt: now,
  };
  if (!known) await useAppStore.getState().putAssets([asset]);
  assetBytesArrived([id]);
  return { asset, link: assetLink(id, asset.mime, altFromFileName(name)) };
}

/** Several inputs in order; refused ones are named in one toast. The media that were added. */
export async function addImageAssets(inputs: readonly ImageSourceInput[], source: AssetSource): Promise<AddedImage[]> {
  const added: AddedImage[] = [];
  const refused: string[] = [];
  for (const input of inputs) {
    try {
      const out = await addImage(input, source);
      if ('refused' in out) refused.push(out.refused);
      else added.push(out);
    } catch {
      refused.push('Bild konnte nicht gespeichert werden');
    }
  }
  if (refused.length) useAppStore.getState().showToast([...new Set(refused)].join(' · '));
  return added;
}

/** Several inputs in order; the links of those that were added (the editor puts them in at its selection). */
export async function addImages(inputs: readonly ImageSourceInput[], source: AssetSource): Promise<string[]> {
  return (await addImageAssets(inputs, source)).map((a) => a.link);
}

// --- Showing ------------------------------------------------------------------------------------------------------------

/**
 * The address of a medium for a reader (requirements 4 and 5): `want` 'preview' (a card, the pinboard – the preview, or the stored
 * image of one without a preview) or 'full' (the reader of a document). This device's bytes first; a preview missing here falls
 * back to the stored image here; else the variant is fetched from the sync target (the stored image is fetched only when opened).
 * undefined = this device does not have it and cannot get it now.
 */
export async function assetUrlFor(id: Id, want: AssetVariant): Promise<string | undefined> {
  const record = useAppStore.getState().assets.get(id);
  const variant: AssetVariant = want === 'preview' && record?.preview ? 'preview' : 'full';
  const here = await assetUrl(id, variant);
  if (here) return here;
  if (variant === 'preview') {
    const full = await assetUrl(id, 'full');
    if (full) return full;
  }
  if (!record) return undefined;
  const mime = variant === 'preview' ? (record.preview?.mime ?? record.mime) : record.mime;
  return (await fetchRemoteAsset(id, variant, mime)) ? assetUrl(id, variant) : undefined;
}

// --- data: images and imports ------------------------------------------------------------------------------------------

/**
 * `data:` images of a text made media (requirement 3: they never stand in a saved text – they would put the bytes into the log
 * and over the text limit): each becomes the app's link; one that cannot be made a medium is dropped with a note. The text as it
 * is when it holds none.
 */
export async function dataImagesToMedia(markdown: string, source: AssetSource): Promise<{ markdown: string; added: number; dropped: number }> {
  const hits = dataImagesIn(markdown);
  if (hits.length === 0) return { markdown, added: 0, dropped: 0 };
  const links: (string | undefined)[] = [];
  for (const hit of hits) {
    const bytes = base64Decode(hit.base64);
    const out = bytes ? await addImage({ bytes, mime: hit.mime }, source).catch(() => undefined) : undefined;
    links.push(out && 'link' in out ? assetLink(out.asset.id, out.asset.mime, hit.alt || 'Bild') : undefined);
  }
  return {
    markdown: replaceDataImages(markdown, hits, (_h, i) => links[i] ?? ''),
    added: links.filter(Boolean).length,
    dropped: links.filter((l) => !l).length,
  };
}

/** The stored bytes of a package's media into this device's store, each with a preview made anew (requirement 7). */
async function storePackageMedia(files: readonly AssetFile[], records: readonly Asset[]): Promise<void> {
  const byId = new Map(records.map((a) => [a.id, a] as const));
  const arrived: Id[] = [];
  for (const f of files) {
    if (!byId.has(f.id) || (await assetStore.has(f.id, 'full'))) continue;
    await assetStore.put(f.id, 'full', f.bytes, f.mime);
    if (byId.get(f.id)?.preview && !(await assetStore.has(f.id, 'preview'))) {
      const preview = await makePreview(f.bytes, f.mime);
      if (preview) await assetStore.put(f.id, 'preview', preview.bytes, preview.mime);
    }
    arrived.push(f.id);
  }
  if (arrived.length) askPersist();
  assetBytesArrived(arrived);
}

/**
 * Before an import is planned (requirement 7): a package's media files into the byte store (their records come with daten.json);
 * a Markdown folder's pictures the notes point at made media and their references replaced by the app's links; `data:` images of
 * every imported text made media. The source with the texts that now point at media; refused pictures stay as their text.
 */
export async function prepareImportMedia(source: ImportSource): Promise<ImportSource> {
  if (source.kind === 'package') await storePackageMedia(source.assetFiles, source.bundle.assets);
  if (source.kind === 'markdown') {
    const { plan } = source;
    const used = new Set(folderImagesInUse(plan));
    const linkOf = new Map<string, { id: Id; mime: string }>();
    for (const file of plan.imageFiles) {
      // SVG is refused by the processing (the summary said so): its reference stays as it is
      if (!used.has(file.path) || /\.svg$/i.test(file.path)) continue;
      const mime = mimeOfPath(file.path);
      const out = await addImage({ bytes: file.bytes, mime, name: file.path.slice(file.path.lastIndexOf('/') + 1) }, 'import').catch(() => undefined);
      if (out && 'asset' in out) linkOf.set(file.path, { id: out.asset.id, mime: out.asset.mime });
    }
    const paths = plan.imageFiles.map((f) => f.path);
    const documents = [];
    for (const [i, doc] of plan.documents.entries()) {
      const refs = folderImageRefs(doc.markdown, plan.documentPaths[i] ?? '', paths);
      let markdown = replaceFolderImages(doc.markdown, refs, (ref) => {
        const hit = linkOf.get(ref.path);
        return hit ? assetLink(hit.id, hit.mime, ref.alt || altFromFileName(ref.path.slice(ref.path.lastIndexOf('/') + 1))) : undefined;
      });
      markdown = (await dataImagesToMedia(markdown, 'import')).markdown;
      documents.push({ ...doc, markdown });
    }
    return { ...source, plan: { ...plan, documents } };
  }
  if (source.kind === 'package' || source.kind === 'backup') {
    if (!source.bundle.documents.some((d) => d.markdown.includes('data:image/'))) return source;
    const documents = [];
    for (const d of source.bundle.documents) documents.push({ ...d, markdown: (await dataImagesToMedia(d.markdown, 'import')).markdown });
    return { ...source, bundle: { ...source.bundle, documents } };
  }
  return source;
}

const MIME_OF_ENDING: Readonly<Record<string, string>> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  bmp: 'image/bmp',
  heic: 'image/heic',
  heif: 'image/heif',
  tif: 'image/tiff',
  tiff: 'image/tiff',
  svg: 'image/svg+xml',
};

/** The type of a picture in a folder by its ending (the processing refuses what it cannot decode, SVG with its own note). */
function mimeOfPath(path: string): string {
  return MIME_OF_ENDING[path.slice(path.lastIndexOf('.') + 1).toLowerCase()] ?? '';
}

/**
 * The stored bytes of the media for an export (requirement 7): those this device has, and – on a device that syncs – the stored
 * images only the target holds, fetched first (R13-S6-B7; `onFetch` tells the progress). `reach` makes the way to the target
 * ready when one is needed (the caller may run a sync first: the way exists only after a run of this session); without it, the
 * way of this session if there is one. `remote`: a way to the target existed.
 */
export async function exportMediaBytes(
  assets: readonly Asset[],
  options: { onFetch?: (done: number, total: number) => void; reach?: () => Promise<boolean> } = {},
): Promise<PackageBytes & { remote: boolean }> {
  const reach = options.reach ?? (hasRemoteAssets() ? () => Promise.resolve(true) : undefined);
  // asked once, by the first fetch, shared by the parallel ones
  let way: Promise<boolean> | undefined;
  const out = await collectPackageBytes(assets, {
    read: async (id) => (await assetStore.get(id, 'full'))?.bytes,
    fetch: reach ? async (a) => (await (way ??= reach().catch(() => false))) && fetchRemoteAsset(a.id, 'full', a.mime) : undefined,
    onFetch: options.onFetch,
  });
  return { ...out, remote: way ? await way : false };
}

// --- Cleanup and storage (requirement 8) -------------------------------------------------------------------------------

/** Device-local flag of the cleanup: since when each unused medium was seen unused. */
export const MEDIA_ORPHAN_FLAG = 'media.orphanSince';

/** The media in use: a document's links (asset_refs), an image card, an undo or redo entry that names it. */
async function mediaInUse(): Promise<Set<Id>> {
  const used = new Set<Id>();
  for (const ref of await getRepository().assets.refs()) used.add(ref.assetId);
  for (const cards of useAppStore.getState().canvasCards.values()) for (const c of cards.values()) if (c.kind === 'image') used.add(c.refId);
  for (const json of undoEntriesJson()) for (const id of assetIdsMentioned(json)) used.add(id);
  return used;
}

/**
 * r13-sr1 requirement 3 (R13-S-REST e, ADR 0016 point 7): after an import (or a data set taken from the sync target) the `blob:`
 * addresses of media nothing uses any more are freed at once – their bytes stay for the cleanup's 30 days. The number freed.
 */
export async function releaseUnusedAssetUrls(): Promise<number> {
  if (!useAppStore.getState().ready) return 0;
  return releaseAssetUrls(await mediaInUse());
}

/**
 * One cleanup run (requirement 8): bytes of media unused for ASSET_ORPHAN_DAYS go from this device (the record and the files in
 * the sync target stay). Run a while after the start, when the undo log is loaded. The number of media removed.
 */
export async function cleanupMedia(now = Date.now()): Promise<number> {
  if (!useAppStore.getState().ready) return 0;
  const repo = getRepository();
  const stored = (await assetStore.inventory()).map((e) => e.id);
  if (stored.length === 0) return 0;
  const raw = await repo.readFlag(MEDIA_ORPHAN_FLAG);
  const plan = planAssetCleanup({ stored, used: await mediaInUse(), orphanSince: parseOrphanMarks(raw), now });
  for (const id of plan.remove) await assetStore.remove(id);
  const next = JSON.stringify(plan.orphanSince);
  if (next !== (raw || '{}')) await repo.writeFlag(MEDIA_ORPHAN_FLAG, next);
  return plan.remove.length;
}

/** Media on this device (Einstellungen › Daten): pictures and their bytes (stored image and preview), without reading a byte. */
export async function mediaUsage(): Promise<{ count: number; bytes: number }> {
  const assets = useAppStore.getState().assets;
  const ids = new Set<Id>();
  let bytes = 0;
  for (const e of await assetStore.inventory()) {
    ids.add(e.id);
    const record = assets.get(e.id);
    bytes += e.size ?? (e.variant === 'preview' ? (record?.preview?.bytes ?? 0) : (record?.bytes ?? 0));
  }
  return { count: ids.size, bytes };
}
