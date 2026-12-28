import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { cronGuard, setupGuard } from "../src/server/http/cron";
import {
  parsePublicSiteManifest,
  publicSiteBatchSlice as batchSlice,
  publicSiteImportItems as importItems,
  verifyPublicSiteAssetBytes as verifyAssetBytes,
} from "../src/server/domains/public-site-manifest";

const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");
function manifestFixture() {
  const img = Buffer.from("fake-image");
  const asset = {
    sourceUrl: "https://www.wapalatelkomuniversity.org/a.png",
    file: "assets/" + sha(img) + ".png",
    sha256: sha(img),
    mime: "image/png",
    bytes: img.length,
  };
  return {
    version: 1,
    source: "https://www.wapalatelkomuniversity.org",
    fetchedAt: "2026-10-14T08:01:44.913Z",
    coverage: { generations: 1, albums: 1, expectedAlbums: 1, pages: 1, photos: 1 },
    generations: [
      {
        sourceKey: "generation:1",
        number: "1",
        name: "SATU",
        label: "WAPALA I",
        year: null,
        description: "",
        sourceUrl: "https://www.wapalatelkomuniversity.org/profil",
        imageUrl: asset.sourceUrl,
      },
    ],
    albums: [
      {
        sourceKey: "album:satu",
        sourceId: "satu",
        sourceUrl: "https://www.wapalatelkomuniversity.org/album/satu",
        title: "Satu",
        description: "",
        category: "",
        location: "",
        activityDate: "",
        uploadedAt: "",
        year: null,
        expectedPhotos: 1,
        coverUrl: asset.sourceUrl,
        photos: [{ url: asset.sourceUrl, caption: "" }],
      },
    ],
    assets: [asset],
  };
}

test("endpoint auth: tanpa secret 401, secret belum diatur juga 401 generik", () => {
  const req = (h?: string) =>
    new Request("https://example.test/api/setup/import-public-site", {
      method: "POST",
      headers: h ? { authorization: h } : {},
    });
  delete process.env.CRON_SECRET;
  delete process.env.SETUP_SECRET;
  assert.equal(cronGuard(req())?.status, 401);
  assert.equal(setupGuard(req())?.status, 401);
  process.env.CRON_SECRET = "test-secret";
  assert.equal(cronGuard(req())?.status, 401);
  assert.equal(setupGuard(req("Bearer test-secret")), null);
  assert.equal(setupGuard(req("Bearer salah"))?.status, 401);
  process.env.SETUP_SECRET = "setup-secret";
  assert.equal(setupGuard(req("Bearer test-secret"))?.status, 401);
  assert.equal(setupGuard(req("Bearer setup-secret")), null);
  delete process.env.CRON_SECRET;
  delete process.env.SETUP_SECRET;
});

test("dry-run parsing manifest + urutan batch generations lalu albums", () => {
  const manifest = parsePublicSiteManifest(Buffer.from(JSON.stringify(manifestFixture())));
  const items = importItems(manifest);
  assert.deepEqual(
    items.map((i) => i.kind),
    ["generation", "album"],
  );
  const first = batchSlice(items, undefined, 1);
  assert.equal(first.batch.length, 1);
  assert.equal(first.nextCursor, "1");
  const second = batchSlice(items, first.nextCursor!, 1);
  assert.equal(second.batch[0].kind, "album");
  assert.equal(second.nextCursor, null);
  assert.throws(() => batchSlice(items, "99", 1));
  assert.throws(() => batchSlice(items, "-1", 1));
});

test("checksum mismatch aset ditolak", () => {
  const img = Buffer.from("fake-image");
  const item = { file: "assets/x.png", bytes: img.length, sha256: sha(img) };
  verifyAssetBytes(img, item);
  assert.throws(() => verifyAssetBytes(Buffer.from("fake-imagf"), item), /checksum mismatch/);
  assert.throws(() => verifyAssetBytes(Buffer.from("pendek"), item), /checksum mismatch/);
});
