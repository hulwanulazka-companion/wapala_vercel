import { test } from "node:test";
import assert from "node:assert/strict";
import { parseConfig } from "../src/server/config";

const base = {
  NODE_ENV: "production",
  APP_URL: "https://wapala-dev-latex3.vercel.app",
  SECURITY_KEY: Buffer.alloc(32).toString("base64"),
  EMAIL_MODE: "disabled",
};

test("accepts a Neon DATABASE_URL with channel_binding", () => {
  const config = parseConfig({
    ...base,
    DATABASE_URL: "postgresql://user:pass@host.example/db?channel_binding=require&sslmode=require",
  });
  assert.equal(config.production, true);
});

test("still rejects unknown DATABASE_URL parameters", () => {
  assert.throws(() =>
    parseConfig({
      ...base,
      DATABASE_URL: "postgresql://user:pass@host.example/db?sslmode=require&unknown=1",
    }),
  );
});

test("Vercel defaults fill APP_URL, DATABASE_URL, email and trust proxy", () => {
  const config = parseConfig({
    NODE_ENV: "production",
    SECURITY_KEY: Buffer.alloc(32).toString("base64"),
    VERCEL: "1",
    VERCEL_ENV: "production",
    VERCEL_PROJECT_PRODUCTION_URL: "wapala-vercel-latex3.vercel.app",
    VERCEL_URL: "wapala-vercel-abc-latex3.vercel.app",
    POSTGRES_PRISMA_URL:
      "postgresql://user:pass@host.example/db?pgbouncer=true&connect_timeout=15&sslmode=require",
  });
  assert.equal(config.appOrigin, "https://wapala-vercel-latex3.vercel.app");
  assert.equal(config.emailMode, "disabled");
  assert.equal(config.trustProxy, true);
  assert.equal(config.mode, "backend");
});

test("explicit env wins over Vercel defaults", () => {
  const config = parseConfig({
    ...base,
    DATABASE_URL: "postgresql://user:pass@host.example/db?sslmode=require",
    VERCEL: "1",
    VERCEL_ENV: "production",
    VERCEL_PROJECT_PRODUCTION_URL: "other.vercel.app",
    TRUST_PROXY: "false",
  });
  assert.equal(config.appOrigin, "https://wapala-dev-latex3.vercel.app");
  assert.equal(config.trustProxy, false);
});

test("cron guard fails closed without CRON_SECRET and rejects wrong bearer", async () => {
  const { cronGuard } = await import("../src/server/http/cron");
  const saved = process.env.CRON_SECRET;
  try {
    delete process.env.CRON_SECRET;
    assert.equal(cronGuard(new Request("https://x.test/"))?.status, 401);
    process.env.CRON_SECRET = "s3cret";
    assert.equal(cronGuard(new Request("https://x.test/"))?.status, 401);
    assert.equal(
      cronGuard(new Request("https://x.test/", { headers: { authorization: "Bearer wrong" } }))
        ?.status,
      401,
    );
    assert.equal(
      cronGuard(new Request("https://x.test/", { headers: { authorization: "Bearer s3cret" } })),
      null,
    );
  } finally {
    if (saved === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = saved;
  }
});

test("blob storage selection follows BLOB_READ_WRITE_TOKEN", async () => {
  const { blobConfigured, mediaBlobPathname } = await import("../src/server/media/blob-store");
  const saved = process.env.BLOB_READ_WRITE_TOKEN;
  try {
    delete process.env.BLOB_READ_WRITE_TOKEN;
    assert.equal(blobConfigured(), false);
    process.env.BLOB_READ_WRITE_TOKEN = "vercel_blob_rw_test";
    assert.equal(blobConfigured(), true);
    assert.equal(
      mediaBlobPathname("abcdef12-3456-4789-abcd-ef1234567890", "webp"),
      "media/ab/abcdef12-3456-4789-abcd-ef1234567890.webp",
    );
  } finally {
    if (saved === undefined) delete process.env.BLOB_READ_WRITE_TOKEN;
    else process.env.BLOB_READ_WRITE_TOKEN = saved;
  }
});

test("JS video probe reads the MP4 fixture without ffprobe", async () => {
  const { readFile } = await import("node:fs/promises");
  const { join } = await import("node:path");
  const { probeVideoJs } = await import("../src/server/media/video-probe");
  const bytes = await readFile(join(process.cwd(), "src/server/media/fixtures/album-video.mp4"));
  const probe = probeVideoJs(bytes, "iso-bmff");
  assert.ok(probe, "fixture harus terbaca");
  assert.equal(probe.streams.filter((s) => s.codec_type === "video").length, 1);
  assert.ok(Number(probe.format.duration) > 0);
});
