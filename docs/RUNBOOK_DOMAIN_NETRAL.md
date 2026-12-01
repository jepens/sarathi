# Runbook: pindah ke domain netral (D28)

Keputusan pemilik 2026-11-14 (D28): sebelum tenant ke-2, Sarathi pindah dari `nindra.sailendra.co.id` ke domain netral. Alasannya, tim tenant tidak seharusnya login di domain bermerek Sailendra/Nindra.

Tidak ada perubahan kode yang wajib. Semuanya diatur lewat konfigurasi berikut.

## Sebelum pindah
1. **DNS dan Easypanel**: arahkan domain baru ke server. Tambahkan domain itu ke service **app** di Easypanel *di samping* domain lama, lalu tunggu sertifikat TLS aktif. Domain lama tetap hidup selama masa transisi.
2. **Cloudflare Turnstile**: tambahkan hostname baru ke daftar domain widget. Kalau tidak, CAPTCHA login gagal di domain baru.
3. **Supabase Auth** (Authentication → URL Configuration): tambahkan domain baru ke *Redirect URLs*. Undangan dan reset password memakai *Site URL*, jadi URL itu diganti di langkah 7.
4. **Env alarm dan push** (sebelum **merge** PR-11, karena merge ke `main` langsung ter-deploy otomatis): di service app, isi `OPS_ALERT_FROM_EMAIL` dengan pengirim di `mail.qissah.id` yang sudah terverifikasi di Resend, mis. `Sarathi <alert@mail.qissah.id>`, dan bila belum ada, `VAPID_SUBJECT=mailto:admin@qissah.id`. Sejak PR-11 pengirim alarm tidak lagi jatuh ke `SAILENDRA_FROM_EMAIL`: tanpa `OPS_ALERT_FROM_EMAIL` alarm **dan ringkasan harian 08.00** tidak dikirim lewat email (kejadian disimpan 30 hari; selama ada kejadian yang belum terkirim, peringatan tercatat di log tiap jam). Ringkasan harian yang tidak datang jangan langsung dibaca sebagai cron mati: cek env ini dulu. **Sudah dilakukan 2026-12-01.** `RESEND_API_KEY` di service app harus kunci akun Resend tempat `mail.qissah.id` diverifikasi; kunci akun lain ditolak Resend.

## Pindah
5. **Env `NEXT_PUBLIC_APP_URL`** di service app: ganti ke domain baru, lalu **build ulang**. Nilai `NEXT_PUBLIC_*` ditanam saat build, jadi restart saja tidak cukup.
6. **Webhook Meta** (App Dashboard aplikasi Sailendra → WhatsApp → Configuration): ganti *Callback URL* ke `https://<domain-baru>/api/webhook/whatsapp/<webhook_key>`, dengan key dari `scripts/wa-provision.mjs --phase=status` (D34: hanya host yang berubah; webhook key dan *verify token* tetap sama). Meta langsung memverifikasi URL baru, jadi build dari langkah 5 harus sudah live.
7. **Supabase Auth Site URL**: ganti ke domain baru.
8. **Service cron** (`deploy/cron`; di Easypanel bernama `saraathi-queue-cron`, ejaan persis dengan dua a): ganti `TARGET_URL` ke `https://<domain-baru>/api/queue/process`, lalu deploy ulang service cron.

## Sesudah pindah
9. **Uji asap**:
   - login di domain baru (CAPTCHA tampil);
   - kirim pesan WhatsApp masuk; balasan AI datang;
   - Settings menampilkan "Dikelola tim Sarathi · Terhubung";
   - antrean jalan: log cron menunjukkan 200.
10. **Pengguna dashboard** perlu login ulang di domain baru, karena cookie sesi terikat ke domain. Mereka juga perlu mengaktifkan ulang notifikasi push dan memasang ulang PWA, karena langganan push terikat ke origin.
11. **Pantau alarm** (`webhook_error`, `webhook_payload_invalid`) selama 24 jam.
12. **Domain lama** baru dilepas dari Easypanel setelah tidak ada lagi trafik webhook atau cron ke sana. Cek log akses Easypanel.

## Tenant ke-2
Nomor tenant ke-2 langsung memakai domain baru sejak awal (URL webhook per aplikasi, tugas 2.2c dan runbook onboarding 2.9).

## Tidak tercakup di sini
- **Email proposal dan undangan meeting** memakai pengirim per org (config `email`, D44). Sejak 2026-12-01 Sailendra mengirim dari `mail.qissah.id` dengan nama tampilannya sendiri dan reply-to email sales Sailendra. Email undangan dan reset password (SMTP Supabase Auth) dikirim dari `Sarathi <noreply@mail.qissah.id>`.
- **Kredit "by Sailendra"** di dashboard, halaman login dan landing sudah diganti "Sarathi by Qissah" oleh PR-11 (D42), terpisah dari pindah domain.
