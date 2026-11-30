# Runbook: onboarding tenant

Langkah tim Sarathi untuk menyiapkan tenant baru. Bagian 1 (tugas 3.1) membuat akun pemilik dan org-nya. Bagian WhatsApp (aplikasi Meta, nomor, webhook, offboarding) menyusul di tugas 2.9.

## 1. Akun & org (3.1)

`scripts/tenant-provision.mjs` membuat org, user auth pemilik (belum aktif, tanpa password), dan keanggotaan `owner`, lalu memeriksa hasilnya. Setelah itu Supabase Auth mengirim email "Undangan ke Sarathi" lewat SMTP proyek. Pemilik mengklik link, membuat password di `/auth/set-password`, lalu masuk ke dashboard org-nya.

- Tidak ada link, token, atau password yang lewat skrip, terminal, Claude, atau chat. Semua output skrip menyamarkan email (`b•••@t•••.co.id`).
- Keanggotaan dibuat oleh skrip, bukan oleh trigger 0060, jadi tidak ada migrasi. Trigger 0060 tidak pernah melihat org untuk user yang dibuat lewat Admin API.
- Tanpa `--confirm`, skrip hanya dry-run. Dry-run membaca semuanya, jadi menjalankannya ulang sekaligus menjadi cek status.

### Prasyarat (sekali saja, oleh pemilik, berurutan)
0. **Deploy**: merge PR, lalu klik **Deploy** di Easypanel (merge saja tidak men-deploy). Cek build id. Cek juga bahwa `/auth/forgot-password` tampil dan `/auth/set-password` mengalihkan ke `/login` saat belum login. Template email baru diganti setelah ini, karena template itu butuh kode baru.
1. **Authentication → Emails → SMTP Settings**:
   - Custom SMTP harus aktif: Resend dengan domain terverifikasi (SPF, DKIM, DMARC).
   - Nama pengirim `Sarathi`, dengan alamat di domain yang dipilih. Domain Sailendra hanya untuk gladi; sebelum tenant ke-2 pakai domain netral (D28).
   - Di Resend, matikan **click tracking** dan **open tracking** untuk domain itu.
   - Tanpa custom SMTP, undangan dan reset ke alamat klien gagal dengan `email_address_not_authorized`.
2. **Authentication → Emails → Templates**:
   - Tempel `supabase/templates/invite.html` ke "Invite user", dengan subjek `Undangan ke Sarathi`.
   - Tempel `supabase/templates/recovery.html` ke "Reset Password", dengan subjek `Atur ulang password Sarathi`.
   - Link di kedua template langsung menuju `/auth/confirm?token_hash=...&type=invite|recovery`, tanpa halaman perantara.
   - Pastikan tidak ada `{{ .ConfirmationURL }}` atau kata "Sailendra" di template (tracker 2.11).
3. **Authentication → URL Configuration**:
   - Site URL = origin https publik yang persis, tanpa garis miring di akhir. Link email ikut Site URL, jadi ikut pindah saat D28.
   - Redirect URLs boleh dirapikan ke origin produksi saja, karena tidak ada kode yang mengirim `redirectTo`.
4. **Authentication → Sign In / Providers → Email**:
   - Confirm email: **ON**.
   - Catat **Email OTP Expiration**. Nilai ini juga umur link undangan; disarankan maksimal 3600 detik.
   - Minimum password length: **8**.
   - Password requirements: **Letters and digits** (keputusan Q4; sama dengan `supabase/config.toml` dan `MIN_PASSWORD_LENGTH`).
   - Secure password change: **ON**.
5. **Opsional**: aktifkan notifikasi keamanan "Password changed" dengan teks Indonesia yang netral.
6. **Authentication → Bot & Abuse Protection**:
   - CAPTCHA ON dengan Turnstile.
   - Secret-nya harus dari widget yang sama dengan `NEXT_PUBLIC_TURNSTILE_SITE_KEY`.
   - Hostname produksi harus terdaftar di widget itu.
7. **Authentication → Rate Limits**: catat batas email per jam dan jeda minimum per user, untuk menjawab pertanyaan klien selama pilot.
8. **Easypanel**: pastikan `NEXT_PUBLIC_APP_URL` dan `NEXT_PUBLIC_TURNSTILE_SITE_KEY` diset sebagai nilai build-time.
9. **Authentication → Users**: pastikan tidak ada user yang dibuat sejak 2026-10-15 yang tertinggal tanpa org.
10. **Uji asap**: logout, lalu pakai `Lupa password?` dengan akun sendiri. Email Sarathi harus datang; buat password baru, pastikan mendarat di `/dashboard`, lalu login lagi dengan password itu. Baru setelah ini tenant pertama dijalankan.
11. **`.env.local` operator** (file yang sama dengan `wa-provision`): `NEXT_PUBLIC_SUPABASE_URL` produksi, dan key service-role atau `sb_secret_`.

### Onboarding satu tenant
1. **Pastikan alamat email pemilik dengan klien**, dari pesan tertulis, bukan didikte. Salah ketik berarti undangan terkirim ke orang lain. Tentukan juga slug (3-40 karakter: a-z, 0-9, tanda hubung tunggal) dan nama bisnis.
2. **Claude menjalankan dry-run**:
   ```
   node --env-file=.env.local scripts/tenant-provision.mjs --expect-ref=<project ref> --slug=<slug> --name="<Nama bisnis>" --owner-email=<email>
   ```
   Output-nya rencana langkah (org, user, keanggotaan, cek, undangan). Untuk gladi lokal, pakai `--expect-ref=local-54321`.
3. **Pemilik menyetujui (atau menjalankan sendiri)** perintah yang sama dengan `--confirm`. Hasil yang benar: `Check: OK`, `Invite: sent ...`, dan `Org id: <uuid>`. Catat org id itu.
4. **Kabari klien lewat WhatsApp**:
   - Cari email "Undangan ke Sarathi", termasuk di folder spam.
   - Klik "Buat password", lalu buat password minimal 8 karakter yang berisi huruf dan angka.
   - Link-nya hanya bisa dipakai sekali dan akan kedaluwarsa.
5. **Jalankan dry-run lagi** (tanpa `--confirm`): baris Owner harus berbunyi `accepted`, diikuti `Nothing to do`.
6. **Baru setelah itu ke WhatsApp**: `wa-provision --phase=app --org=<org id> ...` (bagian WhatsApp, tugas 2.9).
7. **Setelah kiriman verifikasi WhatsApp lulus** (teks, media, template, media masuk), nyalakan **Require App Secret** di aplikasi Meta klien (App Settings → Advanced → Security). Hanya kalau D33 sudah live: migrasi 0075 sudah diterapkan dan build yang mengirim `appsecret_proof` sudah dideploy (`docs/WHATSAPP_SETUP.md`). Sejak D33 live (saklar menyala atau tidak), setiap kali app secret di-reset di Meta, langsung simpan yang baru ke Vault (`wa-provision --phase=rotate --kind=app_secret`); selama Vault masih memegang secret lama, kiriman ikut gagal.

Kode keluar skrip:
- 0 = dry-run, selesai, atau tidak ada yang perlu dikerjakan;
- 1 = `REFUSED` atau `STOPPED` (pesannya menjelaskan penyebabnya);
- 2 = salah argumen atau pengaman aktif (tidak ada yang dikerjakan).

### Kalau ada masalah
- **Undangan tidak datang atau sudah kedaluwarsa**: jalankan ulang perintah yang sama dengan `--confirm`. Undangan baru dikirim dan link lama mati. Klien juga bisa memakai `Lupa password?` di halaman masuk.
- **Klien lupa password**: klien memakai `Lupa password?` di `/login`. Tim tidak perlu berbuat apa-apa.
- **`STOPPED`**: perbaiki penyebabnya, lalu jalankan ulang perintah yang sama dengan `--confirm`. Langkah yang sudah selesai dilewati.
  - `no custom SMTP` berarti prasyarat 1 belum beres.
  - `email rate limit`: tunggu sebentar (paling lama satu jam), lalu ulangi.
  - `expected 1 membership ...`: jangan diulang dulu. Cek org dan anggotanya di dashboard Supabase; tidak ada email yang terkirim.
- **`REFUSED`**: tidak ada yang ditulis. Baca pesannya:
  - slug milik bisnis lain: pakai slug lain, atau `--name` yang sama persis untuk melanjutkan;
  - email sudah punya org: satu user = satu org (D9);
  - akun aktif tanpa org: cek di Authentication → Users;
  - org sudah punya anggota lain: menambah orang adalah tugas 3.2;
  - org default (Sailendra) tidak pernah dipakai.
- **Email salah**: hapus user auth itu di Supabase → Authentication → Users. Keanggotaannya ikut terhapus dan link undangannya mati. Lalu jalankan ulang dengan email yang benar, dengan slug dan nama yang sama. Org-nya sekarang 0 anggota, jadi skrip melanjutkan.
- **Jangan pakai tombol "Invite user" di dashboard Supabase untuk tenant.** Hasilnya user tanpa org, karena 0060 tidak memberinya keanggotaan.
- **`/login?error=confirm` pada klik pertama** biasanya berarti pemindai email (misalnya Safe Links) sudah memakai link-nya. Minta klien memakai `Lupa password?`. Kalau sering terjadi, pertimbangkan halaman perantara yang ditunda.
- **Menguji link bekas pakai** harus di jendela privat. Kalau browser masih login, `/login` langsung diteruskan ke `/dashboard`; itu bukan bug.

### Bersih-bersih tenant uji (manual)
Skrip tidak punya mode hapus.
1. Kalau WhatsApp sudah disiapkan: `wa-provision --phase=offboard --org=<org id> --confirm`.
2. Hapus user auth pemiliknya di Authentication → Users.
3. Hapus baris org yang sudah kosong (Table Editor → `organizations`). Foreign key NO ACTION/RESTRICT menolak kalau org masih menyimpan data; bereskan data itu dulu.
