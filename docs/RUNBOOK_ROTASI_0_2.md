# Runbook: rotasi kredensial yang bocor (0.2, KEA-13)

Kredensial produksi pernah ter-commit di riwayat git (`log_deploy.md` dan versi lama `database/migrate_env_to_settings.sql`). Nilainya sama dengan yang dipakai sekarang, jadi harus dirotasi. Rotasi ini salah satu gerbang tenant ke-2 (D43).

- **Jadwal:** Selasa 8 Desember 2026, 21.00–23.00 WIB, disetujui pemilik 7 Desember (D46). Ini jam paling sepi: 9 pesan dalam 10 hari kerja terakhir, dan jam 22 tidak ada pesan sama sekali. Cadangannya Rabu 9 Desember di jam yang sama.
- **Lama sesi:** sekitar 60 menit. Kiriman WhatsApp terhenti dua kali: sekitar 1–3 menit di langkah 3, dan beberapa menit di langkah 4. Webhook masuk hanya terhenti di langkah 3.
- **Yang mengerjakan:** pemilik. Agen memandu lewat chat dan memeriksa log Supabase malam itu juga, karena log API Supabase hanya tersimpan sekitar 1 hari.

## Aturan selama sesi
- **Semua secret ditempel sendiri oleh pemilik**, hanya di dashboard vendor, Environment Easypanel, `.env.local`, atau prompt tersembunyi `wa-provision`. Jangan kirim nilai secret ke chat, email, atau dokumen.
- **Jangan kirim screenshot halaman yang memuat secret:** pengaturan dasar aplikasi Meta setelah **Show**, hasil wizard **Buat token**, dialog kunci OpenAI, tab Environment Easypanel (semua nilai tampil polos), Access Token Debugger, dan log build atau deploy Easypanel. Laporkan hasil ke agen sebagai teks, misalnya `All checks passed.` atau jam Reset.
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
| Token System User WhatsApp | Vault | semua kiriman WhatsApp | cabut token lama → token baru → `--kind=access_token` → pastikan token lama mati |
| Kunci Komerce *Shipping Cost* dan *Shipping Delivery* | mungkin masih di env Easypanel | **tidak dipakai kode** sejak Mei 2026 | regenerate (mematikan nilai lama), hapus env, tanpa pengganti |

Tidak ikut dirotasi:
- **Verify token webhook**: sudah dibuat ulang 1 Desember 2026.
- **`CRON_SECRET`, service role Supabase, Zoom, Resend, VAPID**: tidak ada di file yang bocor.

## Fakta Meta (dicek 7 Desember 2026)
- Aplikasi Meta untuk WhatsApp Sailendra bernama **N8N RAG Chatbot** (App ID `1000574308956723`), di portofolio bisnis **Sailendra Organizer**. Di daftar aplikasi ada juga aplikasi n8n lain; jangan tertukar.
- Token WhatsApp dipegang System User **ragAdmin** (Admin). Asetnya: aplikasi N8N RAG Chatbot, akun WhatsApp dan akun pengiriman pesan Sailendra Organizer, semuanya Akses penuh.
- Portofolio juga punya **Conversions API System User** (Employee) untuk pixel website. **Jangan disentuh.**
- Kuota System User Meta (1 Admin + 1 Employee) sudah penuh, jadi token diganti lewat ragAdmin sendiri: cabut dulu, lalu buat yang baru (D46).
- Wizard **Buat token**: Pilih aplikasi → Tetapkan tanggal kedaluwarsa → Tetapkan izin. Masa berlaku bawaannya **60 hari (Direkomendasikan)**; pilih **Jangan pernah**, karena aplikasi tidak bisa memperpanjang token sendiri. Izin bawaannya sudah 4 dan cukup: `business_management`, `whatsapp_business_messaging`, `whatsapp_business_management`, `whatsapp_business_manage_events`.
- Tidak ada sistem lain yang memakai token ragAdmin atau App Secret N8N RAG Chatbot (dikonfirmasi pemilik).
- `WHATSAPP_ACCESS_TOKEN` lama masih ada di `.env.local` dan sudah diperiksa pemilik di Access Token Debugger. Jangan hapus nilainya sebelum langkah 4 selesai, karena nilai itu dipakai untuk memastikan token lama sudah mati.

## Persiapan (sebelum hari H)
1. **System User Meta:** sudah dicek 7 Desember (lihat *Fakta Meta*). Tidak ada yang perlu dibuat.
2. **Meta App Secret:** di pengaturan dasar aplikasi N8N RAG Chatbot (App settings → Basic), klik **Show** sekali untuk menguji password dan 2FA. Nilai yang tampil adalah nilai lama: jangan disalin. Kalau re-autentikasi gagal, tunda rotasi sampai beres, karena setelah Reset nilai baru hanya bisa dilihat lewat **Show**. Bila tampilan Meta berbahasa Indonesia, nama tombolnya ikut diterjemahkan.
3. **OpenAI** (dashboard platform):
   - Catat semua kunci API dan service account di organisasi dan proyek, lalu tandai kunci produksi (`sk-svcacct-…`).
   - Nilai OpenAI di versi lama `migrate_env_to_settings.sql` adalah kunci produksi yang sama dengan huruf pertama hilang, bukan kunci lain. Di hari H tetap hapus kunci lama lain yang tidak Anda pakai secara sadar.
   - Cek pemakaian per kunci, apakah ada aktivitas yang tidak dikenal. Kalau ada, simpan buktinya sebelum kunci dihapus.
   - Cek pengaturan proyek: model yang diizinkan harus mencakup `gpt-6-luna` (balasan AI, ringkasan percakapan panjang dan ringkasan proposal; sebelum 3.13 `gpt-4o` dan `gpt-4o-mini`) dan `text-embedding-3-small`. Cek juga batas belanja dan rate limit.
4. **Pemakai lain:** pastikan tidak ada sistem lain yang memakai kedua kunci Komerce. Token ragAdmin dan App Secret sudah dikonfirmasi tidak dipakai sistem lain.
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
   - Meta App Dashboard aplikasi **N8N RAG Chatbot** → App settings → Basic, bagian **App secret**;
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
   - **Baris `FAIL` yang memuat `code=190`** (token tidak valid): reset App Secret ikut mematikan token lama. Kerjakan langkah 4 **sekarang juga**, termasuk **Batalkan token**.
   - **Baris `FAIL` yang memuat `does not belong to the token's app`**: nilai salah tempel. Ulangi butir 2 dan 5 dengan nilai dari tombol **Show** di Meta. Jangan Reset lagi.
7. Catat jam Reset (WIB) dan kirim ke agen.

Email alarm yang wajar malam ini, paling banyak satu email per jenis per jam:
- `Webhook WhatsApp ditolak: tanda tangan tidak valid (403)` di langkah 3;
- `Token WhatsApp tidak valid atau kedaluwarsa (Meta 190)` di langkah 4, atau sudah di langkah 3 bila verify menunjukkan `code=190`.

### Langkah 4: token System User ragAdmin (jeda kirim beberapa menit)
Kuota System User sudah penuh (lihat *Fakta Meta*), jadi token lama dicabut dulu, lalu token baru dibuat dari ragAdmin. Kiriman gagal sejak **Batalkan token** sampai `Rotated access_token.` muncul.

Selama kiriman gagal, balasan AI untuk satu percakapan dicoba 3 kali, sekali per menit. Kalau jeda lebih dari sekitar 2–3 menit, balasan itu gagal permanen: muncul alarm `queue_job_failed`, chat mendapat catatan `Error: gagal memproses pesan…`, dan pelanggan tidak menerima balasan maupun permintaan maaf. Chat seperti itu dibalas manual sesudahnya (langkah 5 butir 4).

1. Di PowerShell jalankan:

   ```
   node --env-file=.env.local scripts/wa-provision.mjs --expect-ref=vjdmkxcrdiuhfrflrhkq --org=5a11e024-0001-4000-8000-000000000001 --phase=rotate --kind=access_token --confirm
   ```

   Tunggu sampai prompt tersembunyi `New System User token` muncul, lalu **biarkan menunggu**.
2. Di Business Suite buka Pengaturan → Pengguna → **Pengguna sistem**, lalu klik **ragAdmin**. Jangan pilih Conversions API System User.
3. Kabari agen "siap cabut token" dan tunggu jawaban "silakan", seperti langkah 3 butir 3.
4. Klik **Batalkan token**, lalu konfirmasi bila diminta. Mulai saat ini kiriman gagal.
5. Langsung klik **Buat token** (masukkan password bila diminta):
   - Pilih aplikasi: **N8N RAG Chatbot** → **Berikutnya**;
   - Kedaluwarsa token: pilih **Jangan pernah** (bawaannya 60 hari) → **Berikutnya**;
   - Izin: biarkan 4 izin bawaan (lihat *Fakta Meta*) → **Buat token**.

   Salin token yang muncul. Token yang dibuat sesudah **Batalkan token** tetap berlaku.
6. Klik jendela PowerShell, tempel token **sekali**, lalu Enter. Hasil yang benar: `(received N characters)` dengan N ratusan, lalu `Rotated access_token.`
7. Jalankan perintah verify dari langkah 3 butir 6. Hasil yang benar: `All checks passed.`
8. **Pastikan token lama sudah mati:** tempel nilai `WHATSAPP_ACCESS_TOKEN` dari `.env.local` ke Access Token Debugger Meta (developers.facebook.com/tools/debug/accesstoken). Hasilnya harus tidak valid. Kalau masih valid, kabari agen sebelum lanjut.

### Langkah 5: uji hidup
1. Dari HP uji (persiapan 8), kirim pesan ke nomor Sailendra. Balasan AI datang sekitar 1–2 menit kemudian, karena bot menunggu 60 detik setelah pesan terakhir. Uji ini sekaligus membuktikan App Secret baru (webhook masuk), kunci OpenAI baru, serta token dan proof baru (kiriman).
2. Di dashboard, buka chat HP uji itu, lalu balas manual dengan teks biasa. Balasan harus sampai di HP. Jangan pakai chat pelanggan: pesan uji akan sampai ke pelanggan, dan chat yang sudah lewat 24 jam ditolak Meta.
3. Hapus `WHATSAPP_ACCESS_TOKEN` dan `WHATSAPP_APP_SECRET` dari `.env.local` laptop. Nilainya bocor, dan aplikasi tidak memakainya lagi.
4. Kabari agen "selesai rotasi". Agen memeriksa malam itu juga:
   - kedua baris Vault WhatsApp (`app_secret` dan `access_token`) sudah diperbarui;
   - alarm `webhook_signature_invalid` hanya ada di sekitar jam Reset;
   - alarm `whatsapp_token_invalid` hanya ada di sekitar langkah 4 (atau sejak langkah 3 bila verify menunjukkan `code=190`), tidak sesudahnya;
   - webhook dan kiriman kembali 200;
   - pesan yang sempat ditolak sudah dikirim ulang Meta;
   - job antrean yang `failed` sejak jam mulai sesi. Agen menyebut chat-nya (tanpa isi pesan), dan pemilik atau tim membalas manual dari dashboard.

## Kalau ada masalah
- **Uji lokal atau Test Chat gagal sebelum kunci lama dihapus (langkah 1 butir 2 atau 5):** kunci lama masih hidup. Kembalikan env Easypanel ke kunci lama dan Deploy bila sudah diganti, lalu periksa izin dan model yang diizinkan untuk kunci baru.
- **AI tidak membalas setelah kunci lama dihapus:** buat kunci baru lagi dengan izin dan model yang benar, ganti env dan `.env.local`, lalu Deploy.
- **Pesan masuk tidak muncul setelah langkah 3:** App Secret di Vault tidak cocok. Jalankan lagi perintah rotasi App Secret (langkah 3 butir 2) dengan nilai dari **Show** di Meta. Meta mengirim ulang webhook yang ditolak.
- **Kiriman gagal setelah langkah 4:** jalankan verify dan baca baris `FAIL`-nya.
  - `code=190`: token tidak valid. Buat token baru lagi dari ragAdmin (langkah 4 butir 5, tanpa **Batalkan token**), lalu jalankan lagi rotasi `--kind=access_token` (langkah 4 butir 1).
  - Galat izin: aset ragAdmin tidak lengkap. Harus ada aplikasi N8N RAG Chatbot, akun WhatsApp dan akun pengiriman pesan Sailendra Organizer, semuanya Akses penuh (lihat *Fakta Meta*).
  - `does not belong to the token's app`: App Secret sudah terbukti cocok di langkah 3, jadi tokennya dibuat untuk aplikasi lain. Buat ulang token dengan aplikasi **N8N RAG Chatbot**, bukan aplikasi n8n lain, lalu jalankan lagi rotasi `--kind=access_token`. Abaikan saran `--kind=app_secret` dari skrip, dan jangan Reset App Secret lagi.
- **Nilai App Secret baru hilang sebelum ditempel:** tidak perlu Reset lagi. Tombol **Show** di Meta menampilkannya kembali.

## Sesudah rotasi
- Kosongkan lagi riwayat clipboard (Win+V → **Clear all**).
- Agen menandai 0.2 ✅ di tracker lewat PR kecil.
- Setelah semua kunci lama dicabut, nilai di riwayat git tidak berbahaya lagi. Membersihkan riwayat git tidak wajib.
- Easypanel dengan builder Nixpacks menanam nilai env ke metadata image di VPS, dan image lama masih memuat nilai lama. Setelah dicabut, nilai itu tidak berbahaya. Pindah ke builder yang memakai BuildKit secrets (rekomendasi 3 KEA-13) dicatat sebagai pekerjaan terpisah, tidak dikerjakan sekarang.
