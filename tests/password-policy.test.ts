import { test } from "node:test";
import assert from "node:assert/strict";
import { validatePassword } from "../src/server/security/password";

test("kebijakan password: minimal 12 karakter, maksimal 1024 byte", () => {
  assert.doesNotThrow(() => validatePassword("a".repeat(12)));
  assert.throws(() => validatePassword("a".repeat(11)), /Password minimal 12 karakter/);
  assert.doesNotThrow(() => validatePassword("é".repeat(12)));
  assert.throws(() => validatePassword("é".repeat(600)), /Password minimal 12 karakter/);
  assert.throws(() => validatePassword(123 as unknown as string), /Password minimal 12 karakter/);
});
