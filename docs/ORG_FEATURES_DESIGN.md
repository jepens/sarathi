# Desain: fitur opsional per org (`org_features`), IJK sebagai tenant ke-2 (target Januari 2027)

Status: **rencana final 2026-11-30**, dipilih dari dua desain yang bersaing (penilaian dan cangkokannya tidak disalin ke sini). Keputusan pemilik dicatat di `docs/SAAS_PROGRESS.md` sebagai D40–D45, termasuk jawaban bagian 4: K1 = (a) Cekat diperpanjang 3 Des dan 3 Jan (D41); K2 = (a) akun Zoom IJK sendiri dan K3 = (a) akun Resend platform dengan `mail.qissah.id` (D44); K5 = (b) jam kirim 08.00–20.00 WIB (D45); K6 = (a) **keenam fitur harus lulus uji** sebelum hari H (D41), bukan rekomendasi (b) di bawah. K4 (kalimat janji AI untuk IJK) menunggu jawaban sales IJK; kalimatnya disimpan di pengaturan `proposals`, jadi bisa diganti tanpa kode. Domain dan merek: D42 (`app.qissah.id`, "Sarathi by Qissah"); sejak 2026-12-08 nama produknya Qissah (D50). PR-2 = migrasi 0076 (lampiran A).

## Ringkasan
- **Satu tabel baru, `org_features` (migrasi 0076).**
  - Isinya satu baris per org per fitur: saklar, pengaturan non-rahasia, dan (khusus Zoom) rujukan ke secret di Vault.
  - Hanya service role yang bisa membaca atau mengubahnya, jadi tenant tidak bisa menyalakan apa pun.
  - Tim menyalakan fitur lewat skrip baru `scripts/org-features.mjs`:
    - setiap perubahan dry-run dulu;
    - `--confirm` hanya setelah Anda setuju;
    - secret hanya lewat prompt tersembunyi yang Anda ketik sendiri.
- **Enam saklar:** email, proposal, meeting, Zoom, digest, dan follow-up AI.
  - Chip "Manual" berlaku untuk semua org, tanpa saklar.
  - Flow Brief Acara juga tanpa saklar. Flow tersedia begitu template-nya ada di WABA tenant itu.
- **Sailendra tidak berubah sampai IJK selesai pindah.**
  - Migrasi langsung mengisi 5 fitur Sailendra dalam keadaan ON.
  - Selama pengaturannya kosong, kode tetap memakai env yang sekarang, tetapi hanya untuk org default.
  - Org lain yang saklarnya ON tetapi tanpa pengaturan mendapat "dilewati" atau "link menyusul". Org itu tidak pernah memakai Zoom, pengirim email, atau nomor Sailendra, dan ini dikunci uji otomatis.
  - Sailendra dipindah penuh ke pengaturan per org di akhir Januari, setelah musim acara.
- **IJK mulai dengan semua fitur mati**, lalu dinyalakan satu per satu, masing-masing setelah uji asapnya.
  - Saklar adalah data, jadi fitur yang terlambat siap bisa dinyalakan belakangan tanpa kode dan tanpa deploy.
  - Contoh: Flow yang masih menunggu verifikasi Meta, atau Zoom yang menunggu admin IJK.
- **12 PR kecil ditambah 1 opsional**, sekitar 10 hari kerja kode Claude.
  - Jalur kritisnya bukan kode, melainkan verifikasi bisnis dan template Meta IJK, aplikasi Zoom IJK, DNS qissah.id, dan gerbang tenant ke-2 (dokumen hukum/DPA, rotasi kunci 0.2, domain netral). Semua gerbang itu tetap berlaku.
- **Paling mendesak:** Cekat jatuh tempo **Kamis, 3 Desember** (K1).

## 1. Keputusan yang dicatat di SAAS_PROGRESS (ikut PR-2)
- **D40:** fitur yang dulu khusus Sailendra kini tersedia untuk semua org.
  - Fitur yang tidak umum bersifat opsional per org dan dinyalakan atau dimatikan oleh tim Qissah di `org_features`.
  - D40 menggantikan D26 dan daftar "khusus Sailendra" di D8.
  - Penundaan registri template/Flow (D29, 2.5a) tetap berlaku.
- **D41:** cakupan IJK saat pindah adalah email proposal/FNA, booking Zoom oleh AI, digest pagi, Flow Brief Acara, follow-up AI 2 langkah, dan chip "Manual".
- **D42:** domain platform `app.qissah.id` dengan kredit "Sarathi by Qissah" (kredit ini berakhir dengan D50: nama produk kini Qissah). Email platform dikirim dari `mail.qissah.id`.

## 2. Daftar PR
Ukuran: S = paling lama setengah hari, M = 1–2 hari. Setiap merge ke `main` langsung ter-deploy otomatis oleh Easypanel (sekitar 2 menit; dikonfirmasi pemilik 2026-12-01), jadi prasyarat env dan DNS harus siap sebelum merge.

| PR | Isi | Migrasi | Usaha | Bergantung pada | Target |
|---|---|---|---|---|---|
| PR-1 | Chip "Manual" di daftar chat, ditambah penanda `source: ai` pada balasan AI | Tidak | S | – | 1–2 Des |
| PR-2 | 0076 `org_features`, 3 fungsi Vault, isian 5 fitur Sailendra, pgTAP, fingerprint; catat D40–D42 | **Ya** (persetujuan D1, lalu fingerprint ditutup di PR yang sama) | S–M | – | 2–4 Des |
| PR-3 | Pembaca saklar dan `requireFeature`; ganti 9 titik cek "org default"; cek ulang saat AI memanggil alat meeting; menu proposal disembunyikan bila fitur mati; hapus mesin D26; uji isolasi KEA-7 | Tidak | M | **0076 sudah diterapkan sebelum PR-3 dideploy** | 7–9 Des |
| PR-4 | Skrip `org-features.mjs`: status, set, zoom-secret, zoom-test, email-test, offboard | Tidak | S–M | PR-2 | 9–10 Des |
| PR-5 | Proposal dan email per org: pengirim dan reply-to, subjek dan tanda tangan dari Profil Bisnis, prefix nomor proposal, kalimat janji AI, filter org_id, jalur PDF lama tidak bisa dibuat lagi | Tidak | M | PR-3 | 10–11 Des |
| PR-6 | Meeting dan Zoom per org: secret di Vault, cache token per akun Zoom, undangan dan WA sales dari pengaturan org, durasi, zoom-check | Tidak | M | PR-3, PR-4 | 14–15 Des |
| PR-7 | Digest pagi per org | Tidak | S | PR-3 | 15 Des |
| PR-8 | Follow-up AI 2 langkah (ditambah jam kirim bila K5 = b) | Tidak | M | PR-1, PR-3, PR-4 | 16–18 Des |
| PR-9 | Brief Acara netral: JSON tanpa "tim Sailendra"; catatan "tawarkan meeting" hanya bila meeting ON | Tidak | S | PR-3 | 14 Des, sebelum Flow IJK dibuat |
| PR-10 | Tab Pengaturan "Fitur" (baca saja, "Diatur oleh tim Qissah") | Tidak | S | PR-3 | 21–22 Des, boleh setelah hari H |
| PR-11 | Kredit "Sarathi by Qissah"; fallback VAPID dan email alarm ke qissah.id | Tidak | S | domain siap | 8–11 Des |
| PR-12 | Bersih-bersih: hapus fallback env Sailendra, uji statis env lama | Tidak | S | PR-5 sampai PR-7 live; pengaturan Sailendra terisi dan lulus uji | akhir Jan |
| PR-13 (opsional) | Teks notifikasi pembayaran/pembatalan netral (sekarang bergaya toko: "pcs", "dikirim") | Tidak | S | hanya bila IJK memakai status booking | Des |

## 3. Langkah manual untuk IJK, per fitur

### 3.0 Prasyarat bersama (sekali)
1. **Verifikasi bisnis Meta IJK dan kualitas nomor** (Anda, minggu ini). Cek di Business Suite. Bila belum terverifikasi, mulai sekarang, karena Flow tidak bisa dipublikasikan atau dikirim tanpanya.
2. **Jalur Messaging account A atau B** (rencana IJK, C1). Template harus dibuat di Messaging account yang dipakai aplikasi IJK. Di jalur B, akun baru mulai dengan nol template.
3. **Domain `app.qissah.id`** (Anda, minggu 2), ikuti `docs/RUNBOOK_DOMAIN_NETRAL.md`.
   - Aplikasi Meta IJK dibuat langsung di host baru.
   - Undangan login IJK dikirim setelah domain hidup, karena tautannya memakai domain produksi.
4. **Org IJK dan nomornya:** `tenant-provision`, lalu `wa-provision` fase status, app, number dan verify, sesuai rencana IJK.
5. **Profil Bisnis IJK lengkap:** nama bisnis, nama asisten, nama dan nomor hand-off, website. Isinya dipakai di email proposal dan undangan meeting. Bila nomor hand-off dikosongkan, baris kontak di email ikut hilang.

### 3.1 Email pengirim (`email`)
- **Anda:**
  1. Cek milik siapa akun Resend di balik `RESEND_API_KEY`, dan paketnya. Paket Free dibatasi 100 email per hari untuk semua tenant bersama.
  2. Di Resend, buka Domains, lalu Add `mail.qissah.id`.
  3. Pasang record yang ditampilkan Resend di DNS qissah.id:
     - DKIM: TXT `resend._domainkey.mail.qissah.id`;
     - SPF dan MX di `send.mail.qissah.id`;
     - DMARC: `_dmarc.qissah.id` = `v=DMARC1; p=none; rua=mailto:<alamat Anda>`.
  4. Tunggu sampai statusnya Verified.
- **Tim:** set pengaturan IJK: `from` = "PT Inti Jasa Kreatif <ijk@mail.qissah.id>", `reply_to` = email sales IJK.
- **Tim:** jalankan `--phase=email-test` ke inbox Gmail dan Outlook tim.
  - SPF dan DKIM harus "pass".
  - Balasan harus masuk ke inbox IJK.
- **Waktu:** sekitar 1 hari, karena menunggu DNS.

### 3.2 Proposal dan FNA (`proposals`)
- **Tim:** set `ref_prefix` = "IJK", dan `ai_promise` sesuai K4.
- **Uji:** dari Pipeline, unggah PDF penawaran, buat ringkasan FNA, lalu kirim ke email uji Anda. Cek:
  - subjek "Penawaran Awal Acara dari PT Inti Jasa Kreatif (IJK-…)";
  - tanda tangan dari Profil Bisnis IJK;
  - reply-to mengarah ke sales IJK.
- **Tes Chat:** pastikan kalimat janji AI sesuai K4.

### 3.3 Meeting dan Zoom (`zoom`, `meetings`), termasuk notifikasi sales
1. **Anda atau admin Zoom IJK** (sekitar 30 menit), di akun Zoom IJK:
   - Buka Zoom App Marketplace, Develop, Build App, lalu pilih Server-to-Server OAuth.
   - Scope: `meeting:write:meeting:admin` dan `meeting:delete:meeting:admin`.
   - Klik Activate.
   - Catat Account ID, Client ID, dan email user Zoom yang menjadi host.
2. **Tim:** `--phase=set --feature=zoom` dengan account_id, client_id dan host_user (tanpa Client Secret). Baris zoom harus ada sebelum secret bisa disimpan.
3. **Anda:** salin Client Secret langsung dari halaman Zoom ke `--phase=zoom-secret` (prompt tersembunyi). Jangan kirim secret lewat chat atau email.
4. **Tim:**
   - `--phase=set --feature=zoom --enable`: secret hanya diberikan selama zoom ON. Ini aman selama meetings mati, sebab AI belum mem-booking apa pun;
   - lalu `--phase=zoom-test --confirm`, yang membuat dan menghapus satu meeting uji. Ini juga membuktikan apakah API jalan di paket Free.
5. **Template `meeting_notify`** di WhatsApp Manager IJK:
   - kategori UTILITY, bahasa `id`, 4 variabel body seperti milik Sailendra, dengan contoh nilai;
   - body tidak boleh diawali atau diakhiri variabel;
   - review paling lama 24 jam. Meta bisa menggolongkannya MARKETING, dan itu tetap bisa dipakai.
6. **Tim:** set pengaturan meeting:
   - `sales_emails`;
   - `notify_wa`: nomor WA sales, bukan nomor bisnis IJK;
   - `duration_min`: 40 bila paket Zoom Free.
7. **Tanya IJK sekarang soal aturan meeting.** Saat ini aturannya: hari kerja, 10.00–22.00 WIB, maksimal 4 per hari, jeda 15 menit, sampai 30 hari ke depan. Kalau IJK butuh aturan lain, itu pekerjaan kode (2.6).
8. **Uji asap di hari H:**
   - HP tim meminta meeting ke nomor IJK;
   - cek link Zoom di chat, undangan di email sales (Gmail dan Outlook), dan WA ke sales;
   - lalu batalkan meeting uji.

### 3.4 Digest pagi (`digest`)
- Template `followup_digest` di WABA IJK: UTILITY, bahasa `id`, 3 variabel (tanggal, jumlah lead, jumlah booking).
- **Tim:** set `to` (1–5 nomor, bukan nomor bisnis IJK) dan `hour`.
- **Uji:** pagi sesudah fitur dinyalakan. Digest hanya terkirim bila ada yang dilaporkan, yaitu lead diam 3 hari atau lebih, atau booking dalam 7 hari ke depan. Pagi tanpa data memang tidak mengirim apa pun, dan itu bukan error.

### 3.5 Flow Brief Acara (tanpa saklar)
1. **Setelah PR-9**, di WhatsApp Manager IJK, buka Flows, lalu Create:
   - buat Flow tanpa endpoint dan tempel JSON netral dari `docs/flow-brief-acara.json`;
   - id field jangan diubah; opsi pilihan disesuaikan dengan jawaban IJK;
   - uji dulu sebagai draft di preview, baru Publish. Flow tidak bisa diedit setelah dipublikasikan.
2. **Template MARKETING**, misalnya `brief_acara_ijk`:
   - isi dan footer atas nama IJK;
   - tombol FLOW "Isi Brief Acara" yang menunjuk ke Flow tadi, layar pertama `ACARA`;
   - review paling lama 24 jam.
3. **Pastikan tidak ada Flow Cekat yang masih dikirim dari nomor IJK.** Sejak audit 2026-12-11 (KUA-108), Qissah hanya memperlakukan kiriman sebagai Brief Acara bila ada `jenis_acara` atau `jumlah_peserta` (wajib di setiap versi Flow). Form lain disimpan di inbox sebagai jawaban form, tanpa konfirmasi dan tanpa mengubah tahap lead. Karena itu id field Brief Acara jangan diubah.
4. **Uji di hari H:**
   - agen mengirim template lewat dialog Kirim Template ke HP tim, lalu HP tim mengisi form;
   - data lead harus terisi dan tahap pindah ke qualifying;
   - balasan konfirmasi harus atas nama IJK.
5. Catat id Flow dan nama template di catatan onboarding IJK, bukan di kode.

### 3.6 Follow-up AI (`ai_followups`)
- **Anda:** salin kedua prompt Cekat (180 dan 580 menit, keduanya sudah ada di survei). Sesuaikan prompt ke-2 dengan K4, karena sekarang menyebut "penawaran bisa dikirim di chat ini".
- **Tim:** set `steps`, `handoff_after_last` dan `send_hours` sesuai K5.
- **Uji dengan `delay_min` 5 dan 10 memakai HP tim** (dihitung kumulatif dari balasan AI terakhir dan harus naik; config menolak nilai di bawah 5), lalu kembalikan ke 180/580. Yang dicek:
  - follow-up 1 dan 2 terkirim;
  - urutan berhenti bila HP tim membalas atau agen membalas;
  - handoff memunculkan chip Manual.
- **Hari H:** matikan Followups di Cekat lebih dulu (rencana IJK, langkah 10), supaya pelanggan tidak menerima pesan ganda.

### 3.7 Chip "Manual"
Tidak ada langkah manual. Chip berlaku untuk semua org setelah PR-1.

### 3.8 Urutan menyalakan fitur
Urutannya: email, proposal, Zoom, meeting, digest, lalu follow-up AI.
- Untuk setiap fitur: `--enable` (dry-run, Anda setuju, lalu `--confirm`), kemudian uji asap, baru lanjut ke fitur berikutnya.
- Untuk mematikan: `--disable`, berlaku paling lama 60 detik.

### 3.9 Transkrip pesan suara (`voice_notes`, ditambahkan 2026-12-09, D52)
Bukan bagian dari rencana IJK semula. Migrasi 0077 menambah `voice_notes` ke daftar fitur.
- **Yang terjadi bila aktif:** pesan suara pelanggan (sampai 5 menit dan 2 MB) dikirim ke model transkripsi OpenAI; teksnya muncul di bawah rekaman di halaman Chat, bertanda "Transkrip otomatis (bisa keliru)". Rekaman yang lebih panjang hanya diberi catatan. AI tetap tidak membalas pesan suara dan tidak membaca transkripnya.
- **Biaya:** US$0,0045 per menit audio, ditanggung platform.
- **Tim:** fitur ini tidak punya pengaturan. Buat file berisi `{}` di luar repo, lalu `--phase=set --feature=voice_notes --config=<file> --enable` (dry-run, Anda setuju, lalu `--confirm`).
- **Uji asap:** kirim pesan suara pendek dari HP tim; transkripnya muncul di chat dalam beberapa detik tanpa memuat ulang halaman.
- **Sebelum menyalakan untuk sebuah tenant:** rekaman suara pelanggannya dikirim ke OpenAI, jadi pastikan tenant itu setuju (draf `docs/legal/`, aktivitas #19 di register).

### 3.10 Bacaan foto (`photo_reading`, ditambahkan 2026-12-09, D53)
Bukan bagian dari rencana IJK semula. Migrasi 0078 menambah `photo_reading` ke daftar fitur.
- **Yang terjadi bila aktif:** foto pelanggan (JPEG atau PNG, sampai 5 MB) dikirim ke model `gpt-6-luna` di OpenAI; catatan singkat tentang isinya muncul di bawah foto di halaman Chat, bertanda "Bacaan otomatis (bisa keliru)". Untuk bukti transfer catatan memuat nama bank atau dompet digital, jumlah, waktu, nama pengirim dan penerima, status dan nomor referensi, dan ditutup dengan pengingat untuk mengecek mutasi rekening. Kartu identitas hanya disebut jenisnya. Stiker, video dan dokumen tidak dibaca. AI tetap tidak membalas foto, termasuk bukti transfer, dan tidak membaca catatannya.
- **Biaya:** pada uji 2026-12-09, 2.000 sampai 3.300 token masukan per foto, yaitu sekitar US$0,0002 sampai US$0,0004 per foto, ditanggung platform.
- **Tim:** fitur ini tidak punya pengaturan. Buat file berisi `{}` di luar repo, lalu `--phase=set --feature=photo_reading --config=<file> --enable` (dry-run, Anda setuju, lalu `--confirm`).
- **Uji asap:** kirim satu foto dari HP tim; catatannya muncul di bawah foto dalam beberapa detik tanpa memuat ulang halaman.
- **Sebelum menyalakan untuk sebuah tenant:** foto pelanggannya, termasuk bukti transfer dan kartu identitas bila dikirim, diteruskan ke OpenAI, jadi pastikan tenant itu setuju (draf `docs/legal/`, aktivitas #20 di register).

## 4. Keputusan Anda

**K1. Cekat (batas Kamis, 3 Des)**
- Opsi:
  - (a) Perpanjang Pro bulanan pada 3 Des dan 3 Jan (sekitar Rp3 juta). Batalkan sebelum 3 Feb setelah 7 hari bersih.
  - (b) Pindah nomor paling lambat 22 Des dengan chip Manual dan follow-up saja; fitur lain dinyalakan Januari lewat saklar. Hemat Rp1,5 juta, tetapi hari H jatuh di musim acara dan menjelang libur.
- **Rekomendasi: (a).** Sesuai target Januari.

**K2. Zoom IJK**
- Opsi:
  - (a) Akun Zoom IJK sendiri dengan aplikasi Server-to-Server milik IJK.
  - (b) Meminjam akun Zoom Sailendra.
- Soal paket: Free memutus meeting di 40 menit; Pro tanpa batas itu.
- **Rekomendasi: (a).** Opsi (b) membuat host yang sama bisa dobel-booking, karena batas harian dan cek bentrok dihitung per org. Nama klien IJK juga akan masuk ke akun Sailendra.
- Pilih Pro bila meeting klien IJK biasanya lebih dari 40 menit.

**K3. Pengirim email**
- Opsi:
  - (a) Akun Resend yang sekarang, domain `mail.qissah.id`, nama tampilan IJK, reply-to sales IJK.
  - (b) Subdomain IJK sendiri, misalnya `mail.ijk.co.id`. Pengelola DNS IJK memasang record-nya. Tanpa kode.
  - (c) Akun Resend milik IJK, dengan kunci di Vault. Ini butuh kode tambahan.
- **Rekomendasi: (a) sekarang, (b) nanti bila IJK ingin alamat ijk.co.id.**
- Mohon sebutkan pemilik akun Resend dan paketnya. Bila masih Free, naikkan ke Pro sebelum tenant ke-3.

**K4. Janji AI soal penawaran IJK**
- Latar belakang:
  - Persona Cekat IJK berjanji "Penawaran resmi kami kirim di chat ini maksimal 2 jam kerja".
  - Kalimat bawaan Qissah berjanji "ke email dalam 24 jam".
- Opsi:
  - (a) "Proposal dikirim ke email setelah direview tim", tanpa janji waktu.
  - (b) Tetap seperti praktik Cekat: penawaran di chat, paling lama 2 jam kerja.
  - (c) Gabungan: penawaran awal di chat paling lama 2 jam kerja, proposal lengkap menyusul ke email.
- **Rekomendasi:** tanyakan sales IJK apa yang benar-benar mereka lakukan. Selama belum ada jawaban, pakai (a). Kalimat ini disimpan di pengaturan, jadi bisa diganti tanpa kode. Prefix nomor proposal: "IJK".

**K5. Follow-up AI**
- Opsi:
  - (a) Persis seperti Cekat: 180 dan 580 menit, handoff setelah langkah 2, tanpa jam tenang.
  - (b) Seperti (a), ditambah jam kirim 08.00–20.00 WIB. Langkah yang jatuh di luar jam itu ditunda ke 08.00 bila masih dalam 24 jam Meta, dan dilewati bila tidak. Tambahan kerja sekitar setengah hari.
  - (c) Tanpa handoff.
- **Rekomendasi: (b).**
  - Dengan jeda 580 menit, balasan AI pukul 15.00 membuat follow-up ke-2 terkirim sekitar pukul 00.40. Itu kurang pantas untuk klien korporat.
  - Handoff setelah langkah 2 cocok dengan yang terlihat di Cekat.

**K6. Aturan go/no-go hari H**
- Opsi:
  - (a) Pindah hanya bila keenam fitur lulus uji.
  - (b) Pindah bila inti siap: WhatsApp, chip Manual, follow-up AI, dan email proposal. Zoom, digest dan Flow dinyalakan lewat saklar begitu masing-masing lulus uji, ditargetkan di minggu yang sama.
- **Rekomendasi: (b).** Verifikasi Meta dan admin Zoom IJK di luar kendali kita, dan Cekat tetap menjadi jalan mundur.

## 5. Data yang perlu diminta (bukan keputusan)
1. Email sales IJK, untuk reply-to dan penerima undangan meeting.
2. Nomor WA sales untuk notifikasi meeting, serta nomor WA dan jam untuk digest.
3. Paket Zoom IJK, siapa admin-nya, dan email host.
4. Aturan meeting IJK (lihat 3.3).
5. Opsi Brief Acara. Bila sama dengan Sailendra, tidak perlu kode.
6. Apakah agen IJK akan menandai booking lunas atau batal di Qissah. Bila ya, kerjakan PR-13.
7. Status verifikasi bisnis Meta IJK.
8. Dari Anda: logo Qissah (versi putih dan hitam) untuk PR-11. Bila belum ada, kredit cukup berupa teks.

## 6. Jadwal realistis
- **30 Nov–4 Des**
  - Anda:
    - perpanjang Cekat (K1);
    - jawab K2–K6;
    - cek verifikasi bisnis dan jalur A/B;
    - jadwalkan pembuatan aplikasi Zoom;
    - siapkan DNS qissah.id.
  - Claude: PR-1, PR-2. Setelah Anda setujui, 0076 diterapkan dan fingerprint ditutup.
- **7–11 Des**
  - Anda:
    - domain app.qissah.id (bersama PR-11);
    - DNS `mail.qissah.id` di Resend;
    - rotasi kunci 0.2 (gerbang);
    - aplikasi Meta IJK di host baru;
    - deploy PR-3, lalu uji asap Sailendra.
  - Claude: PR-3, PR-4, PR-5.
  - Tim: ajukan template `meeting_notify` dan `followup_digest` di WABA IJK.
- **14–18 Des**
  - Claude: PR-9, PR-6, PR-7, PR-8.
  - Anda: Flow dan template Brief Acara; `tenant-provision` IJK; persona dan basis pengetahuan IJK.
  - Tim: isi pengaturan IJK tanpa `--enable`, kecuali zoom (harus ON untuk zoom-test; aman selama meetings mati). Urutan zoom: `set`, zoom-secret (Anda), `--enable`, zoom-test (lihat 3.3); lalu email-test.
- **21–23 Des**
  - Claude: PR-10 dan cadangan waktu untuk perbaikan.
  - Anda:
    - DPA atau memo (gerbang 3.8);
    - fase wa-provision yang tanpa dampak ke pelanggan;
    - semua template sudah berstatus APPROVED.
- **24 Des–3 Jan:** tidak ada deploy kecuali perbaikan darurat (libur Natal dan Tahun Baru).
- **Senin, 4 Jan:** cek go/no-go (K6).
- **Selasa 5 atau Rabu 6 Jan:** hari H pindah nomor, pada jam sepi (rencana IJK, langkah 10–16).
- **6–8 Jan:** nyalakan fitur sesuai urutan di 3.8.
- **9–15 Jan:** pantau 7 hari, pindahkan pembayaran, lalu cabut akses Cekat.
- **Akhir Jan:**
  - Anda membaca nilai env Sailendra di Easypanel, lalu tim menulisnya ke pengaturan Sailendra;
  - Anda mengetik secret Zoom Sailendra;
  - ZOOM_HOST_USER harus berupa email yang jelas, bukan `me`;
  - kemudian PR-12. Env dihapus 7 hari sesudahnya.
- **Paling lambat 2 Feb:** batalkan Cekat.

## 7. Risiko utama
- **PR-3 dideploy sebelum 0076 diterapkan:** fitur Sailendra mati. Pencegahan: daftar cek deploy.
- **Meta:**
  - Flow butuh bisnis terverifikasi dan tidak bisa diedit setelah publish.
  - Review template bisa sampai 24 jam, dan kategori bisa diubah Meta.
  - Tidak ada webhook status template, jadi statusnya dicek manual di WhatsApp Manager.
- **Zoom Free:** pemakaian API belum terbukti (zoom-test yang membuktikan), dan meeting berhenti di 40 menit.
- **Follow-up AI:**
  - pelanggan bisa membalas saat teks sedang dibuat; jendela ini dipersempit dengan cek ulang sebelum kirim;
  - crash setelah klaim membuat langkah itu hilang, tetapi tetap terlihat sebagai catatan;
  - setiap follow-up memakan kuota AI;
  - biaya pesan layanan Meta dibayar IJK.
- **Resend:** reputasi pengirim dan batas harian dipakai bersama semua tenant.
- **Notifikasi pembayaran/pembatalan:** teks bergaya toko sampai ke klien IJK bila agen memakai status booking (PR-13).
- **Peralihan nomor dari Cekat** (thread yang masih dimiliki Cekat, routing): ditangani di rencana IJK dan telaahnya, bukan di sini.

---

# Technical appendix (English, for implementers)

## A. Migration `0076_org_features.sql` (expand; nothing reads it until PR-3)
```sql
create table public.org_features (
  org_id uuid not null references public.organizations(id) on delete restrict,  -- 0073 pattern
  feature text not null,
  enabled boolean not null default false,
  config jsonb not null default '{}'::jsonb,       -- non-secret only
  secret_id uuid,                                   -- vault.secrets.id, zoom only
  note text not null default '',
  updated_at timestamptz not null default now(),
  primary key (org_id, feature),
  constraint org_features_feature_check check (feature in ('email','proposals','meetings','zoom','digest','ai_followups')),
  constraint org_features_config_check check (jsonb_typeof(config)='object' and pg_column_size(config) <= 16384),
  constraint org_features_secret_check check (secret_id is null or feature = 'zoom'),
  constraint org_features_note_check check (char_length(note) <= 500)
);
alter table public.org_features enable row level security;
revoke all on table public.org_features from anon, authenticated;
create policy "service_role only" on public.org_features as permissive for all
  to anon, authenticated using (false) with check (false);
create trigger trg_org_features_updated_at before update on public.org_features
  for each row execute function public.set_updated_at();
-- Seed: default org keeps today's behaviour (empty fields -> env, default org only, until PR-12)
insert into public.org_features (org_id, feature, enabled, config, note)
select o.id, f.feature, true, f.config, 'seed 0076 (D40): default org unchanged'
from public.platform_settings ps
join public.organizations o on o.id::text = ps.value
cross join (values ('email','{}'::jsonb),
  ('proposals', jsonb_build_object('ref_prefix','SLDR','ai_promise', '<verbatim rag.ts:488-490 sentence>')),
  ('meetings','{}'), ('zoom','{}'), ('digest','{}')) f(feature, config)
where ps.key = 'default_org_id';
```

**Functions.** All are SECURITY DEFINER, `set search_path = ''`, owner postgres. EXECUTE is revoked from public, anon and authenticated, and granted to service_role.
- **`org_feature_set_secret(p_org uuid, p_feature text, p_secret text) returns void`**
  - Raises 22023 when the feature is not `zoom`, when the row is missing ("set config first"), or when the secret is not 16–256 visible ASCII characters without spaces (as built: `^[!-~]+$` plus a length check, the app secret rule of 0073, because a Postgres regex bound may not exceed 255).
  - Locks the row with `for update`.
  - If `secret_id` is null: `vault.create_secret(p_secret, format('org_feature:%s:%s:%s', p_org, p_feature, gen_random_uuid()), 'Zoom S2S client secret')`, then stores the id.
  - Otherwise: `vault.update_secret(secret_id, p_secret)`.
- **`org_feature_secret(p_org uuid, p_feature text) returns text stable`**: reads `vault.decrypted_secrets` joined on `secret_id`, and returns a value **only when `enabled`**.
- **`org_features_offboard(p_org uuid) returns void`**: collects the secret ids, deletes the rows, then `delete from vault.secrets where id = any(...)` (0073:289 pattern).

**pgTAP and fingerprint:**
- New `supabase/tests/database/240_org_features.test.sql`:
  - RLS and the single policy;
  - anon gets 42501;
  - each CHECK rejects bad input;
  - deleting an org that has rows fails with 23503;
  - seed: the default org has exactly 5 enabled rows and no `ai_followups` row; other orgs have none;
  - `set_secret`: create, then a second call keeps the same id and the same `vault.secrets` count; 22023 cases;
  - `secret` returns null when the row is disabled;
  - offboard removes the rows and their secrets.
- Add the table to `010` (`tests.check_no_privilege` for both orgs) and the 3 functions to `050` (grants).
- `070` guard 13 passes because the PK includes `org_id`. `130` lists 13 fixed tables, so no change.
- Fingerprint: pending block in `expected-diff.txt`. After the D1 `apply_migration`, refresh `production.txt` in the same PR (README:383-401). Production checks never select from `vault.decrypted_secrets`.

## B. Config validation
File `lib/settings/org-features-config.mjs` uses zod (already a dependency) and is shared by the app and the script. An invalid config means the feature is OFF, plus `console.error` and `recordOpsEvent(svc, 'feature_config_invalid', {orgId, detail: key})` once per process per org and feature. That needs the kind added to `OpsEventKind` in `lib/ops/events.ts`; the DB check `^[a-z][a-z0-9_]{0,62}$` already allows it.

| key | config fields | default-org env fallback (until PR-12) |
|---|---|---|
| email | `from` "Name <addr@domain>", `reply_to?` email | SAILENDRA_FROM_EMAIL |
| proposals | `ref_prefix?` `^[A-Z0-9]{2,6}$` (default `PRP`), `ai_promise?` string 1..500 or null (null means a neutral sentence with no time promise) | none (seeded) |
| meetings | `duration_min` 15..240 (default 40), `sales_emails[]` ≤5, `notify_wa[]` digits 8..15, ≤5, `notify_template` (default `meeting_notify`), `notify_lang` (default `id`) | SALES_NOTIFY_EMAIL, MEETING_NOTIFY_WHATSAPP/_TEMPLATE/_LANG, MEETING_DURATION_MIN |
| zoom | `account_id`, `client_id`, `host_user` (email; `me` rejected), plus the Vault secret | ZOOM_ACCOUNT_ID/_CLIENT_ID/_CLIENT_SECRET/_HOST_USER |
| digest | `to[]` 1..5, `hour` 0..23 (default 8), `template` (default `followup_digest`), `lang` (default `id`); `to` must not equal the org's display number | FOLLOWUP_DIGEST_TO/_HOUR/_TEMPLATE/_LANG |
| ai_followups | `steps[1..2]` of `{delay_min 5..1380 (strictly increasing), prompt 1..2000}`, `handoff_after_last` (default false), `send_hours?` `{start, end}` WIB; left out = 8–20 WIB (D45), null = any time | none |
| voice_notes (0077, D52) | none: the config is always `{}`; the limits (5 minutes, 2 MB) are the same for every org (`lib/whatsapp/voice-transcript.ts`) | none |
| photo_reading (0078, D53) | none: the config is always `{}`; the limits (JPEG or PNG, 5 MB) are the same for every org (`lib/whatsapp/photo-reading.ts`) | none |

Fields are optional at schema level so the seeded `{}` validates. A resolver returns env values only when `orgId === await getDefaultOrgId(svc)`; otherwise it returns null, which means skip or pending-link. `status` reports a non-default org with missing fields as "incomplete".

## C. Server API: `lib/settings/org-features.ts` (server-only, service client)
- **`getOrgFeatures(orgId)`**: one select, with a 60 s module `Map` cache (like the WhatsApp credentials cache). An invalid row means OFF. A read error keeps the last cached value (OFF when there is none) and is not cached, so a transient DB error does not silently switch the default org's features off (PR-3 review F1).
- **`getOrgFeature(orgId, key)`**, and **`listOrgsWithFeature(key)`** (uncached, used by crons).
- **Transitional resolvers, deleted in PR-12:** `resolveSender`, `resolveZoom` (adds `org_feature_secret`), `resolveMeetings`, `resolveDigest`.
- **`requireFeature(key)`** goes in `lib/settings/org-context.ts`, next to `requireOrgContext`. It runs `requireOrgContext({strict:true})`, then the flag check, and answers 403 "Fitur ini belum aktif untuk organisasi Anda. Hubungi tim Qissah."
- Pages pass booleans as props. No client reads the table, and `CurrentOrgProvider` is unchanged.

## D. Gate replacement (PR-3)
| Site | Change |
|---|---|
| `lib/ai/rag.ts:321` | `meetingsEnabled = features.meetings.enabled`. The tool filter at `:595-601` stays. |
| `rag.ts:727-746` (`schedule_meeting`) and the `check_meeting_availability` branch | Dispatch-side `if (!meetingsEnabled) → {ok:false}` |
| `rag.ts:482-492` (proposal policy) and `:519` (order "proposal & invoice DP ke email") | proposals ON: use `ai_promise`, or the neutral sentence if null. OFF: "tim kami akan menindaklanjuti penawarannya" (no email, no time). |
| `app/api/meetings/zoom-check/route.ts:53` | `requireFeature('zoom')` |
| `app/api/proposals/[phone]/route.ts:59` (POST) | `requireFeature('proposals')`. With no sender, the row is saved with `skipped_reason` as today. GET `:20` is unchanged. |
| `app/api/proposals/[phone]/upload/route.ts:35`, `preview/route.ts:23`, `fna-summary/route.ts:17` | `requireFeature('proposals')` |
| `app/api/system-message/route.ts:39` | `getOrgFeature(orgId,'meetings').enabled` |
| `app/dashboard/settings/page.tsx:29` (feeds `:57`, `:61`) | Same |
| `app/dashboard/pipeline/components/PipelineBoard.tsx:565-572`, `ProposalHistoryDialog.tsx:73,97` (preview action) | Hidden when proposals is off; prop comes from the pipeline page |
| `lib/followup/digest.ts:94` | Unchanged in PR-3 (it is the default org's env path); replaced in PR-7 |
| Delete | `org-context.ts:87` (`getDefaultOrgIdStrict`, no non-test caller), `:212-223` (`requireEnvIntegration`), `:229-232` (`isDefaultOrg`); `org-access.ts:17-37`, `:105-121`. `getDefaultOrgId` stays for the resolvers and the `tenant-provision.mjs:74-91` guard. |

Tests:
- `route-auth-coverage.test.ts:45`: GATES swaps `requireEnvIntegration` for `requireFeature`. Update the pins at `:246-275` and `:320`.
- `env-integration-gates.test.ts` becomes `feature-gates.test.ts`.
- Rewrite `org-access.test.ts:96-146`, `org-context.test.ts:205-270`, `rag-meetings.test.ts:22,48-58`, `persona-presets.test.ts:49,77`, `digest-settings.test.ts:9,81` and `platform-settings.test.ts:85-121`.
- **New KEA-7 test:**
  - A non-default org with every flag ON and empty config never calls Zoom, Resend or Meta with env values.
  - The default org behaves exactly as before.
  - The dispatch check refuses meeting tools when the flag is off.

## E. Per-feature code (file:line)
**PR-5 (proposals and email):**
- `lib/proposals/send.ts`:
  - `:321-351`: `resolveSender` plus `replyTo`;
  - `:365`: subject `Penawaran Awal Acara dari ${businessName} (${ref})`;
  - `:524-541` (`:533`, `:540`): body and signature from `business_profiles` (assistantName, handoffName, handoffPhone, website); omit the contact line when there is no phone;
  - add `.eq('org_id', orgId)` in `loadLead` (`:64-82`) and `markQuoted` (`:467-521`).
- `lib/proposals/ref.ts:4,17`: prefix parameter.
- POST without `proposal_id` answers 400. Keep the preview of existing `generated` rows.
- Diff a rendered fixture against Sailendra's current text in the PR.

**PR-6 (meetings and Zoom):**
- `lib/zoom/client.ts`:
  - `:19-30`: `getZoomConfig` deleted; `createZoomMeeting(cfg, …)` takes the account from `resolveZoom(orgId)` (org config plus Vault, where `'me'` is rejected; the default org's env, `'me'` included, until PR-12);
  - `:41-68`: `cachedToken` becomes `Map<string,{token,expiresAt}>` keyed by `${accountId}:${clientId}`. **This blocks a second org's Zoom until fixed.**
- `lib/ai/tools.ts`: `:968-992` uses Zoom or pending-link; `:1121-1127` duration from config.
- `lib/meetings/notify.ts`:
  - `:40` from; `:41` delete the `sales@sailendra.co.id` fallback; recipients = `sales_emails`;
  - `:78` organizer = businessName (ORGANIZER email = reply_to, else from);
  - `:80` "Tim {businessName}"; `:143` footer = businessName · website.
- `lib/meetings/notify-whatsapp.ts:81-84`, `:97-98`: recipients, template, lang. An empty list means skip.
- `rag.ts:442-475`: when zoom is off, do not promise a Zoom link.

**PR-7 (digest):** `lib/followup/digest.ts:82-130` loops over `listOrgsWithFeature('digest')` with per-org hour, `to[]`, template and lang. Per-org `claimToday` (`:40-79`) and the org's own Vault credentials are unchanged.

**PR-9 (Brief Acara):** `lib/whatsapp/flow-response.ts:333-346` adds the meeting hint only when meetings is ON, plus a neutral `belum_tahu` hint. `docs/flow-brief-acara.json:13` changes "tim Sailendra" to "tim kami".

**PR-1 (Manual chip and marker):**
- `app/dashboard/chats/components/ChatList.tsx`: add `ai_enabled` to `Chat` (`:15-23`). `select('*')` at `:74` already returns it. Place the chip next to "Perlu template" (`:285-293`) with a title/aria explanation.
- `lib/whatsapp/queue-db.ts:354-362`: add `metadata: { source: 'ai' }` to the AI reply insert.

**PR-11 (Qissah credit):** `components/brand.tsx:6-36`, `components/auth/auth-shell.tsx:155`, `app/page.tsx:439-444`, `e2e/landing.spec.ts`, `lib/notifications/web-push.ts:35` (`mailto:admin@qissah.id`), `lib/ops/alerts.ts:91` (drop the `SAILENDRA_FROM_EMAIL` fallback).

**PR-12 (cleanup):**
- Delete the resolvers and env reads.
- Add a static test: no app file reads `ZOOM_*`, `SALES_NOTIFY_EMAIL`, `MEETING_NOTIFY_*`, `MEETING_DURATION_MIN`, `FOLLOWUP_DIGEST_*` or `SAILENDRA_FROM_EMAIL`.
- `RESEND_API_KEY` stays.

## F. AI follow-up runner (PR-8)
`lib/followup/ai-followup.ts` exports `maybeSendAiFollowups(svc)`. It is called from `app/api/queue/process/route.ts` after the digest (`:49-55`), in its own try/catch. Each tick:
1. Orgs come from `listOrgsWithFeature('ai_followups')`.
2. **Candidate chats:** `ai_enabled`, `contact_type='lead'`, stage null/new/qualifying/quoted/scheduled, and `last_inbound_at > now-24h`. Limit 200. Inbound rows with `metadata.other_number` or `metadata.unprocessable` are ignored (same filters as `queue-db.ts:257-258`).
3. **Anchor:** the latest assistant row with `metadata.source='ai'` after `last_inbound_at`. Every assistant row after it must be `source='ai_followup'`.
   - Operator text, media and template sends are role `assistant` with no source (`app/api/chat/send/route.ts:66`, `send-media:129`, `send-template:126`).
   - The Flow confirmation (`flow-response.ts:361`) also has no source.
   - So any human or other send stops the sequence.
4. **Due time:** step n is due at `anchor.created_at + delay_min` (cumulative from the anchor). It is sent only if `due ≤ last_inbound_at + 24h − 10 min`.
   - With `send_hours`, a step due outside the window is deferred to the window start if that is still before the cutoff; otherwise it is skipped with a note.
   - As built: step n is also never due sooner than `delay_min(n) − delay_min(n−1)` after step n−1's latest row (its send, or its claim if not sent), unless that would push step n past the cutoff, so a step 1 deferred to 08.00 does not pull step 2 onto it (with 180/580 and a reply at 19.00, both would otherwise go at 08.00). Kept by owner decision 2026-12-01.
5. **Claim:** `logSystemMessage(org, phone, note, {touchChat:false, waMessageId:'syn.aifu.'+sha256(org|phone|anchor.wa_message_id).slice(0,24)+'.'+n})`. A `duplicate` result means skip. The unique index (org_id, wa_message_id, role) makes this at-most-once.
6. `consumeOrgQuota` (`lib/quota/org-quota.ts:102`), metric `ai_reply_day`.
7. **Generate** with `generateRAGResponse(..., { followupInstruction })`:
   - no tools;
   - a trailing system frame plus the team prompt;
   - the model must not claim to be human (D4);
   - `SKIP` or empty output sends nothing, with no apology fallback.
8. **Re-check** that `ai_enabled` and `last_inbound_at` are unchanged and that there is no pending or processing queue job.
9. **Send** with the org's Vault credentials.
10. **Best-effort writes:** an assistant row with `metadata {source:'ai_followup', step:n}` and the chat preview.
11. If `handoff_after_last` is set: `ai_enabled=false` plus `HANDOFF_MANUAL_MODE_NOTICE` (`queue-db.ts:368-386` pattern).
12. **Limits:** at most 5 sends per tick, no retry. A send error writes a note; `whatsapp_token_invalid` is recorded as an ops event.

Tests:
- flag off;
- an operator reply stops the sequence;
- not yet due;
- the 24 h window margin;
- two concurrent ticks produce exactly one send;
- quota refused;
- `SKIP`;
- re-check abort;
- send error;
- handoff;
- two-org isolation;
- `send_hours` deferral and skip;
- rag follow-up mode: no tools, trailing system message.

## G. Script `scripts/org-features.mjs` and `scripts/lib/org-features.mjs` (vitest, like `wa-provision.test.ts`)
Conventions are those of `wa-provision.mjs`: `--expect-ref`, dry-run unless `--confirm`, `promptHidden` (copied from `wa-provision.mjs:90`), secrets never printed. Config JSON files live outside the repo because they hold recipient numbers and emails.

| Phase | What it does |
|---|---|
| `status [--org]` | Read-only. Shows enabled, valid/incomplete/errors, secret present yes/no, `updated_at`. |
| `set --org --feature --config=<file> [--enable\|--disable] [--note] [--confirm]` | Replaces the config whole. The dry-run prints old → new and the validation result. |
| `zoom-secret --org [--confirm]` | Hidden TTY prompt, then `org_feature_set_secret`. |
| `zoom-test --org --confirm` | Mints a token, creates a meeting 5 minutes ahead, deletes it. Prints ok and the meeting id only. |
| `email-test --org --to=<team address> --confirm` | One email from the org's sender, with its reply-to. |
| `offboard --org --confirm` | Runs `org_features_offboard`, next to `wa-provision --phase=offboard` (`wa-provision.mjs:406`). |

Template checks stay manual in WhatsApp Manager: APPROVED status and the variable count. Add a Graph `message_templates?name=` check only if a template mistake ever happens.

## H. Sailendra flip (before PR-12)
1. The owner reads the Easypanel values listed in B. The team writes them with `set` (dry-run, approval, `--confirm`). `ZOOM_HOST_USER` must be an explicit email.
2. The owner types `ZOOM_CLIENT_SECRET` at `zoom-secret`. Then run `zoom-test` and `email-test`; `status` must show every row complete.
3. Deploy PR-12, then smoke-test:
   - a proposal to the owner's address;
   - a booking from the team's test chat (Zoom link, invite, sales WhatsApp);
   - the next morning's digest.
4. After 7 clean days, the owner deletes those env vars from Easypanel (as in D37). Rollback before deletion is revert plus redeploy.
