# Brand kit Qissah

Berkas logo dan aturan pakai singkat untuk keperluan di luar aplikasi: foto profil, dokumen, materi cetak, dan media sosial.

## Nama

- Tulis **Qissah**: huruf Q besar, sisanya huruf kecil.
- `qissah.id` adalah alamat situs, bukan nama produk.
- Kalimat utama: "Setiap pesanan berawal dari satu chat."
- Keterangan singkat: "Asisten AI di WhatsApp untuk usaha jasa."

## Berkas

| Berkas | Isi | Dipakai untuk |
|---|---|---|
| `qissah-logo-on-dark.svg` / `.png` | Logo lengkap, huruf terang | Latar gelap |
| `qissah-logo-on-light.svg` / `.png` | Logo lengkap, huruf biru malam | Latar terang: dokumen, kop surat, penawaran |
| `qissah-mark-on-dark.svg` / `.png` | Tanda Q saja, cincin terang | Ruang sempit di latar gelap |
| `qissah-mark-on-light.svg` / `.png` | Tanda Q saja, cincin biru malam | Ruang sempit di latar terang |
| `qissah-icon.svg` / `.png` | Tanda Q di ubin biru malam bersudut bulat | Ikon aplikasi, stiker, cap |
| `qissah-profile.png` | Tanda Q di persegi penuh, 1024 px | Foto profil WhatsApp Business dan media sosial |

- **SVG** untuk cetak dan desain: bisa diperbesar tanpa pecah dan tidak butuh font terpasang.
- **PNG** untuk dokumen dan unggahan. Latarnya transparan, kecuali ikon dan foto profil.
- Foto profil sengaja berbentuk persegi penuh, karena WhatsApp dan media sosial memotong lingkarannya sendiri.

## Warna

| Nama | Kode | Dipakai untuk |
|---|---|---|
| Malam | `#0b0e22` | Latar halaman; warna huruf di latar terang |
| Kunyit | `#ffc940` | Satu-satunya aksen: ekor Q, tombol utama, kata yang disorot |
| Senja | `#f08a24` | Pendar di belakang kunyit; bukan untuk teks atau tombol |
| Nila | `#8f93ff` | Penanda asisten AI, misalnya balon chat AI |
| Terang | `#f6f7fd` | Teks di latar gelap |
| Redup | `#a9aed0` | Teks sekunder di latar gelap |
| Tinta | `#14183a` | Teks di atas kunyit |

Kunyit dipakai hemat: satu hal yang paling penting di setiap halaman.

## Huruf

| Peran | Huruf | Catatan |
|---|---|---|
| Judul dan logo | [Bricolage Grotesque](https://fonts.google.com/specimen/Bricolage+Grotesque) | Tebal 600 sampai 700, lebar 88% |
| Isi | [Plus Jakarta Sans](https://fonts.google.com/specimen/Plus+Jakarta+Sans) | Tebal 400 sampai 600 |

Keduanya berlisensi SIL Open Font License: boleh dipakai tanpa biaya, termasuk untuk keperluan usaha.

## Aturan pakai

- Beri ruang kosong di sekeliling logo, paling sedikit setengah tinggi tanda Q.
- Ukuran terkecil: logo lengkap selebar 80 px di layar atau 20 mm di cetakan; tanda Q 16 px.
- Ekor Q selalu berwarna kunyit.
- Jangan mengubah warna, meregangkan, memutar, atau memberi bayangan dan garis tepi.
- Jangan memakai versi huruf terang di latar terang, atau sebaliknya.
- Jangan mengetik ulang "Qissah" dengan huruf lain lalu memakainya sebagai logo. Pakai berkas di folder ini.

## Di dalam aplikasi

- Gambar logo yang sama ada di `components/landing/qissah-mark.tsx`.
- Ikon tab dan ikon aplikasi dibuat oleh `scripts/generate-icons.mjs`.
- Gambar pratinjau tautan untuk `qissah.id` ada di `app/(marketing)/opengraph-image.png`.
- Nilai warna di atas sama dengan token `--q-*` dan blok `.q-landing` di `app/globals.css`.

## Membuat ulang berkas

```
node scripts/generate-brand-kit.mjs <berkas font Bricolage Grotesque .ttf>
```

Font dipakai hanya untuk mengubah huruf "issah" menjadi garis bentuk. Berkas font tidak disimpan di repo.
