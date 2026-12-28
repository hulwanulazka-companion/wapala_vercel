import assert from "node:assert/strict";
import test from "node:test";
import { cronGuard } from "../src/server/http/cron";
import { contentSecurityPolicy } from "../src/server/security/headers";
import { requestContext } from "../src/server/security/request-context";

test("cronGuard: secret belum diatur sama generiknya dengan secret salah", async () => {
  const req = (h?: string) =>
    new Request("https://example.test/api/cron/x", {
      method: "POST",
      headers: h ? { authorization: h } : {},
    });
  delete process.env.CRON_SECRET;
  const missing = cronGuard(req());
  assert.equal(missing?.status, 401);
  assert.deepEqual(await missing?.json(), { ok: false, error: "Tidak berwenang." });
  process.env.CRON_SECRET = "s3cret-test";
  const wrong = cronGuard(req("Bearer salah"));
  assert.equal(wrong?.status, 401);
  assert.deepEqual(await wrong?.json(), { ok: false, error: "Tidak berwenang." });
  assert.equal(cronGuard(req("Bearer s3cret-test")), null);
  delete process.env.CRON_SECRET;
});

test("CSP frame-src hanya domain embed yang dipakai kode", () => {
  const csp = contentSecurityPolicy("nonce", true);
  assert.ok(!csp.includes("maps.google.com"));
  for (const host of [
    "www.google.com",
    "www.instagram.com",
    "www.tiktok.com",
    "www.youtube-nocookie.com",
    "player.vimeo.com",
  ])
    assert.ok(csp.includes(host), host);
});

test("requestContext: x-real-ip menang atas X-Forwarded-For palsu", () => {
  const config = { trustProxy: true, securityKey: Buffer.alloc(32, 1) } as never;
  const spoofed = new Request("https://example.test/", {
    headers: { "x-real-ip": "203.0.113.7", "x-forwarded-for": "198.51.100.9, 203.0.113.7" },
  });
  const honest = new Request("https://example.test/", {
    headers: { "x-real-ip": "203.0.113.7" },
  });
  assert.equal(
    requestContext(spoofed, config).ipDigest,
    requestContext(honest, config).ipDigest,
  );
});
