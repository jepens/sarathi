# Dokumen hukum Qissah (tugas 3.8)

> **DRAF — perlu ditinjau ahli hukum, bukan nasihat hukum.** Disusun tim dari kode dan riset regulasi per 7 Desember 2026, lalu ditinjau awal oleh asisten AI (bukan advokat). Sebelum ditandatangani, dokumen harus diperiksa ahli hukum manusia. Isi dalam `[KURUNG SIKU]` belum diputuskan. Fakta regulasi dikutip dari sumber sekunder dan perlu dicek terhadap teks resmi.

Gerbang tenant ke-2 (D43): Ketentuan Layanan dan DPA harus ditandatangani dengan IJK sebelum go/no-go **4 Januari 2027**.

## Isi folder

| Berkas | Untuk siapa | Fungsi |
|---|---|---|
| `REGISTER_PEMROSESAN.md` | internal, ahli hukum | Catatan aktivitas pemrosesan (UU PDP Pasal 31) dan daftar sub-pemroses. Sumber fakta untuk dokumen lain |
| `KETENTUAN_LAYANAN.md` | Pelanggan (tenant) | Kontrak B2B: layanan, kewajiban, kebijakan pemakaian, biaya, pengakhiran |
| `PERJANJIAN_PEMROSESAN_DATA.md` | Pelanggan (tenant) | DPA: Pelanggan sebagai pengendali, Penyedia sebagai prosesor; mengikuti isi wajib PP 33/2026 Pasal 14 |
| `KEBIJAKAN_PRIVASI.md` | publik | Untuk pengguna dashboard, pengunjung situs, dan pelanggan akhir yang chat lewat WhatsApp |

## Peran para pihak

- **Penyedia** = PT Sailendra Dua Sejahtera (D30), mengoperasikan Qissah di `qissah.id`. Server aplikasi di VPS Hostinger, Jakarta.
- **Pelanggan** = badan usaha yang memakai Qissah (contoh: IJK). Untuk data pelanggan akhirnya, Pelanggan adalah **pengendali** dan Penyedia adalah **prosesor**.
- Untuk data akun pengguna dashboard, data keamanan login, dan log operasional, Penyedia adalah **pengendali**.
- Sailendra sendiri (org 1) berada di badan usaha yang sama dengan Penyedia, jadi tidak perlu DPA untuk org 1.

## Isian

Sudah diisi (7 Desember): identitas Penyedia (nama, alamat, NIB, NPWP), email privasi `privacy@sailendra.co.id`, VPS Hostinger di Jakarta, rotasi log server, Pengadilan Negeri Jakarta Timur, dan region kirim Resend Tokyo. Biaya IJK Rp1.199.000 per bulan, Rp300.000 di bawah paket Cekat Pro yang dipakai IJK sekarang (D47). Harga itu ditulis sebagai harga Mitra Awal dari harga normal Rp2.000.000 (lihat pertanyaan ahli hukum butir 9). Batas pemakaian IJK 100 balasan AI per hari. Biaya ditagih bulanan di muka, jangka kontrak 12 bulan, dan batas tanggung jawab sebesar biaya 12 bulan terakhir. Ketiga syarat terakhir ini usulan tim yang diterima pemilik.

Belum diisi:

| Isian | Dipakai di | Catatan |
|---|---|---|
| `[KANAL DUKUNGAN]`, `[JAM KERJA]` | Ketentuan bagian 11 | |
| Daftar fitur | Formulir Pemesanan | Untuk IJK, cakupan fitur mengikuti D41 |
| `[NAMA]`, `[JABATAN]` penandatangan kedua pihak | pembukaan Ketentuan dan DPA | Penandatangan harus berwenang menurut anggaran dasar (lihat tinjauan butir 1) |
| Data IJK: nama, alamat, NIB, narahubung, kontak insiden | Formulir Pemesanan, DPA bagian 18 | Diisi bersama IJK saat penandatanganan; nomor telepon tidak disimpan di repo |
| `[TANGGAL BERLAKU]` | semua dokumen | |

Angka lain dalam kurung siku (misalnya pemberitahuan `[30]` hari, kerahasiaan `[2]` tahun, `[2]` hari kerja di DPA) adalah usulan tim yang boleh diubah.

## Hasil tinjauan awal (asisten AI)

Ditambahkan ke dokumen:

1. **Penandatangan berwenang.** Direksi mewakili PT (UU 40/2007 Pasal 98). Pembukaan Ketentuan dan DPA kini menyebut nama dan jabatan penandatangan. Ada juga pernyataan bahwa penandatangan berwenang mengikat badan usahanya (Ketentuan 1.2). Pastikan penandatangan Penyedia sesuai akta.
2. **Tanda tangan elektronik** diakui sah (UU 11/2008 jo. UU 1/2024 Pasal 11). Untuk IJK disarankan tanda tangan elektronik tersertifikasi atau tanda tangan basah.
3. **Bea meterai** Rp10.000 atau e-meterai pada tiap rangkap (UU 10/2020). Perjanjian tetap sah tanpa meterai, tetapi meterai dibutuhkan bila dokumen dipakai sebagai alat bukti.
4. **Pengakhiran tanpa putusan pengadilan:** Pasal 1266 dan 1267 KUHPerdata dikesampingkan (Ketentuan 14.4). Ditambah ketentuan yang tetap berlaku setelah perjanjian berakhir (14.5).
5. **Ganti rugi tuntutan pihak ketiga** dua arah (Ketentuan 15.5).
6. **Keterpisahan** dan **seluruh perjanjian** (Ketentuan 20.3, 20.4).
7. **Domisili hukum** di Kepaniteraan Pengadilan Negeri Jakarta Timur (Ketentuan 19.2).
8. Log disebut "dirancang tidak mencatat" nama, email dan isi pesan, bukan "tidak mencatat". Penyamaran otomatis hanya untuk digit nomor dan ID pesan; nama dan email dijaga dengan tidak menulisnya ke log.
9. Kebijakan Privasi menyebut hak mengadu ke otoritas pelindungan data pribadi.

Tetap untuk ahli hukum manusia:

1. **Nomor pasal PP 33/2026** (dilaporkan berlaku 16 Januari 2027, sepuluh hari setelah IJK pindah). DPA mengikuti Pasal 14 dan 15; mohon cek terhadap teks resmi.
2. **Dasar transfer ke luar negeri.** Data dikirim ke Singapura (Supabase), Amerika Serikat (OpenAI, data akun Resend), Jepang (pengiriman email Resend) dan layanan global (Cloudflare, layanan push peramban, jsDelivr). Lembaga PDP belum terbentuk dan klausul standar (PP 33/2026 Pasal 169) belum terbit. Bagaimana memenuhi UU PDP Pasal 56 sampai itu terbit?
3. **Klasifikasi Meta dan Zoom.** Aplikasi Meta, WABA dan akun Zoom milik Pelanggan (D6, D44), dan tim Penyedia mengaksesnya atas kuasa. Register menulisnya sebagai layanan milik Pelanggan, bukan sub-pemroses. Apakah tepat? Apakah kuasa di Formulir Pemesanan cukup, atau perlu surat kuasa tersendiri?
4. **DPIA (UU PDP Pasal 34)** untuk balasan AI dan tindakan otomatis (Register bagian 3). Perlukah Penyedia menyiapkan templat?
5. **Petugas pelindungan data (UU PDP Pasal 53)** untuk Penyedia: wajib atau tidak pada skala sekarang?
6. **Batas tanggung jawab dan ganti rugi** (Ketentuan 15.3–15.5): apakah ganti rugi pihak ketiga perlu dibatasi juga, dan bagaimana kaitannya dengan tanggung jawab prosesor di luar instruksi (UU PDP Pasal 51)?
7. **Klausula baku.** Ketentuan disusun untuk pelanggan badan usaha. Mohon konfirmasi bahwa larangan klausula baku UU 8/1999 Pasal 18 tidak berlaku karena Pelanggan bukan konsumen akhir.
8. **Persetujuan lewat klik** untuk tenant berikutnya (PP 71/2019 Pasal 46, 47 ayat 3, 49): apa saja syarat agar sah?
9. **Harga coret.** UU 8/1999 melarang menawarkan jasa seolah-olah memiliki potongan harga, dan melarang pernyataan menyesatkan tentang harga atau potongan harga (Pasal 9 ayat 1 huruf a, Pasal 10 huruf a dan d). Pelanggarannya diancam pidana (Pasal 62 ayat 1). Karena itu, harga normal Rp2.000.000 harus benar-benar berlaku, misalnya bagi pelanggan yang mendaftar setelah promo Mitra Awal berakhir. Apakah UU 8/1999 berlaku bagi pelanggan badan usaha yang memakai Layanan untuk usahanya sendiri?

## Pendaftaran PSE

Status: **dalam proses** (pemilik, 7 Desember 2026). Targetnya selesai sebelum 4 Januari.

Menurut riset (perlu dicek ahli hukum): PP 71/2019 Pasal 6 mewajibkan PSE lingkup privat mendaftar **sebelum sistem dipakai**, lewat OSS. Sanksi terberatnya pemutusan akses.

Supaya isian pendaftaran sama dengan isi Register, gunakan data berikut:

| Isian pendaftaran | Isi |
|---|---|
| Sistem dan URL | Qissah di `app.qissah.id`. Nama produk berganti dari Sarathi pada 8 Desember 2026 (D50); bila pendaftaran sudah diajukan dengan nama lama, nama sistemnya perlu diperbarui |
| Fungsi | Asisten WhatsApp berbasis AI dan dashboard CRM untuk usaha |
| Data pribadi yang diproses | Register bagian 2 |
| Lokasi pemrosesan dan penyimpanan | Indonesia (server aplikasi, Hostinger Jakarta); Singapura (database Supabase); Amerika Serikat (OpenAI, data akun Resend); Jepang (pengiriman email Resend) |

## Pengaturan log server (langkah pemilik di VPS)

Dokumen menjanjikan bahwa log server dirotasi paling banyak 3 × 10 MB per layanan. Docker bawaannya **tidak** membatasi log, jadi langkah ini harus selesai sebelum dokumen ditandatangani.

Kerjakan di luar sesi rotasi Selasa, pada jam sepi. Restart Docker menghentikan semua layanan, termasuk Easypanel, selama beberapa menit. Pesan WhatsApp yang masuk selama itu dikirim ulang oleh Meta.

1. Lihat pengaturan sekarang (hanya membaca):
   ```bash
   docker info --format '{{.LoggingDriver}}'
   sudo cat /etc/docker/daemon.json
   ```
2. Tulis `/etc/docker/daemon.json`. Bila file sudah ada, tambahkan dua kunci ini dan pertahankan kunci lain:
   ```json
   {
     "log-driver": "json-file",
     "log-opts": { "max-size": "10m", "max-file": "3" }
   }
   ```
3. Periksa, lalu restart. Restart hanya dilakukan bila pemeriksaan mencetak `configuration OK`:
   ```bash
   sudo dockerd --validate --config-file=/etc/docker/daemon.json
   sudo systemctl restart docker
   ```
4. Pengaturan baru hanya berlaku untuk kontainer baru. Klik **Deploy** pada layanan aplikasi dan `saraathi-queue-cron` di Easypanel.
5. Cek bahwa setiap kontainer menampilkan `max-file:3 max-size:10m`:
   ```bash
   for c in $(docker ps -q); do docker inspect --format '{{.Name}} {{.HostConfig.LogConfig.Config}}' "$c"; done
   ```
6. Tes aplikasi: login dan kirim satu pesan WhatsApp uji.

## Kekurangan teknis yang diungkap

Hal-hal berikut ditulis apa adanya di DPA Lampiran C, karena DPA tidak boleh menjanjikan yang belum ada:

| Kekurangan | Tugas di pelacak |
|---|---|
| Belum ada ekspor atau penghapusan seluruh data satu org secara otomatis; saat kontrak berakhir dikerjakan manual oleh tim | 5.3 |
| Chat, pesan, pesanan, proposal dan media disimpan tanpa batas waktu sampai Pelanggan menghapus kontaknya; hapus kontak ditolak bila kontak punya pesanan | D11, 5.3 |
| Peran owner/admin/staff belum ditegakkan: semua anggota org punya akses penuh. Staf IJK memakai satu login bersama (D41) | 5.3 |
| Belum ada log audit; balasan staf tidak mencatat siapa pengirimnya | 5.3 |
| Belum ada verifikasi dua langkah untuk login dashboard | — |
| Pemilih emoji di halaman chat mengambil data dari CDN jsDelivr, sehingga IP pengguna dashboard terlihat oleh CDN | perbaikan kecil (salin data emoji ke aplikasi) |
| Peningkatan ke Supabase Pro dan uji pemulihan cadangan belum dilakukan | 0.15 |

## Prosedur singkat insiden data pribadi

1. Siapa pun di tim yang menemukan dugaan kebocoran langsung memberi tahu pemilik.
2. Batasi dampak: cabut atau rotasi kredensial (runbook `docs/RUNBOOK_ROTASI_0_2.md`), matikan akses yang bocor, dan simpan bukti (log, waktu).
3. Pastikan fakta: org mana, data apa, sejak kapan, dan berapa subjek data. Catat waktu kebocoran "diketahui secara pasti".
4. Beri tahu Pelanggan yang terdampak paling lambat `[24]` jam setelah itu (DPA bagian 13). Isinya: data yang terungkap, kapan dan bagaimana terjadi, serta penanganan dan pemulihan.
5. Pelanggan, sebagai pengendali, memberi tahu subjek data dan lembaga PDP paling lambat 3 × 24 jam (UU PDP Pasal 46). Bila yang terdampak data Sailendra sendiri, Penyedia yang memberi tahu.
6. Catat insiden dan tindak lanjutnya di log `docs/SAAS_PROGRESS.md` tanpa data pribadi.

## Langkah berikutnya

1. Pemilik menyelesaikan pendaftaran PSE serta isian yang tersisa: kanal dukungan, penandatangan, dan daftar fitur di Formulir Pemesanan.
2. Pemilik mengatur rotasi log di VPS (bagian di atas).
3. Saat org IJK disiapkan, tim mengisi `org_quota_overrides.ai_replies_per_day = 100` untuk org itu. Tanpa isian ini berlaku batas bawaan 300 balasan per hari (`lib/quota/org-quota.ts`).
4. Ahli hukum manusia meninjau keempat dokumen, terutama daftar pertanyaan di atas.
5. Buat halaman `/privasi` dan `/ketentuan` dari versi final dalam PR kode kecil, lalu ganti tautan `href="#"` di footer `app/page.tsx` (menutup sisa 0.14).
6. Ketentuan Layanan dan DPA ditandatangani dengan IJK sebelum 4 Januari 2027.
7. Setiap ada sub-pemroses atau fitur baru yang memproses data pribadi, perbarui `REGISTER_PEMROSESAN.md` dan beri tahu Pelanggan sesuai DPA bagian 10.
