import { test } from "node:test";
import assert from "node:assert/strict";
import { scanMediaBytes, scanTimeoutMs } from "../src/server/media/scanner";

const bytes = Buffer.from("fake-file-bytes");
const envKeys = ["SCAN_API_KEY", "SCAN_API_URL", "VERCEL", "MEDIA_SCANNER"] as const;

async function withEnv(
  env: Partial<Record<(typeof envKeys)[number], string>>,
  fetchImpl: typeof fetch,
  run: () => Promise<void>,
) {
  const saved = Object.fromEntries(envKeys.map((k) => [k, process.env[k]]));
  const savedFetch = globalThis.fetch;
  for (const k of envKeys) delete process.env[k];
  Object.assign(process.env, env);
  globalThis.fetch = fetchImpl;
  try {
    await run();
  } finally {
    globalThis.fetch = savedFetch;
    for (const k of envKeys) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  }
}
const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
const rejectsWith = (status: number) => (error: unknown) =>
  (error as { status?: number }).status === status;

test("Cloudmersive clean result passes with Apikey header and multipart inputFile", async () => {
  let seenUrl = "";
  let seenInit: RequestInit | undefined;
  await withEnv({ SCAN_API_KEY: "test-key" }, async (url, init) => {
    seenUrl = String(url);
    seenInit = init;
    return jsonResponse({ CleanResult: true, FoundViruses: [] });
  }, async () => {
    await scanMediaBytes(bytes);
  });
  assert.equal(seenUrl, "https://api.cloudmersive.com/virus/scan/file");
  assert.equal((seenInit?.headers as Record<string, string>).Apikey, "test-key");
  assert.ok(seenInit?.body instanceof FormData);
  assert.ok((seenInit.body as FormData).get("inputFile") instanceof Blob);
});

test("Cloudmersive infected result is rejected as malware", async () => {
  await withEnv({ SCAN_API_KEY: "test-key" }, async () =>
    jsonResponse({ CleanResult: false, FoundViruses: [{ FileName: "x", VirusName: "Eicar" }] }),
  async () => {
    await assert.rejects(scanMediaBytes(bytes), rejectsWith(400));
  });
});

test("Cloudmersive HTTP error fails closed", async () => {
  await withEnv({ SCAN_API_KEY: "test-key" }, async () => jsonResponse({}, 500), async () => {
    await assert.rejects(scanMediaBytes(bytes), rejectsWith(503));
  });
});

test("Cloudmersive malformed response fails closed", async () => {
  await withEnv({ SCAN_API_KEY: "test-key" }, async () =>
    new Response("not json", { status: 200 }),
  async () => {
    await assert.rejects(scanMediaBytes(bytes), rejectsWith(503));
  });
  await withEnv({ SCAN_API_KEY: "test-key" }, async () =>
    jsonResponse({ CleanResult: "yes" }),
  async () => {
    await assert.rejects(scanMediaBytes(bytes), rejectsWith(503));
  });
});

test("SCAN_API_URL overrides the Cloudmersive base endpoint", async () => {
  let seenUrl = "";
  await withEnv(
    { SCAN_API_KEY: "test-key", SCAN_API_URL: "https://scan.example.test/" },
    async (url) => {
      seenUrl = String(url);
      return jsonResponse({ CleanResult: true });
    },
    async () => {
      await scanMediaBytes(bytes);
    },
  );
  assert.equal(seenUrl, "https://scan.example.test/virus/scan/file");
});

test("no API key on Vercel fails closed without calling the API", async () => {
  let called = false;
  await withEnv({ VERCEL: "1" }, async () => {
    called = true;
    return jsonResponse({ CleanResult: true });
  }, async () => {
    await assert.rejects(scanMediaBytes(bytes), rejectsWith(503));
  });
  assert.equal(called, false);
});

test("scan timeout is short for photos and longer for large files", () => {
  assert.equal(scanTimeoutMs(121 * 1024), 30000);
  assert.equal(scanTimeoutMs(5 * 1024 * 1024), 30000);
  assert.equal(scanTimeoutMs(50 * 1024 * 1024), 120000);
});
