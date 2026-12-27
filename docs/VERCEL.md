# Deploy ke Vercel — WAPALA

Repo ini (`wapala_vercel`) adalah jalur deploy Vercel. Repo `wapala_dev`
tetap jalur deploy VPS Linux dan tidak disentuh oleh adaptasi di sini.
Fitur aplikasi tidak berubah; yang berbeda hanya cara platform
menyediakan database, cron, dan (nanti) media.

- `main` → Vercel Production (auto-deploy)
- `staging` → Vercel Preview (auto-deploy)

## Checklist deploy pertama

1. **Buat project Vercel** dari repo ini. Build command tidak perlu
   diatur di dashboard: `vercel.json` sudah menjalankan
   `prisma generate`, lalu `prisma migrate deploy` **hanya pada build
   Production**, lalu `next build`. Preview/staging tidak pernah
   menjalankan migrasi.
2. **Connect Neon** (Storage/Integrations → Neon → Connect to Project).
   - Integrasi Neon memasang `DATABASE_URL` ke **Preview + Production**
     sekaligus. Artinya deployment Preview/staging akan menyentuh
     database production sampai dirapikan. Untuk staging yang aman,
     buat database/branch Neon terpisah dan pasang `DATABASE_URL`
     khusus environment Preview yang menunjuk ke sana.
   - Tidak perlu menyalin connection string manual: aplikasi membaca
     `DATABASE_URL`, atau fallback `POSTGRES_PRISMA_URL` /
     `POSTGRES_URL` yang dipasang integrasi Neon.
3. **Env yang wajib diisi manual** (Production):
   | Env | Keterangan |
   | --- | --- |
   | `SECURITY_KEY` | Base64 tepat 32 byte, Sensitive. Menggantinya setelah ada user dapat membatalkan sesi/token lama. |
   | `CRON_SECRET` | String acak panjang **yang Boss buat sendiri** agar tahu nilainya. Tanpa ini route cron/setup menolak jalan (503). |
| `BLOB_READ_WRITE_TOKEN` | Otomatis terpasang saat Blob store di-connect (Storage → Blob → Create/Connect, akses **private**). Tanpa ini upload media memakai `MEDIA_ROOT` lokal; di Vercel upload menolak 503 dengan pesan jelas, situs lain tetap jalan. |
| `SCAN_API_KEY` | API key **Cloudmersive** (Virus Scan API). Server POST multipart `inputFile` ke `https://api.cloudmersive.com/virus/scan/file` dengan header `Apikey`. Paket **Basic** dibutuhkan: free tier maks file 3,5 MB, sedangkan paket import punya gambar s.d. 8 MB dan upload video/buku s.d. 50 MB. **Tanpa ini upload di Vercel fail-closed 503** — berkas mentah tidak pernah di-decode sebelum lolos scan. Di VPS tetap `clamscan` lokal. |
| `SCAN_API_URL` | Opsional: override base URL/endpoint Cloudmersive (mis. untuk test). Default endpoint resmi di atas. |
4. **Env yang sudah ada default-nya di Vercel** (boleh dioverride):
   | Env | Default |
   | --- | --- |
   | `APP_URL` | `https://$VERCEL_PROJECT_PRODUCTION_URL` di Production, `https://$VERCEL_URL` di Preview. Isi manual bila memakai custom domain. |
   | `WAPALA_MODE` | `backend` |
   | `TRUST_PROXY` | `true` (di belakang edge proxy Vercel) |
   | `EMAIL_MODE` | `disabled`. Isi `smtp` + `SMTP_HOST/PORT/USER/PASSWORD/FROM` untuk mengaktifkan email. |
5. **SSO protection**: project baru Vercel terproteksi login Vercel
   secara default. Matikan di Settings → Deployment Protection saat
   go-live publik, atau pasang custom domain.
6. **Bootstrap superuser pertama**: tidak ada shell di Vercel, jadi
   token instalasi dibuat lewat endpoint terproteksi `CRON_SECRET`
   (pengganti CLI `auth:bootstrap-token`, token sama, berlaku 30 menit,
   hanya selama setup belum selesai):

   ```bash
   curl -X POST https://<domain>/api/setup/bootstrap-token \
     -H "Authorization: Bearer $CRON_SECRET"
   ```

   Respons berisi `token` sekali tampil; masukkan di halaman setup
   untuk membuat superuser. Setelah setup selesai endpoint menolak
   dengan `409`. `CRON_SECRET` harus nilai yang Boss buat sendiri di
   dashboard (Settings → Environment Variables) agar Boss tahu nilainya;
   setelah mengubahnya, redeploy agar terbaca.

## Cron (pengganti systemd timer VPS)

Jadwal di `vercel.json`, semua UTC, kompatibel plan Hobby (harian):

| Route | Jadwal UTC | Setara WIB | Pekerjaan |
| --- | --- | --- | --- |
| `/api/cron/maintenance-prune` | 20:17 | 03:17 | Prune throttle/sesi/reset-token/outbox kedaluwarsa (sama seperti timer VPS) |
| `/api/cron/email-worker` | 00:00 | 07:00 | Kirim email outbox. Di VPS tiap 5 menit — di Hobby hanya bisa harian; untuk 5 menit perlu plan Pro atau scheduler eksternal yang memanggil route ini dengan `CRON_SECRET`. `EMAIL_MODE=disabled` = dilewati. |
| `/api/cron/loan-overdue` | 17:05 | 00:05 | Tandai peminjaman lewat tanggal sebagai terlambat |
| `/api/cron/event-media-cleanup` | 20:30 | 03:30 | Bersihkan upload event tak terikat. Dilewati selama `MEDIA_ROOT` belum diatur (media belum pindah ke Blob). |

Semua route menolak request tanpa `Authorization: Bearer $CRON_SECRET`
yang benar, dan menolak jalan sama sekali bila `CRON_SECRET` kosong.

## Media di Vercel (Blob)

- Upload admin langsung browser → Blob private `quarantine/<uuid>.bin`
  (token dari `/api/admin/media/upload-token`, izin purpose yang sama),
  melewati batas body function 4,5 MB untuk video/buku 50 MB.
  `/api/admin/media/finalize` mengambil karantina, memindai byte mentah
  (scan API, fail-closed), sanitasi, simpan hasil akhir private di
  `media/<2>/<id>.<ext>`, tulis baris DB + audit, hapus karantina.
  Upload publik/event memakai pipeline yang sama lewat byte multipart.
- Serving tetap `/api/media/[id]` dengan otorisasi + Range yang sama;
  byte dibaca dari Blob, fallback file lokal untuk media lama.
- Tanpa `BLOB_READ_WRITE_TOKEN`, jalur `MEDIA_ROOT` lokal bekerja
  seperti semula (VPS/dev). Di Vercel tanpa Blob, upload 503 jelas.
- Video: ffprobe bila ada; bila tidak, parser container JS
  (ISO BMFF + EBML: codec, dimensi, durasi) dengan fail-closed 503
  bila struktur tidak dapat dipastikan.
- Export >4 MB disimpan private di Blob `exports/…`, diunduh lewat
  `/api/admin/export/download` dengan izin yang sama.
- Semaphore media dihitung di database (batas admin 2/antre 8,
  publik 1/antre 4 — sama seperti sebelumnya) agar berlaku antar
  instance; tanpa `DATABASE_URL` (test/dev) kembali in-memory.
- Recover superuser: `POST /api/setup/recover-superuser` dengan
  `Authorization: Bearer $CRON_SECRET` dan body `{"password":"…"}` —
  logika sama seperti CLI, semua sesi dicabut.

## Yang masih perlu layanan/keputusan Boss

- **Blob store**: buat/connect di dashboard (private) agar
  `BLOB_READ_WRITE_TOKEN` terpasang.
- **Scan API**: akun Cloudmersive (paket Basic) + `SCAN_API_KEY`
  di Production + Preview, lalu redeploy;
  sampai ada, upload di Vercel menolak 503 (fail-closed, disengaja).
- **Import besar** (members/inventory): masih multipart
  server; file >4,5 MB perlu pola direct-upload yang sama.
  Import paket publik sudah ada endpoint server-side (di bawah).
- **Backup**: pakai point-in-time restore/branch Neon, bukan pg_dump.
- **Parity checklist** sebelum go-live publik: auth/bootstrap,
  members, inventory, loans+invoice, events+upload, recruitment,
  campaigns+donation proof, books, media foto/video/buku, email
  reset, export besar, cron manual dengan `CRON_SECRET`.

## Import paket aset publik (server-side)

Paket `import-packages/wapala-public-site/` (21 angkatan, 22 album,
129 foto) diimpor lewat endpoint terproteksi `CRON_SECRET`, pengganti
CLI `import:public-site` di Vercel. Manifest + aset diambil dari raw
GitHub repo publik ini (branch `main`), SHA-256 diverifikasi per aset,
gambar di-scan (`SCAN_API_KEY` Cloudmersive wajib untuk apply — tanpa itu apply
fail-closed 503), dioptimalkan WebP, disimpan ke Blob private, serving
tetap `/api/media/[id]`. Idempotent: yang sudah terimport dilewati,
edit manual tidak ditimpa. Proses per batch (default 3 item, maks 10;
generations dulu lalu albums):

```bash
# 1. Dry-run (tanpa menulis apa pun), ulangi dengan nextCursor:
curl -X POST https://wapala-vercel.vercel.app/api/setup/import-public-site \
  -H "Authorization: Bearer $CRON_SECRET" -H "content-type: application/json" \
  -d '{"cursor":"0"}'
# 2. Apply per batch sampai "nextCursor": null:
curl -X POST https://wapala-vercel.vercel.app/api/setup/import-public-site \
  -H "Authorization: Bearer $CRON_SECRET" -H "content-type: application/json" \
  -d '{"apply":true,"cursor":"0"}'
```

Respons: `{ ok, apply, manifestSha256, cursor, nextCursor,
batch:{items,total}, generations:{add,skip}, albums:{add,skip},
media:{add,reuse} }`. Tanpa secret: 401; `CRON_SECRET` belum diatur:
503. Prasyarat apply: Blob store ter-connect + `SCAN_API_KEY`
(Cloudmersive) terpasang, lalu redeploy.

## Sinkronisasi dari `wapala_dev`

Fitur baru lahir di `wapala_dev` (VPS). Tarik berkala, jangan copy
manual:

```bash
git remote add upstream https://github.com/hulwanulazka-companion/wapala_dev.git
git fetch upstream
git merge upstream/main   # selesaikan konflik di file adaptasi Vercel saja
```

File yang hanya hidup di repo ini: `vercel.json`, `docs/VERCEL.md`,
`src/app/api/cron/*`, `src/server/http/cron.ts`, default Vercel di
`src/server/config.ts`. Konflik di file lain berarti fitur berubah —
tinjau manual, jangan asal ambil salah satu sisi.
