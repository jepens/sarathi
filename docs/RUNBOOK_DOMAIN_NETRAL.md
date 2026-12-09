# Runbook: pindah ke domain netral (D28)

Keputusan pemilik 2026-11-14 (D28): sebelum tenant ke-2, Qissah (saat itu masih bernama Sarathi) pindah dari `nindra.sailendra.co.id` ke domain netral. Alasannya, tim tenant tidak seharusnya login di domain bermerek Sailendra/Nindra.

**Status: selesai untuk `app.qissah.id`.** Langkah 5–7 dikerjakan pemilik 1–2 Desember 2026. `TARGET_URL` cron diganti 2 Desember, tetapi service cron baru di-deploy 5 Desember. Uji asap lulus 5 Desember, dan langkah 12 selesai malam itu juga: `nindra.sailendra.co.id` sudah dilepas. Catatan pelaksanaan ada di bagian akhir.

Tidak ada perubahan kode yang wajib. Semuanya diatur lewat konfigurasi berikut.

## Sebelum pindah
1. **DNS dan Easypanel**: arahkan domain baru ke server. Tambahkan domain itu ke service **app** di Easypanel *di samping* domain lama, lalu tunggu sertifikat TLS aktif. Domain lama tetap hidup selama masa transisi.
2. **Cloudflare Turnstile**: tambahkan hostname baru ke daftar domain widget. Kalau tidak, CAPTCHA login gagal di domain baru. Kalau widget ada di akun Cloudflare lain sehingga hostname tidak bisa ditambahkan, buat widget baru dengan hostname baru **dan** lama. Site key baru ikut build di langkah 6, dan secret barunya diisi di Supabase Auth di langkah 7. Supabase hanya memegang satu secret, jadi antara build baru live dan secret baru tersimpan, login dengan password dan permintaan **Lupa password?** ditolak karena CAPTCHA gagal.
3. **Supabase Auth** (Authentication → URL Configuration): tambahkan domain baru ke *Redirect URLs*. Undangan dan reset password memakai *Site URL*, jadi URL itu diganti di langkah 7.
4. **Env alarm dan push** (sebelum **merge** PR-11, karena merge ke `main` langsung ter-deploy otomatis): di service app, isi `OPS_ALERT_FROM_EMAIL` dengan pengirim di `mail.qissah.id` yang sudah terverifikasi di Resend, mis. `Qissah <alert@mail.qissah.id>`, dan bila belum ada, `VAPID_SUBJECT=mailto:admin@qissah.id`. Sejak PR-11 pengirim alarm tidak lagi jatuh ke `SAILENDRA_FROM_EMAIL`: tanpa `OPS_ALERT_FROM_EMAIL` alarm **dan ringkasan harian 08.00** tidak dikirim lewat email (kejadian disimpan 30 hari; selama ada kejadian yang belum terkirim, peringatan tercatat di log tiap jam). Ringkasan harian yang tidak datang jangan langsung dibaca sebagai cron mati: cek env ini dulu. **Sudah dilakukan 2026-12-01.** `RESEND_API_KEY` di service app harus kunci akun Resend tempat `mail.qissah.id` diverifikasi; kunci akun lain ditolak Resend.

## Pindah
Kerjakan berurutan. Langkah 7 harus menyusul **segera** setelah build langkah 6 live.

5. **Webhook Meta**, untuk **setiap** aplikasi Meta yang terhubung (App Dashboard → WhatsApp → Configuration): ganti *Callback URL* ke `https://<domain-baru>/api/webhook/whatsapp/<webhook_key>`, dengan key dari `scripts/wa-provision.mjs --phase=status`. Hanya host yang berubah; webhook key tetap (D34). Meta langsung memverifikasi URL baru dengan *verify token*. Database hanya menyimpan hash-nya, jadi kalau nilai aslinya tidak dipegang lagi, buat token baru dulu dengan `wa-provision.mjs --phase=rotate --org=<uuid> --kind=verify_token --confirm` (dijalankan pemilik di terminalnya sendiri; lihat bagian *Kalau ada masalah (WhatsApp)* di `docs/RUNBOOK_WA_TENANT_ONBOARDING.md`). Langkah ini boleh mendahului build baru, karena domain baru sudah menyajikan aplikasi yang sama sejak langkah 1.
6. **Build baru** di service app: ganti `NEXT_PUBLIC_APP_URL` ke domain baru, juga `NEXT_PUBLIC_TURNSTILE_SITE_KEY` bila memakai widget baru (langkah 2), lalu **build ulang**. Nilai `NEXT_PUBLIC_*` ditanam saat build, jadi restart saja tidak cukup.
7. **Supabase Auth**, segera setelah build langkah 6 live: ganti *Site URL* ke domain baru, juga secret CAPTCHA bila memakai widget baru. Tautan di email memakai host Site URL saat email dikirim, sedangkan `/auth/confirm` mengalihkan ke host `NEXT_PUBLIC_APP_URL` dari build saat tautan dibuka. Kalau keduanya berbeda, token sudah terpakai tetapi sesi tertinggal di host lain. Pengguna undangan lalu tidak bisa diundang ulang dan harus memakai **Lupa password?**. Jadi jangan mengirim undangan atau reset password selama jeda 6 → 7, dan sebelum langkah 6 pastikan tidak ada undangan yang belum dibuka. Undangan yang belum dibuka dikirim ulang setelah langkah 7.
8. **Service cron** (`deploy/cron`; di Easypanel bernama `saraathi-queue-cron`, ejaan persis dengan dua a): ganti `TARGET_URL` ke `https://<domain-baru>/api/queue/process`, simpan, lalu klik **Deploy**. Menyimpan env saja tidak cukup, karena crontab dibuat saat container start. Buktinya baris log terbaru `[cron] scheduled '* * * * *' -> https://<domain-baru>/api/queue/process`.

## Sesudah pindah
9. **Uji asap**:
   - login di domain baru (CAPTCHA tampil);
   - **Lupa password?** di domain baru: tautan email membuka `https://<domain-baru>/auth/set-password`, password baru tersimpan, lalu dashboard terbuka;
   - simpan Pengaturan → Profil Bisnis sekali (Server Action di domain baru);
   - kirim pesan WhatsApp masuk ke chat yang AI-nya menyala; balasan AI datang;
   - Settings menampilkan "Dikelola tim Qissah · Terhubung";
   - antrean jalan: log cron menampilkan baris `scheduled` dari langkah 8, lalu `{"success":true,"message":"Queue processed"}` untuk setiap panggilan. Curl hanya mencetak isi respons tanpa baris baru, jadi hasilnya menyambung dan kode 200 tidak tampil; respons gagal muncul sebagai pesan galat curl. Panggilan tiap menit juga terlihat di log API Supabase sebagai `rpc/claim_queue_jobs`.
10. **Pengguna dashboard** perlu login ulang di domain baru, karena cookie sesi terikat ke domain. Yang menyalakan notifikasi push di domain lama klik **Keluar** di sana lebih dulu: keluar menghapus langganan push perangkat itu, jadi tidak ada notifikasi ganda. Setelah itu nyalakan ulang notifikasi dan pasang ulang PWA dari domain baru, karena langganan push dan PWA terikat ke origin.
11. **Pantau alarm** (`webhook_error`, `webhook_payload_invalid`) selama 24 jam.
12. **Domain lama** baru dilepas dari Easypanel setelah tidak ada lagi trafik webhook atau cron ke sana. Cek log akses Easypanel. Sesudahnya hapus hostname lama dari widget Turnstile yang dipakai, hapus widget lama bila memakai widget baru, dan hapus domain lama dari *Redirect URLs* Supabase.

## Tenant ke-2
Nomor tenant ke-2 langsung memakai domain baru sejak awal (URL webhook per aplikasi, tugas 2.2c dan runbook onboarding 2.9). `.env.local` operator harus berisi `NEXT_PUBLIC_APP_URL=https://<domain-baru>` sebelum `wa-provision.mjs --phase=app`, karena skrip mengambil host Callback URL dari situ. Untuk `app.qissah.id` sudah diganti 2026-12-05.

## Tidak tercakup di sini
- **Email proposal dan undangan meeting** memakai pengirim per org (config `email`, D44). Sejak 2026-12-01 Sailendra mengirim dari `mail.qissah.id` dengan nama tampilannya sendiri dan reply-to email sales Sailendra. Email undangan dan reset password (SMTP Supabase Auth) dikirim dari `noreply@mail.qissah.id`. Nama pengirimnya masih "Sarathi" sampai pemilik menggantinya menjadi "Qissah" di setelan SMTP Supabase Auth (D50, tugas 3.15).
- **Kredit "by Sailendra"** di dashboard, halaman login dan landing sudah diganti "Sarathi by Qissah" oleh PR-11 (D42), terpisah dari pindah domain. Kredit itu dihapus saat produk berganti nama menjadi Qissah (D50, PR #103).

## Catatan pelaksanaan (`app.qissah.id`, Desember 2026)
- **Turnstile**: widget lama ada di akun Cloudflare Sailendra, jadi dibuat widget baru di akun Qissah dengan hostname `app.qissah.id` dan domain lama.
- **Urutan**: verify token dirotasi 1 Desember 23.55 WIB lalu Callback URL Meta diganti, sebelum build baru. Pesan masuk tetap mengalir, jadi urutan webhook → build aman.
- **Jeda build → Supabase terlalu lama**: build baru live 2 Desember 00.02 WIB, tetapi Site URL dan secret CAPTCHA baru disimpan 19.53 WIB. Selama hampir 20 jam login dengan password dan permintaan **Lupa password?** gagal; pengguna yang sudah login tidak terdampak. Karena itu langkah 7 kini "segera setelah build live".
- **Cron belum di-deploy**: `TARGET_URL` diganti 2 Desember, tetapi service cron baru di-deploy 5 Desember 20.51 WIB. Sampai saat itu cron tetap memanggil domain lama. Tidak ada dampak, karena domain lama menyajikan aplikasi yang sama.
- **Uji asap 5 Desember lulus**, dicek di log Supabase: login dengan CAPTCHA baru; **Lupa password?** sampai password baru tersimpan (permintaan reset dan simpan password datang dari halaman `app.qissah.id`); simpan Profil Bisnis; pesan WhatsApp masuk dan dibalas AI setiap hari sejak langkah 5; cron tiap menit. Host cron terbukti dari baris `scheduled` di log service cron setelah Deploy (`app.qissah.id`). Langkah 11: tidak ada kejadian alarm sejak pindah.
- **Push**: saat uji asap tidak ada langganan push tersimpan, jadi tidak ada langganan domain lama yang perlu dibersihkan.
- **Langkah 12 di hari yang sama**: domain lama dilepas tanpa masa tunggu, karena webhook Meta dan cron sudah memakai domain baru dan tidak ada langganan push lama. Yang masih membuka domain lama lewat bookmark atau PWA lama kini melihat halaman Not Found Easypanel, jadi mereka perlu membuka `app.qissah.id`.
