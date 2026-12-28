import assert from "node:assert/strict";
import test from "node:test";
import { flushOutboxBestEffort, scheduleOutboxDelivery } from "../src/server/email/outbox";

test("flushOutboxBestEffort: sukses mengembalikan true", async () => {
  let called = 0;
  const ok = await flushOutboxBestEffort(async () => {
    called++;
  });
  assert.equal(ok, true);
  assert.equal(called, 1);
});

test("flushOutboxBestEffort: kegagalan SMTP tidak melempar ke request", async () => {
  const ok = await flushOutboxBestEffort(async () => {
    throw new Error("SMTP down");
  });
  assert.equal(ok, false);
});

test("scheduleOutboxDelivery: EMAIL_MODE=disabled tidak menjadwalkan apa pun", () => {
  const keys = ["EMAIL_MODE", "APP_URL", "DATABASE_URL", "SECURITY_KEY"] as const;
  const saved = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
  process.env.EMAIL_MODE = "disabled";
  process.env.APP_URL = "https://example.test";
  process.env.DATABASE_URL = "postgresql://user:pass@localhost:5432/wapala";
  process.env.SECURITY_KEY = Buffer.alloc(32, 1).toString("base64");
  try {
    assert.equal(scheduleOutboxDelivery(), false);
  } finally {
    for (const k of keys) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  }
});
