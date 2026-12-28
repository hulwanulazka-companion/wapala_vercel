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

## Custom domain dan DNS

Contoh nyata: `wapala.my.id` (DNS di HostData Managed DNS). Prinsip record
yang sama berlaku di penyedia domain/DNS mana pun (HostData, Cloudflare,
Niagahoster, dll.); yang berbeda hanya nama menu panelnya.

1. **Di Vercel**: project → Settings → Domains → Add, masukkan domain apex
   (mis. `wapala.my.id`). Tambahkan juga `www.wapala.my.id` dan atur sebagai
   **Redirect** ke apex (308), supaya satu alamat resmi saja yang dipakai.
2. **Di penyedia domain**: Vercel menampilkan record yang harus dibuat.
   Buat persis seperti yang ditampilkan dashboard saat itu — jangan menyalin
   nilai dari panduan ini membabi buta, target bisa berbeda per project:
   | Type | Name | Destination/Value | Keterangan |
   | --- | --- | --- | --- |
   | A | `@` atau kosong (apex; di HostData tampil `wapala.my.id.`) | IP dari Vercel (contoh saat panduan ditulis: `216.198.79.1`) | Alamat utama situs |
   | CNAME | `www` | Target `*.vercel-dns-*.com` dari Vercel (contoh: `5735b9217e31f8f7.vercel-dns-017.com`) | `www` mengikuti apex |
   - **Class**: `IN` (standar DNS internet; semua record di sini memakai IN).
   - **TTL**: ikuti bawaan panel (HostData: `14400`); lebih kecil = propagasi
     perubahan lebih cepat.
   - **Priority**: kosongkan (hanya untuk record MX).
   - **Name** cukup subdomain-nya (`www`), tidak perlu ditambah nama domain
     lagi, kecuali panel meminta FQDN penuh.
   - Hapus record A/AAAA/CNAME lama yang bentrok untuk nama yang sama.
3. **Verifikasi + SSL**: tunggu propagasi DNS (menit sampai beberapa jam,
   tergantung TTL lama). Status domain di Vercel berubah menjadi Verified /
   Valid Configuration dan sertifikat SSL diterbitkan otomatis. Bila Vercel
   meminta record TXT verifikasi tambahan, buat persis seperti ditampilkan.
4. **Samakan `APP_URL`**: `APP_URL` bisa diedit di env Vercel (Settings →
   Environment Variables → `APP_URL`, target **Production**), isi alamat
   resmi, mis. `https://wapala.my.id`. Setelah mengganti env apa pun,
   **wajib redeploy Production** — deployment yang sedang live tetap memakai
   nilai lama sampai redeploy. Gejala `APP_URL` tidak cocok dengan alamat
   yang dibuka: portal menampilkan peringatan "Alamat halaman tidak sesuai".
5. Verifikasi: buka `https://<domain>` dan `https://<domain>/api/health`
   (harus 200), `www` harus redirect ke apex, portal `/wapala` tanpa
   peringatan alamat.

Catatan **Function Storage** (plan Hobby: 10 GB): setiap deployment
menyimpan bundle function ±125 MB, jadi deployment lama cepat menumpuk
(60 deployment ≈ 75% kuota). Bila limit terlampaui, Vercel otomatis
menghapus deployment tertua — situs tidak mati, yang hilang hanya riwayat
rollback lama. Batasi deploy yang tidak perlu (termasuk Preview branch
`staging` bila belum dipakai) dan hapus deployment lama berkala lewat
dashboard bila ingin rapi. Paket `import-packages/` (152 MB) tidak ikut
bundle function: `outputFileTracingExcludes` di `next.config.ts`
mengecualikannya, endpoint import mengambilnya dari raw GitHub.

## Staging dan database

Branch `staging` aktif kembali dan saat ini disamakan dengan isi `main`. Push
ke `staging` men-deploy Preview tanpa migrasi. Preview/staging tidak memakai
`DATABASE_URL`, `SECURITY_KEY`, maupun `CRON_SECRET` Production.

Jangan arahkan Preview/staging ke database Neon Production. Jika staging akan
dipakai menguji data, buat branch Neon terpisah lalu pasang `DATABASE_URL`
environment Preview yang menunjuk ke branch tersebut. Build Preview tidak
menjalankan `prisma migrate deploy`; migration ke database staging dilakukan
manual.

## Cron

Jadwal ada di `vercel.json`, semuanya UTC dan kompatibel plan Hobby (harian):

| Route | Jadwal UTC | Setara WIB | Pekerjaan |
| --- | --- | --- | --- |
| `/api/cron/maintenance-prune` | 20:17 | 03:17 | Prune throttle/sesi/reset-token/outbox kedaluwarsa |
| `/api/cron/email-worker` | 00:00 | 07:00 | Retry email outbox yang belum terkirim. Email baru langsung dicoba kirim setelah diantrikan (lihat **Email**); cron ini jaring pengaman harian. `EMAIL_MODE=disabled` = dilewati. |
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
memakai `nodemailer`. Contoh nyata: Resend untuk `wapala.my.id`, pengirim
`noreply@wapala.my.id`.

Cara kerja pengiriman:

- Email masuk ke outbox (sumber kebenaran) lalu **langsung dicoba kirim**
  setelah respons request selesai, memakai claim/lease yang sama dengan
  worker cron sehingga tidak terkirim dobel. Kegagalan SMTP tidak
  menggagalkan request pengguna; email tetap pending dengan backoff dan
  di-retry cron harian `/api/cron/email-worker` (07:00 WIB).
- Bila provider belum siap, biarkan `EMAIL_MODE=disabled`; email tidak
  diantrikan, worker dilewati, portal menampilkan "Email dinonaktifkan".

Setup Resend langkah demi langkah:

1. Buat akun di resend.com → Domains → Add Domain → domain resmi
   (mis. `wapala.my.id`). **Enable sending** menyala, **Enable receiving**
   mati (kita hanya mengirim, tidak ada inbox).
2. Resend menampilkan record DNS; buat semuanya di penyedia domain
   (Class `IN`, TTL bawaan panel, Priority kosong, Name cukup subdomain):
   | Type | Name | Content |
   | --- | --- | --- |
   | TXT | `resend._domainkey` | DKIM dari Resend (`p=MIGfMA...`) |
   | CNAME | `rsend` | Target SPF pertama dari Resend |
   | CNAME | `send` | Target SPF kedua dari Resend |
   | TXT | `_dmarc` | `v=DMARC1; p=none;` |
   Content di dashboard terpotong tampilannya — **salin nilai penuhnya**
   (klik/ketuk content untuk menyalin), jangan diketik manual. Record ini
   tidak mengganggu website.
3. Klik **I've added the records**, tunggu status domain **Verified**
   (propagasi DNS; biasanya menit).
4. Buat API key: API keys → Create API key, nama mis. `wapala-vercel`,
   permission **Sending access** (bukan Full access), batasi ke domain
   tersebut bila opsinya ada. Key hanya tampil sekali.
5. Isi env **Production** di Vercel (Settings → Environment Variables),
   lalu **redeploy Production**:
   | Env | Nilai |
   | --- | --- |
   | `EMAIL_MODE` | `smtp` |
   | `SMTP_HOST` | `smtp.resend.com` |
   | `SMTP_PORT` | `465` |
   | `SMTP_USER` | `resend` (kata literal, bukan alamat email) |
   | `SMTP_PASSWORD` | API key Resend — diisi manual oleh pemilik di dashboard, **jangan pernah lewat chat** |
   | `SMTP_FROM` | `noreply@wapala.my.id` |
6. Verifikasi: portal `/wapala` tidak lagi menampilkan "Email
   dinonaktifkan", lalu uji lupa password ke alamat sendiri — email harus
   sampai dalam hitungan detik dari `noreply@wapala.my.id`.

Catatan alamat:

- Pengirim `noreply@...` tidak punya inbox; balasan ke alamat itu memantul.
  Itu disengaja dan jujur. Alamat seperti `admin@wapala.my.id` boleh tampil
  sebagai email organisasi di Pengaturan (teks tampilan), tapi tetap tanpa
  inbox selama receiving mati.
- **Login superuser tetap email pribadi pemilik.** Jangan diganti ke alamat
  domain tanpa inbox: email reset password akan terkirim ke kotak surat
  yang tidak ada dan akun bisa terkunci.
- Plan gratis Resend saat panduan ditulis: 100 email/hari, 3.000/bulan —
  cukup untuk reset/verifikasi organisasi. Cek ulang di resend.com sebelum
  mengandalkan angka ini.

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

- **Database Preview**: Preview/staging tidak memakai database Production;
  buat branch Neon terpisah bila akan dipakai menguji data.
- **Email**: sudah aktif via Resend (lihat **Email**); pantau kuota plan
  gratis dan status domain terverifikasi.
- **Retensi Blob**: kuota dan masa retensi di atas dapat disesuaikan; export
  >24 jam akan gagal diunduh setelah cleanup.
- **Import besar** (members/inventory): masih multipart server; file >4,5 MB
  perlu pola direct-upload yang sama bila dibutuhkan.
- **Backup**: pakai point-in-time restore/branch Neon, bukan `pg_dump`.
- **Parity checklist** sebelum go-live publik: auth/bootstrap, members,
  inventory, loans+invoice, events+upload, recruitment, campaigns+donation
  proof, books, media foto/video/buku, email reset, export besar, cron manual
  dengan `CRON_SECRET`.
