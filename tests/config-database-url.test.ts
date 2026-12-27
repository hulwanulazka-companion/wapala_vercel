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
    DATABASE_URL:
      "postgresql://user:pass@host.example/db?channel_binding=require&sslmode=require",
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
