# Dokumen hukum Sarathi (tugas 3.8)

> **DRAF — perlu ditinjau ahli hukum, bukan nasihat hukum.** Disusun tim dari kode dan riset regulasi per 7 Desember 2026. Isi dalam `[KURUNG SIKU]` adalah isian yang belum diputuskan pemilik. Fakta regulasi di bawah dikutip dari sumber sekunder dan perlu dicek ahli hukum terhadap teks resmi.

Gerbang tenant ke-2 (D43): Ketentuan Layanan dan DPA harus ditandatangani dengan IJK sebelum go/no-go **4 Januari 2027**. Pihak penyedia adalah badan usaha Sailendra (D30).

## Isi folder

| Berkas | Untuk siapa | Fungsi |
|---|---|---|
| `REGISTER_PEMROSESAN.md` | internal, ahli hukum | Catatan aktivitas pemrosesan (UU PDP Pasal 31) dan daftar sub-pemroses. Sumber fakta untuk dokumen lain |
| `KETENTUAN_LAYANAN.md` | Pelanggan (tenant) | Kontrak B2B: layanan, kewajiban, kebijakan pemakaian, biaya, pengakhiran |
| `PERJANJIAN_PEMROSESAN_DATA.md` | Pelanggan (tenant) | DPA: Pelanggan sebagai pengendali, Penyedia sebagai prosesor; mengikuti isi wajib PP 33/2026 Pasal 14 |
| `KEBIJAKAN_PRIVASI.md` | publik | Untuk pengguna dashboard, pengunjung situs, dan pelanggan akhir yang chat lewat WhatsApp |

## Peran para pihak

- **Penyedia** = `[NAMA BADAN USAHA]` (badan usaha Sailendra, D30), mengoperasikan Sarathi dengan merek Qissah di `qissah.id`.
- **Pelanggan** = badan usaha yang memakai Sarathi (contoh: IJK). Untuk data pelanggan akhirnya, Pelanggan adalah **pengendali** dan Penyedia adalah **prosesor**.
- Untuk data akun pengguna dashboard, data keamanan login, dan log operasional, Penyedia adalah **pengendali**.
- Sailendra sendiri (org 1) memakai Sarathi di dalam badan usaha yang sama dengan Penyedia, jadi tidak perlu DPA untuk org 1. **Perlu dicek ahli hukum** bila org 1 kelak dipisah badan usahanya.

## Isian yang dibutuhkan dari pemilik

| Isian | Dipakai di |
|---|---|
| `[NAMA BADAN USAHA]`, `[ALAMAT]`, `[NIB]` | semua dokumen |
| `[TANGGAL BERLAKU]` | Ketentuan, Kebijakan Privasi, DPA |
| `[EMAIL PRIVASI]` dan `[NARAHUBUNG PENYEDIA]` | Register bagian 1, Kebijakan Privasi, DPA bagian 18 |
| `[PENYEDIA VPS]` dan `[LOKASI VPS]` (tempat aplikasi Easypanel berjalan) | Register bagian 4, DPA bagian 11 dan Lampiran B, Kebijakan Privasi bagian 4 |
| `[RETENSI LOG KONTAINER]` di Easypanel | Register bagian 2, DPA Lampiran A, Kebijakan Privasi bagian 6 |
| `[BIAYA]`, `[PERIODE TAGIHAN]` | Ketentuan bagian 8 |
| `[KANAL DUKUNGAN]`, `[JAM KERJA]` | Ketentuan bagian 11 |
| `[JANGKA WAKTU]` kontrak | Ketentuan bagian 14 |
| `[BATAS TANGGUNG JAWAB]` | Ketentuan bagian 15 |
| `[FORUM SENGKETA]`: Pengadilan Negeri tertentu atau BANI | Ketentuan bagian 19, DPA bagian 19 |
| Batas waktu: notifikasi insiden ke Pelanggan `[24]` jam, pemberitahuan sub-pemroses baru `[14]` hari, pengembalian dan penghapusan data `[30]` hari | DPA |
| Region domain `mail.qissah.id` di dasbor Resend | Register bagian 4, DPA Lampiran B |
| Data Pelanggan (`[NAMA PELANGGAN]`, alamat, NIB, narahubung) | Formulir Pemesanan, DPA, diisi bersama IJK |
| Status pendaftaran PSE badan usaha Sailendra | bagian PSE di bawah |

Angka lain dalam kurung siku (misalnya pemberitahuan `[30]` hari atau kerahasiaan `[2]` tahun di Ketentuan, dan `[2]` hari kerja atau audit `[30]` hari di DPA) adalah usulan tim yang boleh diubah.

## Untuk ahli hukum: yang perlu dicek

1. **PP 33/2026** (aturan pelaksana UU PDP) dilaporkan diundangkan 16 Juli 2026 dan **berlaku 16 Januari 2027**, sepuluh hari setelah IJK pindah. DPA disusun mengikuti Pasal 14 (isi wajib perjanjian pemrosesan) dan Pasal 15 (sub-pemroses) supaya tidak perlu diubah setelah tanggal itu. Mohon cek nomor pasal terhadap teks resmi.
2. **Lembaga PDP belum terbentuk**, dan klausul kontrak standar untuk transfer ke luar negeri (PP 33/2026 Pasal 169) belum terbit. Data dikirim ke Singapura (Supabase), Amerika Serikat (OpenAI, Resend), layanan global (Cloudflare, layanan push peramban, jsDelivr) dan `[LOKASI VPS]`. Bagaimana memenuhi UU PDP Pasal 56 sampai klausul standar terbit?
3. **Klasifikasi Meta dan Zoom.** Aplikasi Meta, WABA dan akun Zoom milik Pelanggan sendiri (D6, D44), dan tim Penyedia mengaksesnya atas kuasa tertulis. Register menulis keduanya sebagai layanan milik Pelanggan, bukan sub-pemroses Penyedia. Apakah klasifikasi ini tepat?
4. **DPIA (UU PDP Pasal 34).** Balasan AI dan tindakan otomatis (Register bagian 3) kemungkinan memicu kewajiban penilaian dampak bagi Pelanggan. DPA mewajibkan Penyedia membantu dengan informasi. Perlukah Penyedia juga menyiapkan templat DPIA?
5. **Petugas pelindungan data (UU PDP Pasal 53)** untuk Penyedia sebagai prosesor: wajib atau tidak pada skala sekarang?
6. **Persetujuan elektronik.** Ketentuan dirancang bisa ditandatangani basah/elektronik atau diterima lewat klik (PP 71/2019 Pasal 46, 47 ayat 3, 49). Untuk IJK disarankan tanda tangan.
7. **Batas tanggung jawab** di Ketentuan bagian 15 terhadap tanggung jawab prosesor yang bertindak di luar instruksi (UU PDP Pasal 51).
8. Bahasa: dokumen ditulis dalam bahasa Indonesia (UU 24/2009 Pasal 31, PP 71/2019 Pasal 47 ayat 1).

## Pendaftaran PSE

Menurut riset (perlu dicek ahli hukum):

- PP 71/2019 Pasal 6 mewajibkan penyelenggara sistem elektronik lingkup privat **mendaftar sebelum sistem mulai dipakai pengguna**, lewat OSS.
- Permenkominfo 5/2020 jo. 10/2021 Pasal 2 ayat 2 mencakup aplikasi yang menyediakan layanan komunikasi atau memproses data pribadi untuk transaksi elektronik. Tidak ada pengecualian untuk layanan B2B.
- Sanksi terberat adalah pemutusan akses. Komdigi dilaporkan mulai menyurati penyelenggara yang belum terdaftar sejak September 2026.
- Data yang diminta saat mendaftar antara lain: nama sistem, sektor, URL, alamat DNS/IP, model bisnis, fungsi, data pribadi yang diproses, **lokasi pemrosesan dan penyimpanan** (Singapura, Amerika Serikat, `[LOKASI VPS]`), komitmen keamanan, dan komitmen memberi akses kepada aparat.

**Pertanyaan untuk pemilik:** apakah badan usaha Sailendra sudah punya tanda daftar PSE (misalnya untuk situs atau Portal lama)? Bila sudah, Sarathi mungkin cukup ditambahkan sebagai sistem baru; bila belum, pendaftaran sebaiknya selesai sebelum 4 Januari.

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
2. Batasi dampak: cabut atau rotasi kredensial (runbook `docs/RUNBOOK_ROTASI_0_2.md`), matikan akses yang bocor, simpan bukti (log, waktu).
3. Pastikan fakta: org mana, data apa, sejak kapan, berapa subjek data. Waktu "diketahui secara pasti" dicatat.
4. Beri tahu Pelanggan yang terdampak paling lambat `[24]` jam setelah itu (DPA bagian 13), berisi: data yang terungkap, kapan dan bagaimana terjadi, serta penanganan dan pemulihan.
5. Pelanggan, sebagai pengendali, memberi tahu subjek data dan lembaga PDP paling lambat 3 × 24 jam (UU PDP Pasal 46). Bila data milik Sailendra sendiri yang terdampak, Penyedia yang memberi tahu.
6. Catat insiden dan tindak lanjutnya di log `docs/SAAS_PROGRESS.md` tanpa data pribadi.

## Langkah berikutnya

1. Pemilik mengisi isian di atas dan menjawab soal PSE.
2. Ahli hukum meninjau keempat dokumen.
3. PR kode kecil: halaman `/privasi` dan `/ketentuan` dari versi final, lalu ganti tautan `href="#"` di footer `app/page.tsx` (menutup sisa 0.14).
4. Ketentuan Layanan dan DPA ditandatangani dengan IJK sebelum 4 Januari 2027. Kuasa akses portofolio Meta (D6) bisa menjadi lampiran Ketentuan.
5. Setiap sub-pemroses baru atau fitur baru yang memproses data pribadi: perbarui `REGISTER_PEMROSESAN.md` dan beri tahu Pelanggan sesuai DPA bagian 10.
6. Perbaikan kode kecil yang membuat dokumen lebih kuat (opsional, PR terpisah): aturan "jujur sebagai asisten virtual" ditambahkan ke aturan keamanan prompt sehingga berlaku juga untuk persona yang ditulis Pelanggan; FNA hanya membaca pesan pelanggan dan AI, tanpa catatan sistem; jam kirim follow-up diisi untuk setiap org yang menyalakan follow-up AI.
