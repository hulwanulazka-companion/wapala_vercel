import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { getDb } from "../db";
import { writeAudit } from "../audit";
import { DomainError } from "../errors";
import { scanMediaBytes } from "../media/scanner";
import {
  blobConfigured,
  getMediaBlobBytes,
  mediaBlobPathname,
  putMediaBlob,
} from "../media/blob-store";
import { contentFields } from "./records";
import { preparePublicSiteImage } from "./public-site-import";
import {
  parsePublicSiteManifest,
  publicSiteBatchSlice,
  publicSiteImportItems,
  publicSiteMediaId,
  publicSiteSource,
  verifyPublicSiteAssetBytes,
  type PublicSiteImportItem,
} from "./public-site-manifest";

// Import paket aset publik dari repo publik wapala_vercel (branch main),
// server-side di Vercel: paket 152 MB tidak ikut ter-bundle di function.
// Manifest + aset diambil dari raw GitHub, SHA-256 diverifikasi terhadap
// manifest sebelum diproses. Perilaku sama dengan importer CLI lokal:
// dry-run tanpa menulis, idempotent, edit manual tidak ditimpa, konflik
// nomor angkatan dilaporkan (bukan overwrite), scan wajib fail-closed.
export const publicSitePackageBase =
  "https://raw.githubusercontent.com/hulwanulazka-companion/wapala_vercel/main/import-packages/wapala-public-site/";
const hash = (bytes: Buffer | string) => createHash("sha256").update(bytes).digest("hex");

async function fetchPackageFile(path: string, maxBytes: number): Promise<Buffer> {
  let response: Response;
  try {
    response = await fetch(publicSitePackageBase + path, {
      signal: AbortSignal.timeout(120000),
    });
  } catch {
    throw new DomainError("PACKAGE_UNAVAILABLE", 502, "Paket aset tidak dapat diambil.");
  }
  if (!response.ok)
    throw new DomainError("PACKAGE_UNAVAILABLE", 502, "Paket aset tidak dapat diambil.");
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length > maxBytes) throw Error("Package file too large: " + path);
  return bytes;
}
export async function importPublicSiteRemote(options: {
  apply?: boolean;
  cursor?: string;
  limit?: number;
}) {
  const apply = options.apply === true;
  const limit = Math.min(Math.max(options.limit ?? 3, 1), 10);
  const raw = await fetchPackageFile("manifest.json", 10 * 1024 * 1024);
  const checksum = (await fetchPackageFile("manifest.sha256", 1024)).toString("utf8").trim();
  if (hash(raw) !== checksum) throw Error("Manifest checksum mismatch");
  const manifest = parsePublicSiteManifest(raw);
  const items = publicSiteImportItems(manifest);
  const { batch, start, nextCursor } = publicSiteBatchSlice(items, options.cursor, limit);
  const assets = new Map(manifest.assets.map((a) => [a.sourceUrl, a]));
  const db = getDb();
  const [existingGenerations, existingAlbums] = await Promise.all([
    db.generation.findMany(),
    db.contentRecord.findMany({
      where: { kind: "galeri", sourceId: { not: null } },
      select: { id: true, sourceId: true },
    }),
  ]);
  for (const row of manifest.generations) {
    const old = existingGenerations.find((g) => g.number === Number(row.number));
    if (old && old.sourceKey !== publicSiteSource + "#" + row.sourceKey)
      throw new DomainError(
        "GENERATION_CONFLICT",
        409,
        "Nomor angkatan " + row.number + " sudah milik sumber lain.",
      );
  }
  const generations = batch
    .filter(
      (i): i is Extract<PublicSiteImportItem, { kind: "generation" }> => i.kind === "generation",
    )
    .map((i) => i.row)
    .filter((g) => !existingGenerations.some((e) => e.number === Number(g.number)));
  const albums = batch
    .filter((i): i is Extract<PublicSiteImportItem, { kind: "album" }> => i.kind === "album")
    .map((i) => i.row)
    .filter(
      (a) => !existingAlbums.some((e) => e.sourceId === publicSiteSource + "/album#" + a.sourceId),
    );
  const report = {
    apply,
    manifestSha256: checksum,
    cursor: String(start),
    nextCursor,
    batch: { items: batch.length, total: items.length },
    generations: {
      add: generations.length,
      skip: batch.filter((i) => i.kind === "generation").length - generations.length,
    },
    albums: {
      add: albums.length,
      skip: batch.filter((i) => i.kind === "album").length - albums.length,
    },
    media: { add: 0, reuse: 0 },
  };
  const needed = [
    ...new Set([
      ...generations.map((g) => g.imageUrl),
      ...albums.flatMap((a) => [a.coverUrl, ...a.photos.map((p) => p.url)]),
    ]),
  ];
  const prepared = new Map<
    string,
    Awaited<ReturnType<typeof preparePublicSiteImage>> & { id: string; originalHash: string }
  >();
  for (const url of needed) {
    const item = assets.get(url)!;
    const id = publicSiteMediaId(item.sha256);
    const old = await db.media.findUnique({ where: { id } });
    if (old) {
      if (
        old.purpose !== "content" ||
        old.visibility !== "public" ||
        old.originalHash !== item.sha256
      )
        throw Error("Imported media identity conflict");
      if (blobConfigured()) {
        const file = await getMediaBlobBytes(mediaBlobPathname(id, old.extension));
        if (!file || hash(file) !== old.checksum) throw Error("Existing media checksum mismatch");
      }
      report.media.reuse++;
      continue;
    }
    if ([...prepared.values()].some((p) => p.originalHash === item.sha256)) continue;
    const bytes = await fetchPackageFile(item.file, item.bytes);
    verifyPublicSiteAssetBytes(bytes, item);
    if (!apply) {
      report.media.add++;
      continue;
    }
    // Byte mentah di-scan dulu (fail-closed 503 bila SCAN_API belum
    // terpasang), baru di-decode/dioptimalkan — sama seperti upload.
    await scanMediaBytes(bytes);
    const result = await preparePublicSiteImage(bytes, item.mime);
    prepared.set(url, { ...result, id, originalHash: item.sha256 });
    report.media.add++;
  }
  // No media, database, or audit writes occur during dry-run.
  if (!apply) return report;
  for (const entry of prepared.values()) {
    const pathname = mediaBlobPathname(entry.id, entry.extension);
    try {
      await putMediaBlob(pathname, entry.bytes, entry.mime);
    } catch (error) {
      // Sisa run terputus: byte identik boleh dipakai ulang.
      const existing = await getMediaBlobBytes(pathname);
      if (!existing || hash(existing) !== hash(entry.bytes)) throw error;
    }
  }
  const ctx = {
    ipDigest: "server-operator",
    userAgent: "WAPALA public-site import (Vercel)",
    requestId: randomUUID(),
  };
  await db.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext('wapala:public-site-import'))::text`;
      for (const entry of prepared.values()) {
        if (await tx.media.findUnique({ where: { id: entry.id } })) continue;
        await tx.media.create({
          data: {
            id: entry.id,
            purpose: "content",
            visibility: "public",
            mime: entry.mime,
            extension: entry.extension,
            checksum: hash(entry.bytes),
            originalHash: entry.originalHash,
            size: entry.bytes.length,
            width: entry.width,
            height: entry.height,
            scannedAt: new Date(),
          },
        });
      }
      const url = (value: string) => "/api/media/" + publicSiteMediaId(assets.get(value)!.sha256);
      for (const row of generations) {
        const old = await tx.generation.findUnique({ where: { number: Number(row.number) } });
        if (old) {
          if (old.sourceKey !== publicSiteSource + "#" + row.sourceKey)
            throw Error("Generation source conflict");
          continue;
        }
        await tx.generation.create({
          data: {
            number: Number(row.number),
            name: row.name,
            label: row.label,
            year: row.year,
            description: row.description,
            photo: url(row.imageUrl),
            sourceUrl: row.sourceUrl,
            sourceKey: publicSiteSource + "#" + row.sourceKey,
          },
        });
      }
      for (const row of albums) {
        const sourceId = publicSiteSource + "/album#" + row.sourceId;
        if (
          await tx.contentRecord.findUnique({
            where: { kind_sourceId: { kind: "galeri", sourceId } },
          })
        )
          continue;
        const photos = [...row.photos].sort(
          (a, b) => Number(b.url === row.coverUrl) - Number(a.url === row.coverUrl),
        );
        const fields = contentFields.galeri.parse({
          judul: row.title,
          kategori: row.category,
          lokasi: row.location,
          deskripsi: row.description,
          sampul: url(row.coverUrl),
          gambar: photos.map((p) => url(p.url)),
          keterangan_foto: photos.map((p) => p.caption),
          sumber: row.sourceUrl,
          tahun_sumber: row.year ? String(row.year) : "",
          tanggal: row.activityDate,
          tanggal_upload: row.uploadedAt,
          status: "Publik",
          highlight: "Tidak",
        });
        await tx.contentRecord.create({
          data: { kind: "galeri", sourceId, published: true, fields },
        });
      }
      if (generations.length || albums.length || prepared.size)
        await writeAudit(tx, {
          actorType: "SERVER_OPERATOR",
          action: "PUBLIC_SOURCE_IMPORTED",
          summary: {
            generations: generations.length,
            albums: albums.length,
            media: prepared.size,
          },
          context: ctx,
        });
    },
    { timeout: 60000 },
  );
  return report;
}
