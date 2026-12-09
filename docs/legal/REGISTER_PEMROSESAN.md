# Register Aktivitas Pemrosesan Data Pribadi — Qissah

> **DRAF — perlu ditinjau ahli hukum, bukan nasihat hukum.** Disusun dari kode per 7 Desember 2026 (UU PDP Pasal 31). Diperbarui setiap ada fitur atau sub-pemroses baru.

## 1. Identitas

| | |
|---|---|
| Penyedia | PT Sailendra Dua Sejahtera, Jl. Bougenvile Blok IW No. 15, RT 6/RW 5, Kelurahan Kelapa Dua Wetan, Kecamatan Ciracas, Kota Jakarta Timur 13730, NIB 0220001180547, NPWP 93.911.096.1-061.000 |
| Sistem | Qissah, dashboard di `app.qissah.id` |
| Narahubung privasi | Tim Pelindungan Data, `privacy@sailendra.co.id` |
| Fungsi sistem | Asisten WhatsApp berbasis AI untuk usaha: menerima dan membalas chat pelanggan, mencatat prospek dan pesanan, membuat jadwal meeting dan proposal, dengan dashboard untuk tim usaha |

## 2. Aktivitas pemrosesan

Peran: **P** = Penyedia sebagai prosesor atas instruksi Pelanggan (pengendali). **K** = Penyedia sebagai pengendali.

Kolom "Fitur" menandai fitur opsional per org (D40); yang kosong berlaku untuk semua org.

| # | Aktivitas | Subjek data | Data | Tujuan | Peran | Fitur | Retensi saat ini |
|---|---|---|---|---|---|---|---|
| 1 | Menerima dan menyimpan chat WhatsApp | Pelanggan akhir | nomor WhatsApp atau BSUID, nama profil WhatsApp, isi pesan (termasuk balasan AI dan staf), jawaban form, teks lokasi, media (gambar, dokumen, audio), transkrip pesan suara (#19) dan catatan bacaan foto (#20) bila fiturnya aktif | Melayani pelanggan akhir atas nama Pelanggan | P | | Tanpa batas waktu, sampai Pelanggan menghapus kontak. Hapus kontak ikut menghapus pesan, antrean, label, proposal dan berkas media kontak itu; ditolak bila kontak punya pesanan |
| 2 | Balasan AI | Pelanggan akhir | pesan masuk, 12 pesan terakhir apa adanya, ringkasan hingga 18 pesan sebelumnya (bisa memuat nama, email, perusahaan, rincian acara, anggaran), data yang sudah tersimpan untuk kontak itu (data prospek: nama, perusahaan, email, rincian acara, jumlah peserta, anggaran, tahap prospek; hingga 3 pesanan terakhir: item, nilai, tanggal dan tempat acara, info pengiriman, status tanpa data pembayaran; jadwal dan tautan meeting yang akan datang; catatan staf dan sumber prospek tidak ikut), profil usaha (termasuk nama dan nomor narahubung handoff) dan instruksi Pelanggan, potongan basis pengetahuan dan data produk. Nomor WhatsApp kontak tidak dikirim ke model, kecuali tertulis di isi pesan. Gambar, audio, transkrip pesan suara (#19) dan catatan bacaan foto (#20) tidak dikirim ke model balasan | Menjawab pertanyaan pelanggan akhir | P | | Ringkasan dan embedding pesan dibuat sesaat untuk satu balasan dan tidak disimpan. Di OpenAI: lihat bagian 4 |
| 3 | Pencatatan prospek (CRM) oleh AI dan staf | Pelanggan akhir | nama, email, perusahaan, lokasi dan preferensi acara, jumlah peserta, anggaran, tag, tahap prospek, jenis kontak, catatan | Menindaklanjuti prospek | P | | Seperti #1 (bagian dari baris kontak) |
| 4 | Pesanan | Pelanggan akhir | nama dan nomor pemesan, tanggal dan jenis acara, tempat, jumlah orang, info pengiriman, item, nilai dan pembayaran, tautan meeting | Mencatat pesanan | P | | Tidak dihapus otomatis |
| 5 | Form WhatsApp Flow (Brief Acara) | Pelanggan akhir | jawaban form, disimpan ke data prospek | Mengumpulkan kebutuhan acara | P | | Seperti #1 |
| 6 | Proposal dan analisis kebutuhan (FNA) | Pelanggan akhir | 40 pesan terakhir pelanggan akhir dan asisten (tanpa catatan sistem) dan data prospek dikirim ke model AI untuk FNA; PDF proposal; email penerima | Menyusun dan mengirim proposal | P | proposal, email | PDF disimpan sampai kontak dihapus |
| 7 | Penjadwalan meeting oleh AI | Pelanggan akhir, staf sales Pelanggan | nama dan perusahaan pelanggan akhir, email, waktu, topik, catatan meeting dari AI, tautan Zoom; email dan nomor WhatsApp sales | Membuat meeting Zoom, undangan kalender (.ics) lewat email, dan pemberitahuan WhatsApp ke sales | P | meetings, zoom, email | Seperti #4 (tautan meeting di pesanan) |
| 8 | Follow-up AI | Pelanggan akhir | seperti #2 | Maksimal 2 pesan susulan dalam jendela 24 jam bila pelanggan akhir belum membalas, 08.00–20.00 WIB kecuali diatur lain per org (D45) | P | follow-up AI | Seperti #1 |
| 9 | Ringkasan pagi (digest) | staf Pelanggan | angka ringkas aktivitas, dikirim ke nomor WhatsApp yang diatur Pelanggan | Laporan harian | P | digest | Tidak disimpan terpisah |
| 10 | Basis pengetahuan (KB), produk, vendor | pihak ketiga yang disebut dalam dokumen Pelanggan; kontak vendor | isi dokumen unggahan, data produk, nama, narahubung, telepon, email dan alamat vendor | Bahan jawaban AI; catatan vendor | P | | Sampai dihapus Pelanggan |
| 11 | Kartu kontak yang dibagikan di chat | pihak yang kartunya dibagikan | nama dan nomor di kartu | Menandai nomor terverifikasi kontak | P | | Seperti #1 |
| 12 | Notifikasi push ke peramban staf | pelanggan akhir (pratinjau), staf | nama kontak (atau nomornya bila nama kosong), nomor atau kunci kontak, potongan pesan maksimal 240 karakter, tautan; alamat langganan push dan user agent staf | Memberi tahu staf ada chat baru | P (isi), K (langganan) | opsional, diaktifkan tiap staf | Langganan dihapus saat staf mematikan atau layanan push menolaknya |
| 13 | Akun pengguna dashboard | staf Pelanggan | email, hash kata sandi, keanggotaan org, email undangan dan reset kata sandi | Login dan pengelolaan akun | K | | Selama akun aktif; dihapus atas permintaan |
| 14 | Keamanan login | pengunjung halaman login dan lupa kata sandi | IP, user agent, sinyal peramban (Cloudflare Turnstile) | Mencegah bot | K | | Di Cloudflare |
| 15 | Batas laju dan antrean | pelanggan akhir | kunci per nomor, isi pesan dalam antrean | Mencegah banjir pesan, mengantre balasan | P | | Batas laju 5 menit; antrean 24 jam |
| 16 | Log operasional | pelanggan akhir, staf | log aplikasi dengan digit nomor disamarkan (4 awal dan 3 akhir terlihat) dan ID pesan di-hash; log dirancang tidak mencatat nama, email dan isi pesan. Tabel kejadian operasional tanpa data pribadi | Pemantauan dan perbaikan | K | | Kejadian operasional 30 hari; log server dirotasi otomatis (paling banyak 3 × 10 MB per layanan) dan terhapus saat aplikasi diperbarui |
| 17 | Pengaturan fitur per org | staf Pelanggan | email dan nomor WhatsApp sales, nomor penerima digest, email host Zoom, nama pengirim dan alamat balasan email; nama dan nomor narahubung handoff di Profil Bisnis (ikut dikirim ke model AI sebagai bagian instruksi) | Menjalankan fitur opsional | P | | Sampai diubah Pelanggan |
| 18 | Ekspor CSV | pelanggan akhir | kontak, pesanan, pipeline | Ekspor oleh staf | P | | Dibuat di peramban staf, tidak disimpan di server |
| 19 | Transkrip pesan suara | Pelanggan akhir | rekaman pesan suara WhatsApp sampai 5 menit (dan paling besar 2 MB) dikirim ke model transkripsi; teks hasilnya disimpan bersama pesan itu dan ditampilkan ke staf di halaman Chat. Rekaman yang lebih panjang tidak dikirim. Nomor WhatsApp dan nama kontak tidak ikut dikirim | Membantu staf membaca pesan suara tanpa memutarnya | P | transkrip pesan suara | Transkrip: seperti #1. Di OpenAI: lihat bagian 4 |
| 20 | Bacaan foto | Pelanggan akhir | foto (JPEG atau PNG, paling besar 5 MB) dikirim ke model AI; catatan singkat tentang isinya disimpan bersama pesan itu dan ditampilkan ke staf di halaman Chat. Untuk bukti transfer catatan memuat nama bank atau dompet digital, jumlah, waktu, nama pengirim dan penerima, status dan nomor referensi. Model diperintahkan tidak menyalin nomor rekening, tidak menyalin nomor, alamat atau tanggal lahir dari kartu identitas, dan tidak menyebut siapa orang di foto. Foto bisa memuat data pribadi spesifik (data keuangan, kartu identitas) yang dikirim sendiri oleh pelanggan akhir. Stiker, video dan dokumen tidak dikirim. Nomor WhatsApp dan nama kontak tidak ikut dikirim | Membantu staf memahami foto, terutama bukti transfer, lebih cepat | P | bacaan foto | Catatan: seperti #1. Di OpenAI: lihat bagian 4 |

## 3. Pemrosesan otomatis oleh AI

Relevan untuk hak keberatan atas keputusan otomatis (UU PDP Pasal 10) dan penilaian dampak (Pasal 34).

| Tindakan otomatis | Batas dan kendali manusia |
|---|---|
| Menjawab chat | Staf bisa mematikan AI per chat (chip "Manual") atau menyerahkan ke manusia; AI tidak membalas bila AI dimatikan, kuota habis, pesan bukan teks (media, lokasi, kartu kontak, pilihan tombol), pesan diterima 20 jam atau lebih setelah dikirim, atau pelanggan akhir melewati batas 10 pesan per menit |
| Menyimpan data prospek dan menggolongkan kontak (prospek/vendor) | Staf bisa mengubah di dashboard |
| Mengubah tahap prospek | AI hanya boleh mengatur tahap new, qualifying, quoted dan scheduled; tahap booked, won dan lost hanya oleh manusia, dan AI tidak bisa memindahkan prospek keluar dari tahap itu |
| Membuat pesanan | Status awal "pending", ditinjau staf |
| Menjadwalkan meeting | Hanya pada slot yang lolos aturan tetap platform (10.00–22.00 WIB, jeda 15 menit, maksimal 4 meeting per hari, paling jauh 30 hari ke depan, 1 meeting mendatang per pelanggan akhir); durasi diatur per org; staf sales diberi tahu |
| Menyerahkan ke manusia (handoff) | Atas permintaan pelanggan akhir atau aturan Pelanggan |
| Follow-up susulan | Maksimal 2, dalam jendela 24 jam Meta, 08.00–20.00 WIB kecuali diatur lain per org (D45) |
| Mentranskripsi pesan suara (bila fiturnya aktif) | Hanya teks bantu untuk staf, ditandai "Transkrip otomatis (bisa keliru)"; rekaman aslinya tetap bisa diputar. AI tidak membalas pesan suara dan tidak membaca transkripnya, jadi tidak ada tindakan otomatis yang bersumber dari transkrip |
| Membaca foto (bila fiturnya aktif) | Hanya catatan bantu untuk staf, ditandai "Bacaan otomatis (bisa keliru)"; fotonya tetap ditampilkan. Model diperintahkan menutup catatan bukti transfer dengan pengingat untuk mengecek mutasi rekening: catatan itu bukan tanda dana sudah masuk. AI tidak membalas foto dan tidak membaca catatannya, jadi tidak ada tindakan otomatis yang bersumber dari catatan itu |
| Form Brief Acara (WhatsApp Flow) | Jawaban form mengisi data prospek; prospek berstatus new atau tanpa tahap dinaikkan ke qualifying. Staf bisa mengubah di dashboard |

Aturan keamanan yang ditempel ke setiap prompt mewajibkan AI menjawab jujur sebagai asisten virtual bila ditanya langsung, apa pun persona yang ditulis Pelanggan (D4). Ketentuan bagian 5.3 juga melarang persona yang menyangkal AI. Tidak ada tindakan otomatis yang berdampak hukum atau finansial pada pelanggan akhir tanpa tindak lanjut staf.

## 4. Sub-pemroses

### 4a. Sub-pemroses Penyedia

| Sub-pemroses | Fungsi | Data | Lokasi | Catatan |
|---|---|---|---|---|
| Supabase | Database, autentikasi, penyimpanan berkas, realtime, Vault rahasia | Semua data di bagian 2 | Singapura (`ap-southeast-1`) | Peramban staf terhubung langsung, jadi IP staf terlihat |
| OpenAI (API) | Model bahasa `gpt-6-luna` (juga untuk bacaan foto), embedding `text-embedding-3-small` dan transkripsi `gpt-transcribe` | Aktivitas #2, #3, #6, #8, #19, #20; isi KB dan produk; teks pencarian staf | Amerika Serikat | Menurut dokumentasi OpenAI, data API tidak dipakai melatih model secara bawaan, dan log pemantauan penyalahgunaan disimpan sampai 30 hari |
| Resend | Email proposal, undangan meeting, email login dan undangan akun (SMTP Supabase Auth), alarm operasional (tanpa data pribadi) | Aktivitas #6, #7, #13 | Data akun Resend di Amerika Serikat; email dikirim dari Tokyo, Jepang (`ap-northeast-1`) | Akun Resend milik Qissah (D44) |
| Cloudflare (Turnstile) | Anti-bot di login dan lupa kata sandi | Aktivitas #14 | Global | Hanya pengguna dashboard |
| Hostinger (VPS dengan Easypanel) | Server aplikasi dan log server | Semua data melintas; log #16 | Indonesia (Jakarta) | |
| Layanan push peramban (Google FCM, Mozilla, Apple, Microsoft, sesuai peramban staf) | Mengantar notifikasi push | Aktivitas #12, isi terenkripsi | Global | Hanya bila staf mengaktifkan |
| jsDelivr (CDN) | Data emoji untuk pemilih emoji | IP dan user agent staf saat pemilih emoji dibuka | Global | Rencana: salin data emoji ke aplikasi sendiri |

### 4b. Layanan milik Pelanggan (bukan sub-pemroses Penyedia)

Pelanggan berkontrak langsung dengan layanan ini dan membayar sendiri. Tim Penyedia mengaksesnya atas kuasa tertulis Pelanggan (D6), dan rahasianya disimpan di Vault.

| Layanan | Fungsi | Data |
|---|---|---|
| Meta WhatsApp Business Platform (aplikasi Meta, WABA dan nomor milik Pelanggan) | Menerima dan mengirim pesan, unduh media, template, Flow | Nomor atau BSUID, isi pesan, media; pemberitahuan meeting ke sales (#7); digest (#9) |
| Zoom (akun Zoom Pelanggan, aplikasi Server-to-Server OAuth; D44) | Membuat meeting | Topik (nama atau perusahaan dan jenis acara), waktu, durasi, zona waktu, agenda berisi catatan meeting AI. Nama dan email peserta tidak dikirim |

### 4c. Tidak dipakai untuk data pribadi

- Tidak ada analitik atau pelacak; font disajikan dari server sendiri.
- Komerce/RajaOngkir: kode masih memuat fungsi pembaca kunci API, tetapi fungsi itu tidak pernah dipanggil; tidak ada data yang dikirim.
- GitHub: hanya kode dan CI; tidak ada data produksi.

## 5. Langkah keamanan

Lihat `PERJANJIAN_PEMROSESAN_DATA.md` Lampiran C, termasuk keterbatasan yang sudah diketahui.

## Riwayat

| Tanggal | Perubahan |
|---|---|
| 2026-12-07 | Draf pertama dari kode (tugas 3.8) |
| 2026-12-07 | Identitas Penyedia, VPS, region Resend dan rotasi log diisi; FNA tanpa catatan sistem, aturan jujur AI untuk semua persona, dan jam kirim follow-up bawaan (#96) |
| 2026-12-09 | Data tersimpan kontak ikut dikirim ke model balasan (#2, #106). Transkrip pesan suara sebagai fitur per org: aktivitas #19, model `gpt-transcribe` di OpenAI |
| 2026-12-10 | Bacaan foto sebagai fitur per org: aktivitas #20, foto dikirim ke model `gpt-6-luna` di OpenAI |
