import "server-only";
import { put, get, del, head } from "@vercel/blob";
import { DomainError } from "../errors";
// Penyimpanan media di Vercel Blob (private). Aktif hanya bila
// BLOB_READ_WRITE_TOKEN terpasang (connect Blob store di dashboard);
// tanpa itu jalur filesystem lokal MEDIA_ROOT tetap dipakai apa adanya.
export const blobConfigured = () => Boolean(process.env.BLOB_READ_WRITE_TOKEN);
export const mediaBlobPathname = (id: string, extension: string) =>
  `media/${id.slice(0, 2)}/${id}.${extension}`;
export const quarantineBlobPathname = (id: string) => `quarantine/${id}.bin`;
const unavailable = () =>
  new DomainError(
    "MEDIA_STORAGE_UNAVAILABLE",
    503,
    "Penyimpanan media belum disiapkan. Hubungkan Vercel Blob store (docs/VERCEL.md).",
  );
export async function putMediaBlob(pathname: string, bytes: Buffer, contentType: string) {
  if (!blobConfigured()) throw unavailable();
  await put(pathname, bytes, {
    access: "private",
    contentType,
    addRandomSuffix: false,
    allowOverwrite: false,
    multipart: bytes.length > 8 * 1024 * 1024,
    abortSignal: AbortSignal.timeout(bytes.length > 8 * 1024 * 1024 ? 120000 : 30000),
  });
}
export async function getMediaBlobBytes(pathname: string): Promise<Buffer | null> {
  if (!blobConfigured()) return null;
  const result = await get(pathname, {
    access: "private",
    useCache: false,
    abortSignal: AbortSignal.timeout(30000),
  }).catch(() => null);
  if (!result || result.statusCode !== 200 || !result.stream) return null;
  return Buffer.from(await new Response(result.stream).arrayBuffer());
}
export async function getMediaBlobStream(pathname: string, range?: string) {
  if (!blobConfigured()) return null;
  const result = await get(pathname, {
    access: "private",
    useCache: false,
    ...(range ? { headers: { range } } : {}),
    abortSignal: AbortSignal.timeout(30000),
  }).catch(() => null);
  if (!result || !result.stream) return null;
  return result;
}
export async function mediaBlobSize(pathname: string): Promise<number | null> {
  if (!blobConfigured()) return null;
  const info = await head(pathname, { abortSignal: AbortSignal.timeout(15000) }).catch(() => null);
  return info ? info.size : null;
}
export async function deleteMediaBlob(pathname: string) {
  if (!blobConfigured()) return;
  await del(pathname, { abortSignal: AbortSignal.timeout(15000) }).catch(() => {});
}
