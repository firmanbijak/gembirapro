# Petunjuk kerja HepiPro

- Baca `PROJECT_BLUEPRINT.md` sebelum mengubah kode. Label `[FIX]` adalah keputusan pemilik; `[TBD]` dan `[BLOCKER]` tidak boleh diisi dengan asumsi.
- Jangan membuat formula, persentase, level, atau pencairan komisi tanpa dokumen bisnis, legal, dan finance yang disetujui.
- Jangan mengaktifkan komisi dari pendaftaran/voucher atau produk digital tanpa persetujuan legal per SKU.
- Sponsor adalah parent langsung; jangan menambah placement manual. Keputusan domain ini tidak perlu diwujudkan dalam P01.
- Simpan rahasia di luar repository. Jangan mencatat token, kode PIN/voucher, NIK, atau rekening dalam log.
- P01 hanya kerangka web. Jangan mengubah konfigurasi VPS, SSH, firewall, atau men-deploy layanan publik sebagai bagian dari P01.

Aturan berikut khusus proyek HepiPro (`hepipro-platform`) dan melengkapi standar engineering existing, termasuk `PROJECT_BLUEPRINT.md` §0.1 dan §11. Keputusan FIX terbaru menjadi acuan bisnis; kode existing dan instruksi direktori terkait perlu diperiksa terhadap keputusan tersebut, bukan dianggap menggantikannya. Jangan menganggap informasi versi/tahap di bawah sebagai status produksi yang selalu mutakhir: **verifikasi keadaan repositori dan lingkungan saat itu**.

## 1. Sumber kebenaran dan ruang lingkup

- Periksa `AGENTS.md` direktori terkait sebelum menyentuh aturan bisnis. `README.md`, PRD, migrasi, dan tes existing menjadi referensi implementasi. Dokumen historis/DRAFT bukan pengganti keputusan FIX terbaru.
- Bedakan tegas **FIX** (keputusan yang telah disepakati), **TBD** (belum diputuskan), **ilustrasi**, **simulasi**, dan **data resmi**. Jangan mengarang nilai PIN, SKU, harga, rabat, nominal komisi, dokumen legal, status pembayaran, atau hasil tes.
- Pertahankan standar engineering blueprint: clean code, validasi di boundary, tanpa logika bisnis duplikat, minimal diff, tanpa abstraksi/dependensi baru tanpa kebutuhan terbukti. Perubahan kontrak perlu migration plan dan regression test; ikuti pipeline lint/type-check, tes sesuai risiko, secret scan dan dependency scan pada perubahan kode (§0.1/§11.4).
- Untuk permintaan sederhana: baca file terdekat, implementasikan perubahan terkecil, tes relevan, lalu lapor. Jangan membuat audit/fase desain baru tanpa kebutuhan nyata. Jangan mengulang pekerjaan yang sudah PASS.
- Jika perubahan berbenturan dengan FIX, tampilkan konflik spesifik dan dampaknya; jangan diam-diam memutuskan aturan bisnis baru.

## 2. Lingkungan kerja dan Git

- **Development utama di Windows lokal**: `C:\HEPIPRO\hepipro-platform` dengan VS Code/Codex lokal; jangan memakai Remote SSH sebagai lingkungan coding harian ketika tidak diperlukan.
- Remote Git yang disepakati: `origin` = repository GitHub **private** `firmanbijak/hepipro-platform`, `vps` = repo pada VPS. **Verifikasi** `git remote -v`, branch, serta `git status` sebelum melakukan perubahan; jangan mengasumsikan semua lingkungan selalu sinkron.
- VPS menjalankan `hepipro.com` dan database produksi. Spesifikasi kecil (sekitar **2 vCPU/2 GB RAM**): hindari build berat, instalasi browser, worker, atau tes paralel di VPS tanpa alasan dan pemeriksaan kapasitas.
- Kode dari Windows disinkronkan lewat Git dengan prosedur deployment yang terkontrol. **Jangan** otomatis melakukan `commit`, `push`, `pull` pada server live, deploy, migrasi produksi, atau mengubah Caddy, firewall, SSH, secrets, maupun layanan produksi kecuali diminta dan diotorisasi secara eksplisit.
- Pisahkan `.env` lokal, kredensial VPS, dan data produksi. Jangan pernah menyalin DB produksi, rahasia, bukti pembayaran, atau data pribadi member ke repo/laptop untuk fixture tanpa dasar dan perlindungan yang disetujui. `.env.example` hanya placeholder aman.
- Untuk tes lokal, pakai database/fixture terisolasi; jika dependensi belum tersedia, laporkan secara spesifik. Jangan menjadikan test yang dilewati sebagai PASS.

## 3. Domain bisnis PIN: jangan tertukar dengan kode login

- Istilah publik resmi: **PIN**, **Jenis PIN**, **Paket Produk**, **Harga & Rabat PIN**, **Kategori Pembeli**, **Dompet PIN**, **Beli PIN**, **Transfer PIN**, **Gunakan PIN**, **Repeat Order**. Hindari istilah publik membingungkan seperti "Grup PIN", "Kelompok Nilai", atau "VC/Voucher" bila sudah diganti. Identifier/API internal lama boleh dipertahankan demi kompatibilitas.
- **PIN produk berbeda dari kode login 6 karakter**. Jangan memakai PIN produk sebagai password/OTP, atau sebaliknya. Gunakan Auth/MFA/Trusted Device existing, bukan membuat mekanisme autentikasi paralel.
- **Multi-value PIN**: Jenis PIN menentukan nilai dan kompatibilitas paket; Harga & Rabat PIN menentukan harga beli berdasarkan kategori pembeli, jumlah, dan konfigurasi. Satu jenis PIN bisa cocok dengan beberapa paket bernilai setara. Pemetaan dan nilai resmi tetap berasal dari Superadmin, bukan hardcode.
- Satu PIN hanya dapat **ditebus sekali** untuk salah satu tujuan: **registrasi member baru** atau **Repeat Order**. Pembelian/transfer PIN saja bukan redeem. Jaga provenance pembayaran, pemilik terakhir saat penebusan, versi konfigurasi, serta histori transfer.
- **Registrasi lintas pemilik PIN**: keputusan bisnis tidak memerlukan izin/approval pemilik atau transfer terlebih dahulu. Namun kode redeem harus merupakan rahasia yang cukup aman (jangan menyamakan nomor seri publik dengan otorisasi). Terapkan validasi server, pembatasan percobaan, sekali pakai, transaksi atomik, dan idempotency. Jika proteksi tersebut belum ada, **blokir pembukaan jalur berisiko** dan laporkan.
- Pemilik PIN **bukan otomatis sponsor**. Identitas sponsor, current owner, penebus, dan member baru harus tetap terpisah; jangan ubah jaringan karena sumber PIN.
- **Registrasi sah**: ikuti direct submission FIX (§2A.7B/§2A.12) tanpa OTP/approval pendaftar sebelum submit; Email belum terverifikasi sampai kode login Email sah digunakan, NIK dilengkapi pascaregistrasi (§2A.11), dan consent resmi tetap dicatat server. Gunakan PIN eligible; aktivasi member dan pembuatan **tepat satu order pengiriman** harus konsisten dalam transaksi. Tidak boleh ada member, redeem, maupun order ganda akibat retry.
- **Repeat Order**: member Active menggunakan PIN dari **Dompet miliknya sendiri** untuk memilih paket yang kompatibel, tanpa membuat keanggotaan/akun baru atau mengubah sponsor/jaringan. Status Suspended mengikuti larangan transaksi existing. Jangan membuka RO lintas pemilik tanpa keputusan baru.

## 4. Pembayaran, komisi, dan pengiriman

- PIN baru diterbitkan **setelah verifikasi pembayaran dari sumber server tepercaya**. Upload bukti transfer semata bukan konfirmasi pembayaran. Jangan mengaktifkan payment gateway atau payout yang belum diintegrasikan/disahkan.
- Perhitungan komisi memakai engine **HS, HG (generasi 1–10), HSU (Matrix 5), RO** existing dengan parameter, SKU, dan versi plan resmi. Jangan mengubah formula, ambang Qualified, atau nominal tanpa instruksi bisnis eksplisit. Jangan mengarang nominal saat konfigurasi belum lengkap.
- **Pembelian atau transfer PIN tidak langsung menghasilkan komisi.** Registrasi/RO hanya dapat memicu komisi sesuai penjualan produk yang memenuhi syarat, provenance pembayaran valid, plan yang aktif pada transaksi, dan perlindungan anti-duplikasi. Bedakan trigger registrasi dari trigger RO; jangan membayar dua kali.
- **Superadmin Komisi**: alur bisnis yang disepakati adalah **Pilih Paket → Isi Tarif → Simpan & Aktifkan**; tidak perlu form bukti, alasan wajib, maupun approval Business/Finance tambahan. Tetap wajib otorisasi Superadmin, MFA segar, validasi server, audit, versioning, dan histori yang tidak ditulis ulang. Ini alur konfigurasi tarif resmi sesuai FIX §24.9, bukan izin mengarang formula atau melewati gate bisnis/legal/finance produksi (§5/§14). Jangan mencairkan komisi hanya karena plan tersimpan.
- **Smart Address Indonesia**: pencarian desa/kelurahan atau kode pos mengisi kecamatan, kabupaten/kota, provinsi, serta kode pos yang valid; dukung wilayah/kode pos ambigu. Validasi hierarki di server, jangan mengarang kode pos; pakai komponen/dataset existing bila tersedia.
- Alamat saat registrasi otomatis menjadi alamat pengiriman paket pertama; RO memakai alamat profil yang berlaku saat order dibuat. Simpan **snapshot penerima dan alamat di order** sehingga perubahan profil tidak mengubah order lama. **Satu penebusan PIN → maksimal satu order produk** dengan status pengiriman terpisah dari transaksi/pembayaran/komisi. Pengiriman fisik dilakukan perusahaan sesuai alur existing.

## 5. UX, CRM, dan komunikasi

- Identitas visual mengikuti **HepiPro Brand Kit V2 FIX** (`PROJECT_BLUEPRINT.md` §0D): Clean Light, biru `#0D6EFD`, oranye `#FF8A00`, navy `#0B234A`, latar putih/light blue `#F5F9FF`, border `#E2EBF8`; logo dan maskot resmi dari kit. Palet ini menggantikan emerald/teal lama. Jangan mulai coding UI sampai ada tugas implementasi UI; jangan redesign UI yang sudah PASS kecuali diminta. Pertahankan mobile-first, ringan, konsisten, performa, kontras, responsif desktop/mobile, dan keterbacaan member senior.
- UX member: label Bahasa Indonesia sederhana, input/tombol cukup besar, sedikit klik, satu CTA utama bila memungkinkan, tanpa istilah internal atau pengulangan pesan yang tidak perlu. Hilangkan approval tambahan **yang tidak diwajibkan**, bukan validasi identitas/keamanan.
- CRM mengikuti funnel yang disepakati: **Prospecting → Inviting → Presenting → Follow-Up → Closing → Duplication**. Utamakan tindakan harian yang mudah dipahami; hormati opt-out, consent, batas frekuensi, quiet hours, dan privasi prospek.
- Jangan membuat bot WhatsApp tidak resmi, broadcast otomatis, atau integrasi provider yang tidak disetujui. Pengiriman Email/SMS/WhatsApp nyata dan notifikasi eksternal memerlukan konfigurasi/penerima uji yang diotorisasi. Jangan mengirim kredensial atau informasi PIN kepada sponsor.
- Klaim publik tentang legalitas, BPOM, nilai komisi, potensi penghasilan, dan kesiapan launching wajib berdasarkan data/dokumen resmi. Jangan menyebut simulasi atau tes internal sebagai transaksi produksi atau jaminan hasil.

## 6. Status LIVE, staging, dan simulasi

- Domain utama `hepipro.com` telah digunakan untuk aplikasi LIVE. **LIVE website tidak sama dengan izin membuka transaksi finansial, registrasi publik, komisi/payout, atau pengiriman nyata**. Tentukan status gate dari konfigurasi dan bukti saat mengerjakan tugas, bukan dari status deploy semata.
- Pisahkan **simulasi** dari data produksi (database/isolasi tepercaya). Tandai saldo, PIN, transaksi, komisi, dan order simulasi. Jangan mengirim uang, produk, atau pesan nyata melalui alur simulasi.
- Fitur reset simulasi hanya boleh menyasar data simulasi yang teridentifikasi; tetap lindungi Superadmin dan audit, dan tolak reset bila isolasi belum dapat dibuktikan. Jangan menghapus data transaksi produksi atau memakai `TRUNCATE`/`DROP` sebagai jalan pintas.
- Migrasi harus berurutan, backward-compatible jika memungkinkan, dan diuji pada lingkungan terisolasi dengan backup/rollback sebelum produksi. Cek **migrasi yang benar-benar sudah terpasang**, jangan menyimpulkan dari file migration di repo.
- Untuk rilis, verifikasi gate keamanan dan kesiapan operasional; bila gagal, hasil harus **BLOCKED** tanpa deploy berisiko. Jangan mengaktifkan fitur transaksi nyata hanya untuk menghasilkan status PASS.

## 7. Verifikasi dan laporan Hemat Token

- Utamakan tes targeted lalu regresi terkait. Untuk PIN/RO/registrasi/komisi, uji sukses, invalid/expired, otorisasi, paket tidak kompatibel, pembayaran belum sah, replay, race condition, idempotency, histori, dan konsistensi shipping/komisi.
- Untuk UI, uji layar kecil (sekitar 320/390 px) dan desktop bila ada browser runner. Jika Chromium/runner tidak tersedia, **catat SKIPPED**, jangan menyebut browser PASS.
- Kerjakan satu tugas kecil per tahap; laporkan file yang berubah, tes yang benar-benar dijalankan, hasil, serta kendala. Laporan standar **maksimal 5 baris** kecuali diminta detail: **(1) PASS/BLOCKED, (2) Perubahan, (3) Tes dan bukti, (4) Blocker nyata, (5) Next action terkecil**. Sertakan path file hanya yang benar-benar relevan, jangan menumpahkan log panjang.
- Pola kerja: **INSPECT → BUILD → TEST → PASS → NEXT**. Satu permintaan, satu deliverable terverifikasi; jangan membuat laporan audit, desain, atau prompt susulan yang tidak diperlukan.
