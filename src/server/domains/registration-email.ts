// Pure builders for Open Recruitment emails, kept separate from the
// transaction so they are unit-testable (same pattern as
// auth/recovery-destination.ts).
export const DEFAULT_ORG_EMAIL = "wapalatelkomuniversity@gmail.com";

export interface RegistrationEmailInput {
  code: string;
  name: string;
  email: string;
  phone: string;
  /** Settings "Link grup WhatsApp"; empty/undefined = omit from email. */
  whatsappGroupUrl?: string;
  /** Settings "Email organisasi"; falls back to DEFAULT_ORG_EMAIL. */
  orgEmail?: string;
  appOrigin: string;
  submittedAt: Date;
}

export function registrantEmail(input: RegistrationEmailInput) {
  const link = input.whatsappGroupUrl?.trim();
  return {
    to: input.email,
    subject: "WAPALA — pengajuan diterima",
    text:
      `Pengajuan Anda diterima. Kode: ${input.code}. Simpan kode ini dan gunakan nomor telepon pengajuan untuk melihat status.` +
      (link
        ? `\n\nBergabunglah ke grup WhatsApp pendaftar untuk info selanjutnya: ${link}`
        : ""),
  };
}

export function adminNotificationEmail(input: RegistrationEmailInput) {
  const to = input.orgEmail?.trim().toLowerCase() || DEFAULT_ORG_EMAIL;
  const when = new Intl.DateTimeFormat("id-ID", {
    dateStyle: "full",
    timeStyle: "short",
    timeZone: "Asia/Jakarta",
  }).format(input.submittedAt);
  return {
    to,
    subject: `WAPALA — pendaftar baru ${input.code}`,
    text: [
      "Ada pendaftar Open Recruitment baru.",
      "",
      `Nama: ${input.name}`,
      `Kode: ${input.code}`,
      `Email: ${input.email}`,
      `Telepon: ${input.phone}`,
      `Waktu: ${when} WIB`,
      "",
      `Lihat daftar pendaftar: ${input.appOrigin}/admin/or`,
    ].join("\n"),
  };
}
