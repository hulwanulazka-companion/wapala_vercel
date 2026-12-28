import { test } from "node:test";
import assert from "node:assert/strict";
import {
  selectExpiredOrphanMediaBlobPathnames,
  selectExpiredTempBlobPathnames,
} from "../src/server/media/blob-cleanup";

const now = new Date("2026-12-27T12:00:00.000Z");
const old = new Date(now.getTime() - 25 * 60 * 60 * 1000);
const fresh = new Date(now.getTime() - 23 * 60 * 60 * 1000);
const uuid = "123e4567-e89b-42d3-a456-426614174000";

test("cleanup hanya mengambil karantina dan export kedaluwarsa dengan pola aman", () => {
  const blobs = [
    { pathname: `quarantine/${uuid}.bin`, uploadedAt: old },
    { pathname: `quarantine/${uuid}.bin`, uploadedAt: fresh },
    { pathname: "quarantine/bukan-uuid.bin", uploadedAt: old },
    { pathname: `exports/${uuid}.xlsx`, uploadedAt: old },
    { pathname: `exports/${uuid}.pdf`, uploadedAt: old },
    { pathname: `exports/members/${uuid}.xlsx`, uploadedAt: old },
    { pathname: `exports/inventory/${uuid}.pdf`, uploadedAt: old },
    { pathname: `exports/archive/${uuid}.xlsx`, uploadedAt: old },
    { pathname: `exports/other/${uuid}.xlsx`, uploadedAt: old },
    { pathname: `exports/${uuid}.txt`, uploadedAt: old },
    { pathname: "exports/../media/rahasia", uploadedAt: old },
    { pathname: `media/12/${uuid}.webp`, uploadedAt: old },
  ];
  assert.deepEqual(selectExpiredTempBlobPathnames(blobs, now), [
    `quarantine/${uuid}.bin`,
    `exports/${uuid}.xlsx`,
    `exports/${uuid}.pdf`,
    `exports/members/${uuid}.xlsx`,
    `exports/inventory/${uuid}.pdf`,
  ]);
});

test("cleanup media hanya mengambil blob yatim yang tidak punya baris Media", () => {
  const kept = `media/12/${uuid}.webp`;
  const orphan = `media/ab/${uuid}.mp4`;
  const blobs = [
    { pathname: kept, uploadedAt: old },
    { pathname: orphan, uploadedAt: old },
    { pathname: `media/cd/${uuid}.webp`, uploadedAt: fresh },
    { pathname: "media/cd/bukan-uuid.webp", uploadedAt: old },
  ];
  assert.deepEqual(selectExpiredOrphanMediaBlobPathnames(blobs, new Set([kept]), now), [orphan]);
});
