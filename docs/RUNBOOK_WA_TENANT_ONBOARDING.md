# Runbook: onboarding tenant

Langkah tim Qissah untuk menyiapkan tenant baru. Bagian 1 (tugas 3.1) membuat akun pemilik dan org-nya. Bagian 2 (tugas 2.9) menghubungkan nomor WhatsApp klien: aplikasi Meta, nomor, webhook, uji kirim, rotasi, offboarding dan gladi.

## 1. Akun & org (3.1)

`scripts/tenant-provision.mjs` membuat org, user auth pemilik (belum aktif, tanpa password), dan keanggotaan `owner`, lalu memeriksa hasilnya. Setelah itu Supabase Auth mengirim email "Undangan ke Qissah" lewat SMTP proyek. Pemilik mengklik link, membuat password di `/auth/set-password`, lalu masuk ke dashboard org-nya.

- Tidak ada link, token, atau password yang lewat skrip, terminal, Claude, atau chat. Semua output skrip menyamarkan email (`b•••@t•••.co.id`).
- Keanggotaan dibuat oleh skrip, bukan oleh trigger 0060, jadi tidak ada migrasi. Trigger 0060 tidak pernah melihat org untuk user yang dibuat lewat Admin API.
- Tanpa `--confirm`, skrip hanya dry-run. Dry-run membaca semuanya, jadi menjalankannya ulang sekaligus menjadi cek status.

### Prasyarat (sekali saja, oleh pemilik, berurutan)
0. **Deploy**: merge PR; Easypanel men-deploy otomatis sekitar 2 menit setelah merge ke `main` (dikonfirmasi pemilik 2026-12-01), jadi env yang dibutuhkan PR diisi sebelum merge. Cek build id. Cek juga bahwa `/auth/forgot-password` tampil dan `/auth/set-password` mengalihkan ke `/login` saat belum login. Template email baru diganti setelah ini, karena template itu butuh kode baru.
1. **Authentication → Emails → SMTP Settings**:
   - Custom SMTP harus aktif: Resend dengan domain terverifikasi (SPF, DKIM, DMARC).
   - Nama pengirim `Qissah`, dengan alamat di domain yang dipilih. Domain Sailendra hanya untuk gladi; sebelum tenant ke-2 pakai domain netral (D28).
   - Di Resend, matikan **click tracking** dan **open tracking** untuk domain itu.
   - Tanpa custom SMTP, undangan dan reset ke alamat klien gagal dengan `email_address_not_authorized`.
2. **Authentication → Emails → Templates**:
   - Tempel `supabase/templates/invite.html` ke "Invite user", dengan subjek `Undangan ke Qissah`.
   - Tempel `supabase/templates/recovery.html` ke "Reset Password", dengan subjek `Atur ulang password Qissah`.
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
10. **Uji asap**: logout, lalu pakai `Lupa password?` dengan akun sendiri. Email Qissah harus datang; buat password baru, pastikan mendarat di `/dashboard`, lalu login lagi dengan password itu. Baru setelah ini tenant pertama dijalankan.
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
   - Cari email "Undangan ke Qissah", termasuk di folder spam.
   - Klik "Buat password", lalu buat password minimal 8 karakter yang berisi huruf dan angka.
   - Link-nya hanya bisa dipakai sekali dan akan kedaluwarsa.
5. **Jalankan dry-run lagi** (tanpa `--confirm`): baris Owner harus berbunyi `accepted`, diikuti `Nothing to do`.
6. **Baru setelah itu ke WhatsApp**: bagian 2, dengan org id dari langkah 3.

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
1. Kalau WhatsApp sudah disiapkan: `wa-provision --phase=offboard --org=<org id>`, dry-run lalu `--confirm` (bagian 2, Offboarding langkah 2). Tanpa ini langkah 3 ditolak, karena baris aplikasi dan nomor menahan org-nya.
2. Hapus user auth pemiliknya di Authentication → Users.
3. Hapus baris org yang sudah kosong (Table Editor → `organizations`). Foreign key NO ACTION/RESTRICT menolak kalau org masih menyimpan data; bereskan data itu dulu.

## 2. WhatsApp (2.9)

Tiap klien punya aplikasi Meta sendiri di portofolio bisnisnya (D6). `scripts/wa-provision.mjs` menyimpan app secret dan token System User aplikasi itu di Supabase Vault, lalu membuat URL webhook khusus untuk aplikasi itu. Detail teknisnya ada di `docs/WHATSAPP_SETUP.md`.

- Secret (app secret, token System User) hanya diketik pemilik ke input tersembunyi skrip. Secret tidak pernah lewat argumen, file, env, chat, atau Claude.
- `--phase=app` dan `--phase=rotate` menolak jalan tanpa terminal interaktif, termasuk saat dry-run, jadi pemilik menjalankannya sendiri. Fase lain dijalankan Claude: dry-run dulu, lalu `--confirm` setelah pemilik setuju (D17).
- Tanpa `--confirm`, fase yang menulis (`app`, `number`, `subscribe`, `rotate`, `offboard`) hanya dry-run. `status` dan `verify` hanya membaca.

### Prasyarat di sisi klien
Mulai sejak awal: tinjauan Meta bisa makan beberapa hari.
1. **Dokumen**: perjanjian, DPA, dan kuasa tertulis untuk anggota tim yang disebut namanya (D6, tracker 3.8).
2. **Portofolio bisnis Meta milik klien** (verifikasi bisnis disarankan), dengan metode pembayaran di WABA. Meta menagih klien langsung.
3. **Akses tim**: klien menambahkan anggota tim ke portofolionya, dengan akses ke aplikasi dan WABA. Pakai akun pribadi dengan 2FA, jangan pernah password bersama.
4. **Nomor**: tidak aktif di aplikasi WhatsApp atau WhatsApp Business (tanpa coexistence). Tim membuat atau menautkan WABA, menambah dan memverifikasi nomor, mengajukan nama tampilan dan menyetel PIN 2FA. PIN disimpan klien (Qissah tidak menyimpannya) dan tidak dikirim lewat chat. Nomor yang belum terdaftar di Cloud API terlihat dari gagalnya uji teks di langkah 8.
5. **Aplikasi** tipe **Business** dengan produk **WhatsApp**, dibuat tim di portofolio klien.
   - Setel aplikasi ke mode **Live**. Syaratnya URL kebijakan privasi (tracker 3.8), ikon dan kategori. Di mode Development, sebagian webhook tidak dikirim Meta.
   - Versi API default aplikasi: v25.0, sama dengan kode.
6. **System User** admin di portofolio klien:
   - tetapkan aplikasi dan WABA kepadanya;
   - buat token yang tidak kedaluwarsa dengan izin `whatsapp_business_messaging` dan `whatsapp_business_management`.
7. **Template**: minimal satu template yang sudah disetujui di WhatsApp Manager klien, untuk uji kirim. Template Sailendra tidak bisa dipakai di WABA klien.

### Prasyarat di sisi tim
1. Org klien sudah ada dan baris Owner-nya `accepted` (bagian 1, langkah 5). Catat org id-nya.
2. `.env.local` operator dari prasyarat 11 bagian 1, ditambah `NEXT_PUBLIC_APP_URL` = origin https produksi. Skrip mengambil host Callback URL dari situ; untuk tenant ke-2, itu domain netral (D28).
3. Untuk klien nyata: gerbang tenant ke-2 sudah lulus, antara lain domain netral (2.11, D28), rotasi 0.2 (D31; ditunda lewat D35, tetap syarat), gladi (lihat **Gladi**), dan cek gerbang 2.9: 0067 live, uji kontrak dua org hijau, fitur khusus Sailendra mati untuk tenant.

### Menghubungkan nomor
1. **Kumpulkan ID**. Ini bukan secret, jadi boleh di baris perintah.
   - Meta app id: **App settings → Basic**.
   - **Phone Number ID** dan **WABA id**: **WhatsApp → API Setup**.
2. **Claude mengecek status** (hanya baca):
   ```
   node --env-file=.env.local scripts/wa-provision.mjs --expect-ref=<project ref> --phase=status --org=<org id>
   ```
   Hasil yang benar: `This org has no WhatsApp app yet.`
3. **Pemilik menyimpan aplikasinya**, sendiri di terminal interaktif (misalnya PowerShell): dry-run, lalu `--confirm`.
   ```
   node --env-file=.env.local scripts/wa-provision.mjs --expect-ref=<project ref> --phase=app --org=<org id> --meta-app-id=<digits>
   node --env-file=.env.local scripts/wa-provision.mjs --expect-ref=<project ref> --phase=app --org=<org id> --meta-app-id=<digits> --confirm
   ```
   - Skrip meminta app secret (**App settings → Basic**) dan token System User lewat input tersembunyi.
   - Lalu skrip mencetak `Webhook callback URL: ...` dan `Verify token, shown ONCE, ...`.
   - Biarkan terminal itu terbuka sampai langkah 5 selesai. Verify token tidak disalin ke chat.
4. **Claude menambah nomornya**: dry-run, lalu pemilik menyetujui (atau menjalankan sendiri) perintah yang sama dengan `--confirm`.
   ```
   node --env-file=.env.local scripts/wa-provision.mjs --expect-ref=<project ref> --phase=number --org=<org id> --phone-number-id=<digits> --waba-id=<digits> --display-phone="<nomor tampil>"
   ```
   Hasil yang benar: `Added number <uuid>. Next: --phase=verify.`
5. **Pemilik mengisi webhook di Meta**: App Dashboard klien → **WhatsApp → Configuration** → **Edit** di Webhook.
   - Isi **Callback URL** dan **Verify Token** dari langkah 3, lalu klik **Verify and Save**.
   - Subscribe field `messages` (wajib), dan `user_id_update` kalau sudah muncul di daftar. Field lain belum diproses Qissah.
6. **Claude menghubungkan aplikasi ke WABA**: dry-run, lalu `--confirm` setelah pemilik setuju.
   ```
   node --env-file=.env.local scripts/wa-provision.mjs --expect-ref=<project ref> --phase=subscribe --org=<org id>
   ```
   Hasil yang benar: `Subscribed. Check with --phase=verify.`
7. **Claude memverifikasi** (hanya baca):
   ```
   node --env-file=.env.local scripts/wa-provision.mjs --expect-ref=<project ref> --phase=verify --org=<org id>
   ```
   Hasil yang benar: lima baris `OK`, lalu `All checks passed.` Salah satunya `no other app is subscribed to the WABA`; selama penyedia lama masih tersambung sebagai cadangan, baris itu menjadi `WARN` (lihat "Kalau ada masalah").
8. **Uji kirim bersama klien**.
   - Klien membuka **Settings → WhatsApp**: "Dikelola tim Qissah" dengan status **Terhubung**.
   - Tim bukan anggota org klien (D9), jadi klien yang login ke dashboard-nya. HP tim berperan sebagai pelanggan.
   - Minta klien mengisi **Profil Bisnis** dan **Knowledge Base** dulu, karena AI bisa langsung membalas.
   - Mulai dengan teks dari HP tim ke nomor klien, karena teks dan media keluar hanya bisa dikirim dalam 24 jam setelah pesan pelanggan. Pesan itu harus muncul di menu **WhatsApp** klien, bukan di inbox Sailendra. Balasan AI datang dari nomor klien, dan status terkirim/dibaca muncul di pesan keluar.

   Lalu uji keempat jalur ini:
   - **Teks**: klien membalas chat itu dari dashboard.
   - **Media**: klien mengirim satu gambar atau dokumen.
   - **Template**: klien mengirim template dari prasyarat klien 7.
   - **Media masuk**: kirim satu gambar dari HP tim, lalu pastikan gambarnya tampil di dashboard klien.

   Kalau ada yang gagal, catat jalurnya dan pesan galatnya, lalu lihat Troubleshooting di `docs/WHATSAPP_SETUP.md` dan email alarm ops. Setelah keempatnya lulus, Claude mengecek log dan alarm.
9. **Require App Secret** (opsional, keputusan pemilik): setelah keempat uji kirim lulus, saklar ini boleh dinyalakan di aplikasi Meta klien (App Settings → Advanced → Security). D33 live sejak 2026-11-30 (0075 + build dengan `appsecret_proof`).

Kode keluar `wa-provision`:
- 0 = selesai, dry-run, atau semua cek lulus;
- 1 = cek gagal atau skrip berhenti (pesannya menjelaskan penyebabnya);
- 2 = salah argumen atau pengaman aktif (tidak ada yang dikerjakan).

### Fitur opsional (D40)
Email pengirim, proposal/FNA, meeting, Zoom, digest pagi, follow-up AI, transkrip pesan suara dan bacaan foto adalah fitur opsional per org (tabel `org_features`, migrasi 0076, 0077 dan 0078). Org baru tidak punya baris, jadi semuanya mati sampai tim menyalakannya. Selama meeting mati, AI tenant menawarkan tindak lanjut lewat kontak hand-off, bukan meeting online. Jangan janjikan fitur apa pun ke klien sebelum lulus uji asapnya. Langkah per fitur dan urutan menyalakannya: `docs/ORG_FEATURES_DESIGN.md` bagian 3 (skrip: lampiran G).

Tim memakai `scripts/org-features.mjs`. Claude menjalankan dry-run, lalu pemilik menyetujui perintah yang sama dengan `--confirm`:
```
node --env-file=.env.local scripts/org-features.mjs --expect-ref=<project ref> --phase=status [--org=<org id>]
node --env-file=.env.local scripts/org-features.mjs --expect-ref=<project ref> --phase=set --org=<org id> --feature=<email|proposals|zoom|meetings|digest|ai_followups|voice_notes|photo_reading> --config=<file .json di luar repo> [--enable|--disable] [--note="<catatan>"]
```
- **`set`** mengganti config seluruhnya dengan isi file. File disimpan di luar repo karena berisi email dan nomor; skrip menolak file di dalam repo git mana pun. Isinya divalidasi dengan skema yang sama dengan aplikasi. Dry-run menampilkan nilai lama → baru (email dan nomor disamarkan); config yang tidak valid hanya ditampilkan nama kolomnya, tanpa nilai. Tanpa `--config`, config lama dipakai (cukup `--enable` atau `--disable`). Perubahan berlaku paling lama 60 detik.
- **Proposal** tenant dikirim dari pengirim `email` org itu (tanpa `from`, proposal disimpan tanpa terkirim). Subjek dan tanda tangan emailnya diambil dari Profil Bisnis, dan nomor proposalnya memakai `ref_prefix` (bawaan `PRP`).
- **`--phase=zoom-secret`** dijalankan pemilik sendiri di terminal interaktif: salin Client Secret dari halaman Zoom ke prompt tersembunyi. Skrip menolak jalan lewat pipe, CI atau agen AI. Baris zoom harus sudah ada: simpan config zoom dengan `set` dulu (tanpa secret).
- **`--phase=zoom-test --confirm`** membuat satu meeting uji 5 menit ke depan lalu langsung menghapusnya, dan hanya mencetak OK serta id meeting. Zoom harus sudah ON (`--enable`), karena secret hanya diberikan selama fiturnya menyala. Itu aman selama meeting masih mati, sebab AI belum mem-booking apa pun.
- **`--phase=email-test --to=<inbox tim> --confirm`** mengirim satu email dari pengirim org itu dengan reply-to-nya. Org tanpa config email yang valid ditolak; env Sailendra tidak pernah dipakai di sini.
- **`--phase=offboard`** menghapus semua baris org itu beserta secret Zoom-nya (lihat **Offboarding**). Org default ditolak.
- Kode keluarnya sama dengan `wa-provision`.

### Rotasi
Ikuti "Rotating a Secret" di `docs/WHATSAPP_SETUP.md`. `--phase=rotate` selalu dijalankan pemilik sendiri.
- Sejak D33 live, setiap kali app secret di-reset di Meta, simpan yang baru ke Vault saat itu juga (`--phase=rotate --kind=app_secret`). Selama Vault masih memegang secret lama, kiriman ikut gagal, baik saklar Require App Secret menyala maupun tidak.
- Untuk mengganti token tanpa jeda, dibutuhkan System User kedua.

### Offboarding (klien berhenti)
1. **Hapus Callback URL Qissah** di aplikasi Meta klien (**WhatsApp → Configuration**) selagi tim masih punya akses. Kalau akses tim sudah tidak ada, klien yang menghapusnya.
2. **Claude menjalankan dry-run**, lalu pemilik menyetujui perintah yang sama dengan `--confirm`:
   ```
   node --env-file=.env.local scripts/wa-provision.mjs --expect-ref=<project ref> --phase=offboard --org=<org id>
   ```
   Skrip menghapus baris nomor dan aplikasi beserta secret-nya di Vault. Hasil yang benar: `Offboarded.` Aplikasi Meta, WABA, nomor dan template tetap milik klien.
   Bila org punya fitur opsional, jalankan juga `scripts/org-features.mjs --phase=offboard --org=<org id>` dengan cara yang sama (lihat **Fitur opsional (D40)**).
3. **Keluarkan anggota tim** dari portofolio klien. Sarankan klien juga menghapus System User yang dibuat untuk Qissah.
4. **Ekspor data klien** belum tersedia (tracker 5.3). Data chat tetap ada, dan akun pemilik klien tetap bisa login (belum ada penonaktifan; 5.3).

Untuk tenant uji, ikuti **Bersih-bersih tenant uji** di bagian 1.

### Gladi
Sebelum klien nyata pertama, jalankan bagian 1 dan 2 dari awal sampai akhir dengan tenant uji, lalu bersihkan.
- Gladi di produksi (`--expect-ref` produksi), karena Meta butuh Callback URL publik. Aplikasi uji boleh tetap di mode Development; kalau pesan masuk tidak muncul di inbox, cek mode aplikasi dulu.
- Pakai aplikasi Meta terpisah (tipe Business, produk WhatsApp) di portofolio uji milik tim, dengan nomor uji gratis dari Meta (**WhatsApp → API Setup**).
- Nomor uji hanya bisa mengirim ke nomor penerima yang didaftarkan di layar itu, jadi daftarkan HP tim di sana.
- Prasyarat klien 1–4 diganti oleh portofolio uji tim dan nomor uji tersebut. Prasyarat 6 (System User) dan 7 (template dari WABA uji, misalnya `hello_world` yang sudah tersedia di sana) tetap berlaku.
- Skrip dan kode tidak membedakan nomor uji dari nomor asli, jadi langkahnya sama dan tidak perlu perubahan kode.
- Aplikasinya harus berbeda dari aplikasi Sailendra, karena skrip menolak satu aplikasi Meta untuk dua org (`Meta app <id> already belongs to org <uuid>`).
- WABA-nya juga harus terpisah. Meta mengirim webhook per WABA ke setiap aplikasi yang berlangganan, jadi nomor kedua di WABA Sailendra ("Sailendra Organizer") sudah sampai ke webhook Sailendra sebagai "nomor lain" (`WHATSAPP_OTHER_NUMBER_EVENTS`) dan tidak bisa dipakai tenant uji. Ditemukan saat gladi 2026-11-30.
- Cek terbuka 2.7: apakah GET media dengan `phone_number_id` berhasil untuk media yang dikirim pelanggan ke nomor uji (hasilnya dicatat di tracker 2.7).
- Setelah selesai, jalankan **Bersih-bersih tenant uji** (bagian 1). Aplikasi uji di Meta boleh dihapus.

### Kalau ada masalah (WhatsApp)
- **`--phase=app asks for secrets: run it yourself in an interactive terminal, ...`** (atau `--phase=rotate ...`): perintah itu jalan lewat Claude atau pipe. Pemilik menjalankannya sendiri.
- **`this org already has an app: use --phase=rotate to change its secrets`**: aplikasinya sudah tersimpan. Ganti secret lewat **Rotasi**.
- **`Meta app <id> already belongs to org <uuid>`**: satu aplikasi Meta hanya untuk satu org.
- **Verify and Save gagal**: Callback URL harus memuat webhook key org. `--phase=status` menampilkannya di baris `webhook path: ...`. Kalau verify token hilang, pemilik menjalankan `--phase=rotate --kind=verify_token --confirm`, lalu memasukkan token baru di Meta.
- **Ada baris `FAIL` di verify**: pesannya menunjuk perbaikannya, yaitu `--phase=subscribe`, `--phase=rotate --kind=app_secret`, atau `waba_id`/`phone_number_id` yang salah. Kalau `number does not answer` tanpa petunjuk (mis. `code=190`, token tidak valid, atau izin/aset System User kurang): cek prasyarat klien 6, lalu pemilik menjalankan `--phase=rotate --kind=access_token`.
- **`WARN other app(s) also subscribed to the WABA`**: aplikasi lain (biasanya penyedia sebelumnya, misalnya Cekat) masih menerima setiap pesan nomor ini. Kalau AI-nya masih menyala, pelanggan mendapat dua balasan, dan Meta tidak memberi tahu apakah balasannya mati. Syarat sebelum nomor ditayangkan di Qissah: balasan otomatis, AI, follow-up dan Flow di penyedia itu sudah dimatikan dan diuji dari HP tim (satu pesan = tepat satu balasan). Baris ini boleh tetap `WARN` selama penyedia lama sengaja dipertahankan sebagai cadangan (untuk IJK: sampai akses Cekat dicabut, 9–15 Jan). Setelah langganannya dicabut lewat penyedia tersebut atau pemilik WABA, baris ini harus `OK`.
- **Phone Number ID atau WABA id salah**: tidak ada fase untuk mengubahnya. Jalankan offboarding langkah 2, lalu ulangi dari langkah 3 di "Menghubungkan nomor". Webhook key dan verify token-nya baru, jadi Callback URL di Meta ikut diganti.
