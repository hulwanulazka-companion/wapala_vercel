# Deploy ke Vercel — WAPALA

Repo `wapala_vercel` adalah jalur deploy Vercel untuk situs WAPALA.
Aplikasi berjalan sebagai Next.js di Vercel Functions, database di Neon
Postgres, media privat di Vercel Blob, dan pekerjaan berkala lewat Vercel Cron.

- `main` → Vercel Production (auto-deploy)
- `staging` → Vercel Preview (auto-deploy)

## Checklist deploy

1. **Project Vercel** sudah terhubung ke repo ini. Build command diambil dari
   `vercel.json`: `prisma generate`, lalu `prisma migrate deploy` **hanya pada
   build Production**, lalu `next build`. Preview/staging tidak menjalankan
   migrasi.
2. **Connect Neon** (Storage/Integrations → Neon → Connect to Project).
   Pasang `DATABASE_URL` ke Production. Jangan arahkan Preview/staging ke
   database Production; lihat bagian **Staging dan database**. Aplikasi
   membaca `DATABASE_URL`, atau fallback `POSTGRES_PRISMA_URL` /
   `POSTGRES_URL` dari integrasi Neon.
3. **Env wajib diisi manual** (Production):
   | Env | Keterangan |
   | --- | --- |
   | `SECURITY_KEY` | Base64 tepat 32 byte, Sensitive. Menggantinya setelah ada user membatalkan sesi/token lama. |
   | `CRON_SECRET` | String acak panjang yang dibuat pemilik project. Semua route cron menolak request tanpa header yang cocok; secret kosong dan secret salah sama-sama mendapat 401 generik. |
   | `SETUP_SECRET` | Opsional, string acak panjang untuk endpoint `/api/setup/*`. Bila kosong, endpoint setup memakai `CRON_SECRET`. |
   | `BLOB_READ_WRITE_TOKEN` | Terpasang otomatis saat Blob store di-connect (Storage → Blob → Create/Connect, akses **private**). Tanpa ini upload di Vercel menolak 503; situs lain tetap jalan. |
4. **Env dengan default di Vercel** (boleh dioverride):
   | Env | Default |
   | --- | --- |
   | `APP_URL` | `https://$VERCEL_PROJECT_PRODUCTION_URL` di Production, `https://$VERCEL_URL` di Preview. Isi manual bila memakai custom domain. |
   | `WAPALA_MODE` | `backend` |
   | `TRUST_PROXY` | `true` (di belakang edge proxy Vercel) |
   | `EMAIL_MODE` | `disabled`. Isi `smtp` + `SMTP_HOST/PORT/USER/PASSWORD/FROM` untuk mengaktifkan email. |
5. **SSO protection**: project baru terproteksi login Vercel secara default.
   Matikan di Settings → Deployment Protection saat go-live publik, atau
   pasang custom domain.
6. **Bootstrap superuser pertama**: tidak ada shell di Vercel. Buat token
   instalasi lewat endpoint terproteksi `SETUP_SECRET` (fallback
   `CRON_SECRET`) sebagai pengganti CLI `auth:bootstrap-token`; token berlaku
   30 menit dan hanya selama setup belum selesai:

   ```bash
   curl -X POST https://<domain>/api/setup/bootstrap-token \
     -H "Authorization: Bearer $SETUP_SECRET"
   ```

   Respons berisi `token` sekali tampil; masukkan di halaman setup untuk
   membuat superuser. Setelah setup selesai endpoint menolak dengan `409`.

## Staging dan database

Jangan arahkan Preview/staging ke database Neon Production. Preview hanya
aman dipakai untuk uji UI setelah memiliki database terpisah. Jangan
menjalankan migration destruktif dari staging.

Pilihan (menunggu keputusan pemilik):

1. **Pisahkan database Preview (disarankan)** — buat branch Neon khusus
   staging, lalu pasang `DATABASE_URL` environment Preview yang menunjuk ke
   branch tersebut (dan `DATABASE_URL_UNPOOLED` bila perlu untuk migrasi).
   Build Preview sendiri tidak menjalankan `prisma migrate deploy`; migration
   staging dijalankan manual terhadap branch Neon tersebut.
2. **Nonaktifkan staging** — matikan auto-deploy branch `staging` di project
   Vercel (atau hapus branch setelah dipastikan tidak dipakai).

## Cron

Jadwal ada di `vercel.json`, semuanya UTC dan kompatibel plan Hobby (harian):

| Route | Jadwal UTC | Setara WIB | Pekerjaan |
| --- | --- | --- | --- |
| `/api/cron/maintenance-prune` | 20:17 | 03:17 | Prune throttle/sesi/reset-token/outbox kedaluwarsa |
| `/api/cron/email-worker` | 00:00 | 07:00 | Kirim email outbox. Plan Hobby hanya harian; untuk 5 menit perlu Pro atau scheduler eksternal yang memanggil route ini dengan `CRON_SECRET`. `EMAIL_MODE=disabled` = dilewati. |
| `/api/cron/loan-overdue` | 17:05 | 00:05 | Tandai peminjaman lewat tanggal sebagai terlambat |
| `/api/cron/event-media-cleanup` | 20:30 | 03:30 | Bersihkan upload event tak terikat dan blob sementara/yatim |

Semua route cron menolak request tanpa `Authorization: Bearer $CRON_SECRET`
yang benar. Secret kosong dan secret salah sama-sama mendapat 401 generik
agar konfigurasi tidak bisa ditebak dari luar. Endpoint `/api/setup/*` memakai
`SETUP_SECRET` (fallback `CRON_SECRET`).

## Media di Vercel (Blob)

- Upload admin langsung browser → Blob private `quarantine/<uuid>.bin`
  (token dari `/api/admin/media/upload-token`, izin purpose yang sama),
  melewati batas body function 4,5 MB untuk video/buku 50 MB.
  `/api/admin/media/finalize` mengambil karantina, memvalidasi dan
  menyanitasi berkas, menyimpan hasil akhir private di
  `media/<2>/<id>.<ext>`, menulis baris DB + audit, lalu menghapus karantina.
  Upload publik/event memakai pipeline validasi yang sama lewat byte
  multipart; khusus upload publik event, hanya gambar yang di-decode ulang
  oleh `sharp` yang diterima (PDF ditolak).
- **Pemindaian antivirus eksternal dinonaktifkan** di repo ini. Validasi
  tipe/struktur dan sanitasi tetap berjalan di `src/server/media/validation.ts`
  sebelum berkas disimpan. Kolom `Media.scannedAt` tetap ada sebagai waktu
  media diterima (nama historis).
- Serving tetap `/api/media/[id]` dengan otorisasi + Range yang sama; byte
  dibaca dari Blob private.
- `MEDIA_ROOT` hanya untuk test/CI, bukan penyimpanan produksi. Di Vercel
  tanpa `BLOB_READ_WRITE_TOKEN`, upload dan akses media menolak 503 dengan
  pesan jelas.
- Video: pakai `ffprobe` bila tersedia; bila tidak, parser container JS
  (ISO BMFF + EBML) memeriksa codec, dimensi, dan durasi. Struktur yang tidak
  dapat dipastikan ditolak 503.
- Export admin >4 MB disimpan private di `exports/<kind>/<uuid>.<ext>`
  (`members`, `inventory`, `archives`) dan diunduh lewat
  `/api/admin/export/download` dengan izin yang sama.
- **Retensi dan cleanup Blob** (`src/server/media/blob-cleanup.ts`, dipanggil
  `/api/cron/event-media-cleanup`):
  - `quarantine/<uuid>.bin` dan `exports/<kind>/<uuid>.xlsx|pdf` yang lebih
    dari 24 jam dihapus (pola lama `exports/<uuid>.<ext>` juga dikenali).
    Tautan unduhan export berlaku ±24 jam.
  - `media/<2>/<uuid>.<ext>` yang lebih dari 24 jam dan tidak punya baris
    `Media` di database dihapus (sisa transaksi gagal).
  - Pencarian dibatasi 10 halaman × 1000 blob per prefix per eksekusi;
    respons mencantumkan `truncated: true` bila masih ada sisa.
  - Bila `BLOB_READ_WRITE_TOKEN` belum diatur, langkah Blob dilewati dengan
    alasan `skipped`; upload event kedaluwarsa di database tetap dibersihkan.
- Recover superuser: `POST /api/setup/recover-superuser` dengan
  `Authorization: Bearer $SETUP_SECRET` (fallback `CRON_SECRET`) dan body
  `{"password":"…"}`; semua sesi dicabut.

## Email

Vercel tidak menyediakan kotak surat atau layanan SMTP sendiri. Aplikasi bisa
mengirim email lewat provider SMTP eksternal (port 465/587) dari Functions,
memakai `nodemailer`:

- Isi env Production/Preview: `EMAIL_MODE=smtp`, `SMTP_HOST`, `SMTP_PORT`,
  `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM`.
- Email masuk ke outbox lalu dikirim oleh `/api/cron/email-worker`. Di plan
  Hobby cron hanya harian, jadi email reset/verifikasi bisa tertunda hingga
  24 jam. Untuk pengiriman lebih cepat, pakai plan Pro atau scheduler
  eksternal yang memanggil route worker dengan `CRON_SECRET`.
- Uji dulu di Preview dengan database terpisah dan alamat penerima internal
  sebelum mengaktifkan di Production.
- Bila provider tidak mendukung SMTP atau belum siap, biarkan
  `EMAIL_MODE=disabled`; email tidak diantrikan dan worker dilewati.

## Import paket aset publik (server-side)

Paket `import-packages/wapala-public-site/` diimpor lewat endpoint terproteksi
`SETUP_SECRET` (fallback `CRON_SECRET`) sebagai pengganti CLI
`import:public-site` di Vercel. Manifest + aset
diambil dari raw GitHub repo ini (branch `main`), SHA-256 diverifikasi per
aset, gambar divalidasi dan dioptimalkan WebP, disimpan ke Blob private,
serving tetap `/api/media/[id]`. Idempotent: yang sudah terimport dilewati,
edit manual tidak ditimpa. Proses per batch (default 3 item, maks 10;
generations dulu lalu albums):

```bash
# 1. Dry-run (tanpa menulis apa pun), ulangi dengan nextCursor:
curl -X POST https://wapala-vercel.vercel.app/api/setup/import-public-site \
  -H "Authorization: Bearer $SETUP_SECRET" -H "content-type: application/json" \
  -d '{"cursor":"0"}'
# 2. Apply per batch sampai "nextCursor": null:
curl -X POST https://wapala-vercel.vercel.app/api/setup/import-public-site \
  -H "Authorization: Bearer $SETUP_SECRET" -H "content-type: application/json" \
  -d '{"apply":true,"cursor":"0"}'
```

Respons: `{ ok, apply, manifestSha256, cursor, nextCursor,
batch:{items,total}, generations:{add,skip}, albums:{add,skip},
media:{add,reuse} }`. Secret salah atau belum diatur: 401 generik. Prasyarat
apply: Blob store ter-connect, lalu redeploy. Pemindaian antivirus eksternal
tidak diperlukan.

## Yang masih perlu layanan/keputusan pemilik

- **Database Preview**: pilih pisahkan dengan branch Neon atau nonaktifkan
  staging.
- **Email**: provider SMTP + env Production/Preview bila ingin diaktifkan.
- **Retensi Blob**: kuota dan masa retensi di atas dapat disesuaikan; export
  >24 jam akan gagal diunduh setelah cleanup.
- **Import besar** (members/inventory): masih multipart server; file >4,5 MB
  perlu pola direct-upload yang sama bila dibutuhkan.
- **Backup**: pakai point-in-time restore/branch Neon, bukan `pg_dump`.
- **Parity checklist** sebelum go-live publik: auth/bootstrap, members,
  inventory, loans+invoice, events+upload, recruitment, campaigns+donation
  proof, books, media foto/video/buku, email reset, export besar, cron manual
  dengan `CRON_SECRET`.
