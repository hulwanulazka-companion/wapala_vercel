<div align="center">

# WAPALA Website

[![CI](https://github.com/hulwanulazka-companion/wapala_vercel/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/hulwanulazka-companion/wapala_vercel/actions/workflows/ci.yml)

**Sistem informasi WAPALA** — Wahana Pencinta Alam Telkom University Purwokerto
(Gunung & Hutan · Rock Climbing · Caving · Rafting)

[Website publik](https://wapala-vercel.vercel.app) · [Panel admin](https://wapala-vercel.vercel.app/wapala) · [Panduan deploy Vercel](docs/VERCEL.md)

</div>

---

## Tentang

Platform web resmi WAPALA yang mencakup situs publik, panel administrasi, dan
modul operasional organisasi. Aplikasi full-stack Next.js yang di-deploy di
Vercel, memakai Neon Postgres untuk database dan Vercel Blob private untuk
media.

**Modul utama**

| Modul | Ringkasan |
| --- | --- |
| Situs publik | Profil & angkatan, divisi, berita/pengumuman, galeri, pembaca PDF/EPUB, kontak |
| Peminjaman alat | Katalog database, pengajuan, pelacakan, invoice PDF, persetujuan & verifikasi pengembalian |
| Open Recruitment | Periode tahunan, pendaftaran, foto, revisi, ekspor |
| Donasi | Kampanye, rekening penerima, poster, QRIS, verifikasi bukti transfer |
| Event | Pembuat formulir dinamis, pendaftaran, unggahan, ekspor Excel |
| Admin | Anggota, angkatan, inventaris, konten, pengguna & peran, pengaturan, arsip, audit log |

## Teknologi

| Lapisan | Teknologi |
| --- | --- |
| Aplikasi | Next.js 16 (standalone output), React 19, TypeScript, Node.js ≥ 22 |
| Data | Neon PostgreSQL + Prisma 7 (driver adapter `pg`) |
| Media | Vercel Blob private (wajib untuk upload di Vercel) |
| Keamanan | Argon2, cookie sesi HttpOnly, CSRF same-origin, throttling persisten, audit log, HSTS, `poweredByHeader: false` |
| Otomasi | Vercel Cron + GitHub Actions CI (push/PR ke `main` dan `staging`) |

## Arsitektur deployment

```mermaid
flowchart LR
  A[git push ke main] --> B[Vercel Production build]
  B --> C[prisma generate]
  C --> D[prisma migrate deploy]
  D --> E[next build]
  E --> F[Vercel Functions + CDN]
  G[git push ke staging] --> H[Vercel Preview build<br/>tanpa migrate]
  H --> I[Preview URL]
  F --> J[(Neon Postgres)]
  F --> K[(Vercel Blob private)]
```

- `main` → Production (auto-deploy), termasuk `prisma migrate deploy`.
- `staging` → Preview (auto-deploy), tanpa migrasi. Jangan arahkan Preview ke
  database Production; pasang database Neon terpisah untuk staging sebelum
  dipakai menguji data. Lihat [docs/VERCEL.md](docs/VERCEL.md).

Repo ini hanya jalur deploy Vercel. Tidak ada dukungan VPS, Docker, atau
self-host; database dan media memakai layanan terkelola Neon dan Vercel Blob.

## Pengembangan dan pengujian

Semua deploy berjalan di Vercel. Untuk pengembangan lokal atau CI, siapkan
Node.js 22+ dan database uji terpisah:

```bash
git clone https://github.com/hulwanulazka-companion/wapala_vercel.git
cd wapala_vercel
npm ci
cp .env.production.example .env.local   # isi DATABASE_URL uji dan SECURITY_KEY
npm run db:generate
npm run db:migrate
npm test
```

Media di Vercel memakai `BLOB_READ_WRITE_TOKEN`. Untuk test/CI tanpa Blob,
set `MEDIA_ROOT` ke direktori absolut sementara; jalur ini bukan penyimpanan
produksi.

## Deploy ke Vercel

Ringkasan langkah (detail lengkap di [docs/VERCEL.md](docs/VERCEL.md)):

1. Hubungkan repo ke project Vercel `wapala-vercel`.
2. Connect Neon Postgres; integrasi memasang `DATABASE_URL`.
3. Connect Vercel Blob store (akses private) agar `BLOB_READ_WRITE_TOKEN`
   terpasang.
4. Isi `SECURITY_KEY` dan `CRON_SECRET` di Environment Variables Production.
   `SETUP_SECRET` opsional untuk memisahkan endpoint setup dari cron.
5. Bootstrap superuser pertama lewat `POST /api/setup/bootstrap-token` dengan
   header `Authorization: Bearer $SETUP_SECRET` (atau `$CRON_SECRET` bila
   `SETUP_SECRET` belum diisi).
6. Matikan Deployment Protection saat siap go-live publik, atau pasang custom
   domain.

| Env | Wajib | Catatan |
| --- | --- | --- |
| `SECURITY_KEY` | Ya | Base64 tepat 32 byte, Sensitive |
| `CRON_SECRET` | Ya | String acak panjang; mengamankan route cron |
| `SETUP_SECRET` | Tidak | String acak panjang; memisahkan endpoint setup dari cron; fallback ke `CRON_SECRET` |
| `DATABASE_URL` | Ya | Dari integrasi Neon (fallback `POSTGRES_PRISMA_URL`/`POSTGRES_URL`) |
| `BLOB_READ_WRITE_TOKEN` | Ya untuk upload | Terpasang otomatis saat Blob store di-connect |
| `EMAIL_MODE` + `SMTP_*` | Tidak | Default `disabled`; isi `smtp` dan kredensial provider untuk mengirim email |
| `APP_URL` | Tidak | Default domain Vercel; isi bila memakai custom domain |

Pemindaian antivirus eksternal tidak dipakai. Upload media tetap melewati
validasi tipe/struktur dan sanitasi sebelum disimpan (`src/server/media/validation.ts`).

## Cron

Jadwal di `vercel.json` (semua UTC, kompatibel plan Hobby harian):

| Route | Jadwal UTC | Pekerjaan |
| --- | --- | --- |
| `/api/cron/maintenance-prune` | 20:17 | Prune throttle/sesi/reset-token/outbox kedaluwarsa |
| `/api/cron/email-worker` | 00:00 | Kirim email outbox; `EMAIL_MODE=disabled` dilewati |
| `/api/cron/loan-overdue` | 17:05 | Tandai peminjaman terlambat |
| `/api/cron/event-media-cleanup` | 20:30 | Hapus upload event tak terikat, karantina/export >24 jam, dan blob media yatim |

Semua route cron menolak request tanpa `Authorization: Bearer $CRON_SECRET` yang
benar; secret kosong dan secret salah sama-sama mendapat 401 generik. Endpoint
`/api/setup/*` memakai `SETUP_SECRET` (fallback `CRON_SECRET`).

## Media dan retensi Blob

- Upload admin memakai token langsung ke Blob private `quarantine/…`, lalu
  `/api/admin/media/finalize` memvalidasi, menyanitasi, menyimpan ke
  `media/<2>/<id>.<ext>`, dan menulis metadata ke database.
- Upload publik dan event hanya menerima gambar yang di-decode ulang oleh `sharp`; PDF ditolak di jalur publik.
- Export admin >4 MB disimpan di `exports/<kind>/<uuid>.<ext>` (`members`,
  `inventory`, `archives`); unduhan memakai `/api/admin/export/download`.
- `/api/cron/event-media-cleanup` menghapus `quarantine/` dan `exports/` yang
  lebih dari 24 jam serta blob `media/` tanpa baris `Media`. Tautan export
  karena itu berlaku sekitar 24 jam. Di Vercel, `MEDIA_ROOT` tidak dipakai;
  bila Blob belum dikonfigurasi, langkah Blob dilewati dan dilaporkan
  `skipped` pada respons cron.
- Kolom `Media.scannedAt` adalah waktu media diterima (nama historis);
  pemindaian antivirus eksternal dinonaktifkan.

## Model keamanan

- **Akses terotorisasi** — sesi HttpOnly, CSRF same-origin, RBAC per modul,
  throttling persisten, audit log aksi sensitif.
- **Rahasia di environment** — `SECURITY_KEY`, `CRON_SECRET`, kredensial SMTP,
  dan token Blob hanya di Environment Variables Vercel, bukan di repo.
- **Validasi media** — tipe, ukuran, struktur, dan sanitasi diperiksa sebelum
  disimpan; video dibatasi 50 MB / 20 menit / 4K dengan codec yang diizinkan.
- **Header** — HSTS `includeSubDomains` di Production dan tanpa header
  `X-Powered-By`.
- **Database** — migration hanya berjalan otomatis di build Production;
  rollback kode tidak mengembalikan skema, jadi migration harus additive.

## Model branch

| Branch | Peran |
| --- | --- |
| `staging` | Pengembangan dan uji Preview Vercel |
| `main` | Production Vercel |

Alur: perubahan di `staging` → uji di Preview → setujui → merge ke `main` →
deploy Production. Branch `staging` saat ini disamakan dengan `main`; jangan
menjalankan migration destruktif dari `staging` selama Preview belum memakai
database terpisah.

## CI

Workflow `.github/workflows/ci.yml` berjalan otomatis untuk push dan pull
request ke `main` dan `staging`: `npm ci`, `prisma generate`, `npm audit` untuk
seluruh dependensi, test, typecheck, lint, format check, dan build dengan env
dummy. Dependabot membuka PR pembaruan dependensi mingguan ke `main` (grup
minor/patch production dan development).

## Struktur repositori

```text
.github/workflows/ci.yml   # CI otomatis + audit dependensi
docs/VERCEL.md             # Panduan deploy, cron, Blob, email, import
import-packages/           # Paket aset situs publik (impor via endpoint)
prisma/                    # Schema + migrations
scripts/                   # Tool operasional: bootstrap, recovery, worker, prune, import
src/ public/               # Source aplikasi
tests/                     # Test node:test
vercel.json                # Build command + jadwal cron
```

## Troubleshooting

| Gejala | Periksa |
| --- | --- |
| CI merah | Log workflow `CI` — test, typecheck, lint, format, audit, atau build |
| Build Vercel gagal saat migrate | `DATABASE_URL_UNPOOLED` / koneksi Neon dan status migration |
| Upload `503` | `BLOB_READ_WRITE_TOKEN` belum terpasang atau Blob store belum di-connect |
| Upload `413` | Batas ukuran berkas (foto 5 MB; video/buku 50 MB) |
| Video ditolak | Pesan validasi menyebut codec, ukuran, durasi, atau dimensi |
| Email tidak terkirim | `EMAIL_MODE`, kredensial `SMTP_*`, outbox, dan jadwal cron worker (Hobby = harian) |
| Unduhan export gagal setelah sehari | Blob `exports/` sudah dibersihkan setelah 24 jam; ekspor ulang |
| Login `401` | Pesan seragam untuk email salah, password salah, atau lockout sementara |

---

<div align="center">
<sub>Dikelola oleh WAPALA — deploy Vercel otomatis dari branch <code>main</code>.</sub>
</div>
