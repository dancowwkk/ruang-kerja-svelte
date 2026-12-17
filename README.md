# Ruang Kerja

Aplikasi operasional Vilacation menggunakan Svelte 5 dan Vite. Login menggunakan Google melalui Supabase Auth. Edge Function memeriksa akun terdaftar, ruang kerja, dan izin tindakan. Data dan isi lampiran disimpan di PostgreSQL privat milik proyek Supabase. Wiki menyimpan tautan Google Docs, Sheets, atau Drive. Pemilik dokumen tetap mengatur izin file di Google.

## Mulai di Mac

Gunakan Node.js 22.12 atau lebih baru. Setelah push pertama, unduh proyek dari GitHub lewat Terminal:

```sh
cd "$HOME/Documents/Ruang--keerja"
git clone https://github.com/dancowwkk/ruang-kerja-svelte.git ruang-kerja-svelte
cd ruang-kerja-svelte
npm ci
npm test
cp .env.example .env.local
```

Di `.env.local`, isi `VITE_SUPABASE_URL` dengan Project URL dan `VITE_SUPABASE_PUBLISHABLE_KEY` dengan publishable key dari proyek yang akan digunakan. Vite memasukkan semua variabel berawalan `VITE_` ke berkas publik. Simpan password database dalam file lokal terpisah.

```sh
npm run dev
```

Buka alamat lokal yang dicetak Vite. Halaman masuk sudah dapat ditampilkan. Untuk masuk dan menyimpan pekerjaan, siapkan Supabase dan satu akun Master seperti di bawah.

## Backend Supabase

Dari folder repositori, login ke Supabase CLI lalu hubungkan ke proyek tujuan. Gunakan project ref dari dashboard Supabase.

```sh
npx supabase login
npx supabase link --project-ref PROJECT_REF
npx supabase db push --dry-run
npx supabase db push
cp .env.functions.example .env.functions.local
```

Isi file `.env.functions.local`:

- `RK_ALLOWED_ORIGINS` berisi origin yang boleh memanggil API. Untuk development isi `http://localhost:5173`. Setelah subdomain siap, tambahkan origin HTTPS yang persis, dipisahkan koma. Origin menggunakan protokol, host, dan port tanpa garis miring akhir.
- `RK_PUBLIC_URL` dan `RK_PUBLISHABLE_KEY` berisi URL proyek dan kunci publik yang sama seperti frontend. Keduanya digunakan untuk status online. Di server hosted, koneksi PostgreSQL memakai `SUPABASE_DB_URL` bawaan. Jika memerlukan pooler khusus, isi `RK_DATABASE_URL` privat di konfigurasi fungsi.

```sh
npx supabase secrets set --env-file .env.functions.local
npx supabase functions deploy ruang-kerja
```

Di **Supabase → Authentication → Sign In / Providers → Google**, aktifkan Google dan isi OAuth client ID serta client secret dari Google Cloud. Pada OAuth client bertipe Web application di Google Cloud, daftarkan callback Supabase yang ditampilkan pada halaman provider. Untuk proyek hosted, formatnya `https://PROJECT_REF.supabase.co/auth/v1/callback`. Untuk OAuth consent bertipe External dan masih Testing, daftarkan email penguji. Di **Authentication → URL Configuration**, izinkan `http://localhost:5173/` dan alamat produksi saat tersedia. Akun Gmail pribadi dapat digunakan selama didaftarkan oleh Master.

Edge Function memverifikasi bearer token melalui Supabase Auth dan mencocokkan email Google terverifikasi, UID, akun aktif, dan peran pada setiap permintaan. Pemeriksaan JWT lama di gateway dikonfigurasi off agar token signing key baru diperiksa oleh Auth di dalam fungsi. Untuk pengembangan backend sepenuhnya lokal, jalankan Docker, set `GOOGLE_CLIENT_ID` dan `GOOGLE_CLIENT_SECRET` di shell, lalu `npx supabase start` dan `npx supabase functions serve ruang-kerja --env-file .env.functions.local`. Ambil API URL, kunci publik, dan database URL lokal dari `npx supabase status`. Daftarkan callback Google lokal yang sesuai, biasanya `http://127.0.0.1:54321/auth/v1/callback`. Saat menguji lokal, arahkan seluruh konfigurasi ke instance lokal tersebut.

## Master dan data awal

Buat `.env.admin.local` di root repo. Gunakan connection string PostgreSQL dari **Connect** pada dashboard atau database URL lokal, lalu isi password yang sudah di-URL-encode bila menggunakan karakter khusus.

```dotenv
RK_DATABASE_URL=
RK_OWNER_EMAIL=
RK_COMPANY=Vilacation
```

Pilih **satu** cara untuk mengisi database:

1. **Instalasi baru**. Isi `RK_OWNER_EMAIL` dengan Gmail pemilik dan jalankan `npm run setup`. Masuk dengan email tersebut, lalu buka **Master → Pengaturan → Daftarkan karyawan**. Akun lain juga bisa ditugaskan sebagai Master. Pilih jam kerja di Pengaturan sebelum menguji lembur.
2. **Pindah dengan data lama**. Gunakan workbook Excel hasil ekspor database Ruang Kerja dengan header dan tab lengkap dari versi terakhir, termasuk `WorkspaceLogins`. Siapkan juga isi asli lampiran, masing-masing disimpan di satu folder dengan nama persis nilai kolom `file` pada tabel `Files` atau `Attachments`. Jalankan `npm run import -- "/path/database.xlsx" "/path/lampiran"`. Impor membutuhkan setidaknya satu Master aktif yang sudah terhubung email. Program memeriksa bentuk tabel, ID dan ukuran lampiran, lalu menyimpan satu transaksi. Kedua jalur memerlukan tabel aplikasi kosong. Usai impor, bandingkan jumlah transaksi, saldo bank serta payout yang masih terbuka dengan sumber lama.

## Modul

| Ruang | Alur yang tersedia |
|---|---|
| Karyawan | Absen masuk/pulang, lembur, tugas pribadi, Kanban, kalender, review lintas divisi, reimburse dengan beberapa nota, Wiki |
| HR dan kepala divisi | Pengawasan sesuai penugasan, review pekerjaan, pemeriksaan lembur dan pengajuan karyawan |
| Finance | Booking dan angsuran customer, check-out, pembagian vila/merchant, jadwal payout sesuai perjanjian, pembayaran dan rekonsiliasi Moneta, kas operasi, jurnal, buku besar, laporan, impor akun Accurate |
| Master | Karyawan, jabatan, divisi, ruang kerja, izin, jam kerja, lembur, data perusahaan |
| Antarruang | Ganti ruang sesuai izin, lonceng notifikasi, status online di ruang aktif, tautan Wiki dengan pembaca terpilih |

## GitHub dan subdomain

Kerjakan perubahan lokal. Setelah siap, jalankan:

```sh
npm test
npm run build
git push -u origin HEAD
```

Workflow menjalankan pengujian dan build pada push atau pull request. Untuk perubahan berikutnya, commit perubahan lokal sebelum push.

Hubungkan repo ke hosting statis pilihanmu, atau unggah isi `dist/` hasil build. Gunakan perintah build `npm ci && npm run build`, folder publikasi `dist`, dan kedua variabel frontend pada saat build. Tambahkan hostname lengkap di panel hosting. Di penyedia DNS pemilik domain, buat record untuk subdomain mengikuti **target dari hosting tersebut**. Setelah HTTPS aktif, gunakan URL itu sebagai Site URL/redirect di Supabase Auth dan tambahkan ke `RK_ALLOWED_ORIGINS` di fungsi. Bukti payout dan nota disajikan lewat API setelah pemeriksaan akses.

## Pengujian lokal

`npm test` memakai PostgreSQL lokal dalam proses (PGlite) dan migrasi SQL proyek. Uji mencakup identitas, hak ruang, absensi, Wiki, review, notifikasi, akses lampiran, transaksi booking dan isolasi status online. Pengujian Google OAuth sungguhan, distribusi email karyawan dan DNS memerlukan konfigurasi proyek tujuan.

## Struktur

- `src/` memuat komponen Svelte, navigasi, formulir, laporan, serta klien Supabase. Sejumlah formulir operasional masih dirender oleh modul JavaScript di dalam halaman Svelte.
- `supabase/functions/ruang-kerja/` memuat endpoint HTTP, aturan bisnis dan akses database transaksional.
- `supabase/migrations/` memuat skema privat, kebijakan akses, indeks dan fungsi status online.
- `scripts/` memuat instalasi Master dan impor data lama. File konfigurasi lokal serta hasil ekspor di folder `backups/` diabaikan Git.
