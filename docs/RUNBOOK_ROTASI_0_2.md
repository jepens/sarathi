# Runbook: rotasi kredensial yang bocor (0.2, KEA-13)

Kredensial produksi pernah ter-commit di riwayat git (`log_deploy.md` dan versi lama `database/migrate_env_to_settings.sql`). Nilainya sama dengan yang dipakai sekarang, jadi harus dirotasi. Rotasi ini salah satu gerbang tenant ke-2 (D43).

- **Jadwal usulan:** Selasa 8 Desember 2026, 21.00–23.00 WIB. Ini jam paling sepi: 9 pesan dalam 10 hari kerja terakhir, dan jam 22 tidak ada pesan sama sekali. Cadangannya Rabu 9 Desember di jam yang sama.
- **Lama sesi:** sekitar 60 menit. Jeda layanan WhatsApp sekitar 1–3 menit di langkah 3. Kiriman bisa terhenti lebih lama, sampai langkah 4 selesai, bila jalur B dipakai atau bila verify di langkah 3 menunjukkan `code=190`.
- **Yang mengerjakan:** pemilik. Agen memandu lewat chat dan memeriksa log Supabase malam itu juga, karena log API Supabase hanya tersimpan sekitar 1 hari.

## Aturan selama sesi
- **Semua secret ditempel sendiri oleh pemilik**, hanya di dashboard vendor, Environment Easypanel, `.env.local`, atau prompt tersembunyi `wa-provision`. Jangan kirim nilai secret ke chat, email, atau dokumen.
- **Jangan kirim screenshot halaman yang memuat secret:** Meta App settings → Basic setelah **Show**, dialog token System User, dialog kunci OpenAI, tab Environment Easypanel (semua nilai tampil polos), Access Token Debugger, dan log build atau deploy Easypanel. Laporkan hasil ke agen sebagai teks, misalnya `All checks passed.` atau jam Reset.
- **Jangan salin log build Easypanel ke mana pun.** Log itu memuat nilai env sebagai `--build-arg`, dan dari situlah kebocoran awal terjadi.
- **Jangan merge PR selama sesi.** Merge ke `main` langsung ter-deploy dan bisa mengacaukan pemeriksaan.
- **Kosongkan riwayat clipboard** sebelum mulai dan sesudah selesai (Win+V → **Clear all**), karena secret baru lewat clipboard.
- **Jalankan `wa-provision` di PowerShell atau Windows Terminal.** Fase `rotate` menolak jalan tanpa terminal interaktif, dan Git Bash (mintty) sering tidak dianggap terminal. Buka PowerShell, lalu masuk ke folder repo:

  ```
  cd D:\bedul\apk\AI\sarathi
  ```

  Semua perintah di bawah ditulis lengkap. Salin **satu** blok, tempel, lalu Enter. Jangan menyalin beberapa blok sekaligus. Perintah yang sama bisa dipanggil lagi dengan tombol panah atas.

## Cakupan
| Kredensial | Disimpan di | Dipakai untuk | Tindakan |
|---|---|---|---|
| Kunci OpenAI (`OPENAI_API_KEY`) | env service app di Easypanel, `.env.local` laptop | balasan AI, Test Chat, embedding pengetahuan, ringkasan percakapan dan proposal, skrip lokal | kunci baru → uji lokal → Deploy → uji → hapus kunci lama |
| App Secret WhatsApp | Vault | cek tanda tangan webhook masuk, dan `appsecret_proof` di setiap kiriman | Reset di Meta, lalu langsung simpan dengan `--kind=app_secret` |
| Token System User WhatsApp | Vault | semua kiriman WhatsApp | token baru → `--kind=access_token` → cabut token lama → pastikan token lama mati |
| Kunci Komerce *Shipping Cost* dan *Shipping Delivery* | mungkin masih di env Easypanel | **tidak dipakai kode** sejak Mei 2026 | regenerate (mematikan nilai lama), hapus env, tanpa pengganti |

Tidak ikut dirotasi:
- **Verify token webhook**: sudah dibuat ulang 1 Desember 2026.
- **`CRON_SECRET`, service role Supabase, Zoom, Resend, VAPID**: tidak ada di file yang bocor.

## Persiapan (sebelum hari H)
1. **System User Meta** (Business Settings → Users → System users):
   - Catat System User pemilik token sekarang. Caranya: tempel nilai `WHATSAPP_ACCESS_TOKEN` dari `.env.local` ke Access Token Debugger Meta (developers.facebook.com/tools/debug/accesstoken), lalu catat nama atau ID pemiliknya. Kalau `.env.local` tidak memuatnya lagi, kabari agen. Jangan hapus nilai itu dari `.env.local` sebelum langkah 4 selesai, karena nilai yang sama dipakai untuk memastikan token lama sudah mati.
   - Buat **System User kedua** bila kuota masih cukup. Akses Standard hanya memberi 1 System User + 1 admin System User.
   - Beri System User kedua aset **aplikasi Sailendra** (Manage app / Full control) dan **akun WhatsApp** (Full control). Untuk System User employee, beri juga akses *Messaging account*.
   - Buka dialog **Generate new token** System User kedua sampai pilihan masa berlaku, lalu **batalkan**. Pastikan pilihan **Never** ada. Kalau hanya ada 60 hari, kabari agen: token itu harus dirotasi lagi sebelum kedaluwarsa, karena aplikasi tidak bisa memperpanjangnya sendiri.
   - **Jangan buat tokennya sekarang.** Token dibuat setelah App Secret di-reset (langkah 4), karena reset App Secret bisa ikut mematikan token yang dibuat sebelumnya.
   - Kalau System User kedua tidak bisa dibuat, pakai **jalur B** di langkah 4.
2. **Meta App Secret:** di App settings → Basic aplikasi Sailendra, klik **Show** sekali untuk menguji password dan 2FA. Nilai yang tampil adalah nilai lama: jangan disalin. Kalau re-autentikasi gagal, tunda rotasi sampai beres, karena setelah Reset nilai baru hanya bisa dilihat lewat **Show**.
3. **OpenAI** (dashboard platform):
   - Catat semua kunci API dan service account di organisasi dan proyek, lalu tandai kunci produksi (`sk-svcacct-…`).
   - Nilai OpenAI di versi lama `migrate_env_to_settings.sql` adalah kunci produksi yang sama dengan huruf pertama hilang, bukan kunci lain. Di hari H tetap hapus kunci lama lain yang tidak Anda pakai secara sadar.
   - Cek pemakaian per kunci, apakah ada aktivitas yang tidak dikenal. Kalau ada, simpan buktinya sebelum kunci dihapus.
   - Cek pengaturan proyek: model yang diizinkan harus mencakup `gpt-4o`, `gpt-4o-mini` (ringkasan percakapan panjang dan ringkasan proposal) dan `text-embedding-3-small`. Cek juga batas belanja dan rate limit.
4. **Pemakai lain:** pastikan tidak ada sistem lain yang memakai kedua kunci Komerce, App Secret aplikasi Sailendra, atau token System User pertama (integrasi atau otomasi lain, termasuk pemakai nomor kedua di WABA). Reset dan Revoke mematikan semuanya.
5. **Easypanel**, service app → Environment: catat **nama** env yang ada, bukan nilainya.
   - `SHIPPING_COST_KOMERCE_API_KEY` dan `SHIPPING_DELIVERY_KOMERCE_API_KEY`, bila ada, dihapus di langkah 1.
   - Env kredensial WhatsApp lama (`WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_BUSINESS_ACCOUNT_ID`) sudah dihapus 30 November (D37). Kalau ternyata masih ada, ikut dihapus di langkah 1.
   - **Jangan hapus `WHATSAPP_DEBOUNCE_SECONDS` dan `WHATSAPP_OTHER_NUMBER_EVENTS`.** Keduanya saklar yang masih dibaca kode (D37).
6. **Uji terminal** di PowerShell, dari folder repo:

   ```
   node --env-file=.env.local scripts/wa-provision.mjs --expect-ref=vjdmkxcrdiuhfrflrhkq --org=5a11e024-0001-4000-8000-000000000001 --phase=status
   ```

   Hasil yang benar: baris `org 5a11e024-…`, baris `app … status=active`, dan baris `number … status=active`.

   ```
   node --env-file=.env.local scripts/wa-provision.mjs --expect-ref=vjdmkxcrdiuhfrflrhkq --org=5a11e024-0001-4000-8000-000000000001 --phase=verify
   ```

   Hasil yang benar: beberapa baris `OK`, lalu `All checks passed.`

   ```
   node --env-file=.env.local scripts/wa-provision.mjs --expect-ref=vjdmkxcrdiuhfrflrhkq --org=5a11e024-0001-4000-8000-000000000001 --phase=rotate --kind=app_secret
   ```

   Ini dry-run (tanpa `--confirm`): harus mencetak `Dry-run: re-run with --confirm to enter the new value.` Kalau malah menolak karena bukan terminal interaktif, ganti aplikasi terminalnya.
7. **Kabari tim Sailendra:** ada perawatan pukul 21.00–23.00 WIB. Pesan WhatsApp bisa terlambat beberapa menit, dan jangan kirim broadcast atau template selama itu. Pesan yang masuk saat jeda bisa tidak dibalas AI; agen akan menyebut chat-nya, dan tim membalas manual.
8. **Siapkan satu HP** untuk mengirim pesan uji ke nomor Sailendra. Buka chat HP itu di WhatsApp Inbox dan pastikan jendela chat menulis **AI aktif**, bukan **Manual**.

## Hari H
Kabari agen di chat "mulai rotasi". Agen mencatat jamnya dan mengecek kondisi awal: alarm, antrean, dan galat.

### Langkah 1: OpenAI (tanpa jeda)
1. Buat kunci baru, misalnya service account baru di proyek yang sama, dengan izin yang sama seperti kunci lama. OpenAI hanya menampilkan nilainya **sekali**. Sebelum menutup dialog itu, ganti `OPENAI_API_KEY` di `.env.local` laptop dengan kunci baru, lalu simpan file. Kunci lama tetap hidup dulu.
2. **Uji lokal** (tanpa kirim WhatsApp, tanpa tulis database):

   ```
   node --env-file=.env.local scripts/test-rag-e2e.mjs
   ```

   Lulus bila muncul `=== Jawaban AI (grounded ke KB) ===` diikuti jawaban, lalu `=== selesai ===`. Kalau galat, berhenti di sini: cek izin kunci baru dan model yang diizinkan proyek. Produksi belum tersentuh. Laporkan ke agen cukup "lulus" atau "gagal", tanpa menyalin keluaran galat.
3. Easypanel → service app → Environment:
   - ganti `OPENAI_API_KEY` dengan kunci baru (salin dari dialog OpenAI atau dari `.env.local`);
   - hapus env yang ditandai di persiapan 5 (Komerce, dan env kredensial WhatsApp lama bila masih ada). `WHATSAPP_DEBOUNCE_SECONDS` dan `WHATSAPP_OTHER_NUMBER_EVENTS` tetap;
   - **Save**, lalu **Deploy**. Menyimpan env saja tidak cukup.
4. Tunggu deploy selesai (2–5 menit). Agen memastikan build baru sudah live.
5. **Uji:** Pengaturan → **Test Chat Preview** (di bawah tab) → kirim satu pertanyaan. Lulus bila AI menjawab sesuai isi pengetahuan. Gagal bila muncul notifikasi merah `Failed to get AI response` atau balasan `Maaf, terjadi kesalahan saat memproses pesan Anda.`
6. Setelah uji lulus, **hapus kunci lama**, juga service account lamanya bila tidak dipakai lagi, dan kunci lama lain dari persiapan 3.
7. **Ulangi Test Chat Preview sekali.** Kalau sekarang gagal, app ternyata masih memakai kunci lama: pastikan env berisi kunci baru, lalu Deploy ulang.

### Langkah 2: Komerce
Collaborator Dashboard Komerce → Developer → Settings → Api Key: **regenerate** kunci *Shipping Cost* dan kunci *Shipping Delivery*. Nilai barunya tidak perlu disimpan di mana pun, karena kode tidak memakainya. Env-nya sudah dihapus di langkah 1.

### Langkah 3: App Secret WhatsApp (jeda sekitar 1–3 menit)
Sejak Reset sampai App Secret baru tersimpan di Vault, webhook masuk ditolak 403 dan semua kiriman gagal. Meta mengirim ulang webhook yang ditolak (hingga 7 hari; bila nomor memakai No Storage, hanya 1 jam), jadi pesan masuk hanya terlambat, tidak hilang. Setelah Reset tidak ada jalan mundur, jadi selesaikan langkah ini dalam satu duduk:
1. Siapkan:
   - Meta App Dashboard aplikasi Sailendra → App settings → Basic, bagian **App secret**;
   - PowerShell di folder repo;
   - perangkat 2FA di samping laptop;
   - riwayat clipboard yang sudah dikosongkan (Win+V → **Clear all**).
2. Di PowerShell jalankan:

   ```
   node --env-file=.env.local scripts/wa-provision.mjs --expect-ref=vjdmkxcrdiuhfrflrhkq --org=5a11e024-0001-4000-8000-000000000001 --phase=rotate --kind=app_secret --confirm
   ```

   Skrip menulis `Order: reset the secret in the Meta App Dashboard first, then store it here at once.` Itu tidak bertentangan dengan runbook: prompt hanya menunggu dan tidak menyimpan apa pun sampai Anda menekan Enter. Tunggu sampai prompt tersembunyi `New app secret` muncul, lalu **biarkan menunggu**.
3. Kabari agen "siap Reset". Agen memastikan tidak ada pesan yang sedang menunggu balasan AI, lalu menjawab "silakan".
4. Di Meta klik **Reset** (masukkan password dan 2FA bila diminta), lalu **Show**, lalu salin App Secret baru.
5. Klik jendela PowerShell, tempel **sekali saja** (Ctrl+V, atau klik kanan), lalu Enter. Layar tidak menampilkan apa pun saat menempel, dan itu normal. Hasil yang benar: `(received 32 characters)` (App Secret Meta panjangnya 32 karakter), lalu `Rotated app_secret.` Kalau angkanya bukan 32, langsung ulangi butir 2 dan 5 dengan nilai dari **Show**. Jangan Reset lagi.
6. Langsung jalankan verify:

   ```
   node --env-file=.env.local scripts/wa-provision.mjs --expect-ref=vjdmkxcrdiuhfrflrhkq --org=5a11e024-0001-4000-8000-000000000001 --phase=verify
   ```

   - **`All checks passed.`** → lanjut ke langkah 4.
   - **Baris `FAIL` yang memuat `code=190`** (token tidak valid): reset App Secret ikut mematikan token lama. Kerjakan langkah 4 **sekarang juga**.
   - **Baris `FAIL` yang memuat `does not belong to the token's app`**: nilai salah tempel. Ulangi butir 2 dan 5 dengan nilai dari tombol **Show** di Meta. Jangan Reset lagi.
7. Catat jam Reset (WIB) dan kirim ke agen.

Email alarm yang wajar malam ini, paling banyak satu email per jenis per jam:
- `Webhook WhatsApp ditolak: tanda tangan tidak valid (403)` di langkah 3;
- `Token WhatsApp tidak valid atau kedaluwarsa (Meta 190)` bila jalur B dipakai, atau bila verify di langkah 3 menunjukkan `code=190`.

### Langkah 4: token System User
Selama kiriman gagal, balasan AI untuk satu percakapan dicoba 3 kali, sekali per menit. Kalau jeda lebih dari sekitar 2–3 menit, balasan itu gagal permanen: muncul alarm `queue_job_failed`, chat mendapat catatan `Error: gagal memproses pesan…`, dan pelanggan tidak menerima balasan maupun permintaan maaf. Chat seperti itu dibalas manual sesudahnya (langkah 5 butir 4).

**Jalur A: System User kedua, tanpa jeda.**
1. Business Settings → System users → System User **kedua** → **Generate new token**:
   - aplikasi: **Sailendra** (bukan aplikasi lain di daftar);
   - masa berlaku: **Never** (lihat persiapan 1);
   - izin: `whatsapp_business_messaging` dan `whatsapp_business_management`.

   Salin token itu.
2. Di PowerShell jalankan:

   ```
   node --env-file=.env.local scripts/wa-provision.mjs --expect-ref=vjdmkxcrdiuhfrflrhkq --org=5a11e024-0001-4000-8000-000000000001 --phase=rotate --kind=access_token --confirm
   ```

   Di prompt `New System User token`, tempel token **sekali**, lalu Enter. Hasil yang benar: `(received N characters)` dengan N ratusan, lalu `Rotated access_token.`
3. Jalankan perintah verify dari langkah 3 butir 6. Harus berakhir `All checks passed.`
4. Cabut token System User **pertama**: pilih System User itu → **Revoke tokens**. Tombol ini mencabut semua token milik user itu, termasuk token yang bocor.
5. Jalankan verify sekali lagi. Harus tetap lulus, karena token baru milik System User kedua tidak ikut tercabut.
6. **Pastikan token lama sudah mati:** tempel nilai `WHATSAPP_ACCESS_TOKEN` dari `.env.local` ke Access Token Debugger Meta. Hasilnya harus tidak valid. Kalau masih valid, cabut token System User pemiliknya yang tampil di debugger. Kalau tombol Revoke tidak ada, hapus System User pertama: melepas aset saja tidak mencabut token. Lalu cek lagi.

**Jalur B: hanya satu System User, jeda kirim beberapa menit.**
1. Di PowerShell jalankan perintah rotasi token dari jalur A butir 2. Tunggu sampai prompt `New System User token` muncul, lalu biarkan menunggu.
2. Kabari agen "siap Revoke" dan tunggu jawaban "silakan", seperti langkah 3 butir 3.
3. Business Settings → System users → System User itu → **Revoke tokens**. Mulai saat ini kiriman gagal.
4. Langsung **Generate new token** dari System User yang sama, dengan pengaturan seperti jalur A butir 1. Token yang dibuat sesudah Revoke tetap berlaku. Salin token itu.
5. Tempel sekali di prompt PowerShell, lalu Enter. Hasil yang benar: `Rotated access_token.`
6. Jalankan perintah verify dari langkah 3 butir 6. Hasil yang benar: `All checks passed.`
7. Pastikan token lama sudah mati, seperti jalur A butir 6.

### Langkah 5: uji hidup
1. Dari HP uji (persiapan 8), kirim pesan ke nomor Sailendra. Balasan AI datang sekitar 1–2 menit kemudian, karena bot menunggu 60 detik setelah pesan terakhir. Uji ini sekaligus membuktikan App Secret baru (webhook masuk), kunci OpenAI baru, serta token dan proof baru (kiriman).
2. Di dashboard, buka chat HP uji itu, lalu balas manual dengan teks biasa. Balasan harus sampai di HP. Jangan pakai chat pelanggan: pesan uji akan sampai ke pelanggan, dan chat yang sudah lewat 24 jam ditolak Meta.
3. Hapus `WHATSAPP_ACCESS_TOKEN` dan `WHATSAPP_APP_SECRET` dari `.env.local` laptop. Nilainya bocor, dan aplikasi tidak memakainya lagi.
4. Kabari agen "selesai rotasi". Agen memeriksa malam itu juga:
   - kedua baris Vault WhatsApp (`app_secret` dan `access_token`) sudah diperbarui;
   - alarm `webhook_signature_invalid` hanya ada di sekitar jam Reset;
   - tidak ada `whatsapp_token_invalid` atau `queue_job_failed` sesudah langkah 4;
   - webhook dan kiriman kembali 200;
   - pesan yang sempat ditolak sudah dikirim ulang Meta;
   - job antrean yang `failed` sejak jam mulai sesi. Agen menyebut chat-nya (tanpa isi pesan), dan pemilik atau tim membalas manual dari dashboard.

## Kalau ada masalah
- **Uji lokal atau Test Chat gagal sebelum kunci lama dihapus (langkah 1 butir 2 atau 5):** kunci lama masih hidup. Kembalikan env Easypanel ke kunci lama dan Deploy bila sudah diganti, lalu periksa izin dan model yang diizinkan untuk kunci baru.
- **AI tidak membalas setelah kunci lama dihapus:** buat kunci baru lagi dengan izin dan model yang benar, ganti env dan `.env.local`, lalu Deploy.
- **Pesan masuk tidak muncul setelah langkah 3:** App Secret di Vault tidak cocok. Jalankan lagi perintah rotasi App Secret (langkah 3 butir 2) dengan nilai dari **Show** di Meta. Meta mengirim ulang webhook yang ditolak.
- **Kiriman gagal setelah langkah 4:** jalankan verify dan baca baris `FAIL`-nya.
  - `code=190`: token tidak valid. Buat token baru dari System User kedua, atau di jalur B dari System User yang sama, lalu jalankan lagi rotasi `--kind=access_token`.
  - Galat izin: aset System User itu belum lengkap (lihat persiapan 1).
  - `does not belong to the token's app`: App Secret sudah terbukti cocok di langkah 3, jadi tokennya dibuat untuk aplikasi lain. Buat ulang token dengan aplikasi **Sailendra**, lalu jalankan lagi rotasi `--kind=access_token`. Abaikan saran `--kind=app_secret` dari skrip, dan jangan Reset App Secret lagi.
- **Nilai App Secret baru hilang sebelum ditempel:** tidak perlu Reset lagi. Tombol **Show** di Meta menampilkannya kembali.

## Sesudah rotasi
- Kosongkan lagi riwayat clipboard (Win+V → **Clear all**).
- Agen menandai 0.2 ✅ di tracker lewat PR kecil.
- Setelah semua kunci lama dicabut, nilai di riwayat git tidak berbahaya lagi. Membersihkan riwayat git tidak wajib.
- Easypanel dengan builder Nixpacks menanam nilai env ke metadata image di VPS, dan image lama masih memuat nilai lama. Setelah dicabut, nilai itu tidak berbahaya. Pindah ke builder yang memakai BuildKit secrets (rekomendasi 3 KEA-13) dicatat sebagai pekerjaan terpisah, tidak dikerjakan sekarang.
