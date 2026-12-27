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
   | `CRON_SECRET` | String acak panjang. Tanpa ini route cron menolak jalan (503). Vercel Cron mengirimnya sebagai `Authorization: Bearer …`. |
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

## Yang belum diadaptasi (fase berikutnya)

- **Media/upload**: masih filesystem lokal (`MEDIA_ROOT`) + ClamAV +
  ffprobe, yang tidak ada di Vercel; body function juga maks 4,5 MB
  sedangkan video/buku boleh 50 MB. Rencana: direct upload browser ke
  Vercel Blob private, pipeline karantina → scan → sanitasi async,
  serving tetap lewat `/api/media/[id]` agar otorisasi tidak berubah.
  Sampai itu jadi, fitur upload tidak berfungsi di Vercel.
- **Scan malware & ffprobe**: butuh layanan/worker eksternal; standar
  "file mentah tidak di-decode sebelum lolos scan" dipertahankan.
- **Export/import besar** (>4,5 MB): generate ke Blob lalu beri link.
- **Backup**: pakai point-in-time restore/branch Neon, bukan pg_dump.
- **Semaphore media in-memory**: per-instance di Vercel; pindah ke
  DB/Upstash bila perlu konsistensi global.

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
