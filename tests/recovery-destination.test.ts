import assert from "node:assert/strict";
import test from "node:test";
import { recoveryDestination } from "../src/server/auth/recovery-destination";

test("recoveryDestination: tanpa recoveryEmail fallback ke email login", () => {
  assert.equal(
    recoveryDestination({ email: "anggota@example.test", recoveryEmail: null }),
    "anggota@example.test",
  );
});

test("recoveryDestination: recoveryEmail terisi tetap dipakai", () => {
  assert.equal(
    recoveryDestination({ email: "superuser@wapala.org", recoveryEmail: "org@example.test" }),
    "org@example.test",
  );
});
