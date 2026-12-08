// Media on the device (r13-s6, ADR 0016): `./assetStore` and `./imageProcess` are resolved per platform by Metro (`.web.ts` in the
// web, the plain file natively).
//   assetStore.put/get/has/remove/inventory – the bytes of a medium (web IndexedDB ASSET_DB_NAME, native files)
//   assetUrl(id, variant)                    – address for the reader (web `blob:`, native `file://`), undefined = not on this device
//   releaseAssetUrls(keep)                   – r13-sr1: frees the web's `blob:` addresses of media not in `keep` (after an import)
//   processImage(input), canProcessImages    – the stored image and its preview by the rules of src/core/media/imageRules.ts
//   decodeImage(input), canDecodeAhead       – r13-g15: the size right away (web: the bitmap handed on to processImage)
//   shownImageUrl(input, decoded)            – r13-g15: a placeholder's picture (web: the decoded file drawn small)
//   makePreview(bytes, mime)                 – the preview of a stored image an import brought
//   pickImages()                             – the system's file dialog for images

export { assetStore, assetUrl, releaseAssetUrls } from './assetStore';
export { canDecodeAhead, canProcessImages, decodeImage, makePreview, pickImages, processImage, shownImageUrl } from './imageProcess';
export * from './types';
