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
