import assert from "node:assert/strict";
import test from "node:test";
import {
  adminNotificationEmail,
  registrantEmail,
} from "../src/server/domains/registration-email";

const base = {
  code: "OR2026-ABC123",
  name: "Calon Anggota",
  email: "calon@example.test",
  phone: "081234567890",
  appOrigin: "https://wapala.my.id",
  submittedAt: new Date("2026-12-28T11:26:00Z"),
};

test("email pendaftar menyertakan link grup WA bila diisi", () => {
  const mail = registrantEmail({
    ...base,
    whatsappGroupUrl: "https://chat.whatsapp.com/ContohGrup",
  });
  assert.equal(mail.to, "calon@example.test");
  assert.match(mail.text, /OR2026-ABC123/);
  assert.match(mail.text, /https:\/\/chat\.whatsapp\.com\/ContohGrup/);
});

test("email pendaftar tanpa link grup WA tetap seperti semula", () => {
  for (const whatsappGroupUrl of [undefined, "", "  "]) {
    const mail = registrantEmail({ ...base, whatsappGroupUrl });
    assert.doesNotMatch(mail.text, /whatsapp/i);
    assert.match(mail.text, /Kode: OR2026-ABC123/);
  }
});

test("notifikasi admin ke email organisasi dari pengaturan", () => {
  const mail = adminNotificationEmail({
    ...base,
    orgEmail: "Wapalatelkomuniversity@gmail.com",
  });
  assert.equal(mail.to, "wapalatelkomuniversity@gmail.com");
  assert.match(mail.subject, /OR2026-ABC123/);
  assert.match(mail.text, /Calon Anggota/);
  assert.match(mail.text, /calon@example\.test/);
  assert.match(mail.text, /081234567890/);
  assert.match(mail.text, /https:\/\/wapala\.my\.id\/admin\/or/);
});

test("notifikasi admin fallback ke email organisasi bawaan", () => {
  const mail = adminNotificationEmail({ ...base, orgEmail: "" });
  assert.equal(mail.to, "wapalatelkomuniversity@gmail.com");
});
