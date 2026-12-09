# Kebijakan Privasi Qissah

> **DRAF — perlu ditinjau ahli hukum, bukan nasihat hukum.** Berlaku sejak `[TANGGAL BERLAKU]`.

Qissah adalah asisten WhatsApp berbasis AI untuk usaha, disediakan oleh **PT Sailendra Dua Sejahtera**, Jl. Bougenvile Blok IW No. 15, RT 6/RW 5, Kelurahan Kelapa Dua Wetan, Kecamatan Ciracas, Kota Jakarta Timur 13730 ("**kami**"). Kebijakan ini menjelaskan data pribadi apa yang kami proses, untuk apa, dan hak Anda menurut UU 27/2022 tentang Pelindungan Data Pribadi.

## 1. Untuk siapa kebijakan ini

- **Pengguna dashboard**: karyawan usaha pelanggan kami yang login ke `app.qissah.id`. Untuk data akun Anda, kami adalah **pengendali**.
- **Pengunjung situs** `qissah.id`.
- **Orang yang chat dengan usaha yang memakai Qissah** lewat WhatsApp. Percakapan Anda dikelola oleh **usaha tersebut sebagai pengendali**; kami memprosesnya atas nama dan sesuai instruksi usaha itu (bagian 3).

## 2. Data pengguna dashboard dan pengunjung

| Data | Untuk apa | Dasar |
|---|---|---|
| Email, kata sandi (disimpan sebagai hash), org tempat Anda bergabung | Membuat akun, login, undangan dan reset kata sandi | Pelaksanaan perjanjian dengan usaha tempat Anda bekerja; kepentingan sah |
| IP, user agent dan sinyal peramban di halaman login dan lupa kata sandi (lewat Cloudflare Turnstile) | Mencegah bot dan penyalahgunaan | Kepentingan sah (keamanan) |
| Alamat langganan notifikasi push dan user agent, bila Anda mengaktifkan notifikasi | Mengirim notifikasi chat baru ke peramban Anda | Persetujuan (bisa dimatikan kapan saja) |
| Log teknis dengan data yang disamarkan | Menjaga dan memperbaiki layanan | Kepentingan sah |

**Cookie.** Kami hanya memakai cookie yang diperlukan: cookie sesi login dan cookie preferensi tampilan (misalnya sidebar diciutkan). Preferensi tema dan notifikasi disimpan di penyimpanan lokal peramban Anda. Tidak ada cookie iklan atau analitik, dan font disajikan dari server kami sendiri.

## 3. Data percakapan WhatsApp

Bila Anda chat dengan usaha yang memakai Qissah, usaha itu menentukan bagaimana data Anda diproses. Kami memprosesnya atas nama usaha itu untuk:

- menerima, menyimpan dan menampilkan percakapan kepada tim usaha;
- membalas pesan Anda dengan **asisten AI**. Asisten ini diatur untuk mengaku sebagai asisten virtual bila Anda bertanya langsung, dan tim usaha dapat mengambil alih percakapan;
- mencatat kebutuhan Anda (misalnya nama, email, perusahaan, rincian acara, anggaran) serta pesanan dan jadwal meeting;
- bila diaktifkan usaha itu: mengirim proposal atau undangan meeting lewat email dan mengirim pesan susulan;
- bila diaktifkan usaha itu: mengubah pesan suara Anda (sampai 5 menit) menjadi teks dengan layanan transkripsi AI, supaya tim usaha dapat membacanya;
- bila diaktifkan usaha itu: membuat catatan singkat tentang isi foto yang Anda kirim (misalnya rincian bukti transfer) dengan model AI, supaya tim usaha lebih cepat memahaminya.

Nomor WhatsApp Anda tidak dikirim ke model AI sebagai data tersendiri; nomor yang Anda tulis atau bagikan di chat dapat ikut terkirim sebagai bagian dari isi percakapan. Foto hanya diproses untuk catatan di atas dan rekaman suara hanya untuk transkripsi di atas: asisten AI tidak membalas foto maupun pesan suara, dan tidak membaca catatan atau transkripnya. Stiker, video dan dokumen yang Anda kirim tidak diproses AI.

Untuk meminta akses, perbaikan atau penghapusan data percakapan, hubungi usaha yang Anda ajak chat. Bila Anda menghubungi kami, kami akan meneruskan permintaan Anda kepada usaha tersebut.

## 4. Pihak yang menerima data

Kami tidak menjual data pribadi. Kami memakai penyedia layanan berikut:

| Penyedia | Fungsi | Lokasi |
|---|---|---|
| Supabase | Database, autentikasi, penyimpanan berkas | Singapura |
| OpenAI | Model AI untuk balasan, pencarian, transkripsi pesan suara dan bacaan foto | Amerika Serikat |
| Resend | Pengiriman email | Amerika Serikat, Jepang |
| Cloudflare | Perlindungan anti-bot di halaman login | Global |
| Hostinger | Server aplikasi | Indonesia (Jakarta) |
| Layanan push peramban (Google, Mozilla, Apple, Microsoft) | Notifikasi, bila Anda mengaktifkannya | Global |
| jsDelivr | Data emoji di dashboard | Global |

Pesan WhatsApp dikirim dan diterima melalui WhatsApp Business Platform milik Meta, memakai akun milik usaha yang Anda ajak chat. Meeting dibuat di akun Zoom milik usaha tersebut.

Kami dapat membuka data bila diwajibkan hukum atau diminta aparat yang berwenang, sebatas yang diwajibkan.

## 5. Transfer ke luar negeri

Server aplikasi kami berada di Indonesia, tetapi sebagian penyedia di atas berada di luar Indonesia: di Singapura, Amerika Serikat dan Jepang, atau berupa layanan global. Kami memilih penyedia yang menerapkan pelindungan data yang memadai. `[PERLU DICEK AHLI HUKUM: rumusan dasar transfer sesuai UU PDP Pasal 56]`

## 6. Berapa lama data disimpan

- Data akun: selama akun aktif, dan dihapus atas permintaan usaha pelanggan atau Anda.
- Data percakapan: sesuai keputusan usaha yang Anda ajak chat; data dihapus bila usaha itu menghapus kontak Anda atau berhenti memakai Qissah.
- Log operasional: paling lama 30 hari untuk kejadian operasional; log server dirotasi otomatis (paling banyak 3 × 10 MB per layanan) dan terhapus saat aplikasi diperbarui.

## 7. Keamanan

Data tiap usaha dipisah di tingkat database, berkas disimpan privat, rahasia akses disimpan terenkripsi, koneksi memakai HTTPS, dan log kami dirancang tidak mencatat nama, email atau isi pesan. Tidak ada sistem yang sepenuhnya aman; bila terjadi kegagalan pelindungan data pribadi, kami memberi tahu pihak yang wajib diberi tahu sesuai UU PDP.

## 8. Hak Anda

Sesuai UU PDP, Anda berhak:

- mendapat informasi tentang pemrosesan data Anda;
- mengakses dan memperoleh salinan data Anda;
- memperbaiki dan memperbarui data yang keliru;
- mengakhiri pemrosesan dan meminta penghapusan;
- menarik persetujuan yang pernah diberikan;
- mengajukan keberatan atas keputusan yang semata-mata didasarkan pada pemrosesan otomatis;
- menunda atau membatasi pemrosesan;
- memperoleh dan memakai data Anda di layanan lain; serta
- menggugat dan menerima ganti rugi atas pelanggaran pemrosesan data Anda.

Anda juga dapat menyampaikan pengaduan kepada otoritas pelindungan data pribadi yang berwenang.

Untuk data akun, kirim permintaan ke `privacy@sailendra.co.id`. Kami menanggapi dalam tenggat yang ditetapkan UU PDP. Untuk data percakapan WhatsApp, lihat bagian 3.

## 9. Anak

Dashboard Qissah tidak ditujukan untuk anak-anak.

## 10. Perubahan

Bila kebijakan ini berubah, versi baru dan tanggal berlakunya dimuat di halaman ini. Perubahan penting diberitahukan kepada usaha pelanggan kami.

## 11. Kontak

Tim Pelindungan Data PT Sailendra Dua Sejahtera, `privacy@sailendra.co.id`, Jl. Bougenvile Blok IW No. 15, RT 6/RW 5, Kelurahan Kelapa Dua Wetan, Kecamatan Ciracas, Kota Jakarta Timur 13730.
