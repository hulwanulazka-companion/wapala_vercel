import { test } from "node:test";
import assert from "node:assert/strict";
import {
  scanMedia,
  scanMediaBytes,
  scanMediaDirectory,
  scanTimeoutMs,
} from "../src/server/media/scanner";

test("pemeriksaan antivirus dinonaktifkan tanpa memanggil layanan eksternal", async () => {
  const savedFetch = globalThis.fetch;
  let fetchCalled = false;
  globalThis.fetch = (async () => {
    fetchCalled = true;
    throw new Error("fetch tidak boleh dipanggil saat scan dinonaktifkan");
  }) as typeof fetch;
  let injectedScannerCalled = false;
  try {
    await scanMediaBytes(Buffer.from("berkas-apa-saja"));
    await scanMedia("/tidak-ada", async () => {
      injectedScannerCalled = true;
      return 0;
    });
    await scanMediaDirectory("/tidak-ada");
  } finally {
    globalThis.fetch = savedFetch;
  }
  assert.equal(fetchCalled, false);
  assert.equal(injectedScannerCalled, false);
});

test("scan timeout is short for photos and longer for large files", () => {
  assert.equal(scanTimeoutMs(121 * 1024), 30000);
  assert.equal(scanTimeoutMs(5 * 1024 * 1024), 30000);
  assert.equal(scanTimeoutMs(50 * 1024 * 1024), 120000);
});
