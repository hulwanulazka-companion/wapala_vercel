import "server-only";
import { del, list, type ListBlobResultBlob } from "@vercel/blob";
import { getDb } from "../db";
import { blobConfigured } from "./blob-store";

// Retensi berkas sementara di Vercel Blob:
// - quarantine/<uuid>.bin : upload langsung yang tidak pernah difinalisasi
// - exports/<uuid>.<ext>  : hasil export admin yang sudah tidak diunduh
// - media/<2hex>/<uuid>.<ext> : blob tanpa baris Media (sisa transaksi gagal)
export const TEMP_BLOB_RETENTION_MS = 24 * 60 * 60 * 1000;

const UUID_PATTERN = "[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}";
const QUARANTINE_PATTERN = new RegExp(`^quarantine/${UUID_PATTERN}\\.bin$`);
const EXPORT_PATTERN = new RegExp(
  `^exports/(?:(?:members|inventory|archives)/)?${UUID_PATTERN}\\.(xlsx|pdf)$`,
);
const MEDIA_PATTERN = new RegExp(`^media/([0-9a-f]{2})/(${UUID_PATTERN})\\.(webp|pdf|epub|mp4)$`);

export type BlobCleanupBlob = Pick<ListBlobResultBlob, "pathname" | "uploadedAt">;

const expired = (blob: BlobCleanupBlob, cutoff: number) =>
  new Date(blob.uploadedAt).getTime() < cutoff;

export function selectExpiredTempBlobPathnames(
  blobs: readonly BlobCleanupBlob[],
  now = new Date(),
  retentionMs = TEMP_BLOB_RETENTION_MS,
) {
  const cutoff = now.getTime() - retentionMs;
  const out: string[] = [];
  for (const blob of blobs) {
    if (!expired(blob, cutoff)) continue;
    if (QUARANTINE_PATTERN.test(blob.pathname) || EXPORT_PATTERN.test(blob.pathname))
      out.push(blob.pathname);
  }
  return out;
}

export function selectExpiredOrphanMediaBlobPathnames(
  blobs: readonly BlobCleanupBlob[],
  existingMediaPathnames: ReadonlySet<string>,
  now = new Date(),
  retentionMs = TEMP_BLOB_RETENTION_MS,
) {
  const cutoff = now.getTime() - retentionMs;
  const out: string[] = [];
  for (const blob of blobs) {
    if (!expired(blob, cutoff)) continue;
    if (!MEDIA_PATTERN.test(blob.pathname)) continue;
    if (!existingMediaPathnames.has(blob.pathname)) out.push(blob.pathname);
  }
  return out;
}

async function listPrefix(prefix: string, maxPages: number) {
  const blobs: BlobCleanupBlob[] = [];
  let cursor: string | undefined;
  let pages = 0;
  let truncated = false;
  while (pages < maxPages) {
    const page = await list({
      prefix,
      limit: 1000,
      ...(cursor ? { cursor } : {}),
      abortSignal: AbortSignal.timeout(30000),
    });
    blobs.push(...page.blobs);
    pages++;
    if (!page.hasMore || !page.cursor) break;
    if (pages >= maxPages) {
      truncated = true;
      break;
    }
    cursor = page.cursor;
  }
  return { blobs, truncated };
}

async function deletePathnames(paths: readonly string[]) {
  for (let i = 0; i < paths.length; i += 100) {
    await del(paths.slice(i, i + 100), {
      abortSignal: AbortSignal.timeout(30000),
    });
  }
}

export async function cleanupOrphanBlobs(now = new Date(), options: { maxPages?: number } = {}) {
  if (!blobConfigured())
    return {
      skipped: "BLOB_READ_WRITE_TOKEN belum diatur",
      removedQuarantineBlobs: 0,
      removedExportBlobs: 0,
      removedOrphanMediaBlobs: 0,
      truncated: false,
    };
  const maxPages = Math.max(1, options.maxPages ?? 10);
  const [temp, media] = await Promise.all([
    listPrefix("quarantine/", maxPages),
    listPrefix("media/", maxPages),
  ]);
  // exports/ juga dibersihkan sebagai folder sementara.
  const exportsList = await listPrefix("exports/", maxPages);
  const quarantinePaths = selectExpiredTempBlobPathnames(
    temp.blobs.filter((blob) => QUARANTINE_PATTERN.test(blob.pathname)),
    now,
  );
  const exportPaths = selectExpiredTempBlobPathnames(
    exportsList.blobs.filter((blob) => EXPORT_PATTERN.test(blob.pathname)),
    now,
  );

  const mediaCandidates: BlobCleanupBlob[] = [];
  const mediaIds = new Set<string>();
  const cutoff = now.getTime() - TEMP_BLOB_RETENTION_MS;
  for (const blob of media.blobs) {
    const match = MEDIA_PATTERN.exec(blob.pathname);
    if (!match || !expired(blob, cutoff)) continue;
    mediaCandidates.push(blob);
    mediaIds.add(match[2]);
  }
  let existingMediaPathnames = new Set<string>();
  if (mediaIds.size) {
    const rows = await getDb().media.findMany({
      where: { id: { in: [...mediaIds] } },
      select: { id: true, extension: true },
    });
    existingMediaPathnames = new Set(
      rows.map((row) => `media/${row.id.slice(0, 2)}/${row.id}.${row.extension}`),
    );
  }
  const orphanMediaPaths = selectExpiredOrphanMediaBlobPathnames(
    mediaCandidates,
    existingMediaPathnames,
    now,
  );

  await deletePathnames([...quarantinePaths, ...exportPaths, ...orphanMediaPaths]);
  return {
    removedQuarantineBlobs: quarantinePaths.length,
    removedExportBlobs: exportPaths.length,
    removedOrphanMediaBlobs: orphanMediaPaths.length,
    truncated: temp.truncated || exportsList.truncated || media.truncated,
  };
}
