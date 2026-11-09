# HepiPro

Platform HepiPro. Acuan keputusan: [PROJECT_BLUEPRINT.md](PROJECT_BLUEPRINT.md).

## Operasional produksi P42 — 8 November 2026

Aplikasi utama tersedia di **https://hepipro.com** menggunakan release produksi terpisah. Landing, Login, Member Area, Smart CRM dan Superadmin memakai backend existing serta otorisasi server; akses data memerlukan akun Aktif dan kebijakan MFA yang sah. Ini belum berarti transaksi bisnis dibuka.

- Database produksi **hepipro_db** terpisah dari test/preview; 26 migrasi existing diterapkan dengan checksum. Role runtime bukan superuser/owner, pool maksimal dua koneksi; runtime tidak dapat mengubah grant Superadmin. Izin UPDATE yang diperlukan PostgreSQL untuk row lock dibatasi RLS: SELECT/lock boleh, perubahan grant ditolak; INSERT/DELETE tidak diberikan. Seluruh 719 constraint divalidasi.
- Superadmin pertama ditetapkan pemilik dan diprovisikan setelah verifikasi Email nyata, password pribadi dan MFA OTP. Tidak ada password default, akun fixture, voucher, order, katalog, rekening atau plan contoh di produksi.
- Registrasi tetap closed:true dan **503**. Pembelian/approval pembayaran VC, transfer VC, izin registrasi dan capture referral eksternal ditutup pada proxy produksi sampai persyaratan operasional disahkan. Tidak ada worker notifikasi atau pengiriman WhatsApp otomatis.
- Dokumen keanggotaan/privasi resmi, katalog/SKU serta pemetaan grup VC, harga/rabat, rekening dan plan komisi resmi masih harus disediakan/disahkan. Konfigurasi contoh tidak boleh dipublikasikan sebagai data resmi. RO nyata belum diaktifkan.
- Satu service **hepipro-web.service** memakai build existing dengan perbaikan kompatibilitas path storage bukti transfer; bind **127.0.0.1:3000**, heap 384 MiB, MemoryHigh 512 MiB/MemoryMax 768 MiB. Proses preview dihentikan; data preview tetap terisolasi. Caddy menangani HTTPS; tidak ada perubahan DNS/firewall.
- Backup database sebelum/sesudah migrasi dan setelah bootstrap dienkripsi. Restore terisolasi mencakup 86 tabel; data, constraint, indeks dan sequence diverifikasi. Snapshot setelah akun terbentuk mencocokkan 84 tabel stabil; counter rate limit dikecualikan dari perbandingan berjalan. Backup offsite, pemantauan terjadwal dan kapasitas beban serentak belum dibuktikan.
- Perbaikan storage: 5 unit dan 18 tes integrasi terisolasi PASS; lint, typecheck dan build PASS. Bukti smoke dan screenshot produksi berada di ~/.local/share/hepipro-production/. Browser produksi: 47/47 smoke publik dan 40/40 smoke sesi Superadmin sah PASS pada 1440/390/320 px, termasuk Dashboard/CRM/Superadmin, redirect dan logout. Uji browser sebagai role Member produksi belum dijalankan karena belum ada akun Member resmi; cakupan fixture P41 tetap historis, tidak dipindahkan ke produksi.

### Kontrol proses dan rollback

Start/stop: sudo systemctl start hepipro-web.service / sudo systemctl stop hepipro-web.service. Status: systemctl status hepipro-web.service. Runtime dan secret tetap di ~/.config/hepipro-production/runtime.env dengan izin 600; jangan menampilkan isinya.

Backup release/config dan skrip rollback berada di ~/.config/hepipro-production/backups/20261108T053255Z/. Skrip rollback memulihkan Caddy sebelumnya dan menghentikan service aplikasi; database, audit dan histori dipertahankan. Jangan menjalankan migrasi down pada data produksi. Kunci backup disimpan privat terpisah dari arsip.

## Status

P01 **Terverifikasi**: aplikasi web Next.js, TypeScript, dan Tailwind CSS tersedia di `apps/web`. P03-H1 menyediakan backend login/session/MFA/Trusted Device yang sudah diuji; status lengkap ada di blueprint v0.23. Status operasional terbaru ada pada bagian P42 di atas; bagian P01/P03-H2 di bawah merupakan riwayat. Registrasi tetap **503** dan komisi nyata belum diaktifkan.

Arah visual **FIX terbaru**: Clean Light memakai HepiPro Brand Kit V2 FIX (biru/oranye/navy), mobile-first, ringan, dan konsisten (§0D blueprint). UI registrasi, referral dan menu Member Area tersedia; aktivasi produksi tetap **503** sampai prasyarat server terpenuhi (§2A.7A).

## Menjalankan web di VPS development

Node.js 22.23.4 untuk P01 berada di `.tools/` dan tidak terpasang sebagai paket sistem. Dari terminal VS Code pada folder root proyek, jalankan:

```bash
export PATH="$PWD/.tools/node-v22.23.4-linux-x64/bin:$PATH"
cd apps/web
npm run dev
```

Buka `http://localhost:3000` melalui port forwarding VS Code. Pemeriksaan kode dari `apps/web`: `npm run lint`, `npm run typecheck`, dan `npm run build`. Pada checkout baru, jalankan `npm ci` setelah Node.js tersedia.

Jangan menyimpan kredensial atau file `.env` berisi rahasia di repository.

## P03-H2 — Runtime privat dan bootstrap Superadmin

P03-H1 sudah menyediakan backend login/session/MFA/Trusted Device; hasil kode dan tes ada di blueprint v0.23 §11.9. **P03-H2 belum terverifikasi operasional:** 24 dari 34 konfigurasi telah diisi secara lokal; SMTP dan identitas operasional belum diberikan. Tidak ada akun/grant Superadmin yang dibuat, migrasi produksi, pengiriman Email, startup service atau deploy pada tahap ini. Registrasi tetap **503**.

### File runtime dan pemeriksaan

- Runtime privat: `/home/hepiproadmin/.config/hepipro/runtime.env`, mode **600**, direktori mode **700**, milik `hepiproadmin`. File tidak ditautkan atau disalin ke repository. Tiga secret server independen dibuat dengan CSPRNG, masing-masing 384 bit; kredensial role database test juga dibuat acak tanpa ditampilkan. Nilai existing tidak ditimpa.
- Buka file tersebut langsung melalui **VS Code → File → Open File**. Isi dari sumber terpercaya; jangan kirim secret/password/OTP lewat chat, screenshot, command argument atau log. Jangan menjalankan `cat`, `printenv`, `set -x` atau menyalin output yang memuat nilainya.
- Preflight privat memakai Node existing, memvalidasi permission, format, relasi parameter dan factory auth existing; output hanya nama parameter yang kurang/invalid. Target database wajib localhost, `hepipro_p02a_test`, schema `p03_h2_test`. **Validator tidak menghubungi database atau SMTP**, tidak menerbitkan sesi dan tidak membuktikan delivery Email. Kebutuhan bootstrap ditampilkan terpisah dari kelengkapan runtime.

```bash
python3 /home/hepiproadmin/.config/hepipro/validate-runtime.py
```

Exit `0` berarti format runtime dan penerima uji lengkap; exit `2` berarti kurang/invalid atau permission tidak aman. Exit `0` bukan bukti provisioning atau pengiriman nyata. Isi file tanpa mengubah mode 600, lalu ulang preflight. Belum ada loader service yang diaktifkan: saat uji lokal gunakan loader environment Node existing dari file privat, tanpa membuat `.env` di repository, mengubah `.bashrc`, Caddy atau membuka listener publik.

### Pengelompokan konfigurasi

Semua nama lengkap sudah tersedia pada file privat dan [template aplikasi](apps/web/.env.example). Prefix tabel berikut adalah `HEPIPRO_`.

| Kelompok | Hasil finalisasi lokal |
|---|---|
| Otomatis — 21 nilai terisi | `AUTH_SECRET`, `OTP_SECRET`, `VERIFICATION_FINGERPRINT_SECRET` serta 18 parameter login/session/OTP/timeout di bawah. Tidak ada secret yang ditampilkan atau dimasukkan ke repository. |
| Sumber existing terverifikasi — 3 nilai terisi | Domain FIX `https://hepipro.com` menjadi `AUTH_ORIGIN` dan namespace `AUTH_ISSUER` untuk issuer **internal P03-H1**, bukan klaim adanya IdP eksternal atau deployment HTTPS. `DATABASE_URL` menunjuk database test existing dengan role/schema terisolasi yang disiapkan untuk H2. |
| Wajib dari pengguna — 7 nilai belum terisi | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM`, `TEST_OTP_TO`, `FIRST_SUPERADMIN_EMAIL`. Kedua Email terakhir memakai satu mailbox yang disetujui. `SMTP_MODE` mengikuti server nyata: `tls` atau `starttls`; sender wajib diizinkan provider. Masukkan secret langsung ke file privat, bukan chat. |
| Konteks bootstrap — 3 nilai kondisional | `FIRST_SUPERADMIN_MEMBER_CODE`, `CONTACT_VERIFICATION_REF`, `BOOTSTRAP_APPROVAL_REF` wajib sah sebelum provisioning; bukan syarat validator runtime atau pengiriman uji Email saja. Belum ada member pada schema test: jangan membuat identitas, member atau bukti palsu. Penetapan akun awal memerlukan identitas dan otorisasi nyata dari pemilik. |
| Opsional, belum diperlukan | `SUPERADMIN_AUTH_SECRET` tetap kosong: khusus service JWT manual registrasi lama, bukan login/MFA P03-H1. Password akun diambil tersembunyi saat provisioning, tidak dimasukkan ke environment. WhatsApp tetap belum aktif. |

Parameter **lokal test**: sesi 3.600 detik, Pending 600 detik, MFA segar 300 detik; login 10/account dan 30/global per 900 detik; password minimum 15 karakter. OTP 8 digit, expiry 300 detik, konteks 900 detik, bukti OTP/manual 300 detik, maksimal 5 percobaan/challenge, cooldown 60 detik, 3 pengiriman dan 10 verifikasi per 900 detik, timeout SMTP 10.000 ms. Ini pilihan operasional lokal sesuai instruksi finalisasi, **bukan default produksi atau perubahan TBD bisnis**. Prinsip acuan: [OWASP Authentication](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html) dan [MFA](https://cheatsheetseries.owasp.org/cheatsheets/Multifactor_Authentication_Cheat_Sheet.html); angka lokal bukan kutipan standar.

Database test existing `hepipro_p02a_test` memakai schema `p03_h2_test` dengan migrasi 0001–0010. Role `hepipro_h2_test` dibatasi dua koneksi, DML dan penggunaan sequence dalam schema itu; tanpa superuser, create database/role, DDL schema atau akses tulis tabel `public`. Schema `public` test kembali hanya memiliki tiga tabel P02-A kosong setelah koreksi isolasi batas transaksi migrasi. Tidak ada perubahan file migrasi. Trusted Device tetap nonaktif, default 30 hari dengan pilihan 7/30/90. Tidak ada akun atau grant Superadmin otomatis.

### Prosedur provisioning Superadmin pertama — belum dijalankan

1. Pastikan preflight lengkap, target database/schema **test** telah dipilih dan kosong dari data penting, serta SMTP/penerima uji sah. Verifikasi referensi persetujuan bootstrap, kode member Aktif existing dan bukti kepemilikan Email; jika member belum ada, hentikan provisioning dan minta penetapan/bootstrap member yang sah. Jangan membuat member, pembayaran, consent atau referensi identitas palsu.
2. Operator database tepercaya memeriksa belum ada Superadmin aktif pada schema target. Ambil password baru secara interaktif dan tersembunyi, konfirmasi dua kali, penuhi minimum yang ditetapkan; jangan gunakan default, argument CLI, environment, file plaintext atau output terminal untuk password.
3. Gunakan **satu transaksi dan satu PoolClient**: `BEGIN` → lock proses bootstrap untuk mencegah dua operator bersamaan → validasi ulang member, Email unik, ketiadaan credential dan Superadmin aktif → panggil fungsi existing `provisionLoginCredential` dengan query diarahkan ke client transaksi yang sama, bukan koneksi pool terpisah → tambah grant `verification_superadmins.enabled=true` untuk member itu. `login_credentials.role` tetap default Member; grant server menentukan Superadmin dan mewajibkan MFA, bukan field role dari frontend.
4. Dalam transaksi yang sama, catat perubahan otorisasi di `auth_audit` memakai event existing `CREDENTIAL_CHANGED`, target member dan alasan/referensi persetujuan bootstrap; aktor database berasal dari `current_user`, tanpa mengaku sesi Superadmin yang belum login. Audit credential creation otomatis tetap berlaku. Pastikan credential enabled eksplisit dan MFA tidak dilewati. Jika langkah/audit gagal: **ROLLBACK semuanya**, termasuk grant; jika seluruhnya sah: `COMMIT`. Prosedur ini hanya operator lokal, tidak membuat endpoint bootstrap publik.
5. Uji login pertama lewat handler existing pada proses test terisolasi, tanpa listener publik: password sah harus menghasilkan Pending/MFA_REQUIRED; profil/aksi admin ditolak sebelum OTP. Kirim OTP Email nyata ke mailbox yang disetujui, masukkan kode secara tersembunyi dalam proses uji; SMTP accepted saja bukan bukti inbox atau verifikasi. Sesudah OTP benar, periksa sesi Active, MFA `otp`, role dan izin dari server. Jangan mengembalikan token/cookie/kode/password sebagai log hasil.
6. Bila menguji Trusted Device, Superadmin dengan MFA segar mengaktifkan policy secara eksplisit, memilih kepercayaan saat MFA, kemudian login ulang untuk memastikan metode `trusted_device`. Perangkat baru/revoked/expired wajib MFA; tindakan sensitif tetap meminta MFA segar. Gunakan akun/perangkat milik penguji sendiri; akhiri dengan revoke kepercayaan dan logout, lalu pastikan cookie lama tidak mengakses sesi. Jangan mengubah tanggal atau histori real untuk memalsukan expiry; tes expiry otomatis P03-H1 sudah tersedia.

### Hasil pemeriksaan H2

Finalisasi: **9 pemeriksaan runtime PASS** — permission/secret independen, koneksi SCRAM test nyata, pembatasan role, tabel siap tanpa akun/trust otomatis, factory existing, penolakan login akun belum diprovisikan, penolakan cookie kosong/palsu, perlindungan MFA/Trusted Device dan guard registrasi. **4 tes validator PASS** — konteks bootstrap terpisah, penolakan target produksi, penolakan schema `public`, dan laporan enam input eksternal runtime yang benar-benar kurang. Fixture validator offline hanya sementara, tidak dikirim ke provider. Tes modul P03-H1, lint/typecheck/build yang sudah PASS tidak diulang karena source aplikasi tidak berubah.

**Hasil operasional:** **BELUM PASS**. Validator tidak menemukan nilai invalid, tetapi lima parameter SMTP dan satu penerima uji belum tersedia; Email/identitas/otorisasi akun pertama juga belum tersedia untuk bootstrap. Provisioning Superadmin, login akun nyata, delivery/verify OTP Email, Trusted Device dan logout nyata **NOT RUN**. Tidak ada pengiriman Email, listener publik, perubahan produksi atau deployment. Setelah input nyata tersedia, lanjutkan prosedur existing di atas; jangan membuat fase baru atau membuka registrasi.
