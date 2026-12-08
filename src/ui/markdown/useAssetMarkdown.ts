// Media in the reader (r13-s6 requirement 4): a document points at a medium with `![Beschreibung](assets/<id>.<ending>)`; the
// reader shows the text with each such target replaced by the address of the stored bytes (web `blob:`, native `file://`) –
// never stored, the saved text keeps the relative path. A reader on a card (the pinboard, R13-S6-B3) takes the 512-px preview, the
// details and the page the stored image; bytes this device lacks are fetched from the sync target (mediaActions.assetUrlFor).
// While the address is being looked up the image shows „Bild wird geladen …“, without bytes on this device „Bild fehlt auf diesem
// Gerät“ – a quiet placeholder in the image's place, never a broken image; when the bytes arrive later (a sync run, another
// device's upload) the picture takes its place. Addresses once found are kept for the page's life, so a reader mounted again
// shows the image in its first commit.

import { useEffect, useMemo, useState } from 'react';

import type { Id } from '@/core/domain/types';
import { assetIdsIn, resolveAssetLinks } from '@/core/media/assets';
import type { AssetVariant } from '@/platform/assets/types';
import { assetUrlFor } from '@/ui/state/mediaActions';
import { onAssetBytesArrived } from '@/ui/state/mediaRemote';
import type { Theme } from '@/ui/theme/useTheme';

import { TEXT_MISSING_IMAGE_RADIUS } from './markdownCorners';

/** Texts of the placeholder (German UI). */
export const ASSET_PLACEHOLDER_TEXT = { loading: 'Bild wird geladen …', missing: 'Bild fehlt auf diesem Gerät' } as const;

type PlaceholderKind = keyof typeof ASSET_PLACEHOLDER_TEXT;

/** Addresses found so far (variant:id → address); a medium without bytes on this device is not kept (it may arrive later). */
const found = new Map<string, string>();

const NONE: readonly Id[] = [];

const escapeXml = (s: string) => s.replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c] ?? c);

/**
 * The placeholder as an SVG data address in the theme's colours: a card of 480 × 120 with the text in the middle. Parentheses
 * are escaped too (encodeURIComponent keeps them, and they would end the Markdown link target).
 */
export function placeholderUrl(kind: PlaceholderKind, theme: Theme): string {
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="120" viewBox="0 0 480 120">` +
    `<rect x="0.5" y="0.5" width="479" height="119" rx="${TEXT_MISSING_IMAGE_RADIUS}" fill="${theme.c.surface2}" stroke="${theme.c.border}"/>` +
    `<text x="240" y="66" text-anchor="middle" font-family="Inter, system-ui, sans-serif" font-size="15" fill="${theme.c.muted}">${escapeXml(ASSET_PLACEHOLDER_TEXT[kind])}</text>` +
    `</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg).replace(/\(/g, '%28').replace(/\)/g, '%29')}`;
}

/** Does the text possibly point at a medium? (cheap test before parsing) */
const mayHoldAssets = (markdown: string) => markdown.includes('assets/sha256-');

const keyOf = (variant: AssetVariant, id: Id) => `${variant}:${id}`;

/**
 * r13-g15 (G15-E2): looks the address up ahead and keeps it, so a view mounted next (the image card taking its placeholder's place)
 * has it in its first commit. The address, or undefined when this device has no bytes for it.
 */
export async function warmAssetUrl(id: Id, variant: AssetVariant): Promise<string | undefined> {
  const key = keyOf(variant, id);
  const known = found.get(key);
  if (known) return known;
  const url = await assetUrlFor(id, variant).catch(() => undefined);
  if (url) found.set(key, url);
  return url;
}

/**
 * The address of one medium's variant for a view (an image card): undefined while looking, null without bytes here; it follows
 * an arrival of the bytes.
 */
export function useAssetUrl(id: Id, variant: AssetVariant): string | null | undefined {
  const [looked, setLooked] = useState<{ key: string; url: string | null } | undefined>(undefined);
  const key = keyOf(variant, id);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (found.has(key)) return;
    let alive = true;
    void assetUrlFor(id, variant)
      .catch(() => undefined)
      .then((url) => {
        if (url) found.set(key, url);
        if (alive) setLooked({ key, url: url ?? null });
      });
    return () => {
      alive = false;
    };
  }, [id, variant, key, attempt]);
  useEffect(() => {
    if (found.has(key)) return;
    return onAssetBytesArrived((arrived) => {
      if (arrived === 'all' || arrived.has(id)) setAttempt((n) => n + 1);
    });
  }, [id, key, looked]);
  return found.get(key) ?? (looked?.key === key ? looked.url : undefined);
}

/**
 * The text to show: links to media resolved to their addresses (or placeholders). A text without such links comes back as it is
 * – the same string, so the reader does not parse again.
 */
export function useAssetMarkdown(markdown: string, theme: Theme, variant: AssetVariant = 'full'): string {
  const ids = useMemo(() => (mayHoldAssets(markdown) ? assetIdsIn(markdown) : NONE), [markdown]);
  const key = ids.join(',');
  // id → address, or null when this device has no bytes for it; absent = still looking
  const [looked, setLooked] = useState<ReadonlyMap<Id, string | null>>(() => new Map());
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (ids.length === 0 || ids.every((id) => found.has(keyOf(variant, id)))) return;
    let alive = true;
    void Promise.all(ids.map(async (id) => [id, found.get(keyOf(variant, id)) ?? (await assetUrlFor(id, variant).catch(() => undefined)) ?? null] as const)).then((pairs) => {
      for (const [id, url] of pairs) if (url) found.set(keyOf(variant, id), url);
      if (alive) setLooked(new Map(pairs));
    });
    return () => {
      alive = false;
    };
    // the ids as one key: a new array with the same ids is no new lookup
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, variant, attempt]);
  // a picture missing here comes back when its bytes arrive (a sync run, a fetch from the target)
  const missing = ids.some((id) => looked.get(id) === null);
  useEffect(() => {
    if (!missing) return;
    return onAssetBytesArrived((arrived) => {
      if (arrived === 'all' || ids.some((id) => arrived.has(id))) setAttempt((n) => n + 1);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [missing, key]);
  return useMemo(() => {
    if (ids.length === 0) return markdown;
    return resolveAssetLinks(markdown, (id) => {
      const url = found.get(keyOf(variant, id)) ?? looked.get(id);
      if (url) return url;
      return placeholderUrl(url === null ? 'missing' : 'loading', theme);
    });
  }, [markdown, ids, looked, theme, variant]);
}
