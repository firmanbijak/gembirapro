# P02-A PostgreSQL

## Migrasi 0033: Login Google untuk akun existing

`0033_google_oauth.up.sql` diterapkan setelah 0032 pada target yang disetujui. Tidak ada seed client, secret, akun, grant atau perubahan histori. Rollback menolak tabel yang sudah berisi data atau sesi Google. Jalankan tes pada schema disposable sebelum produksi, backup/restore existing dan rollback aplikasi wajib siap.

Catatan deploy 12 Desember 2026: baseline produksi sudah sampai 0074, sehingga perubahan ini diterapkan sebagai `0075_google_oauth`, bukan 0033. SQL dan bukti backup/restore, tes serta rollback aplikasi tersimpan pada rilis server `GOOGLE-OAUTH-20261212`. Jangan menjalankan 0033 pada produksi atau menerapkan schema Google dua kali. Setelah pemilik mengisi konfigurasi, pemeriksaan menunjukkan OAuth aktif. Rilis `GOOGLE-OAUTH-FEEDBACK-20261212` menambahkan penautan otomatis dan logo tanpa migrasi atau perubahan konfigurasi Google.

Sediakan `HEPIPRO_GOOGLE_OAUTH_SECRET` privat sebelum memakai `/superadmin/google-oauth`. Superadmin + MFA segar mengatur Client ID/Secret; callback selalu mengikuti origin HTTPS server: `/v1/auth/google/callback` dan harus didaftarkan persis di Google Console. Secret tidak dikembalikan API. Status awal tanpa konfigurasi adalah nonaktif. Rotasi kunci memerlukan prosedur re-enkripsi terkontrol; jangan menggantinya langsung.

Keputusan pemilik terbaru: login Google pertama menautkan akun HepiPro existing yang aktif dengan Email cocok, hanya dari klaim Gmail atau Google Workspace yang sudah diverifikasi server dan memiliki otoritas Email. Tidak ada akun/member baru maupun penggantian tautan existing. Setelah tertaut, identitas memakai `sub` Google yang stabil. Email pihak ketiga tetap memakai penautan manual lewat `/dashboard/akun` dengan sesi dan password; Superadmin dan akun yang MFA-nya aktif memerlukan MFA segar. Keputusan pemilik terbaru: login Google Superadmin langsung membuka dashboard tanpa MFA HepiPro tambahan; tidak memberikan bukti MFA segar untuk tindakan sensitif. Login lainnya mengikuti kebijakan existing. Kegagalan callback menampilkan pesan aman di halaman login; jangan mencatat URL callback yang memuat code/state pada access log. Access log Caddy tidak aktif saat deploy awal; jika diaktifkan, wajib menyamarkan query callback.

## Migrasi 0027: direct redeem dan alamat (diterapkan produksi 8 November 2026)

Sebelum penerapan yang disetujui: buat backup database dengan mekanisme encrypted backup existing dan validasi restore pada database disposable. Terapkan `0027_direct_redeem_addresses.up.sql` memakai runner migrasi existing, lalu panggil `importRegions(client, directory)` dari `apps/web/lib/addresses/import-regions.ts` dalam transaksi operator dengan direktori `db/data/indonesia`. Import memeriksa checksum `sources.json`; tidak mengunduh data saat runtime atau menjalankan SQL upstream. Jangan memberi aplikasi web hak menulis dataset wilayah.

Rollback `0027_direct_redeem_addresses.down.sql` hanya untuk kondisi tanpa alamat/histori redeem baru. Setelah ada data, rollback menolak penghapusan histori; gunakan release yang kompatibel atau pemulihan backup tervalidasi sesuai persetujuan. Jangan menjalankan rollback/migrasi pada produksi sebagai pengujian. Snapshot wilayah adalah sumber komunitas terpin dengan lisensi dan cakupan pada `db/data/indonesia/sources.json`; pembaruan data memerlukan review eksplisit.

## Migrasi 0028: submit langsung (belum produksi)

Setelah 0027, terapkan `0028_direct_registration_submission.up.sql` dengan runner existing hanya pada target yang disetujui. Niat submit dan receipt `DIRECT_SUBMISSION` tidak menjadi bukti kontak. Akun baru memiliki Email belum terverifikasi sampai kode login Email sah dipakai; MFA tetap berlaku. Tidak membuka gate registrasi 503. Rollback kosong diuji dengan urutan 0028 lalu 0027; rollback 0028 menolak menghapus niat submit, receipt direct atau akun Email belum terverifikasi. Setelah berisi histori gunakan rilis kompatibel atau restore backup tervalidasi, bukan penghapusan data.

Scope: `members`, `sponsor_changes`, dan `packages` saja. Belum ada registrasi, order, voucher, komisi, API, atau perubahan P01.

Jalankan hanya pada database lokal/test **kosong dan disposable** dengan `psql` setelah PostgreSQL tersedia:

```bash
psql -X -v ON_ERROR_STOP=1 -d "$HEPIPRO_TEST_DB_URL" -f db/migrations/0001_p02a_core.up.sql
psql -X -v ON_ERROR_STOP=1 -d "$HEPIPRO_TEST_DB_URL" -f db/tests/0001_p02a_core.sql
psql -X -v ON_ERROR_STOP=1 -d "$HEPIPRO_TEST_DB_URL" -f db/migrations/0001_p02a_core.down.sql
```

Setiap migrasi dibungkus transaksi. `up` gagal jika tabel sudah ada; `down` menolak rollback bila ada data dan tidak memakai `CASCADE`. Jalankan file sesuai nomor urut; simpan catatan versi migrasi pada proses rilis saat mekanisme deploy ditentukan. Tes memakai transaksi `ROLLBACK`, tetapi sequence PostgreSQL dapat tetap maju; karena itu tes hanya untuk database disposable.

`members.id` adalah ID internal. `member_code` dihasilkan database (`HP001`, `HP999`, `HP1000`, dst.), unik, dan tidak dipakai sebagai rahasia login. Sequence dapat memiliki celah setelah transaksi gagal/rollback; tidak ada janji kode tanpa celah. `sponsor_id` adalah satu-satunya parent jaringan; nilai `NULL` hanya diperlukan untuk bootstrap akar, sedangkan validasi sponsor registrasi menunggu fitur registrasi. Perubahan sponsor langsung diblokir sampai workflow admin dengan bukti, audit, pemeriksaan siklus, dan evaluasi dampak tersedia. `sponsor_changes` disiapkan untuk workflow itu, belum dipakai untuk koreksi.

`packages` hanya menyimpan jenis/kode/nama/status aktif. Harga, voucher, kelayakan komisi, dan nominal belum diputuskan atau berada di tahap berikutnya. `is_active` awal `false` agar paket tidak aktif tanpa keputusan. Indeks awal mendukung daftar anak sponsor, riwayat koreksi, dan katalog paket aktif; indeks tambahan menunggu ukuran dan query nyata.

Sumber FIX wilayah: Emsifa API v2. Untuk membangun ulang snapshot dari checkout `gh-pages` terpin, gunakan `python3 db/data/indonesia/build-emsifa-snapshot.py --source /path/checkout --commit <full-commit> --output db/data/indonesia`. Converter hanya membaca data lokal, memvalidasi hierarki/cakupan/kode pos dan membuat checksum; tidak mengakses database. Commit tersedia di `sources.json`, checksum berkas sumber di `source-files.sha256`. Import menolak penggantian sumber pada tabel yang sudah terisi; perubahan snapshot lama memerlukan review operator. Deploy disetujui pemilik: migrasi 0027 dan 83.762 baris snapshot diterapkan ke `hepipro_db` pada 8 November 2026 setelah backup terenkripsi dan restore disposable tervalidasi. Runtime hanya memiliki SELECT pada referensi wilayah. Registrasi dan pembayaran tetap 503; migrasi 0028 tidak ikut diterapkan.
