// Conflict copies over the size limit (r13-sr2 requirement 3, P-SR2-3, R13-S-REST c): a copy that would bring a document over
// DOCUMENT_MAX_BYTES is never cut and never appended (text.ts composeTextWithin) – it becomes a document of its own, written in the
// same run before any text op on the document (an own edit names the shown heads as its base and so covers the copy; then it is
// already a document). Its id is fixed from the document and the version (`<docId>-konflikt-<hlc>`), so two devices that see the
// limit at the same time write one document; the title „<Titel> (Konfliktkopie <Gerät, Zeit>)“ from conflictCopyLabel (UTC),
// createdAt/updatedAt the version's wall time, kind and colour as the original, and per linked item a link with the fixed id of
// item and copy. A copy that exists (or was removed by a person: a tombstone) is not written again. Pure TypeScript.

import { DOCUMENT_MAX_BYTES, TITLE_MAX_CHARS } from '../domain/limits';
import { hlcWall } from './hlc';
import type { SyncState } from './merge';
import { linkId, splitLinkId } from './schema';
import { composeTextWithin, conflictCopyLabel } from './text';
import type { SyncOp } from './types';

/** The id of the document a version over the limit becomes. */
export function copyDocumentId(documentId: string, versionHlc: string): string {
  return `${documentId}-konflikt-${versionHlc}`;
}

/** The original's id of a copy document, if `id` is one. */
export function copyDocumentOrigin(id: string): string | undefined {
  const i = id.lastIndexOf('-konflikt-');
  return i > 0 ? id.slice(0, i) : undefined;
}

/** The title of a copy: the original's (shortened if needed, the label stays whole) and the label. */
export function copyDocumentTitle(title: string, label: string): string {
  const suffix = ` (Konfliktkopie ${label})`;
  const room = Math.max(1, TITLE_MAX_CHARS - [...suffix].length);
  const chars = [...(title.trim() || 'Dokument')];
  return `${chars.length > room ? `${chars.slice(0, room - 1).join('').trimEnd()}…` : chars.join('')}${suffix}`;
}

/** The puts of the copy documents (and their links) this run writes, from the state read – before the own ops. */
export function copyDocumentOps(state: SyncState, deviceId: string, hlc: string): SyncOp[] {
  const ops: SyncOp[] = [];
  const docs = state.tables.document;
  for (const [id, rec] of [...docs].sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (!rec.presence?.alive || !rec.text || rec.text.versions.length < 2) continue;
    const composed = composeTextWithin(rec.text, DOCUMENT_MAX_BYTES);
    if (!composed?.left.length) continue;
    const field = (k: string) => rec.fields[k]?.value;
    for (const v of composed.left) {
      const copyId = copyDocumentId(id, v.hlc);
      if (docs.has(copyId)) continue;
      const wall = hlcWall(v.hlc) ?? 0;
      const fields: Record<string, unknown> = { title: copyDocumentTitle(typeof field('title') === 'string' ? (field('title') as string) : '', conflictCopyLabel(v)), markdown: v.value, createdAt: wall, updatedAt: wall };
      if (field('kind') !== undefined && field('kind') !== null) fields.kind = field('kind');
      if (field('colorKey') !== undefined && field('colorKey') !== null) fields.colorKey = field('colorKey');
      ops.push({ hlc, deviceId, entity: 'document', id: copyId, kind: 'put', fields: fields as SyncOp['fields'] });
      for (const [lid, link] of state.tables.itemDocument) {
        const parts = splitLinkId(lid);
        if (!link.presence?.alive || !parts || parts[1] !== id) continue;
        const sort = link.fields.sort?.value;
        ops.push({ hlc, deviceId, entity: 'itemDocument', id: linkId(parts[0], copyId), kind: 'put', fields: { itemId: parts[0], documentId: copyId, sort: typeof sort === 'number' ? sort : 0 } as SyncOp['fields'] });
      }
    }
  }
  return ops;
}
