import { z } from "zod";
import { createHash } from "node:crypto";

// Skema + validasi manifest paket publik, murni tanpa DB/media supaya
// importer CLI lokal dan endpoint remote Vercel memakai aturan yang sama.
export const publicSiteSource = "https://www.wapalatelkomuniversity.org";
const sourceUrl = z.url().refine((value) => {
  const u = new URL(value);
  return (
    u.protocol === "https:" &&
    ["www.wapalatelkomuniversity.org", "dskozecjuuogndcaqguc.supabase.co"].includes(u.hostname) &&
    !u.username &&
    !u.password &&
    !u.port
  );
});
const asset = z.object({
  sourceUrl,
  file: z.string().regex(/^assets\/[a-f0-9]{64}\.(png|jpg|webp)$/),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  mime: z.enum(["image/png", "image/jpeg", "image/webp"]),
  bytes: z
    .number()
    .int()
    .min(1)
    .max(20 * 1024 * 1024),
});
export const publicSiteManifestSchema = z.object({
  version: z.literal(1),
  source: z.literal(publicSiteSource),
  fetchedAt: z.iso.datetime(),
  coverage: z.object({
    generations: z.number().int(),
    albums: z.number().int(),
    expectedAlbums: z.number().int(),
    pages: z.number().int(),
    photos: z.number().int(),
  }),
  generations: z
    .array(
      z.object({
        sourceKey: z.string().regex(/^generation:\d+$/),
        number: z.string().regex(/^\d+$/),
        name: z.string().min(1).max(300),
        label: z.string().max(300),
        year: z.number().int().nullable(),
        description: z.string().max(10000),
        sourceUrl,
        imageUrl: sourceUrl,
      }),
    )
    .max(500),
  albums: z
    .array(
      z.object({
        sourceKey: z.string().regex(/^album:[a-z0-9-]+$/),
        sourceId: z.string().regex(/^[a-z0-9-]+$/),
        sourceUrl,
        title: z.string().min(1).max(300),
        description: z.string().max(10000),
        category: z.string().max(300),
        location: z.string().max(300),
        activityDate: z.union([z.literal(""), z.iso.date()]),
        uploadedAt: z.union([z.literal(""), z.iso.date()]),
        year: z.number().int().nullable(),
        expectedPhotos: z.number().int().min(1).max(500),
        coverUrl: sourceUrl,
        photos: z.array(z.object({ url: sourceUrl, caption: z.string().max(10000) })).max(500),
      }),
    )
    .max(1000),
  assets: z.array(asset).max(5000),
});
const hash = (bytes: Buffer | string) => createHash("sha256").update(bytes).digest("hex");
export const publicSiteMediaId = (checksum: string) => {
  const h = hash("wapala-public-source-image:" + checksum);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
};
export const publicSiteHash = hash;
export function parsePublicSiteManifest(raw: Buffer) {
  const manifest = publicSiteManifestSchema.parse(JSON.parse(raw.toString("utf8")));
  if (manifest.assets.reduce((n, a) => n + a.bytes, 0) > 500 * 1024 * 1024)
    throw Error("Bundle exceeds 500 MB import budget");
  if (
    manifest.coverage.generations !== manifest.generations.length ||
    manifest.coverage.albums !== manifest.albums.length ||
    (manifest.coverage.expectedAlbums &&
      manifest.coverage.expectedAlbums !== manifest.albums.length) ||
    manifest.coverage.photos !== manifest.albums.reduce((n, a) => n + a.photos.length, 0)
  )
    throw Error("Incomplete source coverage");
  if (
    new Set(manifest.generations.map((g) => Number(g.number))).size !==
      manifest.generations.length ||
    new Set(manifest.albums.map((a) => a.sourceId)).size !== manifest.albums.length ||
    new Set(manifest.assets.map((a) => a.sourceUrl)).size !== manifest.assets.length
  )
    throw Error("Duplicate source identifiers");
  for (const album of manifest.albums)
    if (
      album.expectedPhotos !== album.photos.length ||
      !album.photos.some((p) => p.url === album.coverUrl)
    )
      throw Error("Incomplete album photos");
  const assets = new Map(manifest.assets.map((a) => [a.sourceUrl, a]));
  const requested = [
    ...manifest.generations.map((g) => g.imageUrl),
    ...manifest.albums.flatMap((a) => [a.coverUrl, ...a.photos.map((p) => p.url)]),
  ];
  for (const url of requested)
    if (!assets.has(url)) throw Error("Referenced photo absent from bundle");
  return manifest;
}

export type PublicSiteManifest = ReturnType<typeof parsePublicSiteManifest>;
export type PublicSiteImportItem =
  | { kind: "generation"; row: PublicSiteManifest["generations"][number] }
  | { kind: "album"; row: PublicSiteManifest["albums"][number] };
export function publicSiteImportItems(manifest: PublicSiteManifest): PublicSiteImportItem[] {
  return [
    ...manifest.generations.map((row) => ({ kind: "generation" as const, row })),
    ...manifest.albums.map((row) => ({ kind: "album" as const, row })),
  ];
}
export function verifyPublicSiteAssetBytes(
  bytes: Buffer,
  item: { file: string; bytes: number; sha256: string },
) {
  if (bytes.length !== item.bytes || hash(bytes) !== item.sha256)
    throw Error("Image checksum mismatch: " + item.file);
}
export function publicSiteBatchSlice<T>(items: T[], cursor: string | undefined, limit: number) {
  const start = cursor === undefined ? 0 : Number(cursor);
  if (!Number.isInteger(start) || start < 0 || start > items.length) throw Error("Invalid cursor");
  const batch = items.slice(start, start + limit);
  const next = start + batch.length;
  return { batch, start, nextCursor: next < items.length ? String(next) : null };
}
