# PROJECT BLUEPRINT — HEPIPRO | PLATFORM MLM SATU PERUSAHAAN

> **Status:** DRAFT v0.44 — pengelolaan plan komisi langsung oleh Superadmin (§24.9); keputusan PIN dan RO v0.43 tetap berlaku.  
> **Tanggal:** 9 November 2026 (Asia/Jakarta)  
> **Pemilik dokumen:** Product Owner / Founder (belum ditunjuk namanya)  
> **Nama resmi platform:** HepiPro (teknis: `hepipro`)  
> **Jenis platform:** MLM satu perusahaan (*single-company*)  
> **Produk:** Campuran fisik dan digital  
> **Marketing plan:** Hybrid HS/HG/HSU dengan mekanisme FIX PRD v0.4; nominal per paket belum diisi sebagai data resmi.  
> **Sasaran skala:** **>1.000.000 member terdaftar** (bukan asumsi 1 juta pengguna bersamaan)  
> **Penggunaan dokumen:** Acuan diskusi bisnis, legal, arsitektur, backlog, dan Codex. **Bukan izin untuk langsung go-live.**

## Visibilitas penawaran Merchant [FIX — keputusan pemilik 12 Desember 2026]

- Katalog member menyembunyikan penawaran yang telah melewati `ends_at` atau kuota total klaimnya habis. Gunakan waktu server dan definisi kuota existing; jangan mengubah cara menghitung stok/kuota atau menghapus histori. Daftar pengelolaan pemilik merchant tetap tersedia untuk penawaran tersebut.

## Login Google [FIX — keputusan pemilik 12 Desember 2026]

- Keputusan pemilik terbaru 12 Desember 2026: akun HepiPro existing yang aktif ditautkan otomatis pada login Google pertama jika Email cocok dan Google berwenang atas Email tersebut (Gmail atau Google Workspace dengan klaim domain yang cocok). Tidak membuat member baru, menggabungkan akun, atau mengganti tautan Google existing. Email pihak ketiga tetap memerlukan penautan manual dengan reautentikasi akun HepiPro.
- Konfigurasi Client ID, Client Secret, callback dan aktif/nonaktif dikelola Superadmin dengan MFA segar. Secret terenkripsi memakai kunci server privat `HEPIPRO_GOOGLE_OAUTH_SECRET`; audit dan versi dipertahankan.
- Keputusan pemilik terbaru 12 Desember 2026 menggantikan kewajiban MFA login Google sebelumnya: setelah OpenID Connect Google tervalidasi, Superadmin langsung masuk dashboard tanpa MFA HepiPro tambahan. Sesi, hak akses, rate limit dan pemeriksaan token tetap berlaku. Login Google tidak menghasilkan bukti MFA segar; tindakan sensitif tetap wajib step-up MFA existing. Kebijakan login non-Google dan role lain tidak berubah.
- Baseline lokal memakai migrasi tambahan `0033_google_oauth`. Deploy 12 Desember 2026 memakai `0075_google_oauth` di atas rilis live yang sudah sampai 0074; jangan menerapkan 0033 lokal ke produksi atau menjalankan keduanya. Backup terenkripsi, restore disposable, tes integrasi dan smoke HTTPS telah PASS. Pemeriksaan setelah konfigurasi pemilik menunjukkan OAuth aktif; rilis `GOOGLE-OAUTH-FEEDBACK-20261212` menambahkan penautan otomatis tanpa migrasi baru. Tes fixture dan browser telah PASS; login Google akun nyata tetap perlu dicoba pemilik.

## 0A. Panduan eksekusi untuk pemilik proyek NOL CODING [FIX]

**Profil pelaksana:** pemilik proyek tidak diasumsikan memahami coding, terminal, Git, database, deployment, atau istilah teknis. Instruksi harus **singkat, berurutan, dan dapat langsung diikuti**.

**Format WAJIB setiap langkah implementasi:**
1. **Tujuan:** hasil konkret yang ingin dicapai (1 kalimat).
2. **Buka:** aplikasi/menu/folder yang harus dibuka; sebutkan nama tombol bila ada.
3. **Lakukan:** tindakan bernomor; jika ada kode/command, sediakan teks **siap salin-tempel**, sebutkan lokasi menempelnya.
4. **Cek berhasil:** apa yang harus terlihat; jangan menganggap berhasil tanpa verifikasi.
5. **Jika gagal:** pesan/error yang perlu disalin dan tindakan aman berikutnya.
6. **Lanjut:** satu langkah berikutnya saja, setelah hasil sebelumnya diperiksa.

**Aturan penyampaian:**
- Satu tahap per instruksi; hindari memberi 10 langkah besar sekaligus.
- Terangkan istilah baru dalam satu kalimat saat pertama disebut, tidak perlu kuliah teori.
- Bedakan jelas **yang dikerjakan pemilik proyek**, **yang dikerjakan Codex**, dan **yang memerlukan profesional legal/finance**.
- Jangan meminta pengguna menulis kode dari nol bila bisa disiapkan sebagai prompt/berkas/perintah siap pakai.
- Jangan menjalankan perintah yang menghapus data, membuat pembayaran, atau deploy produksi tanpa pengamanan dan persetujuan eksplisit.
- Tiap hasil harus punya checkpoint: `Belum mulai | Sedang dikerjakan | Terverifikasi | Terhalang`.
- Selalu tampilkan status tes apa adanya: `Lulus / Gagal / Belum dijalankan`.
- Jangan memperluas scope, menambah tool, atau mengubah arsitektur tanpa alasan yang relevan.

**Urutan belajar-dengan-mengerjakan:**
- **Sekarang:** koneksi VPS dan folder kerja sudah tersedia; buka folder proyek di VS Code, pasang Codex, lalu masukkan blueprint. Spesifikasi bisnis/legal yang belum diputuskan tetap `[TBD]` dan belum boleh diisi AI.
- **Berikutnya:** buat Git repository dan kerangka proyek melalui Codex, satu tugas kecil per langkah; jangan aktifkan PIN berbayar atau komisi produksi sebelum gate bisnis/legal.
- **Setiap tahap berikutnya:** satu prompt Codex kecil → jalankan → cek output → tes → catat hasil → lanjut.

**Template jawaban praktis:** `Tujuan → Klik/Buka → Salin-tempel → Cek hasil → Kalau error → Next`.

## 0B. Persetujuan desain v0.7 — [21 FIX + 1 USULAN]

Pada 6 November 2026, pemilik proyek menyetujui **21 dari 22 usulan desain A01–D07**. **A05 (Redis + BullMQ) tetap [USULAN]**. Persetujuan ini tidak mengesahkan marketing plan, angka komisi, legalitas voucher/produk, kesiapan produksi, atau hasil pengujian.

**Dokumen sumber keputusan:** `DECISION_REGISTER_v0.7.md` (memuat tabel semua item, detail batasan, TBD, dan gate).

**FIX konsep:** kategori/status atau pemisahan domain disetujui, sedangkan hak akses dan aturan transisinya masih [TBD]. **FIX prinsip:** tujuan kontrol disetujui, implementasi/vendor/ambang belum diputuskan.

---

## 0C. Identitas proyek HepiPro [FIX — 6 November 2026]

| Komponen | Nilai | Status |
|---|---|---|
| Nama brand | **HepiPro** | [FIX] |
| Domain utama | **`hepipro.com`** | [FIX] nama domain; DNS/HTTPS terverifikasi pada deployment P42, 8 November 2026 |
| Landing Page / referral | **`hepipro.com`** / **`hepipro.com/hp001`** | [FIX] awal funnel; contoh referral member `HP001`, case-insensitive (§2A.5–§2A.6) |
| Dashboard member | **`hepipro.com/dashboard`** | [FIX] Member Area existing memakai sesi dan otorisasi server; registrasi produksi tetap 503 |
| Registrasi / login | `/register` / `/login` | [FIX] UI registrasi tersedia dengan gate produksi 503 (§2A.7A); UI login existing memakai sesi/MFA server (§11.9–§11.10). |
| Admin dan API | `/admin` dan `/api/v1` | [USULAN] jalur web; wajib authorization server-side |
| Nama teknis / folder kode | `hepipro` / `hepipro-platform` | Folder proyek VPS dan Git repo sudah dibuat; belum ada commit |
| Provider VPS | IDCloudHost | Sudah dipakai |
| Nama VPS | `hepipro-server-01` | Running, dilihat di panel dan terminal |
| IP publik VPS | `103.181.142.34` | Terlihat di panel dan digunakan untuk SSH |
| OS VPS | Ubuntu 24.04 LTS | Terlihat di panel dan terminal |
| Kapasitas VPS tahap awal | 2 vCPU / 2 GB RAM / 60 GB disk | Untuk development dan pilot ringan, **bukan** 1 juta pengguna serentak |
| User VPS | `hepiproadmin` | Terverifikasi via terminal SSH |
| Nama SSH key | `hepipro_vps_id_ed25519` (ED25519) | Public key terpasang di IDCloudHost; private key tetap di Windows |
| Path private key lokal | `C:/Users/User/.ssh/hepipro_vps_id_ed25519` | Hanya referensi lokasi; **jangan** simpan isinya |
| Alias VS Code Remote SSH | `hepipro-vps` | Terkoneksi |
| Folder proyek di VPS | `/home/hepiproadmin/hepipro-platform` | Sudah dibuat menurut hasil pengguna |
| Nama database | `hepipro_db` | [USULAN] belum dibuat |
| Nama web / API service | `hepipro-web` / `hepipro-api` | [USULAN] belum dibuat |
| Kode member & referral | `HP001`, `HP002`, ..., `HP1000` | [FIX]; nomor naik otomatis, minimal 3 digit |

**Rahasia:** Dokumen/repository **tidak boleh menyimpan** password VPS, passphrase, isi private SSH key, token, ataupun file `.env` yang memuat kredensial. Nama file dan lokasi key bukan isinya.

**Status keputusan desain tetap:** 21 item [FIX], A05 Redis + BullMQ [USULAN]. Formula komisi, nominal PIN, detail payout, dan hasil pemeriksaan legal tetap [TBD]/[BLOCKER].

---

**Login dan pemulihan [FIX, keputusan terbaru]:** halaman Login pertama menampilkan Email dan Password. Kode Email existing tetap tersedia sebagai alternatif eksplisit, bukan default. Lupa Password mengirim kode pemulihan sekali pakai ke Email akun, mengikuti expiry, cooldown, rate limit dan batas percobaan OTP existing. Penggantian password memakai hash existing, diaudit, mencabut sesi/perangkat lama dan tidak menerbitkan sesi baru; login serta MFA wajib tetap mengikuti kebijakan. Tautan “Belum punya akun? Daftar Sekarang” mempertahankan kode referral dalam funnel; referral hanya petunjuk dan sponsor Aktif tetap divalidasi server. Tanpa referral mengikuti aturan sponsor default existing. Registrasi publik tetap 503. Migrasi tambahan 0029 diperlukan untuk jenis permintaan pemulihan; belum diterapkan ke produksi.

**Pengelolaan paket [FIX]:** form tambah/edit paket tidak meminta isian Alasan perubahan. Server tetap mencatat aktor, waktu, tindakan serta snapshot sebelum/sesudah secara atomik dengan keterangan otomatis. Ketentuan alasan wajib pada perubahan status member, pembayaran, dan tindakan lainnya tetap berlaku.

**Catatan operasional P42 — 8 November 2026:** aplikasi utama di https://hepipro.com menggunakan database/runtime produksi terpisah, akun Superadmin resmi dengan password pribadi dan MFA Email, serta backup terenkripsi yang diuji restore. Tidak memakai fixture preview. Registrasi tetap 503; transaksi PIN, pembayaran dan komisi nyata belum diaktifkan sebelum konfigurasi resmi sah. Status operasional dan rollback tercatat di README; catatan implementasi versi sebelumnya tetap merupakan riwayat, bukan perubahan keputusan FIX/TBD.

**Istilah resmi [FIX — 8 November 2026]:** semua label produk yang sebelumnya disebut **Voucher** atau **VC** menggunakan **PIN** pada UI, aksesibilitas, metadata dan notifikasi Email baru: **Kode PIN**, **Wallet PIN**, pembelian, transfer dan penggunaan PIN. PIN tetap entitas/transaksi yang sama; nilai paket, harga/rabat, kepemilikan, pembayaran, komisi, standar kode dan histori tidak berubah. **Kode Login dan OTP bukan PIN produk** dan penamaannya tetap. Identifier database, enum, API/URL, nama migrasi serta data/dokumen/histori existing tidak diganti massal. Istilah VC/Voucher pada riwayat blueprint/PRD lama merujuk entitas PIN yang sama. Perubahan istilah tidak membuka registrasi 503 atau transaksi nyata.

## 0D. Arah desain visual HepiPro [FIX — diperbarui pemilik 7 November 2026]

- Gaya **Clean Light**, memakai **HepiPro Brand Kit V2 FIX** yang ditunjuk pemilik pada 7 November 2026: biru `#0D6EFD`, oranye `#FF8A00`, navy `#0B234A`, latar putih/light blue `#F5F9FF` dan border `#E2EBF8`. Persetujuan awal 6 November memakai emerald/teal; pembaruan pemilik menetapkan palet Brand Kit V2 untuk UI baru.
- Desain **mobile-first**, ringan, dan konsisten antarhalaman.
- Aset logo SVG dan maskot PNG memakai sumber kit, tanpa menggambar ulang maskot. Font heading Plus Jakarta Sans dan UI Inter memakai fallback sistem bila font lokal tidak tersedia; tidak mengunduh font atau menambah dependensi. Kit merupakan referensi visual/prototipe, bukan sumber aturan bisnis. Penerapan pada UI registrasi mengikuti tugas implementasi pemilik (§2A.7A).

---

## 0. Aturan membaca dokumen

- **[FIX]** = dikonfirmasi oleh pemilik proyek.
- **[USULAN]** = rekomendasi arsitektur/produk, perlu persetujuan.
- **[TBD]** = belum diputuskan; dilarang diisi berdasarkan asumsi AI/developer.
- **[BLOCKER]** = keputusan atau bukti yang **wajib** tersedia sebelum fitur terkait dibuat/diaktifkan.
- **[GATE]** = pemeriksaan resmi dengan *sign-off* bisnis/legal/finance/engineering.
- Prioritas **P0** wajib untuk MVP/pilot yang menyentuh uang/data; **P1** penting; **P2** fase lanjutan.
- Nominal, tingkat, dan batas pada §24 adalah rancangan/default atau contoh dari PRD Komisi v0.4; angka Rp1.250.000 bukan hard cap permanen. Parameter final, masa aktif, dan jadwal bonus/komisi yang belum diputuskan tetap [TBD].
- Implementasi perhitungan komisi **tidak boleh diproduksikan** sampai marketing plan resmi, simulasi, sumber dana dari penjualan barang yang diperbolehkan, dan kajian legal disetujui.

### 0.1 Prinsip eksekusi & coding [FIX — standar kerja proyek]

**Sederhana, jelas, aman.** Dokumen lengkap untuk referensi; pekerjaan harian harus ringkas dan dapat diuji.

1. **One task, one outcome:** satu tiket = satu tujuan, batas scope, dan acceptance criteria terukur.
2. **Plan → Implement → Test → Review → Next:** jangan lompat tahap; laporkan hasil secara singkat.
3. **Clean code:** nama jelas, fungsi fokus, modul berdasarkan domain, validasi di boundary, tidak ada logika bisnis duplikat.
4. **No overengineering:** jangan tambah microservices, abstraksi, queue, cache, dependensi, atau pola kompleks tanpa kebutuhan yang terbukti. Pengecualian: kontrol keamanan/keuangan dan persyaratan skala yang tervalidasi.
5. **Minimal diff, no breaking changes:** pertahankan API/alur lama; perubahan kontrak perlu migration plan dan regression test.
6. **Test sesuai risiko:** unit test untuk business rules, integration test untuk DB/API, serta security/finance regression untuk area sensitif. Jangan mengklaim hasil test yang belum dijalankan.
7. **TBD bukan izin mengarang:** jika keputusan bisnis belum tersedia, buat kontrak/schema/placeholder aman tanpa perilaku komisi aktif.
8. **1 juta+ member adalah target kapasitas, bukan izin membuat sistem rumit:** ukur dengan benchmark dan optimalkan bottleneck yang nyata.

**Format tugas Codex (wajib ringkas):** `Tujuan → Scope/file terdampak → Batasan → Acceptance criteria → Test → Output ringkas`.

**Format laporan Codex:** `Changed | Tests (executed/pass/fail/not run) | Risks/Blockers | Next`.

**Definition of Done per task:** perubahan terfokus, lint/type-check/test relevan dijalankan atau disebut belum dijalankan, tidak ada regresi yang diketahui, dan tidak ada formula bisnis baru tanpa persetujuan.

---

## 1. Ringkasan eksekutif

### 1.1 Tujuan [FIX + USULAN]

Membangun platform operasional **untuk satu perusahaan** dengan jaringan penjualan berjenjang. Sistem harus mampu mencatat hubungan sponsor tunggal, mengelola produk dan transaksi nyata, menguji serta mengeksekusi perhitungan komisi berbasis aturan yang sudah disetujui, membukukan kewajiban komisi, dan memproses pencairan secara terkendali. Sistem harus didesain agar tumbuh hingga **lebih dari satu juta member terdaftar** tanpa mengandalkan query pohon penuh per halaman atau per transaksi.

### 1.2 Hasil bisnis yang ingin dicapai [USULAN]

1. Member mendaftar dan bertransaksi secara jelas, aman, dan dapat ditelusuri.
2. Konsumen dapat melihat, membeli, menerima, serta mengajukan pengembalian produk sesuai kebijakan yang berlaku.
3. Perusahaan memiliki rekaman jaringan yang konsisten dan dapat diaudit.
4. Komisi—bila telah disetujui secara legal—dapat ditelusuri sampai **transaksi dasar dan versi aturan**.
5. Finance dapat merekonsiliasi penjualan, kewajiban komisi, pemotongan yang berlaku, dan transfer nyata.
6. Sistem memiliki kontrol keamanan, ketersediaan, observabilitas, backup, dan prosedur pemulihan.

### 1.3 Pembatas penting

**Target 1 juta+** adalah kebutuhan desain dan pengujian kapasitas, **bukan klaim platform telah mampu melayani 1 juta pengguna**. Angka pengguna bersamaan, puncak kunjungan, volume transaksi, serta kriteria performa wajib dihitung dari proyeksi bisnis dan dibuktikan dengan pengujian beban.

---

## 2. Keputusan yang sudah dikunci

| ID | Keputusan | Status | Implikasi teknis |
|---|---|---|---|
| D-001 | Platform untuk satu perusahaan MLM | [FIX] | Satu domain bisnis; **tidak** membutuhkan multi-tenant sebagai fitur bisnis. |
| D-002 | Produk campuran fisik dan digital | [FIX] | Satu katalog dan order engine dengan **dua tipe fulfillment** serta pemeriksaan kelayakan komisi per SKU. |
| D-003 | Marketing plan hybrid | [FIX] sebagai label saja | Jenis komponen/struktur/persentase **[TBD]**. Jangan menebak bahwa hybrid = binary + unilevel. |
| D-004 | Skala target >1.000.000 member | [FIX] | Desain indeks, pagination, read model, queue, pengujian kapasitas, dan observabilitas sejak awal. |
| D-005 | Mata uang pembukuan utama IDR | [USULAN] | Nilai rupiah integer; pembulatan, perpajakan, dan multi-currency [TBD]. |
| D-006 | Arsitektur awal modular monolith + worker | [FIX A01] | Satu batas transaksi yang jelas; ekstraksi layanan hanya bila terbukti perlu. |
| D-007 | PostgreSQL sebagai sumber data transaksional | [FIX A02] | Constraint kuat, transaksi ACID, indeks dan read replica bila diperlukan. |
| D-008 | Alur penjualan fisik/digital berbeda | [FIX A06] | Inventory/shipping dan entitlement/license harus dipisah pada domain fulfillment. |
| D-009 | Satu relasi: sponsor = upline langsung; tidak ada manual placement | [FIX] | Gunakan `sponsor_id` sebagai parent jaringan; jangan buat fitur memilih upline. |
| D-010 | Downline langsung dan kedalaman jaringan tanpa batas | [FIX] | Pagination dan query indeks; bukan berarti kedalaman komisi tanpa batas. |
| D-011 | Sponsor hanya bisa dikoreksi oleh admin atas kesalahan terverifikasi | [FIX] | Workflow koreksi beralasan, bukti, audit, validasi cycle dan dampak komisi. |
| D-012 | Sponsor referral valid dipakai; tanpa referral memakai ID default Superadmin | [FIX] | Sponsor default hanya memengaruhi pendaftaran sesudah konfigurasi berubah; tidak memindahkan member lama. |
| D-013 | Kode member `HP001`, `HP002`, `HP999`, `HP1000`, ... | [FIX] | Prefix HP, sequence unik, padding minimum 3 digit, tanpa lebar maksimum tetap. |
| D-014 | Hanya member berstatus `Aktif` dapat mengajak downline | [FIX] | Validasi di server pada saat registrasi, termasuk sponsor default. |
| D-015 | Pendaftaran mandiri atau didaftarkan upline memerlukan **PIN yang dibeli** | [FIX] | Satu PIN valid wajib untuk satu aktivasi pendaftaran; PIN universal 1 PIN = 1 paket dari kelompok nilai setara (§2A.8). Rincian paket, nilai dan nominal final [TBD]. |
| D-016 | PIN valid berhasil ditebus dalam registrasi => member otomatis `Aktif` | [FIX] | Redeem dan pembuatan member harus atomik/idempotent; verifikasi syarat wajib tetap diberlakukan. |
| D-017 | Mendukung **Repeat Order** (pembelian ulang) produk setelah member terdaftar | [FIX] | Gunakan modul order/checkout yang sama, bukan pendaftaran/voucher kedua; catat histori pembelian dan sumber komisi per order item. |
| D-018 | Nilai/aturan komisi Repeat Order **dapat disesuaikan oleh admin berwenang** | [FIX: kemampuan konfigurasi] | Superadmin dapat mengedit 12 field nominal per Paket RO (§24.7); versi, tanggal efektif, dan audit tetap berlaku. HS flat ke sponsor langsung, HG Gen 1–10, HSU memakai Matrix 5 First Order yang sudah terbentuk. Nominal final, detail atribusi HSU RO, syarat lain, serta alur persetujuan/publikasi tetap [TBD]. |
| D-019 | Security, pencegahan bug, anti-peretasan, dan anti-manipulasi menjadi kebutuhan desain utama | [FIX: tujuan keamanan] | Wajib ada secure-by-default, kontrol anti-fraud finansial, tes otomatis, audit, backup dan verifikasi independen sesuai risiko. Detail tool/policy pada §11 adalah [USULAN]. |




## 2A. STEP 2 — Aturan jaringan dan PIN (baseline terkini)

### 2A.1 Registrasi dan sponsor [FIX]

1. Pendaftaran mandiri melalui link referral: gunakan sponsor dari `ref` yang **valid dan Aktif**.
2. Pendaftaran mandiri tanpa link referral: gunakan **ID sponsor default** yang ditentukan Superadmin.
3. Pendaftaran oleh upline: upline yang mendaftarkan menjadi sponsor langsung **jika memenuhi syarat merekrut**; jangan beri pilihan memasukkan member ke bawah downline lain.
4. Link referral dengan kode tidak valid/nonaktif: berikan pesan error, **jangan** diam-diam memakai sponsor default.
5. Setiap member baru berada tepat satu level di bawah sponsornya. Tidak ada pemilihan placement oleh leader/member.
6. Sponsor default dapat diganti hanya oleh Superadmin, berlaku untuk **pendaftaran baru** dan tercatat di audit log.
7. Sponsor member lama tidak bisa diganti oleh member/leader. Koreksi admin hanya untuk kesalahan terverifikasi dan harus punya bukti, alasan, jejak audit, serta evaluasi dampak.
8. Kode member publik: `HP` + nomor berurutan minimum 3 digit (`HP001` sampai `HP999`, lalu `HP1000` dan seterusnya); **jangan pakai kode ini sebagai identitas database atau rahasia autentikasi**.

### 2A.2 PIN pendaftaran dan aktivasi [FIX + TBD]

**Aturan sudah disepakati:** pendaftaran **mandiri** maupun **oleh upline** membutuhkan kode PIN yang **dibeli dengan nilai tertentu**. Setelah sistem memvalidasi dan menebus PIN yang sudah sah dibayar dalam pendaftaran, akun member **otomatis berstatus `Aktif`**.

**Alur yang wajib didukung:**
1. Pembelian PIN dicatat dan pembayaran dikonfirmasi (bukan berdasarkan klaim browser semata).
2. PIN diterbitkan dengan kode rahasia unik, terlindung, dan status `available`; jangan diterbitkan sebagai siap pakai jika pembayarannya belum sah.
3. Registran/upline mengisi data member, sponsor ditentukan sesuai aturan 2A.1, serta memasukkan voucher.
4. Server memvalidasi sponsor Aktif, keunikan identitas, persyaratan legal/consent, PIN aktif, pembayaran sah, belum pernah digunakan, dan ketentuan PIN lainnya.
5. Dalam **satu database transaction**, buat member dan relasi sponsor, tandai PIN `redeemed`, catat `redeemed_by_member_id`, tanggal, sumber pendaftaran, lalu set status member `Aktif`.
6. Jika ada kegagalan, rollback agar **tidak** ada member setengah jadi dan PIN tidak hangus. Permintaan ulang harus idempotent agar PIN tidak ditebus ganda.
7. Kirim notifikasi dan tulis audit event setelah transaksi berhasil. Jangan pernah mencatat kode PIN mentah pada log.

**Aturan keamanan utama:** PIN hanya dapat ditebus **sekali**, kode dihasilkan acak dan tidak mudah ditebak, validasi/rate limit dilakukan pada server, serta penyimpanan kode harus menggunakan hash/token verifier yang sesuai. Angka sequence `HP` bukan kode voucher.

**Pembaruan keputusan v0.18 [FIX]:** PIN universal memberi hak atas satu paket produk dari kelompok nilai setara; produk dipilih saat registrasi dan dikirim langsung oleh perusahaan. Member, Stokis, dan Master Stokis dapat membeli langsung dari perusahaan; transfer antar member diperbolehkan sesuai §2A.8. Bagian ini menutup TBD lama tentang manfaat dasar, kelompok pembeli langsung tersebut, dan izin transfer antar member, tanpa menetapkan nominal atau rincian produk.

**Belum ditentukan [TBD]:** daftar paket/produk dan pemetaan kelompok nilai setara, nilai minimum order/jumlah PIN per grup/harga/rabat yang akan dikonfigurasi Superadmin (§2A.8), masa berlaku, pembatalan/refund, metode pembayaran lain di luar transfer bank manual pembelian PIN (§2A.8A), kewajiban verifikasi tambahan, serta apakah per member hanya sekali aktif atau ada perpanjangan. Detail transaksi dan transfer yang belum ditetapkan dicatat di §2A.8.

**Gerbang hukum wajib [BLOCKER]:** PIN berbayar yang menjadi syarat mendaftar bisa dipandang sebagai biaya keanggotaan/perekrutan. Berdasarkan PP 3/2026 Pasal 51A, **komisi/bonus dari iuran atau perekrutan tidak diperbolehkan** dan iuran tidak wajar juga merupakan indikator skema piramida. Jangan menganggap nilai PIN sebagai transaksi penjualan barang yang otomatis berhak menghasilkan komisi. Struktur biaya PIN, manfaat riil, dan pemisahan dari pembayaran komisi harus dikaji hukum sebelum peluncuran. Produk digital juga perlu klasifikasi terpisah (barang vs jasa).

### 2A.2B Repeat Order (pembelian ulang) [FIX + TBD]

**[FIX]** Sistem mendukung **Repeat Order** berulang kali untuk member yang sudah terdaftar. Komisi atas penjualan ulang harus **dapat dikonfigurasi**; §24.7 menetapkan 12 field nominal awal Rp0 per Paket RO. HS flat ke sponsor langsung tanpa tier First Order, HG mengikuti Gen 1–10, dan HSU memakai Matrix 5 First Order yang sudah terbentuk tanpa membuat posisi baru (§24.2–24.4). Nominal positif dan syarat yang belum diputuskan tidak diasumsikan. Pembelian ulang **bukan** pendaftaran ulang dan **tidak** mewajibkan PIN registrasi baru; penggunaan PIN untuk RO mengikuti keputusan terbaru §2A.12.

**Alur minimum [USULAN]:**
1. Member membuka daftar produk atau riwayat pesanan lalu memilih **Beli Lagi**; sistem membuat **order baru**, bukan menyalin pembayaran atau mengubah order lama.
2. Checkout mencatat pembeli, sumber transaksi, SKU, kuantitas, harga/tax snapshot, dan status order. Item fisik dan digital mengikuti fulfillment masing-masing.
3. Server menentukan apakah order termasuk **repeat** sesuai definisi bisnis yang belum diputuskan (contoh kriteria yang perlu dipilih: pernah membeli produk apa pun, SKU yang sama, atau paket tertentu). **Jangan percaya flag dari browser.**
4. Setelah pembayaran dan syarat pengakuan penjualan terpenuhi, sistem menerbitkan event penjualan per **order item**, dengan klasifikasi `first_order` / `repeat_order` yang dapat diaudit; **hanya SKU yang legal-eligible** masuk simulasi komisi.
5. Commission Engine memilih **versi aturan Repeat Order yang sudah disetujui dan berlaku saat event pengakuan**; keluarkan rincian penerima dan nominal hanya jika formula resmi tersedia. Jika belum, order tetap berjalan tanpa accrual komisi.
6. Jika order dibatalkan, diretur, atau di-refund, sistem membalik dampak komisi dengan reversal ter-audit dan tidak menggandakan pembayaran.

**Pengaturan komisi [FIX kemampuan; parameter TBD]:** Superadmin dapat mengedit nominal HS, HG Gen 1–10, dan HSU per Paket RO menurut §24.7 dan langsung mengaktifkan plan melalui §24.9 [FIX v0.44]. SKU mengikuti Paket Produk; nominal resmi diisi Superadmin tanpa angka contoh. Aturan repeat order lain (mis. per SKU/kategori/periode) memerlukan keputusan bisnis. Perubahan memakai **versi aturan dan tanggal efektif** serta **tidak mengubah histori komisi lama secara diam-diam**. Antarmuka menampilkan versi aktif; nominal awal RO **Rp0/nonaktif**, sedangkan nominal positif final belum ditentukan.

**Belum diputuskan [TBD]:** produk eligible; definisi teknis repeat order di luar alur member Aktif yang memakai PIN sendiri pada §2A.12; apakah pelanggan nonmember juga dapat membeli; detail atribusi HSU RO ke pemilik matrix Qualified dalam kasus yang belum dijelaskan; syarat kelayakan tambahan; dasar perhitungan selain field nominal yang ditetapkan; nominal final, batas, masa berlaku; ketentuan refund, pajak, dan alur persetujuan/publikasi kebijakan. Status member Aktif untuk RO dengan PIN sendiri sudah [FIX] di §2A.12.

**Gerbang kepatuhan [BLOCKER]:** komisi repeat order hanya dapat diaktifkan untuk penjualan riil produk yang memenuhi hukum dan marketing plan yang disahkan. **PIN pendaftaran, biaya merekrut, atau pembelian yang sekadar membuka hak keanggotaan tidak otomatis menjadi dasar komisi.** Kelayakan SKU digital diperiksa terpisah.

### 2A.3 Status dan batas akses

- **[FIX]** Registrasi berhasil + PIN sah ditebus → `Aktif`; hanya member `Aktif` boleh menjadi sponsor pendaftaran baru. `Pending` hanya boleh menjadi Active melalui proses registrasi dan seluruh validasi yang sah; tidak ada tombol atau API aktivasi manual Pending.
- **[FIX — v0.30]** Pengelolaan member aktif cukup **Active ↔ Suspended**. Gunakan nilai penyimpanan existing **`Aktif` = Active** dan **`Suspend` = Suspended**; label UI tidak mengganti nilai status lama secara massal.
- **[FIX]** Superadmin terautentikasi boleh mengubah `Aktif` ↔ `Suspend`, dengan MFA sesuai kebijakan existing (MFA segar untuk tindakan operasional ini), alasan wajib, identitas aktor, timestamp server, serta audit atomik sebelum/sesudah. Transisi dari `Pending`, `Nonaktif`, atau `Blocked` tidak disediakan oleh pengelolaan ini. Konflik status akibat permintaan bersamaan ditolak dan data perlu diperbarui.
- **[FIX]** Member Suspended tidak boleh membuat registrasi baru, membeli (termasuk mengonfirmasi pembayaran sebagai pembeli), redeem atau mengirim transfer VC. Server memeriksa status terkini; sesi, otorisasi/izin PIN, atau kode PIN yang sebelumnya sah tidak melewati pemeriksaan ini. Pemeriksaan status dan transaksi menggunakan lock yang konsisten agar perubahan status tidak terlewati oleh transaksi bersamaan.
- **[FIX]** Perubahan status mempertahankan struktur sponsor/jaringan/matrix, kepemilikan PIN, histori komisi, dan order lama. Pengiriman yang sudah sah tidak otomatis dibatalkan. Tidak ada penghapusan member, manipulasi histori, reset redeem, atau pembatalan order akibat perubahan status.
- **[Implementasi internal]** Form status pada `/superadmin` memakai API operasional existing dan audit; [migrasi 0016](db/migrations/0016_member_status_control.up.sql) memperluas audit tanpa seed/mengubah status member lama, menambah guard order/redeem, serta memperketat fungsi transfer existing. Core registrasi dan izin PIN memeriksa status pemilik terkini; login/session/MFA existing digunakan. Registrasi publik tetap **503**, belum deploy.
- **[TBD]** Kapan member menjadi `Nonaktif`/kedaluwarsa, reaktivasi di luar `Suspend` → `Aktif`, refund PIN setelah aktivasi, serta detail status/login lain yang belum diputuskan tetap terbuka. Status existing lain tidak dihapus atau dialihkan otomatis; tidak ada aturan masa berlaku baru.
- Kedalaman jaringan **tidak** sama dengan kedalaman komisi (masih [TBD]).

### 2A.4 Entitas dan acceptance minimum untuk PIN

Tabel [USULAN]: `voucher_products` (nominal dan klasifikasi legal), `voucher_orders` (pembelian), `vouchers` (kode hash, status, order pemilik), `voucher_redemptions` (pemakaian unik dan audit). `members` menyimpan status dan `sponsor_id` dengan constraint serta histori koreksi. Kebutuhan pemilik aktif, histori transfer, grup pembelian dan pemetaan paket universal pada §2A.8 memerlukan rancangan/migrasi tambahan; nama tabel tambahannya belum dikunci.

**Acceptance P0:**
- Satu PIN dipakai dua pendaftaran bersamaan → hanya satu berhasil; yang lain error aman.
- Registrasi gagal sesudah validasi → PIN tetap dapat dipakai, tidak ada member parsial.
- PIN belum dibayar/diblokir/sudah terpakai → ditolak.
- Registrasi mandiri maupun oleh upline dengan PIN valid → status `Aktif`, sponsor tepat.
- Tanpa link referral → sponsor default; link invalid tidak jatuh ke default.
- Sponsor nonaktif → ditolak; koreksi sponsor hanya melalui workflow admin ter-audit.
- Pemanggilan ulang request yang sama tidak membuat dua member atau dua redemption.

### 2A.5 Struktur URL dan Member Area [FIX — keputusan pemilik]

| URL web | Fungsi |
|---|---|
| `https://hepipro.com` | Landing Page dan awal funnel tanpa referral dari URL; aturan sponsor default tetap §2A.1. |
| `https://hepipro.com/hp001` | Landing Page dengan referral member `HP001`; pola kode member berlaku untuk member lainnya. |
| `/register` | One-Flow Registration sesuai §2A.7. |
| `/login` | Login Member. |
| `/dashboard` | Member Area setelah autentikasi; tujuan setelah aktivasi berhasil. |

`/dashboard` menggantikan usulan arah UI `/app` pada versi sebelumnya. Keputusan ini menetapkan URL web, bukan perubahan path API §13 atau bukti halaman sudah tersedia. Tidak menetapkan redirect/alias `/app`.

### 2A.6 Referral sepanjang funnel dan pendaftaran oleh member [FIX + TBD]

- Kode referral menggunakan kode member §2A.1, **case-insensitive**: `hp001`, `HP001`, dan `Hp001` merujuk member `HP001`. Server menormalkan kode ke bentuk `HP...`; kode HP tetap bukan identitas autentikasi.
- Pada pendaftaran mandiri, sponsor otomatis mengikuti referral valid dan **Aktif**. Referral dipertahankan dari Landing Page sepanjang funnel hingga `/register`, lalu **divalidasi ulang oleh server saat registrasi**. Nilai browser atau hasil validasi sebelumnya tidak membuktikan status sponsor saat transaksi.
- Tanpa referral, sponsor default Superadmin mengikuti §2A.1. Referral tidak valid/nonaktif tetap menghasilkan error, tanpa fallback diam-diam. Cara menyimpan konteks referral, masa simpan, dan aturan jika prospek membuka beberapa referral berbeda tetap [TBD]; jangan mengasumsikan first-click/last-click.
- Member Area memiliki menu **Daftarkan Member Baru**. Ini jalur pendaftaran oleh upline pada §2A.1(3): sponsor otomatis adalah member yang login, ditentukan dari autentikasi server dan harus **Aktif** serta memenuhi syarat merekrut. Tidak ada pilihan placement atau sponsor lain. Ketentuan ini tidak mengganti sponsor pada jalur pendaftaran mandiri melalui referral.
- Menu tersebut menampilkan **dropdown PIN Available milik member yang login** (§2A.8). Pembelian dari stokis yang tercatat pada v0.17 tetap didukung; sumber tidak lagi dibatasi pada stokis karena pembelian langsung dari perusahaan dan transfer antar member kini disetujui. Server memeriksa pemilik aktif, riwayat asal PIN, pembayaran sah yang mendasarinya, belum ditebus, dan tidak diblokir; transfer bukan bukti pembayaran. Pilihan dropdown bukan bukti kelayakan. Kode PIN rahasia tidak ditempatkan pada URL/log (§11).
- Pembeli langsung, penjualan grup Master Stokis ke Stokis, dan transfer mengikuti §2A.8. Nominal konfigurasi, masa berlaku/refund, serta detail peran dan proses operasional stokis yang belum diputuskan tetap [TBD] sesuai §2A.2 dan §3; tidak ditambahkan hak komisi stokis.

### 2A.7 One-Flow Registration dan batas implementasi P03 [FIX alur; detail TBD]

**Alur terkini (§2A.7B):** `Kode Voucher → paket → data pribadi dan alamat → Daftar & Aktifkan → dashboard setelah login sah`. Pembayaran PIN sudah diverifikasi server sebelum redeem; OTP/approval kontak pendaftar tidak menjadi langkah registrasi pada jalur direct yang disetujui pemilik.

- Jalur mandiri dan menu **Daftarkan Member Baru** mengikuti alur yang sama; sumber sponsor dan pemilihan PIN mengikuti §2A.1 serta §2A.6. Daftar field pribadi/alamat dan rincian tiap langkah yang belum diputuskan tetap [TBD].
- Pemeriksaan sponsor, PIN terbayar dan consent resmi tetap dilakukan server. Sesuai keputusan direct submission §2A.7B, Email pendaftar dicatat belum terverifikasi; sesi sponsor tidak memverifikasi identitas/Email pendaftar. Akses akun baru tetap memerlukan kode Email sah.
- **[FIX — v0.28] 1 PIN yang sudah dibayar dan diverifikasi server berhak redeem 1 paket produk dari kelompok nilai yang sesuai. Tidak ada pembayaran atau bukti pembayaran paket terpisah, dan PIN tidak ditagih ulang.** Server menelusuri receipt/event pembayaran asal, issuance, pemetaan kelompok, pemilik terkini dan kode redeem rahasia sesuai §2A.7B, termasuk PIN hasil transfer. Transfer sendiri bukan bukti pembayaran. Ketentuan ini menutup TBD hubungan pembayaran PIN dengan pemenuhan paket; aturan pemicu/kelayakan komisi §24.1 tidak diubah.
- Aktivasi tetap menurut §2A.2: seluruh syarat wajib valid, pembuatan member dan redeem PIN atomik/idempotent, lalu status `Aktif`. Akses dashboard mengikuti autentikasi/otorisasi; pada jalur upline, sesi member yang mendaftarkan tidak berubah menjadi sesi calon member. Cara penyerahan akses akun baru tetap [TBD].
- **Catatan historis core P03 sebelum UI:** P03-A menyediakan verifikasi token member dan pencarian sponsor Aktif yang menormalkan kode ke huruf besar. Core P03-B memvalidasi kode sponsor berbentuk `HP...`, sponsor Aktif, paket Registrasi, dan PIN; P03-D1 menyimpan bukti consent berdasarkan subjek, versi dan waktu server. Perkembangan UI dan integrasi sesi dicatat di §2A.7A; versi/konten consent resmi belum tersedia.
- **Catatan historis v0.17 — belum tersedia saat itu:** halaman/alur web di atas, penerbitan sesi login (kini backend P03-H1 tersedia, §11.9), data pribadi/alamat pada registrasi, pemetaan PIN ke pemilik/pembelian stokis dan API dropdown, serta bukti pembayaran tepercaya. Schema PIN P02 saat ini hanya memuat hash kode, waktu konfirmasi pembayaran, blokir, dan waktu pembuatan; tidak boleh menganggapnya telah membuktikan kepemilikan atau asal stokis.
- Endpoint `POST /v1/membership/register-with-voucher` **tetap 503** sampai prasyarat verifikasi terpenuhi. UI dan adapter internal §2A.7A tidak mengaktifkan endpoint atau memicu komisi.

### 2A.7A Implementasi UI registrasi dan batas aktivasi — v0.26–v0.29

- `/{kodeHP}` memvalidasi referral Aktif secara case-insensitive dan membawa kode eksplisit ke `/register?ref=HP...`. Referral invalid tidak memakai sponsor default. Tidak menetapkan kebijakan first-click/last-click, masa simpan atribusi atau penggantian referral yang masih [TBD].
- `/dashboard` menyediakan menu **Daftarkan Member Baru** ke `/dashboard/daftarkan-member`. Server mengambil sponsor dari sesi nyata, memeriksa status Aktif, lalu memeriksa ulang saat registrasi. Tidak ada field sponsor/placement yang dapat diedit. Ini menu minimal, bukan implementasi seluruh dashboard.
- UI memakai Brand Kit V2 dalam satu alur. **[FIX — penyederhanaan pemilik v0.27]** tidak ada halaman consent terpisah atau checkbox ketentuan wajib. Setelah data (verifikasi kontak hanya pada adapter legacy; pembaruan §2A.7B), calon member menekan satu tombol **Daftar & Aktifkan**; tautan **Syarat Keanggotaan** (`/syarat-keanggotaan`) dan **Kebijakan Privasi** (`/kebijakan-privasi`) berada tepat di bawahnya. Tindakan ini dicatat server dengan versi masing-masing dokumen dan timestamp, memakai core consent existing. Tidak mengarang isi dokumen legal.
- **Persetujuan opsional yang memerlukan tindakan eksplisit terpisah tetap terpisah**, misalnya pemasaran opsional bila diwajibkan. Tombol registrasi tidak menjadi opt-in pemasaran; fitur/policy pemasaran tidak diaktifkan dalam pekerjaan ini. Kebutuhan persetujuan khusus lain yang belum ditetapkan tidak diasumsikan.
- **[Historis v0.27 — langkah konfirmasi/OTP registrasi berikut digantikan persetujuan eksplisit pemilik v0.41 §2A.7B.] Calon member sendiri mengonfirmasi**, termasuk yang disiapkan sponsor. Sesi sponsor atau approval manual kontak bukan persetujuan calon member. Adapter mengirim tautan konfirmasi privat ke Email calon member, memuat context terenkripsi dalam fragment URL yang tidak dikirim sebagai request URL. Halaman menghapus fragment setelah dibaca dan menukarnya via POST menjadi cookie `Secure`, `HttpOnly`, `SameSite=Strict`. Hanya context penerima konfirmasi yang dapat memverifikasi/menyelesaikan; context persiapan sponsor ditolak. OTP atau approval manual existing tetap diperlukan. Tes hanya memakai penerima/capture sintetis terisolasi, tanpa Email nyata ke penerima baru.
- **[Historis v0.27 — persyaratan izin berikut digantikan FIX v0.41 §2A.7B; calon member tetap tidak wajib memiliki akun.]** Pemilik PIN yang terautentikasi menerbitkan izin satu PIN untuk Email calon member melalui `/dashboard/izin-voucher` atau otomatis saat menyiapkan pendaftaran. Izin acak 256 bit disimpan sebagai hash, terikat pemilik, PIN, Email, snapshot transfer, expiry, revoke dan hasil registrasi. Tautan dibagikan privat; publik hanya mendapat satu PIN yang diizinkan, tanpa wallet sponsor atau kode PIN penuh. Kode PIN saja tidak mengotorisasi. Transfer (termasuk kembali ke pemilik lama), revoke, expiry dan redeem membatalkan penggunaan baru. Retry identik tidak menghasilkan redeem/order baru. TTL memakai batas konteks verifikasi existing, bukan aturan masa berlaku VC.
- Dropdown member tetap hanya memakai PIN Available akun yang login. Sponsor ditetapkan server dari referral Aktif atau akun upline sesuai jalur, diperiksa ulang saat transaksi. Pemilik PIN bukan otomatis sponsor. Referral invalid tidak jatuh ke default. Pendaftaran oleh upline tidak mengganti sesi menjadi akun calon member.
- **Pengelolaan resmi [v0.29]:** menu **Kelola dokumen registrasi** pada dashboard hanya ditampilkan untuk role Superadmin dari sesi server, menuju `/superadmin/registrasi`; `GET/POST /v1/registration-configuration` tetap memeriksa Superadmin/MFA segar dan audit. Form existing mengelola satu set Syarat & Ketentuan Keanggotaan dan Kebijakan Privasi, masing-masing dengan **Judul, Isi Dokumen dan Versi**, serta status set **Draft/Published**. Kedua dokumen dipublikasikan sebagai set versi agar consent registrasi mengacu kombinasi yang jelas.
- Draft dapat disimpan/diedit tanpa menganggapnya disahkan dan tidak dapat dipakai sebagai dokumen berlaku atau dibaca publik. Publikasi memerlukan kedua dokumen lengkap, referensi pengesahan dan pernyataan eksplisit Superadmin bahwa dokumen resmi telah disahkan; server tidak membuat isi/referensi pengganti atau menyimpulkan pengesahan dari Draft. Waktu publikasi berasal dari database dan identitas penerbit dari sesi/grant server. Published dikunci; perubahan memakai versi baru. Mengganti isi/judul Privasi tanpa mengganti versi Privasi yang telah Published ditolak.
- Snapshot isi/judul/versi/status beserta aktor, alasan dan waktu setiap perubahan Draft/publikasi disimpan dalam audit immutable. Dokumen legacy tidak otomatis dinyatakan Published. [Migrasi 0014](db/migrations/0014_registration_document_publication.up.sql) menambah metadata publikasi dan snapshot audit pada penyimpanan existing; tidak membuat tabel registrasi atau consent pengganti. Rollback kosong tersedia dan menolak menghapus metadata/histori berisi data. Dokumen legacy yang sudah direferensikan konfigurasi tetap dilindungi; gunakan versi baru untuk publikasinya.
- Form versi berlaku hanya menawarkan set Published. Tautan `/syarat-keanggotaan` dan `/kebijakan-privasi` membaca judul, isi, versi dan waktu publikasi set yang berlaku; jika belum ada konfigurasi, set Published terbaru dapat dibaca publik. Membuka/menutup konfigurasi registrasi tidak mengubah Published menjadi Draft. Consent existing menyimpan versi kedua dokumen yang berlaku saat mendaftar; pergantian versi tidak menulis ulang consent lama. Tidak ada teks legal contoh, harga, paket atau sponsor buatan. Publikasi dokumen tidak membuka gate registrasi 503.
- **Pembayaran dan paket [FIX v0.28]:** adapter PostgreSQL memeriksa kelompok nilai terkonfigurasi, paket Registrasi Aktif, pemilik sah terkini, issuance PIN, order pembelian asal `paid`, receipt dan event **dari provider yang sama**, serta nominal penuh sesuai snapshot grup dan IDR. Pembayaran PIN tersebut memenuhi hak redeem satu paket yang sesuai; tidak ada adapter bukti pembayaran paket terpisah, order pembayaran tambahan atau penagihan ulang. PIN hasil transfer tetap mengacu ke receipt/issuance asal tanpa memindahkan atau menggandakan pembayaran. Timestamp konfirmasi PIN saja, upload, kode PIN, transfer atau klaim browser tidak mencukupi.
- Dasar pembayaran tersebut ditetapkan server sebagai `PAID_VC_PACKAGE`, bukan pilihan bisnis di UI Superadmin. Publikasi konfigurasi otomatis memakai aturan FIX ini; API menolak permintaan mengubahnya menjadi `UNDECIDED` atau `SEPARATE_PACKAGE_EVIDENCE`. Nilai legacy dalam schema/histori tetap dipertahankan; tidak ada migrasi, rewrite histori atau aktivasi data produksi. Versi konfigurasi lama yang tidak sesuai harus dipublikasikan ulang melalui workflow audit existing, bukan ditafsirkan sebagai izin menagih ulang.
- **Catatan adapter legacy sebelum direct submission (§2A.7B):** [`registration/flow.ts`](apps/web/lib/registration/flow.ts) memakai sesi, wallet, verifikasi, consent, redeem, aktivasi dan shipment existing. Context terenkripsi mengikat proses/subjek, kode redeem rahasia (izin pemilik hanya pada adapter legacy sebelum v0.41), hash data calon member/paket/VC, versi serta hash kedua dokumen dan expiry. Perubahan data/dokumen mewajibkan konfirmasi/verifikasi baru. Browser tidak memasok owner, subject, role, flag verified, versi dokumen atau bukti pembayaran. Consent kedua dokumen, konsumsi bukti kontak, redeem, aktivasi dan satu detail pengiriman commit/rollback dalam transaksi PostgreSQL yang sama. Retry/concurrency dilindungi; tidak ada member atau consent parsial saat shipment gagal.
- **Adapter legacy:** `GET /v1/registration-flow/choices` dan POST `voucher-choices/address-choices/resume/start/send/verify/manual/status/complete/finish` (v0.41; `grant-choices` hanya adapter legacy dan ditolak runtime direct redeem) memeriksa batas input, Origin/CSRF pada mutasi dan kewenangan terkait. `complete` mewakili tombol final, memeriksa bukti kontak yang masih sah atau mengonsumsi OTP sekali, lalu memakai core aktivasi. Rate limit existing tetap berlaku tanpa mempercayai forwarded IP yang belum disetujui. `GET/POST /v1/registration-voucher-grants` hanya untuk pemilik terautentikasi; audit izin tidak memuat token/kode VC/Email mentah.
- [Migrasi 0013](db/migrations/0013_registration_readiness.up.sql) menambah dokumen/konfigurasi/pemetaan berversi serta izin VC/audit. Rollback kosong tersedia; rollback menolak membuang dokumen, konfigurasi, izin atau audit berisi data. Migrasi lama tidak diubah. Database hanya test terisolasi; tanpa perubahan VPS/Caddy, migrasi produksi atau deploy.
- **Gate produksi tetap 503:** factory runtime memuat konfigurasi resmi bila tersedia, tetapi memakai `closed:true` tanpa flag environment pembuka. Endpoint registrasi lama juga tetap 503. Dokumen resmi yang belum disahkan/tersedia adalah **blocker publikasi**, bukan alasan menunda implementasi internal atau membuat teks pengganti. Pemetaan resmi, sponsor default operasional, schema/runtime dan penyerahan akses akun baru yang belum tersedia tidak ditutup dengan asumsi. Dasar pembayaran PIN → paket sudah FIX, tidak diminta ulang. Pengiriman konfirmasi nyata tidak diuji/diaktifkan ke calon member baru.
- **Verifikasi:** hasil v0.26 tetap historis; v0.27 menguji migrasi/rollback, Superadmin/MFA/audit, publik tanpa akun, konfirmasi calon member terpisah dari sponsor, receipt dan pemetaan server tanpa tagihan ulang, versi/timestamp consent, izin salah Email/expired/revoked/transfer, retry/concurrency dan rollback shipment. Browser Chromium memakai UI Next.js hasil build dengan handler dan PostgreSQL test terisolasi, adapter Email capture test saja. Tidak mengklaim peluncuran atau persetujuan legal dari tes. **Hasil:** 8 unit PASS; run E2E termasuk Chromium 13 tes PASS (termasuk container test); run regresi 57 PASS, 1 browser dilewati karena dijalankan terpisah; lint/typecheck/build PASS. Browser memeriksa satu tombol aktivasi, tidak ada checkbox consent, dua tautan dokumen, penghapusan fragment, OTP dan aktivasi nyata di DB test serta tidak ada overflow pada lebar 320/390/768/1440 setelah berhasil. Smoke factory produksi: seluruh mutasi aktivasi 503, dokumen kosong tidak diganti teks buatan, konfigurasi tidak ditampilkan ke sesi palsu. Tool/browser dan library uji hanya di `/tmp`; dependensi aplikasi dan konfigurasi VPS tidak berubah.

- **Verifikasi v0.28:** 8 unit PASS; 14 skenario integrasi/regresi registrasi (15 tes PASS termasuk container, 1 browser dilewati karena tidak ada perubahan UI registrasi) PASS pada schema disposable `hepipro_p02a_test`. Termasuk redeem sukses PIN hasil transfer dengan receipt asli dan pemilik baru, satu order pengiriman, retry tanpa pembayaran baru, penolakan otorisasi pemilik lama/VC tanpa issuance, event hilang/provider berbeda, nominal salah, kelompok paket salah, serta rollback consent–member–redeem–izin–shipment saat pengiriman gagal. Lint, typecheck dan build PASS. Browser E2E v0.27 tetap bukti historis dan tidak dijalankan ulang pada perubahan ini. Tidak ada dokumen resmi/receipt produksi buatan, perubahan migrasi lama, production DB, VPS/Caddy atau deploy.

- **Verifikasi v0.29:** pengujian test terisolasi mencakup migrasi/rollback 0014, otorisasi Superadmin/MFA, Draft privat dan dapat diedit, snapshot perubahan, penolakan publikasi tanpa pengesahan/referensi, timestamp/aktor server, Published immutable, pemilihan versi berlaku dan regresi pencatatan consent/registrasi. Dokumen dan pengesahan sintetis hanya fixture test, tidak dimasukkan ke runtime atau produksi. **Hasil:** 8 unit PASS; 15 skenario integrasi/regresi PASS (16 tes PASS termasuk container, 1 browser dilewati karena bukan lingkup verifikasi ini); lint, typecheck dan build PASS. Tidak ada pengujian/publikasi dokumen resmi atau data produksi; seluruh isi/pengesahan pada tes merupakan fixture sintetis terisolasi.

### 2A.7B Direct PIN Redeem, Smart Address dan alamat pengiriman [FIX — v0.41]

- **Menggantikan persyaratan izin pemilik pada §2A.7A/v0.27 dan otorisasi redeem lintas pemilik pada §2A.9:** calon member boleh menggunakan PIN milik member lain tanpa approval/kode izin dan tanpa transfer terlebih dahulu. Sponsor tetap berasal dari referral atau sesi member sesuai jalur; current owner PIN tidak menentukan sponsor. Histori kepemilikan/transfer tetap utuh. Wallet dan transfer tetap privat serta membutuhkan otorisasi akun existing.
- Kode redeem wajib secret CSPRNG 256-bit dari penerbitan perusahaan existing (**43 karakter base64url**); form otomatis memvalidasi setelah kode lengkap dengan debounce, **tanpa tombol Periksa PIN**. Tiga kotak tahapan diganti indikator progres titik/garis dan label ringkas sesuai FIX pemilik, tanpa redesign halaman lain. Secret disimpan sebagai hash dan ciphertext terenkripsi. Nomor seri publik, ID database, string legacy tanpa issuance terverifikasi, atau claim browser tidak memberikan hak redeem. Server memeriksa secret, Available/belum redeem/tidak diblokir, kepemilikan tercatat, status Aktif, receipt/event pembayaran asal dan kelompok paket. Masa berlaku PIN tetap [TBD]; tidak dibuat aturan expiry baru. Batas lookup server memakai bucket PostgreSQL bersama (120 percobaan/menit), tanpa mempercayai IP forwarded browser; gagal lookup tetap menambah counter. UI menampilkan **nama sponsor**, bukan ID/kode HP; kode HP tetap dipakai internal untuk referral. Label pemilik PIN pada form menjadi **Sumber**. Nama current owner hanya dikembalikan sesudah kode/kelayakan valid; bila nama belum tersimpan, tidak mengarang nama. Public referral tidak menampilkan wallet sponsor.
- **[FIX — persetujuan eksplisit pemilik] Submit langsung:** registrasi dengan PIN sah dapat selesai tanpa OTP, approval manual kontak atau tautan konfirmasi pendaftar. Satu tombol **Daftar & Aktifkan** mencatat consent dokumen resmi Published dan menyelesaikan redeem–aktivasi–order–snapshot alamat–akun dalam transaksi atomik. Bukti submit server terpisah dari bukti kontak: `DIRECT_SUBMISSION` tidak memiliki proof OTP/manual, tidak menyatakan identitas terverifikasi dan tidak menjadi izin pemasaran. Alur legacy tetap tersedia internal untuk histori/regresi, tetapi mutasinya ditolak pada runtime direct submission.
- Email baru dicatat **belum terverifikasi** (`contact_verification_ref` kosong, role Member, tanpa password default). Pengiriman kode login memakai antrean/adapter Email existing setelah commit; hanya kode Email sah sekali pakai yang dapat memverifikasi kontak dan memberi akses login. MFA, role, rate limit dan Trusted Device tetap mengikuti kebijakan existing. Konversi CRM berdasarkan kecocokan Email menunggu bukti login Email yang sah; data Email belum terverifikasi tidak dipakai untuk mencocokkan prospek atau menerima Smart Reminder.
- **FIX label dan validasi:** label form **Kode PIN**; field Email wajib berformat lengkap, misalnya `nama@gmail.com`, menerima domain penyedia lain, dan menampilkan peringatan bahasa Indonesia bila tidak valid. Format diperiksa kembali server; format valid bukan bukti kepemilikan Email.
- `POST /v1/registration-flow/submit` memakai Origin/CSRF, batas input, secret PIN sah dan idempotency key terikat seluruh data. Niat submit terenkripsi tersimpan server; retry identik memakai proses yang sama, perubahan payload dengan key yang sama ditolak. Permintaan duplikat yang sedang terkunci mendapat respons retry terbatas tanpa menahan pool. Kegagalan shipment/akun membatalkan member, consent, redeem dan order; retry Email tidak menggandakan akun atau transaksi. Factory produksi tetap `closed:true` / **503**.
- **FIX UX pemilik:** kumpulan field alamat berada dalam popup; form utama menampilkan ringkasan alamat yang dipilih dan tombol Ubah alamat. Pencarian/saran otomatis dan fallback manual memakai validasi server yang sama, tanpa alamat pengiriman kedua.
- **Smart Address Indonesia:** saat pengguna mengetik desa/kelurahan atau kode pos (minimal 3 karakter), backend otomatis memberi saran yang cocok, **tanpa tombol Cari Wilayah**. Request memakai debounce 300 ms dan abort/penolakan hasil usang agar ringan; hasil maksimal 20 pilihan lengkap agar nama wilayah/kode pos ambigu tidak dipilih otomatis. Kode dan nama provinsi, kabupaten/kota, kecamatan dan desa/kelurahan disimpan bersama. Jalan, nomor rumah, RT/RW dan kode pos berasal dari isian/pilihan pengguna; server memvalidasi hierarki dan pasangan kode pos. Fallback manual menyimpan nama/kode pos yang diisi pengguna dengan seluruh kode wilayah NULL, tidak dianggap wilayah resmi terverifikasi dan tidak menebak kode pos.
- Lookup menggunakan tabel PostgreSQL lokal berindeks GIN full-text/kode pos; dataset tidak dimuat ke browser dan tidak membutuhkan API berbayar/dependensi baru. **[FIX — pilihan sumber pemilik]** Snapshot wilayah dan kode pos memakai [Emsifa API Wilayah Indonesia v2](https://github.com/emsifa/api-wilayah-indonesia), dengan atribusi sumber asal cahyadsn tetap dipertahankan. Commit, deklarasi lisensi, cakupan dan checksum disimpan pada [sources.json](db/data/indonesia/sources.json); hanya data hierarki/kode pos yang diambil, tanpa polygon atau kode aplikasi upstream. Lookup geografis publik read-only `GET /v1/address-regions?query=...` terpisah dari endpoint transaksi registrasi yang tetap 503; debounce dan rate limit server tetap berlaku. Dataset adalah salinan terpin, bukan jaminan perubahan wilayah real-time; cakupan aktual dicatat manifest. Import internal memeriksa checksum, dilakukan operator dalam transaksi sesudah backup tervalidasi, bukan fetch jaringan saat registrasi.
- **Verifikasi snapshot Emsifa:** 83.762 desa/kelurahan, 7.285 kecamatan, 514 kabupaten/kota dan 38 provinsi; checksum dan pembangunan ulang identik dari 7.839 berkas sumber terpin tervalidasi. Tes integritas dan PostgreSQL disposable PASS; browser menguji saran `blimbi`, pilihan hierarki/kode pos serta registrasi regresi pada viewport 320/390/1440. Lint, typecheck dan build PASS. Deploy data disetujui pemilik dan selesai 8 November 2026: backup terenkripsi dan restore disposable PASS, migrasi 0027 serta 83.762 baris diterapkan ke `hepipro_db`, runtime SELECT-only untuk referensi wilayah. Lookup HTTPS dan browser produksi 390/1440 PASS untuk saran `blimbi` dan autofill seluruh hierarki/kode pos. Release existing sudah memuat kode lookup; tidak restart aplikasi atau mengubah Caddy. Registrasi/pembayaran tetap 503; 0028 tidak diterapkan.
- **Alamat registrasi otomatis menjadi alamat pengiriman paket membership**, tanpa pengisian alamat kedua. Shipping service existing membuat tepat satu detail pada order produk yang sama; snapshot nama member, WhatsApp/HP, alamat lengkap dan kode/nama wilayah tidak berubah ketika profil diperbarui. Alamat profil terbaru dapat dipakai transaksi berikutnya. Perubahan alamat order aktif tetap mengikuti aturan/TBD shipping existing; status pengiriman tidak mengubah pembayaran atau menghasilkan komisi kedua.
- Migrasi tambahan `0027_direct_redeem_addresses` menambah referensi wilayah, alamat profil, snapshot terstruktur dan metadata audit redeem; tidak menulis ulang migrasi/data lama. Rollback kosong tersedia; bila alamat/histori baru sudah tersimpan, rollback destruktif ditolak dan pemulihan memerlukan backup tervalidasi. Redeem, aktivasi, akun login otomatis, consent dan order memakai transaksi existing. Email Selamat Datang/kode login enam karakter dikirim setelah commit melalui outbox/retry existing; gagal Email tidak membuat ulang akun/redeem/order. Tidak ada perubahan MFA, Trusted Device, formula komisi, styling/layout di luar indikator tahap yang disetujui, Caddy atau database produksi; registrasi publik tetap **503** sampai production gate PASS. Tidak deploy otomatis.

- **Verifikasi v0.41:** 18 tes integrasi/browser dan alamat PASS, termasuk rollback kosong 0027/0028, penolakan rollback berisi histori, provenance PIN terbayar, transfer/redeem bersamaan, submit tanpa proof kontak palsu, akun belum terverifikasi, login kode Email sekali pakai, konversi CRM hanya setelah kontak sah dan isolasi pemilik, rollback shipment/akun, retry Email, idempotency dan pool maksimal 2 koneksi. Browser Chromium memeriksa saran otomatis, popup alamat, label/nama, penolakan Email salah, submit langsung dan retry respons sukses terputus pada 320/390/1440 px. Dua unit format Email PASS; regresi existing 150 PASS dengan 5 browser legacy opsional tidak dijalankan pada run regresi. Lint, typecheck dan build PASS. Semua data/dokumen/pembayaran/Email sintetis hanya pada schema disposable `hepipro_p02a_test`; tanpa pengiriman eksternal, migrasi produksi, perubahan VPS/Caddy atau deploy.

### 2A.8 PIN universal, pembelian dan transfer [FIX — keputusan pemilik v0.18]

**Hak produk dan sumber pembelian [FIX]:**

1. PIN bersifat **UNIVERSAL: 1 PIN = 1 paket produk dari kelompok nilai setara**. Produk dipilih saat registrasi dan **dikirim langsung oleh perusahaan**. PIN adalah satuan PIN dalam keputusan ini; format kode rahasianya belum ditentukan dan bukan kode member HP.
2. **Member, Stokis, dan Master Stokis** dapat membeli PIN langsung dari perusahaan. **Master Stokis dapat menjual grup PIN kepada Stokis** dengan jumlah dan harga yang ditetapkan perusahaan. Pembelian member dari stokis pada §2A.6 tetap didukung.
3. Superadmin **bebas mengatur minimum order, jumlah PIN per grup, harga, dan rabat berdasarkan level pembeli**. Kemampuan konfigurasi ini [FIX]; tidak ada harga, jumlah minimum, nominal atau persentase rabat default yang ditetapkan dokumen ini.
4. **Rabat hanya berlaku pada grup pembelian yang ditentukan secara eksplisit. Tidak ada rabat otomatis berdasarkan kelipatan.** Sistem tidak boleh menyimpulkan grup/rabat dari kelipatan jumlah PIN tanpa konfigurasi grup yang eksplisit. Kelompok nilai setara menentukan pilihan paket untuk redeem; grup pembelian menentukan jumlah PIN serta harga/rabat pembelian. Keduanya harus dibedakan.

**Kepemilikan, transfer dan jual-beli [FIX]:**

5. PIN dapat **ditransfer antar member, satuan atau massal**. Hanya PIN **Available yang dimiliki pengirim** dapat ditransfer. Satu PIN hanya memiliki **satu pemilik aktif** dan hanya dapat di-redeem **sekali**; kepemilikan baru tidak mereset pembayaran, status pemakaian, atau histori voucher.
6. **Transfer biasa** mencatat perpindahan kepemilikan dari pengirim ke penerima. **Transaksi jual-beli** mencatat penjual, pembeli, grup/jumlah, harga/rabat sesuai ketentuan perusahaan, dan bukti pembayaran dari sumber server tepercaya. Perpindahan kepemilikan yang terkait penjualan harus dapat ditautkan ke transaksi jual-beli tersebut. **Transfer sendiri bukan transaksi jual-beli maupun bukti pembayaran**; tidak boleh mengisi konfirmasi pembayaran hanya karena PIN berpindah pemilik.
7. Semua perubahan kepemilikan dan redeem harus **atomik, tercatat, dan terlindung dari transaksi ganda**. Server memeriksa pemilik/status terakhir dalam transaksi; dua transfer atau transfer dan redeem bersamaan atas PIN yang sama tidak boleh sama-sama berhasil dari keadaan awal yang sama. Catatan memuat PIN, pelaku, pengirim/penerima jika transfer, waktu server, serta referensi transaksi dan kunci idempotensi yang relevan. Riwayat pemilik dan redeem tetap dapat diaudit.
8. Pemilik atau pengirim PIN **tidak otomatis menjadi sponsor**. Sponsor tetap mengikuti §2A.1 dan §2A.6; pemakaian PIN milik upline pada menu Daftarkan Member Baru tidak mengharuskan calon member sudah memiliki PIN itu. Tidak ada perubahan aturan HS/HG/HSU, Qualified, jaringan, atau sumber komisi §24. Pembelian/transfer PIN tidak otomatis menjadi closing atau bukti penjualan paket yang memenuhi syarat komisi.

**Member Area dan registrasi [FIX]:**

9. Member Area menyediakan **saldo PIN, daftar kode PIN, status Available/Redeemed, histori transfer, dan pengiriman PIN massal**. Data dan kode rahasia hanya dapat diakses pihak yang berhak sesuai §11; pemeriksaan PIN diblokir tetap berlaku. Cara menampilkan kode harus menjaga kerahasiaannya.
10. **PIN Available milik member dapat dipilih melalui dropdown Daftarkan Member Baru**, dengan validasi kepemilikan dan kelayakan ulang di server. PIN yang telah ditransfer keluar atau di-redeem tidak dapat dipakai lewat pilihan dropdown lama.
11. One-Flow Registration tetap: `voucher → paket → data pribadi dan alamat → verifikasi → pembayaran → aktivasi → dashboard` (§2A.7). Pilihan paket harus sesuai kelompok nilai setara voucher. Tidak ada pembayaran/bukti paket terpisah atau penagihan ulang PIN (§2A.7). Pengakuan penjualan mengikuti O-009 FIX (§24.8); nominal, masa aktif dan aturan refund yang belum disahkan tetap [TBD].

**Konteks kebutuhan migrasi v0.18 — status implementasi terbaru di bawah:**

- Schema P02-B `vouchers` belum menyimpan pemilik aktif, riwayat transfer, referensi pembelian/pembayaran yang dapat diverifikasi, atau pemetaan PIN ke kelompok paket setara. Tanda `payment_confirmed_at` saja belum membuktikan sumber pembayarannya. Perlu rancangan tambahan untuk grup pembelian, level pembeli, harga/rabat, dan hubungan penjualan Master Stokis–Stokis; jangan menafsirkan schema lama seolah sudah mendukung aturan ini.
- Core P03-B sudah mengunci PIN saat redeem dan memakai constraint sekali pakai, tetapi belum memeriksa pemilik, kesesuaian kelompok paket universal, maupun konflik transfer–redeem. Belum ada transfer satuan/massal atau pemenuhan pengiriman perusahaan; semuanya kebutuhan implementasi berikutnya, bukan perubahan diam-diam pada migrasi lama.
- Penyimpanan kode saat ini hanya berupa hash satu arah; hash tidak dapat dikembalikan menjadi daftar kode PIN mentah. Rancangan tampilan kode kepada pemilik yang sah memerlukan mekanisme penyimpanan/akses rahasia yang sesuai §11; jangan menggantinya dengan kode terbuka tanpa perlindungan.
- **Tetap [TBD]:** isi/nilai kelompok paket dan parameter konfigurasi final; identitas akun serta detail wewenang Stokis/Master Stokis; rincian pembayaran, refund/masa berlaku dan pengiriman; kebijakan kegagalan sebagian atau seluruh batch transfer; format kode PIN serta mekanisme tampilan rahasia. Tidak ditambahkan formula rabat, pemilihan grup otomatis, atau aturan transfer bagi pihak di luar antar member yang sudah diputuskan.
- Endpoint registrasi **tetap 503**. Sumber identitas terverifikasi, versi/konten consent resmi, dan bukti transaksi tepercaya tetap menjadi prasyarat terkait P03; keputusan PIN ini tidak melewati validasi atau gate sebelumnya.

**Status implementasi core pembelian langsung dari perusahaan — v0.24, internal saja:**

- [Migrasi 0011](db/migrations/0011_voucher_purchases.up.sql) memperluas `orders`/`order_items` existing dengan jenis `VOUCHER_PURCHASE`; paket tetap wajib pada Registrasi/RO dan tidak dipalsukan untuk order VC. Tambahan: `voucher_purchase_groups`, `voucher_purchase_details`, `payments`, `payment_events`, dan `voucher_purchase_issuances`. Tidak ada tabel wallet atau PIN kedua; `vouchers`, `voucher_ownerships` dan histori transfer existing tetap menjadi sumber kepemilikan.
- [Core internal](apps/web/lib/vouchers/purchases.ts) memakai sesi database P03-H1 dalam transaksi yang sama. Pembeli memakai role server Member/Stokis/Master Stokis dan status Aktif; konfigurasi grup hanya oleh Superadmin dengan OTP MFA segar. Setiap versi menyimpan minimum jumlah PIN, jumlah PIN dalam grup, referensi kelompok nilai setara, total harga bruto dan nominal rabat Rupiah **eksplisit**. Tidak ada seed/default nominal atau rumus persentase; satu order memilih satu grup lengkap, bukan menyimpulkan rabat dari kelipatan. Harga setelah rabat adalah selisih dua nominal yang dikonfigurasi. Grup versi baru tidak mengubah snapshot order lama; versi nonaktif menutup pembelian baru.
- Pembayaran memerlukan adapter server yang memverifikasi keaslian sumber, rekening/merchant perusahaan, status pembayaran sah, order, mata uang IDR dan kecocokan nominal penuh. Konfirmasi, deduplikasi event/transaksi, penerbitan seluruh PIN dan alokasi pemilik berlangsung atomik/idempotent. Kegagalan batch mana pun membatalkan semuanya; retry tidak menerbitkan ulang atau mengembalikan kepemilikan PIN yang sudah ditransfer. Pembelian PIN tidak membuat registrasi, closing, komisi atau order pengiriman produk.
- Kode acak berentropi 256 bit dipakai sebagai representasi teknis internal: verifier SHA-256 tetap pada `vouchers`, salinan untuk tampilan wallet dienkripsi AES-256-GCM, terikat ID PIN dan kunci server terpisah `HEPIPRO_VOUCHER_CODE_SECRET` di luar repository. Wallet internal berhalaman hanya membuka kode Available kepada pemilik aktif yang lolos autentikasi; setelah transfer, hak akses mengikuti pemilik baru. Kode legacy yang hanya berupa hash tidak direkonstruksi atau dialokasikan otomatis. Kebijakan format/tampilan final dan rotasi/retensi kunci tetap belum disahkan.
- [Factory runtime](apps/web/lib/vouchers/purchase-environment.ts) **selalu memakai adapter pembayaran unavailable** sampai adapter provider tepercaya diimplementasikan. Tidak ada flag environment untuk mengesahkan pembayaran, webhook publik, UI checkout atau aktivasi pembayaran nyata. Parameter harga/rabat/kelompok nilai setara belum diisi. Penjualan Master Stokis ke Stokis, pemetaan katalog kelompok setara dan pemeriksaan redeem kelompok, refund/expiry serta detail wewenang yang belum diputuskan tetap [TBD]/belum diimplementasikan; metadata kelompok bukan bukti kelayakan paket. Endpoint registrasi tetap **503**.
- Verifikasi: 4 unit dan 13 skenario integrasi PostgreSQL terisolasi lulus, termasuk migrasi/rollback kosong, penolakan rollback berisi histori, kontrol role/MFA, pembayaran palsu, retry/event berulang, concurrency, rollback lintas batch, snapshot harga, transfer/wallet serta regresi redeem/pengiriman/RO existing. Lint, typecheck dan build lulus. Semua adapter pembayaran sintetis dan nominal contoh hanya dalam test; tidak ada transaksi provider nyata, migrasi produksi, perubahan komisi/CRM atau deployment.

### 2A.8A Pembayaran PIN transfer bank manual dan notifikasi [FIX — keputusan pemilik v0.25]

1. Pembelian PIN perusahaan dapat dibayar lewat **transfer bank manual**, tanpa payment gateway. Superadmin mengelola rekening resmi; rekening dan nominal tidak di-hardcode. Order menampilkan nomor order, nominal snapshot grup dan rekening tujuan yang dipilih. Perubahan rekening/grup tidak menulis ulang order lama.
2. Pembeli terautentikasi dapat mengunggah bukti dan mengonfirmasi transfer untuk order miliknya. Status pembayaran: **Menunggu Pembayaran → Menunggu Verifikasi → Lunas / Ditolak**. Upload/konfirmasi sendiri **bukan pembayaran sah** dan tidak menerbitkan VC. Status pembayaran ini disimpan terpisah dari status inti order existing; order inti baru menjadi `paid` setelah persetujuan sah, bukan setelah upload atau penolakan.
3. **Pencocokan mutasi dilakukan manusia Superadmin melalui sumber rekening bank resmi**, bukan verifikasi otomatis atas gambar. Persetujuan wajib memuat rekening yang sesuai snapshot order, nominal penuh yang cocok, referensi mutasi/transaksi bank, referensi sumber mutasi serta alasan. Referensi dan pernyataan upload dari pembeli tidak dapat menggantikan tindakan ini. Server memverifikasi sesi Superadmin, MFA OTP segar, kesesuaian rekening/nominal, deduplikasi mutasi dan audit aktor/waktu server. Tidak ada pembacaan bank otomatis atau klaim bahwa server telah mengakses mutasi bank.
4. Approval/penolakan hanya melalui Superadmin terautentikasi dan diaudit. Setelah disetujui, **modul pembayaran/penerbitan PIN existing** menyelesaikan order dan mengalokasikan PIN ke wallet dalam transaksi yang sama dengan keputusan, audit dan antrean notifikasi. Retry/keputusan bersamaan tidak menerbitkan PIN ulang; satu mutasi yang sama pada rekening yang sama tidak membayar dua order, termasuk lewat versi rekening baru. Ditolak tidak menerbitkan PIN atau otomatis mengubah keputusan menjadi Lunas. Prosedur koreksi, pengajuan ulang setelah ditolak, refund dan pengecualian lain tetap [TBD].
5. Notifikasi **Email transaksional** dicatat untuk order dibuat, konfirmasi diterima, pembayaran disetujui/ditolak, dan PIN diterbitkan. Penerima berasal dari kredensial akun pembeli di server; pesan hanya memuat referensi order, nominal dan instruksi memeriksa order/wallet, tanpa nomor rekening, kode PIN, bukti atau rincian mutasi. Adapter WhatsApp disiapkan tetapi **unavailable**, tanpa kebutuhan WA API.
6. Notifikasi dicatat dalam outbox PostgreSQL bersama transaksi bisnis. Worker internal mengklaim notifikasi dengan lease/lock, mengirim lewat SMTP TLS/STARTTLS existing, dan menyimpan retry/backoff jika gagal/tidak tersedia. Gagal Email tidak membatalkan pembayaran yang sudah sah. Status `SENT` hanya setelah SMTP menerima pesan, **bukan bukti masuk inbox**; timeout/crash yang hasil kirimnya tidak pasti dapat menyebabkan pengiriman ulang. Message-ID stabil; tidak dijanjikan exactly-once Email. Tidak ada service/cron baru yang dipasang.

**Implementasi:** [migrasi 0012](db/migrations/0012_manual_vc_payments.up.sql) menambah rekening berversi, status pembayaran manual, submission, keputusan immutable, audit dan outbox. [Service manual](apps/web/lib/payments/manual-bank.ts) memakai sesi/otorisasi P03-H1 serta caller transaction pada core pembelian PIN; tidak membangun ulang order/wallet/transfer. Bukti PNG/JPEG dibatasi 5 MiB, diperiksa MIME/signature, dienkripsi dan disimpan melalui adapter direktori privat mode 700 di luar repository; file mode 600, nama UUID server, bukan path/nama file dari pengguna. Pengambilan bukti wajib memeriksa pemilik atau Superadmin dengan MFA segar, menggunakan attachment/no-store/nosniff. Rekening, alasan keputusan, referensi mutasi dan penerima Email dienkripsi dengan kunci server terpisah `HEPIPRO_MANUAL_PAYMENT_SECRET`; kunci kode PIN existing tetap terpisah. Referensi audit tidak memuat nomor rekening atau kode PIN mentah.

API terproteksi (belum deploy): `GET/POST /v1/company-bank-accounts`, `GET /v1/company-bank-accounts/manage`, `GET/POST /v1/voucher-orders`, `GET /v1/voucher-orders/{id}`, `GET/POST /v1/voucher-orders/{id}/payment-proof`, dan `POST /v1/voucher-orders/{id}/payment-decision`. Mutasi memeriksa Origin/CSRF, whitelist input, batas body dan sesi nyata; role, harga dan aktor tidak diambil dari klaim browser. POST bukti menerima body biner PNG/JPEG dengan header `Idempotency-Key`. Antarmuka checkout/dashboard umum belum dibuat. Worker retry tersedia melalui modul internal notifikasi, tidak diekspos sebagai API publik.

**UI rekening Superadmin [FIX]:** `/superadmin/rekening-bank` menyediakan daftar, tambah dan edit rekening: Nama Bank, Kode Bank, Nomor Rekening, Nama Pemilik Rekening, serta Status Aktif/Nonaktif. Alasan perubahan wajib untuk audit. Halaman, daftar pengelolaan `/manage` dan perubahan memerlukan sesi Superadmin serta MFA segar dari modul existing. Kode internal rekening dibuat otomatis saat penambahan; edit mempertahankan kode yang sama dan menambah versi PostgreSQL beserta audit atomik. Tidak memakai file JSON atau data rekening hardcode. Daftar pengelolaan memuat versi terbaru termasuk rekening nonaktif; daftar tujuan transfer pembeli hanya memuat rekening aktif. Tanpa rekening aktif, daftar tujuan kosong dan pembuatan order dengan rekening nonaktif/versi lama ditolak tanpa menyisakan order parsial. Snapshot rekening order lama tetap mengacu versi semula. UI Clean Light responsif; belum deploy dan registrasi tetap **503**.

**Verifikasi pengelolaan rekening:** 5 unit dan 17 skenario integrasi pembayaran manual **PASS**, termasuk akses daftar khusus Superadmin/MFA segar, tambah/edit/nonaktif/aktif, audit, daftar tujuan kosong tanpa rekening aktif, rollback order gagal dan snapshot order lama. Lint, typecheck dan build **PASS**. Database hanya schema disposable `hepipro_p02a_test`; uji interaksi browser memakai akun Superadmin nyata belum dijalankan. Tidak ada rekening resmi yang dimasukkan atau migrasi produksi.

**Kesiapan operasional:** rekening/harga resmi harus dikonfigurasi Superadmin yang sah; `HEPIPRO_VOUCHER_CODE_SECRET`, `HEPIPRO_MANUAL_PAYMENT_SECRET` dan direktori absolut `HEPIPRO_PAYMENT_PROOF_DIR` wajib tersedia privat sebelum dipakai. Tidak ada rekening, akun Superadmin, bukti mutasi, pembayaran atau Email nyata yang dibuat sebagai fixture produksi. SMTP eksternal terakhir timeout; pengujian notifikasi di tahap ini memakai adapter test terisolasi dan server SMTP lokal. Factory pembayaran gateway generic v0.24 tetap unavailable; alur manual di atas menjadi sumber persetujuan server khusus transfer bank VC. Pembayaran paket Registrasi, sponsor, komisi, CRM, consent dan gate lain tidak berubah; registrasi tetap **503**.

**Verifikasi v0.25:** 5 unit baru, 16 skenario integrasi manual, 13 regresi core pembelian PIN dan 6 skenario protokol SMTP lokal **PASS**; lint, typecheck dan build **PASS**. Termasuk migrasi/rollback kosong, penolakan rollback berisi histori, upload/approval bersamaan, pemakaian ulang mutasi lintas order/versi rekening, penolakan tanpa issuance, rollback keputusan–pembayaran–PIN–audit–notifikasi, retry/lease worker dan penolakan akses antar pembeli. Migrasi hanya diuji pada schema disposable `hepipro_p02a_test`, lalu dibersihkan. Pengiriman Email eksternal, transaksi bank nyata dan deployment **NOT RUN**.

### 2A.9 Redeem PIN, aktivasi dan order pengiriman produk [FIX — keputusan pemilik v0.19]

1. Registrasi hanya dapat menggunakan **PIN Available dengan pemilik tercatat dan kode redeem rahasia yang sah** sesuai §2A.7B, diverifikasi server; tidak perlu izin pemilik atau transfer terlebih dahulu. Ketentuan pembayaran sah, belum ditebus, tidak diblokir, sponsor, identitas dan consent pada §2A.1–§2A.2 serta §2A.6–§2A.8 tetap berlaku; PIN tanpa pemilik terverifikasi tidak otomatis dialokasikan.
2. Saat **redeem PIN dan aktivasi member berhasil**, sistem otomatis membuat **tepat 1 order pengiriman produk**. Pembuatan member/aktivasi, redeem, dan pembuatan order pengiriman menjadi satu transaksi atomik; kegagalan salah satunya membatalkan seluruh transaksi, tanpa member atau order parsial.
3. Setelah transaksi berhasil di-commit, order langsung masuk **antrean Dashboard Admin**, dengan status awal **Menunggu Proses**. Ini kebutuhan operasional; tidak menetapkan Redis/BullMQ atau integrasi eksternal baru.
4. Paket produk pada order pengiriman mengikuti **pilihan member saat registrasi**, sesuai kelompok nilai setara PIN (§2A.8); tidak dipilih ulang berdasarkan pemilik PIN atau sponsor.
5. **Nama, nomor HP, dan alamat pengiriman** mengikuti **data penerima yang didaftarkan**. Ketiganya dicatat pada order dari data penerima tersebut, bukan diambil otomatis dari profil pemilik PIN atau sponsor. Pemilik PIN, sponsor, member baru, dan penerima pengiriman merupakan peran yang harus dibedakan; kesamaan antarperan tidak diasumsikan.
6. **Admin memproses pesanan dan mengisi kurir serta nomor resi**. Detail otorisasi admin mengikuti kebijakan akses yang disetujui (§3 O-013/O-026); tidak diasumsikan semua akun admin memiliki akses bebas.
7. Status pengiriman: **Menunggu Proses → Diproses → Dikirim → Selesai**. Ini status operasional pengiriman; status pembayaran/penjualan pada §8.4 dan kriteria pengakuan komisi pada §24 tetap terpisah.
8. **Member dapat memantau status pengiriman di dashboard** untuk pesanannya, dengan pemeriksaan akses server sesuai §11. Kepemilikan PIN atau kode referral publik tidak otomatis memberikan akses ke data penerima/pengiriman member lain.
9. **Satu PIN redeemed hanya boleh menghasilkan satu order pengiriman**, termasuk pada retry atau permintaan bersamaan. Relasi PIN–redeem–order harus menjamin keunikan di database; retry yang sama mengembalikan hasil/order semula melalui idempotency. Bentuk tabel dan relasi ditentukan pada rancangan migrasi, bukan diasumsikan telah tersedia.
10. **Pengiriman gagal tidak otomatis mengembalikan PIN menjadi Available.** PIN tetap tercatat sebagai Redeemed; kebijakan penanganan kegagalan, pengiriman ulang, pembatalan, retur/refund, dan transisi pengecualian yang belum diputuskan tetap [TBD].
11. **Link referral publik tidak boleh menampilkan PIN milik sponsor**, termasuk saldo, daftar kode, status atau dropdown PIN sponsor. Pembatasan berlaku pada halaman maupun data yang dikirim melalui API, tidak cukup hanya menyembunyikan elemen UI. Dropdown PIN milik member tetap berada pada jalur terautentikasi **Daftarkan Member Baru** (§2A.6).

**Catatan historis v0.19 dan TBD (implementasi terkini mengikuti §2A.7B):** aturan di atas menetapkan kebutuhan pengiriman yang sebelumnya masih terbuka pada §2A.8. Detail tarif/ongkir, pilihan/integrasi kurir, pemicu status Selesai, perubahan data penerima, dan penanganan pengecualian tetap [TBD]. P03-B sudah membuat order paket Registrasi berstatus `created`; pemetaan ke order pengiriman beserta data penerima, antrean admin, status, kurir dan resi belum diimplementasikan. P03-E1/E1B menyediakan guard kepemilikan dan otorisasi PIN, tetapi tidak membuat fulfillment. Catatan kebutuhan implementasi v0.18 pada §2A.7–§2A.8 harus dibaca bersama pembaruan ini; keputusan baru tidak menganggap fitur pengiriman sudah tersedia.

One-Flow Registration, sponsor, transfer PIN, HS/HG/HSU dan seluruh gate sebelumnya tetap berlaku. Order pengiriman tidak otomatis membuktikan pembayaran paket atau kelayakan komisi. Endpoint `POST /v1/membership/register-with-voucher` **tetap 503**; perubahan ini hanya dokumentasi.

### 2A.10 Verifikasi kontak melalui OTP dan alternatif manual Superadmin [FIX — keputusan pemilik v0.20]

**Pembaruan v0.41:** kewajiban OTP/manual sebelum registrasi pada jalur direct digantikan persetujuan eksplisit §2A.7B. Modul verifikasi tetap dipertahankan untuk alur yang membutuhkan bukti kontak dan MFA; submit tidak menjadi proof kontak.

**Kebijakan OTP [FIX]:** OTP tetap jalur utama. Kedua kanal didukung dalam rancangan: WhatsApp disiapkan sebagai kanal utama sesuai keputusan sebelumnya; **selama WA API belum tersedia, gunakan Email (fase Email-first, WhatsApp-ready)**. **Cukup satu kanal terverifikasi untuk registrasi**; kanal kedua dapat diverifikasi kemudian. WhatsApp-ready adalah kesiapan rancangan, bukan pernyataan API/provider sudah tersedia. Provider yang belum tersedia tidak boleh dianggap telah mengirim atau memverifikasi OTP.

**Alternatif manual ketika OTP tidak dapat digunakan [FIX]:**

1. Superadmin dapat **menerima atau menolak permohonan verifikasi manual calon member**. Verifikasi manual merupakan alternatif khusus ketika OTP tidak dapat digunakan, bukan jalur persetujuan otomatis setelah OTP gagal.
2. Status permohonan hanya **Pending, Approved, Rejected**. Pending belum memberi bukti verifikasi; Approved adalah keputusan menerima; Rejected tidak memberi bukti verifikasi. Alur keputusan dari Pending menjadi Approved atau Rejected dicatat server.
3. Permohonan diikat ke **calon member, kontak yang diperiksa, dan proses registrasi** terkait. Wajib ada alasan permohonan serta bukti pendukung. Setiap keputusan Approved/Rejected wajib mencatat **alasan keputusan, referensi bukti pendukung, identitas admin yang memutuskan, timestamp server, dan audit log**. Bukti disimpan dengan akses terbatas; log tidak memuat OTP, token, atau isi data sensitif/bukti mentah.
4. Akses fitur peninjauan, bukti dan keputusan manual **hanya untuk Superadmin yang terautentikasi**. Server memeriksa autentikasi dan role pada setiap tindakan; identitas admin diambil dari sesi/kredensial tepercaya, bukan field admin ID yang dikirim pengguna.
5. **Tidak ada bypass langsung dari frontend.** Status/flag Approved atau verified dari browser tidak berlaku sebagai bukti. Penyimpanan keputusan dan audit harus atomik; jika bukti wajib atau audit tidak tersimpan, persetujuan tidak dianggap berhasil. Hasil persetujuan hanya berlaku untuk calon member/proses yang ditinjau.
6. Verifikasi manual hanya menggantikan **langkah verifikasi kanal/identitas kontak**. Hasilnya dicatat sebagai metode manual, tidak memalsukan status OTP terkirim atau OTP terverifikasi. Keputusan ini tidak mengesahkan identitas legal/KYC/umur yang masih memerlukan kebijakan tersendiri.
7. **Pembayaran, keabsahan/kepemilikan tercatat dan kode redeem PIN (§2A.7B), sponsor Aktif, consent, dan seluruh validasi registrasi lainnya tetap wajib.** Approved tidak langsung mengaktifkan member, menebus PIN, membuat order, mengubah sponsor, atau mengaktifkan komisi. Integrasi nantinya memeriksa bukti manual dari server dalam alur registrasi yang sama.

**Tetap [TBD]:** kriteria rinci OTP tidak dapat digunakan; jenis/kecukupan bukti; siapa dan bagaimana mengajukan permohonan; masa berlaku persetujuan, pengajuan ulang/koreksi keputusan, retensi dan penyimpanan bukti; implementasi role/session Superadmin serta parameter OTP/provider. Kewenangan review/keputusan hanya Superadmin sudah FIX dan tidak menunggu penetapan role lain.

**Status implementasi internal v0.21:** [OTP Service](apps/web/lib/verification/service.ts), [adapter SMTP Email](apps/web/lib/verification/smtp.ts), [factory environment](apps/web/lib/verification/environment.ts) dan [migrasi 0008](db/migrations/0008_candidate_verification.up.sql) tersedia. Email memakai SMTP terautentikasi dengan TLS/STARTTLS wajib dan validasi sertifikat; adapter WhatsApp belum terhubung dan selalu menolak pengiriman. Provider yang belum dikonfigurasi/gagal/timeout tidak menghasilkan status terkirim atau verified. Belum ada pengiriman Email eksternal atau deployment.

- Konteks memiliki kredensial acak yang hanya disimpan hash; challenge, kontak dan proses terikat melalui HMAC. Kontak hanya disimpan fingerprint; tujuan Email diberikan kembali saat kirim dan dicocokkan server. Kontak/subjek proses tidak dapat diganti; gunakan proses baru dan verifikasi ulang. OTP tidak dikembalikan pemanggil atau dicatat dalam log.
- Expiry, attempts, cooldown dan rate limit persisten PostgreSQL berlaku per proses, kontak, kanal dan IP, termasuk limit gabungan lintas kanal/proses. Parameter operasional wajib diisi server melalui [template environment tanpa rahasia/default kebijakan](apps/web/.env.example); angka yang belum disetujui tetap TBD, tanpa default produksi. IP harus diperoleh pemanggil internal dari sumber jaringan tepercaya, bukan input browser/header proxy yang belum dipercaya.
- Manual Pending/Approved/Rejected disimpan dengan alasan, referensi bukti terlindung, waktu server dan audit atomik yang tidak dapat diubah. Review/keputusan memerlukan JWT issuer tepercaya dengan audience khusus `hepipro-superadmin-verification`, bukti MFA dari issuer (`amr: ["mfa"]`), serta grant Superadmin aktif di database dan member Aktif. Tidak ada penerbit token, grant/approval otomatis atau admin bawaan. Provisioning admin dan issuer/session nyata belum tersedia; konfigurasi tidak mengesahkan keputusan bisnis tentang bukti.
- Core registrasi memeriksa bukti kontak OTP/manual beserta kredensial, subjek, proses dan expiry dari database; konsumsi hanya untuk satu registrasi dan satu transaksi dengan consent/redeem/aktivasi/order existing. Gagal transaksi membatalkan konsumsi; retry identik memeriksa kredensial dan relasi hasil semula. Bukti manual tetap terpisah dari OTP dan tidak menggantikan pembayaran/consent/otorisasi VC/sponsor atau identitas legal.
- Layanan ini **internal**, belum memiliki UI atau endpoint verifikasi publik. Pemanggil tidak boleh menerima `subjectRef`, policy, identitas admin, atau flag verified dari browser sebagai sumber tepercaya. Desain rinci dan cara konfigurasi ada di [P03-G1_OTP_DESIGN.md](P03-G1_OTP_DESIGN.md). Endpoint registrasi **tetap 503**; bukti pembayaran, consent resmi dan prasyarat lainnya tetap wajib. Migrasi hanya diuji di schema terisolasi `hepipro_p02a_test`, bukan produksi.


---

### 2A.11 Keamanan profil dan rekening member [FIX]

1. Nama pemilik akun tidak dapat diedit oleh member. Server menolak perubahan nama melalui input profil, bukan sekadar menonaktifkan field UI.
2. Form rekening **member** hanya meminta bank dan nomor rekening. Nama pemilik rekening diambil otomatis oleh server dari nama pemilik akun; input nama rekening dari pengguna tidak menjadi sumber kebenaran. Aturan ini untuk rekening member, bukan rekening resmi perusahaan tujuan pembelian PIN (§2A.8A).
3. **[FIX — pembaruan pemilik]** NIK dilengkapi dan diperiksa melalui profil **setelah registrasi**, bukan langkah tambahan atau syarat sebelum pendaftaran selesai. Sementara gunakan NIK saja: format 16 digit dan satu NIK hanya untuk satu member, dengan validasi server serta constraint unik database untuk mencegah duplikasi termasuk permintaan bersamaan. Nama orang boleh sama; nama bukan kunci unik. NIK dan nomor rekening tetap merupakan data sensitif dengan akses terbatas dan tidak dicatat dalam log.
4. Pengisian NIK tidak otomatis menjadi bukti identitas legal; penggunaan nama akun sebagai nama rekening tidak otomatis membuktikan kecocokan pemilik rekening pada bank. Kebijakan verifikasi identitas/rekening yang belum ditentukan tetap mengikuti [TBD]/[BLOCKER] existing.

**Belum ditentukan [TBD]:** prosedur koreksi nama salah, pembuktian keaslian/kepemilikan dan koreksi NIK, serta pemeriksaan kecocokan pemilik rekening pada bank. Pemeriksaan format dan duplikasi NIK bukan verifikasi identitas resmi. Tidak mewajibkan upload KTP, selfie atau e-KYC pada tahap ini dan tidak menetapkan provider atau pemblokiran transaksi baru dari asumsi.

**Implementasi NIK 9 November 2026:** profil `/dashboard/akun` menyediakan pengisian NIK pascaregistrasi melalui API session sendiri `/v1/member-profile/identity`. Migrasi tambahan `0030_member_nik` menyimpan NIK terenkripsi AES-GCM dan indeks HMAC unik, timestamp server serta audit tanpa NIK mentah. Retry identik idempotent; perubahan NIK oleh member ditolak sementara prosedur koreksi masih TBD. UI hanya membaca NIK tersamarkan dan tidak memberi label identitas terverifikasi. Tidak ada data identitas lama yang diisi otomatis. Rekening member belum diimplementasikan; nama, rekening existing, MFA, pengiriman, komisi dan gate registrasi tidak diubah.

### 2A.12 Jenis PIN, dua penggunaan, dan istilah operasional [FIX — v0.43]

- **Istilah UI:** Jenis PIN, Paket Produk, Harga & Rabat PIN, Kategori Pembeli, Dompet PIN, Beli PIN, Transfer PIN, Gunakan PIN, Registrasi Member, Repeat Order. Grup PIN, Kelompok Nilai, Grup Pembelian PIN dan Mapping Grup PIN tidak dipakai sebagai label UI. Identifier lama tetap untuk kompatibilitas; PIN produk berbeda dari Kode Login enam karakter.
- **Jenis PIN** memiliki kode, nama, nilai Rupiah, status dan paket kompatibel. Paket Produk memiliki SKU, isi, nilai dan jenis produk. Satu Jenis PIN dapat berlaku untuk beberapa paket bernilai setara; konfigurasi disimpan berversi, tanpa nilai/SKU contoh sebagai data resmi. PIN yang sudah terbit mempertahankan jenis/nilai pada saat pembelian, termasuk setelah transfer. Satu PIN hanya dapat digunakan sekali.
- **Harga & Rabat PIN** ditetapkan Superadmin berdasarkan Jenis PIN, Kategori Pembeli (Member, Stokis, Master Stokis), jumlah minimum, jumlah PIN, harga, rabat, status dan versi. Rabat hanya pada penawaran yang ditetapkan; tidak otomatis mengikuti kelipatan. Harga/rabat transaksi lama tetap sebagai snapshot. PIN baru masuk Dompet hanya setelah pembayaran perusahaan terverifikasi.
- **Registrasi Member:** PIN terbayar sah dapat digunakan calon member walau milik orang lain, tanpa izin/transfer/approval pemilik. Kode rahasia, sponsor independen dari pemilik PIN, consent, akses Email/login, transaksi atomik, idempotency dan satu order pengiriman mengikuti §2A.7B/§2A.9. Keputusan direct submission v0.41 tetap berlaku: Email pendaftar belum terverifikasi hingga kode login Email sah dipakai; tidak mengembalikan kewajiban OTP/approval calon member sebelum submit.
- **Repeat Order:** hanya member Aktif memakai PIN terbayar yang saat itu dimiliki sendiri, memilih paket RO aktif dan kompatibel, tanpa registrasi/akun/sponsor/jaringan baru. Redeem PIN tersebut sekaligus menyelesaikan pembayaran paket RO; tidak ada tagihan kedua. Satu redeem menghasilkan satu order produk dan satu detail pengiriman dengan snapshot nama, nomor kontak, alamat profil lengkap, paket dan referensi transaksi. Status Suspended ditolak; perubahan profil sesudahnya tidak mengubah snapshot lama. Pembelian/transfer PIN saja dan perubahan status pengiriman bukan peristiwa komisi.
- **Implementasi internal:** migrasi `0031_pin_types_repeat_order` menambah Jenis PIN, spesifikasi Paket Produk, kompatibilitas RO, redeem dan idempotency RO, serta memakai tabel order/pengiriman existing. `pin_type_version`/`pin_value_idr` mematok nilai PIN terbitan baru; data lama tidak diberi Jenis PIN secara otomatis. Dashboard Member menyediakan Beli PIN memakai order, rekening, upload bukti dan approval Superadmin existing, serta Gunakan PIN untuk RO. API RO dibatasi flag nonaktif secara default; produksi tidak dimigrasi atau dibuka dalam pekerjaan ini.

**Tetap [TBD]/[BLOCKER]:** daftar SKU dan nilai resmi, harga/rabat final, masa berlaku/refund, plan/kelayakan komisi resmi serta atribusi HSU RO yang belum ditetapkan. Keputusan penggunaan PIN RO tidak mengesahkan nilai atau komisi contoh.

## 3. Hal yang belum ditentukan — jangan dikarang

| ID | Keputusan terbuka | Dampak jika kosong | Penanggung jawab yang disarankan | Status |
|---|---|---|---|---|
| O-001 | Nama PT, legalitas, KBLI, NIB, izin usaha penjualan langsung | Go-live terhambat | Legal + Founder | [BLOCKER] |
| O-002 | Daftar produk/SKU fisik, sertifikasi dan hak distribusi eksklusif | Tidak boleh dianggap eligible untuk program | Product + Legal | [BLOCKER] |
| O-003 | Daftar SKU digital: barang tak berwujud, lisensi, langganan, akses, atau jasa | Kelayakan penjualan langsung dan komisi berbeda | Legal + Product | [BLOCKER] |
| O-004 | Definisi resmi marketing plan hybrid, jenis bonus dan rumus | Commission engine belum boleh diaktifkan | Founder + Finance + Legal | [BLOCKER] |
| O-005 | Sponsor dan placement | Sponsor = parent langsung; tidak ada placement terpisah | Business Owner | [FIX — D-009] |
| O-006 | Kedalaman, direct downline, koreksi sponsor | Tanpa batas; hanya admin koreksi dengan audit. Kebijakan dampak komisi [TBD] | Business Owner | [SEBAGIAN FIX] |
| O-007 | Aktivasi dengan PIN dibeli dan aturan universal/pembeli/transfer §2A.8 [FIX]; rincian kelompok paket, nominal/grup/harga/rabat final, masa aktif, refund, identitas dan legalitas [TBD] | Registrasi dan compliance; kebutuhan migrasi PIN §2A.8 | Business Owner + Legal | [BLOCKER legal/nominal] |
| O-008 | Rank, syarat kualifikasi, poin/volume, reset/carry-over, periode | Perhitungan dan jadwal | Business Owner + Finance | [TBD] |
| O-009 | Registrasi: redeem PIN terbayar sah + aktivasi + order produk dalam satu transaksi; RO: pembayaran PIN perusahaan terverifikasi menjadi bukti pembayaran paket saat PIN milik member ditebus untuk order produk sah; pengiriman bukan pemicu kedua (§24.8) | Waktu pengakuan FIX; plan aktif oleh Superadmin (§24.9), SKU Paket Produk dan aturan penyesuaian tetap gate masing-masing | Superadmin mengaktifkan plan; kelayakan produk digital dan operasional produksi tetap mengikuti gate terpisah | [FIX — v0.44] |
| O-010 | Harga ritel, biaya pokok, pajak, komponen margin, promosi | Commerce dan profitabilitas | Finance + Product | [TBD] |
| O-011 | Refund, retur, chargeback, clawback komisi | Ledger dan customer protection | Finance + Legal | [BLOCKER] |
| O-012 | Jadwal payout, minimum, penahanan, pajak, biaya transfer, rekening | Proses finance | Finance + Legal | [BLOCKER payout] |
| O-013 | Peran admin/finance/CS/leader/member beserta wewenang | Kontrol akses | Founder + Security | [TBD] |
| O-014 | Payment gateway, bank payout, courier/3PL, invoice, ERP | Integrasi | Operations + Finance | [TBD] |
| O-015 | Identitas konsumen non-member vs penjual langsung | UX dan data model | Product + Legal | [TBD] |
| O-016 | Proyeksi aktivitas: DAU, peak RPS, orders/day, peak campaigns | Sizing beban & biaya | Founder + Engineering | [BLOCKER kapasitas final] |
| O-017 | Target SLA/SLO, RPO/RTO, retensi data, lokasi hosting | Kontrak operasional | Engineering + Legal | [TBD] |
| O-018 | Ruang lingkup kanal penjualan; larangan marketplace untuk barang program penjualan langsung | Desain checkout, distribusi | Legal + Sales | [BLOCKER] |
| O-019 | Kebijakan privasi, dasar pemrosesan, verifikasi umur, KYC minimal | PDP & onboarding | Legal + Security | [BLOCKER] |
| O-020 | Pajak pada penjualan fisik/digital dan pemotongan komisi | Dokumen fiskal | Tax + Finance | [BLOCKER] |
| O-021 | Definisi Repeat Order: pembelian kedua pada level pembeli, SKU, paket, atau kategori? | Penandaan order dan eligible event | Business Owner + Product | [TBD] |
| O-022 | RO: HS flat sponsor langsung, HG Gen 1–10, HSU Matrix 5 First Order tanpa posisi baru [FIX]; nominal final, detail atribusi HSU, syarat lain, basis/cap dan tanggal efektif [TBD] | Commission Engine; **belum boleh posting ke ledger** | Founder + Finance + Legal | [SEBAGIAN FIX; BLOCKER produksi] |
| O-023 | Superadmin mengatur tarif per Paket Produk dan memilih **Simpan & Aktifkan** [FIX v0.44, §24.9]; aturan koreksi/penyesuaian histori tetap [TBD] | MFA segar, validasi tarif, versi, audit dan histori immutable | Superadmin langsung; tanpa approval Business/Finance atau referensi dokumen di form | [SEBAGIAN FIX; koreksi histori TBD] |
| O-024 | Kriteria pelanggan nonmember, SKU digital dan status akun saat beli ulang | Checkout, komisi dan compliance | Product + Legal | [TBD] |
| O-025 | Pilihan penyedia hosting, WAF, identity/MFA, secret manager, dan pemantauan | Konfigurasi keamanan & biaya | Engineering + Security | [TBD] |
| O-026 | Matriks RBAC, pemisahan tugas approval, batas transaksi, SOP break-glass | Risiko insider fraud dan penyalahgunaan admin | Founder + Finance + Security | [BLOCKER sebelum transaksi riil] |
| O-027 | Retensi audit, kebijakan backup, RPO/RTO, penanganan insiden dan pelaporan kebocoran | Pemulihan dan kepatuhan PDP | Security + Legal + Engineering | [BLOCKER go-live] |

**Aturan perubahan:** keputusan tata kelola umum menjadi `Approved` setelah memiliki *owner*, tanggal, referensi dokumen, dan penanda tangan; perubahan setelah itu memerlukan penilaian dampak dan tes regresi. Aktivasi versi plan komisi merupakan pengecualian operasional [FIX v0.44]: Superadmin dengan MFA segar langsung mengaktifkan tarif lengkap melalui §24.9 tanpa referensi atau penanda tangan tambahan.

---

## 4. Definisi produk, pengguna, dan batas sistem

### 4.1 Jenis akun [FIX KONSEP B02/B04; detail role TBD]

- **Konsumen:** membeli barang tanpa wajib menjadi penjual langsung; data dan hak konsumen terpisah.
- **Penjual langsung / member:** akun terverifikasi yang berhak mengakses jaringan setelah memenuhi syarat sah.
- **Leader:** member dengan akses laporan jaringan **sesuai otorisasi**, tidak bisa melihat PII seluruh downline secara bebas.
- **Customer Service:** menangani pesanan/keluhan terbatas.
- **Operations/Fulfillment:** stok, pengiriman, lisensi atau entitlement.
- **Finance Maker:** mengusulkan koreksi dan batch payout.
- **Finance Approver:** menyetujui tindakan finance secara terpisah.
- **Compliance/Auditor:** akses bukti, kebijakan, dan log audit read-only.
- **Superadmin:** manajemen sistem terbatas; **tidak boleh** langsung mengganti saldo/komisi tanpa proses persetujuan.

### 4.2 Domain bisnis terpisah

1. **Identity** = akun login, autentikasi, identitas diverifikasi, persetujuan.
2. **Membership** = status penjual langsung, persetujuan kode etik, masa aktif.
3. **Genealogy** = satu hubungan sponsor langsung; tidak menggunakan placement tree terpisah.
4. **Catalog/Pricing** = produk, SKU, klasifikasi, status izin, harga, pajak.
5. **Commerce** = cart, order, invoice, order line, pembayaran.
6. **Fulfillment** = inventory/shipment untuk fisik; entitlement/delivery untuk digital.
7. **Commission** = evaluasi eligibility transaksi & aturan versi resmi.
8. **Ledger** = jurnal kewajiban komisi dan mutasi akuntansi, **bukan dompet elektronik**.
9. **Payout** = permintaan/approval/eksekusi/reconciliation transfer.
10. **Trust/Compliance/Reporting** = audit, antifraud, laporan, data privacy.

### 4.3 Yang tidak menjadi asumsi MVP

- Multi-perusahaan/multi-tenant, multi-negara, crypto, blockchain, token/coin, e-money, deposit member, investasi, penghimpunan dana, saham, lending, crowdfunding.
- Unlimited level, auto-spillover, matching bonus, pairing bonus, fast-start bonus, rank infinity, dan reward tunai otomatis: **semuanya [TBD]**, bukan fitur bawaan.
- Marketplace umum, penjualan bebas langsung oleh PT di luar jaringan untuk SKU yang dikategorikan sebagai penjualan langsung: memerlukan evaluasi hukum.
- Komisi dari pendaftaran atau iuran perekrutan: **tidak dijadikan fitur**.

---

## 5. Gerbang hukum dan kepatuhan Indonesia — [GATE L0]

> **Perhatian:** bagian ini adalah checklist desain awal, **bukan opini/izin hukum**. Pengacara/perizinan perdagangan dan konsultan pajak harus mengesahkan klasifikasi SKU serta kanal penjualan sebelum produksi.

| Bidang | Pemeriksaan awal (per 6 Nov 2026) | Konsekuensi pada desain | Bukti sign-off |
|---|---|---|---|
| Penjualan langsung | **PP 29/2021 sebagaimana diubah PP 3/2026**: perusahaan perlu memenuhi kriteria hak distribusi eksklusif barang, program pemasaran, kode etik, jaringan dan penjualan barang kepada konsumen. | Master produk, dokumen hak distribusi, marketing plan & kode etik wajib tersedia. | Pendapat legal, dokumen merek/perjanjian, izin usaha. |
| Marketing plan | PP 3/2026 Pasal 43 memuat informasi minimal program pemasaran: barang, jenis plan, biaya registrasi, alat bantu, alur penjualan, formula/rupiah, simulasi, syarat bonus, jadwal pembayaran. | Jangan membuat formula bonus tanpa dokumen lengkap, berbahasa Indonesia. | Marketing plan versi disetujui + test vectors. |
| Anti-piramida | PP 3/2026 Pasal 51A antara lain melarang komisi dari perekrutan/iuran serta dari program bukan hasil penjualan barang. | Commission engine hanya menerima transaksi barang yang dinyatakan eligible lewat gate legal; proses perekrutan tidak menimbulkan bonus. | Legal review komponen bonus + sumber perhitungan. |
| Digital vs jasa | PP 3/2026 Pasal 54 melarang jasa dipasarkan melalui penjualan langsung; melarang kategori barang tertentu, termasuk yang tidak dapat dialihkan kepemilikannya. Definisi barang mencakup yang tidak berwujud, **namun tidak berarti semua produk digital otomatis boleh**. | Setiap SKU digital harus ditelaah: apakah barang tidak berwujud yang memenuhi ketentuan, lisensi tidak dapat dialihkan, jasa/akses/berlangganan, atau kategori lain. **Default `commission_eligibility = blocked_pending_legal`**. | Memo klasifikasi SKU satu per satu. |
| Saluran distribusi | PP 3/2026 Pasal 51 memuat larangan saluran distribusi tidak langsung dan online marketplace untuk barang yang tercantum pada izin penjualan langsung; juga melarang penjualan langsung ke konsumen tanpa jaringan penjual langsung. | Jalur order, attribution, toko online, katalog publik, dan fulfillment harus ditinjau; jangan berasumsi boleh menjual di marketplace eksternal. | Peta kanal penjualan & persetujuan legal. |
| PMSE | **PP 80/2019** dan **Permendag 19/2026** (berlaku 8 Juni 2026; menggantikan Permendag 31/2023) relevan terhadap aktivitas perdagangan elektronik, sesuai model yang sebenarnya. | Dokumen transaksi elektronik, iklan, informasi penjual/produk, tata kelola checkout/keluhan. | Matriks perizinan PMSE. |
| PSE Privat | Panduan Komdigi: layanan perdagangan, transaksi keuangan, konten digital berbayar, pemrosesan data pribadi termasuk kriteria wajib daftar PSE Privat bila memenuhi syarat. | Rencana pendaftaran melalui OSS/PB-UMKU, inventaris sistem dan pemrosesan data. | Tanda daftar/hasil evaluasi resmi. |
| Pelindungan data | **UU 27/2022** tentang Pelindungan Data Pribadi. | Dasar hukum pemrosesan, notice, minimisasi data, hak subjek, vendor contracts, retention/deletion, incident response. | Privacy assessment, kebijakan & kontrol. |
| Payment/payout | Gunakan penyedia pembayaran/transfer berizin; pencatatan komisi perusahaan **tidak otomatis** boleh beroperasi sebagai uang elektronik/simpanan konsumen. | Komisi payable ledger ≠ e-wallet. Hindari top-up dan transfer saldo antarmember sampai dikaji. | Perjanjian penyedia pembayaran, legal review. |
| Pajak & konsumen | Klasifikasi pajak menurut jenis transaksi/subjek; hak konsumen, pengembalian produk, tanda bukti transaksi dan aturan produk khusus. | Invoice, tax lines, withholding records, refund & dispute case. | Tax memo, kebijakan retur, bukti izin produk. |

**Status kritis [BLOCKER]:** PIN pendaftaran berbayar **belum lolos legal review**, dan tidak boleh otomatis menghasilkan komisi jaringan. Keputusan "campuran fisik dan digital" tidak otomatis berarti kedua jenis produk dapat dimasukkan sebagai dasar komisi MLM. Sampai hasil legal tertulis tersedia, **jangan membayar komisi atas produk digital**. Bahkan untuk barang fisik, aktifkan komisi hanya untuk SKU dan alur penjualan yang lolos pemeriksaan.

**Sumber primer untuk verifikasi:**

1. PP No. 3 Tahun 2026, naskah resmi: https://peraturan.go.id/files/pp-no-3-tahun-2026.pdf
2. Metadata status PP No. 3 Tahun 2026: https://peraturan.bpk.go.id/Details/343972/pp-no-3-tahun-2026
3. PP No. 80 Tahun 2019 (PMSE): https://jdih.kemendag.go.id/peraturan/peraturan-pemerintah-nomor-80-tahun-2019-tentang-perdagangan-melalui-sistem-elektronik
4. Permendag No. 19 Tahun 2026: https://peraturan.bpk.go.id/Details/351720/permendag-no-19-tahun-2026
5. Kriteria PSE Privat, Komdigi: https://pse.komdigi.go.id/panduan/kriteria-pendaftaran-pse-lingkup-privat
6. UU No. 27 Tahun 2022, naskah resmi: https://peraturan.go.id/files/Salinan%2BUU%2BNomor%2B27%2BTahun%2B2022.pdf

---

## 6. Kebutuhan fungsional dan prioritas

| ID | Modul | Kebutuhan | MVP |
|---|---|---|---|
| FR-001 | Identity | Registrasi, verifikasi kontak, login/logout, session revoke, reset password, MFA sesuai kebijakan §11.8 | P0 |
| FR-002 | Membership | Status calon/member, validasi umur/kecakapan, deduplikasi identitas sesuai kebijakan, persetujuan kode etik versi tertentu | P0 |
| FR-003 | Genealogy | Sponsor immutable by default; deteksi cycle; pencatatan relasi, perubahan sponsor hanya via koreksi admin ter-audit | P0 |
| FR-004 | Genealogy | Sponsor otomatis menjadi parent langsung, tanpa placement manual; pemeriksaan sponsor Aktif | P0 |
| FR-005 | Catalog | SKU fisik/digital, harga, pajak, hak distribusi/izin, status eligibility komisi per SKU dan versi kebijakan | P0 |
| FR-006 | Order | Order immutable snapshot, line items, diskon, invoice, referral attribution, status state machine | P0 |
| FR-007 | Payment | Gateway integration, signed webhook, idempotency, rekonsiliasi, chargeback/refund | P0 |
| FR-008 | Physical fulfillment | Reservasi stok, stok masuk/keluar, shipment, status kurir; minimal integrasi/manual-operasional tercatat | P0 jika ada barang fisik |
| FR-009 | Digital fulfillment | Entitlement, penyerahan file/lisensi/kode, audit akses, revoke/refund; **hanya SKU yang lolos legal** | P0 jika digital diluncurkan |
| FR-010 | Commission | Simulasi terhadap marketing plan yang disetujui; input dari penjualan barang eligible; snapshot aturan | P0 dengan legal sign-off |
| FR-011 | Commission | Batch calculation dengan trace, idempotency, status review/approval, reversal | P0 dengan legal sign-off |
| FR-012 | Finance | Double-entry ledger, immutable journal, saldo komisi payable derived | P0 |
| FR-013 | Payout | Pengajuan, verifikasi rekening, maker-checker, bank provider, audit, reconciliation | P0 untuk pilot berbayar |
| FR-014 | Refund | Retur fisik/pembatalan digital sesuai kebijakan; financial and commission reversals | P0 |
| FR-015 | Admin | RBAC granular, audit log, approval queue, review produk/komisi, pencarian dan ekspor terbatas | P0 |
| FR-016 | Member | Dashboard akun, pesanan, jaringan scoped, komisi dengan detail sumber & status | P0 |
| FR-017 | Customer support | Tiket keluhan dan sengketa, bukti aktivitas, SLA | P1 (minimal kanal/manual wajib) |
| FR-018 | Analytics | KPI penjualan, pelanggan, active sellers, transaksi, liabilitas, refund, payout, fraud alerts | P1 |
| FR-019 | Notification | Transaksi, status produk, komisi, transfer dan keamanan; opt-in & suppression | P1 |
| FR-020 | Fraud prevention | Deteksi duplikat identitas, anomali order/refund, akun/akun bank berisiko, abuse rate | P0 dasar, P1 lanjutan |
| FR-021 | Privacy | Consent/notice evidence, export/erasure workflow subject to retention law, access audit | P0 |
| FR-022 | Bulk operation | Bulk import member/order dari sistem lama dengan dry-run, checksum, retry, reconciliation | P2 jika migrasi diperlukan |
| FR-023 | PIN | Pembelian PIN, verifikasi pembayaran, penerbitan PIN unik, pencarian status | P0; penerbitan produksi menunggu legal gate |
| FR-024 | PIN | Redemption atomik satu PIN satu member; penolakan replay/duplikasi | P0 |
| FR-025 | Registration | Daftar mandiri/oleh upline, sponsor default Superadmin, status Aktif otomatis usai redeem sah | P0 |
| FR-026 | Admin | Pengaturan sponsor default versi/audit; koreksi sponsor kasus terbukti melalui approval | P0 |
| FR-027 | Repeat Order | Tombol Beli Lagi, checkout order baru, histori pembelian ulang, pengelompokan order | P0 untuk perdagangan; penentuan repeat [TBD] |
| FR-028 | Repeat Order Commission | Aturan komisi repeat yang dapat dikonfigurasi dengan versi/tanggal efektif, audit, approval dan simulasi | P0 desain; **perhitungan produksi menunggu legal+finance sign-off** |
| FR-029 | Repeat Order | Penanganan retry/webhook, refund/reversal dan rekonsiliasi per order item | P0 |

### Aturan acceptance contoh

- Registrasi yang meminta satu identitas untuk dua akun member aktif ditangani sesuai kebijakan tertulis, bukan bebas membuat dua posisi jaringan.
- Pembayaran order yang menerima webhook yang sama 20 kali hanya menghasilkan **satu** konfirmasi pembayaran/jurnal untuk satu event bisnis.
- Jaringan 1 juta member dapat dipaginasi dan dicari dengan scope; **bukan** memuat satu juta node dalam browser.
- Satu order memiliki campuran SKU fisik/digital; eligibility komisi dihitung **per line** berdasarkan klasifikasi dan aturan efektif pada saat transaksi, bukan total order secara otomatis.
- Refund parsial tidak menghapus jurnal lama: dibuat jurnal pembalik dan koreksi komisi dari event asli.
- Repeat Order menghasilkan **order ID baru** dan tidak meminta PIN pendaftaran baru; retry checkout/webhook tidak menciptakan order/komisi ganda.
- Perubahan tarif/rule Repeat Order versi baru tidak mengubah transaksi lampau. Jika komisi belum disahkan, order tetap selesai tanpa posting komisi.
- Member hanya boleh melihat informasi downline yang ditentukan oleh kebijakan otorisasi; data pribadi tidak terbuka hanya karena ada hubungan sponsor.

---

## 7. Arsitektur yang disarankan

### 7.1 Prinsip pilihan

**[FIX A01] Modular monolith dengan worker terpisah; mekanisme queue spesifik masih [USULAN A05].** Satu backend dapat menjaga transaksi dan konsistensi inti saat domain belum stabil. Proses berat seperti kalkulasi komisi, laporan, notifikasi, dan pembentukan read model berjalan asinkron. Jika hasil benchmark menunjukkan bottleneck, pisahkan layanan spesifik berdasarkan batas domain, bukan memecah semua menjadi microservices sejak hari pertama.

### 7.2 Diagram konteks

```mermaid
flowchart TB
  U[Member / Konsumen / Leader] --> CDN[CDN + WAF + Rate Limit]
  A[Admin / Finance / Auditor] --> CDN
  CDN --> WEB[Next.js Web]
  WEB --> API[NestJS API - Modular Monolith]
  API --> AUTH[Identity & Authorization]
  API --> CORE[Membership + Genealogy + Commerce]
  API --> FIN[Commission + Ledger + Payout]
  API --> FUL[Fulfillment + Compliance]
  CORE --> DB[(PostgreSQL - Source of Truth)]
  FIN --> DB
  FUL --> DB
  API -. opsional A05 belum FIX .-> CACHE[(Redis Cache / BullMQ)]
  DB --> OUTBOX[Transactional Outbox]
  OUTBOX --> QUEUE[Durable Job / Event Queue]
  QUEUE --> WORKER[Commission / Projection / Notification Workers]
  WORKER --> DB
  WORKER --> EXT[Payment / Bank / Courier / Digital Delivery Providers]
  API --> OBS[Logs + Metrics + Tracing + Audit]
  WORKER --> OBS
```

**Catatan queue [A05 masih USULAN]:** Redis/BullMQ dapat dipakai untuk job dengan retry, tetapi event keuangan harus bersumber dari transaksi database dan *transactional outbox*. Jangan menjadikan Redis sebagai satu-satunya sumber bukti event finansial. Pola konsumsi *at-least-once* + idempotent handler wajib.

### 7.3 Tech stack [FIX A02–A04; A05 USULAN; komponen lainnya TBD]

| Lapisan | Kandidat | Pertimbangan |
|---|---|---|
| Web [FIX A03] | Next.js + TypeScript + Tailwind | SSR/SPA terukur; akses member/admin terpisah |
| API [FIX A04] | NestJS + TypeScript | Struktur modul kuat, validasi, testing |
| Data transaksi [FIX A02] | PostgreSQL | Constraint, ACID, index, partition bila terukur |
| Cache / jobs [USULAN A05] | Redis + BullMQ / setara | Rate limiting, cache, asynchronous work; durable source di DB |
| Object storage | S3-compatible | Bukti produk, dokumen, file digital, signed URL |
| Search | PostgreSQL indexes terlebih dulu; search engine jika benchmark butuh | Hindari layanan tambahan prematur |
| Infra | Docker + managed DB + private network + CDN/WAF | Operasi lebih sederhana; IaC disarankan |
| Observability | OpenTelemetry + metrics/alerts/log aggregation | Korelasi flow order/commission/payout |
| Secrets | Managed secret vault/KMS | Rotasi dan enkripsi data sensitif |
| CI/CD | GitHub Actions/setara + migrations + rollback | Release terkontrol |

### 7.4 Prinsip konsistensi

- **Strong consistency** untuk penetapan sponsor, penebusan PIN, aktivasi member, stok reservasi, status pembayaran yang diakui, jurnal ledger dan approval payout.
- **Eventual consistency** diperbolehkan untuk counter jaringan, dashboard ringkasan, pencarian dan notifikasi; tampilkan waktu penyegaran jika tertunda.
- Perubahan logika komisi harus memakai **versi efektif**, tidak memodifikasi hasil historis diam-diam.
- Semua proses finansial memakai *idempotency key* dan transaksi database.
- Tidak menganggap menjalankan worker dua kali sebagai sesuatu yang mustahil.

---

## 8. Desain domain dan ERD konseptual

### 8.1 Entitas inti

| Domain | Tabel awal (usulan) | Constraint penting |
|---|---|---|
| Identity | `users`, `identities`, `auth_sessions`, `consent_records` | Unique normalized login; encrypted sensitive identity |
| Member | `members`, `member_status_history`, `member_agreements` | Status & agreement version; dedupe legal identity sesuai kebijakan |
| Genealogy | `sponsor_edges`, `genealogy_changes`, `genealogy_ancestors` | Unique child sponsor; no cycle; correction admin dengan audit; ancestor indexes |
| PIN | `voucher_products`, `voucher_orders`, `vouchers`, `voucher_redemptions` | Token hash + unique redemption, payment confirmed, atomic transaction, audit |
| Catalog | `products`, `skus`, `sku_legal_reviews`, `prices`, `inventory_lots` | SKU type, eligibility status with legal review/validity |
| Commerce | `orders`, `order_items`, `payments`, `payment_events`, `refunds`, `shipments`, `digital_entitlements` | Immutable order line snapshots; order classification first/repeat ditetapkan server; unique provider transaction IDs |
| Commission | `marketing_plan_versions`, `commission_rules`, `repeat_order_commission_configs`, `commission_runs`, `commission_run_items`, `commission_allocations`, `commission_reversals` | Rule snapshots, effective date, audit/approval; unique source+beneficiary+rule+period+event type |
| Finance | `ledger_accounts`, `journal_entries`, `journal_lines`, `payout_requests`, `payout_transfers`, `reconciliations` | Balanced double entry; no DELETE/UPDATE posted journal |
| Governance | `audit_logs`, `approval_requests`, `risk_flags`, `outbox_events`, `integration_inbox`, `decision_records` | Actor/timestamp/reason/trace_id; immutable security audit trail |

### 8.2 Diagram inti (disederhanakan)

```mermaid
erDiagram
  USERS ||--o| MEMBERS : represents
  MEMBERS ||--o{ SPONSOR_EDGES : sponsors
  MEMBERS ||--o{ ORDERS : sells_or_buys
  ORDERS ||--|{ ORDER_ITEMS : contains
  SKUS ||--o{ ORDER_ITEMS : sold_as
  ORDERS ||--o{ PAYMENTS : paid_by
  ORDER_ITEMS ||--o{ COMMISSION_ALLOCATIONS : source
  MARKETING_PLAN_VERSIONS ||--o{ COMMISSION_RUNS : governs
  COMMISSION_RUNS ||--o{ COMMISSION_ALLOCATIONS : produces
  MEMBERS ||--o{ COMMISSION_ALLOCATIONS : receives
  COMMISSION_ALLOCATIONS ||--o{ JOURNAL_ENTRIES : recognized_as
  JOURNAL_ENTRIES ||--|{ JOURNAL_LINES : balanced_by
  MEMBERS ||--o{ PAYOUT_REQUESTS : requests
  PAYOUT_REQUESTS ||--o{ PAYOUT_TRANSFERS : executes
  MEMBERS {
    uuid id PK
    uuid user_id FK
    string status
    datetime joined_at
  }
  SPONSOR_EDGES {
    uuid child_member_id FK
    uuid sponsor_member_id FK
    datetime effective_at
  }
  ORDERS {
    uuid id PK
    uuid member_id FK
    string status
    bigint gross_idr
  }
  ORDER_ITEMS {
    uuid id PK
    uuid order_id FK
    uuid sku_id FK
    bigint line_total_idr
    string product_type_snapshot
  }
  COMMISSION_ALLOCATIONS {
    uuid id PK
    uuid order_item_id FK
    uuid beneficiary_member_id FK
    uuid plan_version_id FK
    bigint commission_idr
  }
  JOURNAL_ENTRIES {
    uuid id PK
    string source_type
    uuid source_id
    datetime posted_at
  }
  JOURNAL_LINES {
    uuid id PK
    uuid entry_id FK
    uuid account_id FK
    bigint debit_idr
    bigint credit_idr
  }
```

> ERD ini konsep, bukan migration siap jalan. Penentuan tipe id, sequence, index, partition, dan penanganan customer non-member dilakukan pada detailed design. Untuk skema superbesar, jangan menjalankan recursive tree query tanpa batas di setiap request.

### 8.3 Strategi genealogy berskala besar

1. **Sponsor relation adalah satu-satunya parent jaringan** [FIX]. Tidak ada placement tree terpisah.
2. Deduplikasi identitas member secara legal dan privacy-preserving; catat sumber pendaftaran serta bukti persetujuan.
3. Gunakan `member_id` stabil; pembacaan pohon memakai **pagination/cursor**, kedalaman maksimum per request, dan filter yang diizinkan.
4. Untuk ancestor lookup, pertimbangkan closure table atau materialized ancestor read model. Pilih berdasarkan benchmark dan update frequency; jangan memelihara seluruh daftar keturunan tanpa menghitung kompleksitasnya.
5. Indeks minimal diuji untuk `(sponsor_id, member_id)`, `(child_member_id)`, `(ancestor_id, depth, descendant_id)`, status dan tanggal pendaftaran.
6. Dalam proses join, transaksi dan constraint unik harus menjamin pembuatan sponsor edge dan redemption PIN atomik saat traffic bersamaan.
7. Reparenting/pindah sponsor **bukan operasi CRUD biasa**: workflow approval, validasi impact, immutable audit dan rekalkulasi hanya sesuai kebijakan legal/finance.
8. Dashboard statistik besar menggunakan precomputed counters/read models dengan penanda *last updated* dan mekanisme rebuild/reconcile.

### 8.4 Order fisik vs digital

Status operasional pengiriman paket dari redeem PIN mengikuti §2A.9. Alur pembayaran/penjualan di bawah tetap dipertahankan; pemetaan teknis ke status pengiriman memerlukan rancangan tersendiri dan tidak menetapkan ulang kriteria komisi.

- **Fisik:** `created -> payment_pending -> paid -> stock_reserved -> packed -> shipped -> delivered`, ditambah `cancel/refund/return` sesuai transisi resmi.
- **Digital:** `created -> payment_pending -> paid -> entitlement_pending -> fulfilled`, dengan akses/revoke/refund. **Tidak otomatis eligible komisi.**
- Mixed basket memiliki fulfillment terpisah **per order item**, bukan status tunggal yang menyebabkan digital dianggap terkirim ketika barang fisik belum dikirim.
- Commission source adalah **order item eligible** beserta status yang ditentukan marketing plan dan legal; hindari memakai total pesanan campuran tanpa filter.
- Semua harga/pajak/atribusi/klasifikasi pada order dibuat sebagai snapshot, agar histori tidak berubah saat katalog diperbarui.
- **Repeat Order** memakai jalur order, pembayaran, fulfillment dan refund yang **sama**. Simpan klasifikasi order (`first`/`repeat`) serta dasar klasifikasinya pada server; aturan definisi repeat masih [TBD].

---

## 9. Desain Commission Engine — TANPA mengarang formula

### 9.1 Komponen yang boleh dibangun dulu

1. **Plan registry:** `plan_id`, `version`, `effective_from/to`, approvers, document hash, status (`draft/approved/retired`).
2. **Input adapter:** hanya mengambil `eligible_sale_event` dari transaksi valid, approved SKU, dan sumber penjualan yang diperbolehkan.
3. **Qualification snapshots:** menyimpan rank/status/periode/jaringan pada saat evaluasi, setelah aturan resmi ditetapkan.
4. **Simulation sandbox:** menerima contoh jaringan + order + aturan **dari dokumen resmi** dan mengembalikan rincian hitungan (belum boleh produksi sebelum rule disetujui).
5. **Deterministic calculation run:** ID, rentang periode, hash input, versi aturan, hasil rincian, status review dan approval.
6. **Attribution/reversal:** tiap alokasi terhubung ke order line, beneficiary, rule version, sumber peristiwa, dan reversal bila batal.
7. **Finance posting:** hanya komisi approved diposting ke jurnal kewajiban; jangan langsung menambah kolom `wallet_balance`.
8. **Repeat Order rule registry:** aturan repeat dikonfigurasi dan disetujui sebagai versi efektif; mendukung override per SKU/kategori **jika ditetapkan**. Ke-12 field nominal per Paket RO bernilai awal Rp0/nonaktif (§24.7), tanpa tarif positif default; order tanpa aturan resmi tetap non-accrual.

### 9.2 Data contract contoh (bukan formula bonus)

```json
{
  "event_id": "uuid",
  "event_type": "sale.eligible.confirmed",
  "order_id": "uuid",
  "order_item_id": "uuid",
  "seller_member_id": "uuid",
  "sku_id": "uuid",
  "product_type": "physical_or_reviewed_digital",
  "legal_review_id": "uuid",
  "eligible_amount_idr": 0,
  "recognized_at": "ISO-8601",
  "idempotency_key": "unique-business-key"
}
```

`eligible_amount_idr: 0` di sini **hanya placeholder skema**, bukan tarif/persentase bonus. Definisi basis komisi **[TBD]**.

### 9.3 Daftar keputusan kompensasi yang harus diisi sebelum engine produksi

- Rancangan komponen hybrid HS, HG, dan HSU tercatat di §24; gunakan sponsor tree tunggal [FIX]. Persetujuan final marketing plan dan parameter yang belum diputuskan tetap [TBD].
- Jenis komisi yang sah dan **berasal dari penjualan barang** mana?
- Rumus masing-masing bonus, variabel, pembulatan, cap, maksimum liability, budget/margin, pajak.
- Level/kedalaman, volume pribadi/jaringan, rank, syarat aktif, carry-over, periode, cut-off, timezone.
- Waktu pengakuan telah FIX pada O-009 (§24.8). Kelayakan SKU/plan resmi serta dampak retur, chargeback atau perubahan status pada penyesuaian komisi tetap memerlukan aturan yang disahkan.
- **Repeat Order:** 12 field nominal Rupiah per Paket RO dan nilai awal Rp0 telah ditetapkan di §24.7. HS flat ke sponsor langsung; HG maksimal Gen 1–10; HSU memakai Matrix 5 First Order yang sudah terbentuk, hanya pemilik matrix Qualified, tanpa posisi baru. Definisi teknis order ulang, SKU yang memenuhi syarat, nominal final, detail atribusi HSU RO, syarat kelayakan lain dan sumber margin tetap **[TBD]**. Alur satu tombol Superadmin untuk plan berlaku menurut §24.9.
- Apakah perhitungan komisi direvisi retroaktif ketika marketing plan berganti? Default: **tidak**, kecuali ketentuan resmi dan prosedur koreksi ditetapkan.

### 9.4 Invarian wajib

- Tidak ada komisi dari `member_registered` atau `registration_fee_paid`.
- Tidak ada komisi tanpa penjualan barang yang terbukti sah/eligible menurut penilaian legal dan plan resmi.
- Satu sumber event tidak menghasilkan alokasi duplikat akibat retry.
- Alokasi yang diposting tidak dihapus; pembatalan memakai reversal.
- Total alokasi dan total jurnal harus dapat direkonsiliasi per run/order/period.
- Simulasi pada input dan rule version identik menghasilkan output identik.

---

## 10. Finance, ledger, dan payout

### 10.1 Model finansial

- **Double-entry ledger**, nilai IDR integer, satu posting terdiri atas minimal dua journal lines dan total debit = kredit.
- Ledger mengakui **kewajiban komisi perusahaan**, bukan menyediakan saldo uang elektronik yang dapat dibelanjakan, di-top-up, atau ditransfer antarmember.
- `commission_pending`, `commission_approved`, `payout_reserved`, `payout_settled`, `reversal/adjustment` adalah status operasional; jurnal akuntansinya ditentukan finance.
- Jangan mengubah nominal jurnal yang sudah posted, dan jangan mengandalkan update langsung saldo member.
- Payout wajib maker-checker, rekening terverifikasi, provider idempotency key, status transfer asinkron, penanganan gagal/timeout/unknown, dan rekonsiliasi bank.

### 10.2 State machine payout [USULAN — kondisi nominal tetap TBD]

```text
requested -> validating -> awaiting_approval -> approved -> submitted
          -> settled
          -> failed_retryable / failed_final / disputed
requested / awaiting_approval -> rejected / cancelled
```

`submitted` **bukan** berarti uang sudah diterima. `settled` hanya setelah konfirmasi yang dapat direkonsiliasi. Pada status tidak pasti, **jangan** membuat transfer baru dengan key berbeda sebelum investigasi.

---

## 11. Security & Anti-Fraud Plan — [FIX D01–D07; detail implementasi TBD]

**Tujuan [FIX]:** lindungi dari bug, serangan eksternal, manipulasi jaringan/voucher/komisi/pembayaran, penyalahgunaan admin, dan hilangnya data. **Tidak ada klaim 100% anti-hacker**; risiko dikurangi melalui pencegahan, deteksi, respons, dan verifikasi berkala. Semua kontrol penting harus dibangun **sebelum** memproses uang atau data pribadi asli.

### 11.1 Peta ancaman → kontrol minimum

| Risiko | Kontrol wajib yang direncanakan | Prioritas | Bukti lulus |
|---|---|---|---|
| Bug mengubah status akun/uang | Validation, unit/integration/regression, state-machine tests, DB constraints, transaction | P0 | Test status, data integrity dan jalur gagal lulus |
| Login dibobol/brute force | Password hash kuat (Argon2id atau ekuivalen yang dikaji), MFA Superadmin/Finance, MFA opsional Member/Stokis/Master Stokis/Admin sesuai §11.8, rate limit, deteksi login anomali | P0 | Tes brute force, MFA bypass, reset password dan session invalidation |
| Member membaca data member lain | Deny-by-default; RBAC/record ownership pada **setiap** API/query, bukan sekadar tombol disembunyikan | P0 | Horizontal/vertical authorization tests lulus |
| PIN ditebak/dicuri/dipakai ganda | Token PIN acak berentropi tinggi, verifier hash, tidak dicatat mentah; validasi pembayaran dan unique redemption dalam satu DB transaction | P0 | 100 request paralel terhadap satu PIN menghasilkan paling banyak 1 redemption |
| Sponsor default / upline dimanipulasi | Sponsor ditentukan server; konfigurasi default hanya Superadmin; koreksi sponsor melalui workflow beralasan, bukti, dan audit | P0 | Request palsu sponsor/placement ditolak; audit dapat ditelusuri |
| Manipulasi nominal/komisi repeat | Jangan percaya `price`, `commission`, `rank`, `sponsor_id`, `is_repeat` dari browser; server ambil harga dan versi aturan yang sudah diapprove | P0 | Tamper request tidak mengubah hitungan atau histori |
| Admin menyalahgunakan wewenang | Least privilege, MFA/step-up auth, maker-checker untuk aksi sensitif, audit append-only, alert atas perubahan berisiko | P0 | Maker tidak bisa menyetujui sendiri; audit tak bisa diedit lewat UI |
| Webhook payment palsu/berulang | Verifikasi signature sesuai provider, cek sumber event dan status sah, inbox deduplication dan idempotency | P0 | Event palsu ditolak, duplikat tidak menghasilkan paid/komisi ganda |
| Transfer payout ganda | Unique idempotency key, status `unknown` tidak di-retry sembarangan, rekening tervalidasi, rekonsiliasi provider | P0 | Timeout & callback ganda menghasilkan paling banyak 1 transfer sah |
| SQL injection / XSS / CSRF / SSRF / upload berbahaya | Query terparameterisasi, output encoding, validasi request, CSRF defense sesuai session, URL allowlist, upload isolation | P0 | Tes otomatis + pemeriksaan keamanan staging |
| Paket/dependensi berbahaya atau secret bocor | Lockfile, dependency/SCA scan, secret scan di CI, secret manager, rotasi, akses minimal | P0 | Pipeline gagal jika temuan kritis atau kunci tercecer |
| Kebocoran PII/rekening | Enkripsi HTTPS/TLS & backup, field-level protection, minimisasi data, masking, audit ekspor, retensi sesuai kebijakan | P0 | Tes akses/ekspor data dan kebijakan log lulus |
| Serangan traffic / downtime / kehilangan data | WAF/rate limit, queue backpressure, monitoring, backup terenkripsi, **uji restore** rutin, runbook insiden | P0 | Restore drill, alert test, dan load test dengan hasil terdokumentasi |
| Fraud yang sulit dideteksi | Risk flags, monitoring pola redemption/refund/rekening/komisi, manual review; tidak memblokir otomatis tanpa aturan | P1 | Simulasi pola anomali memunculkan alert/antrean review |

### 11.2 Security rules yang harus ditaati Codex

1. **Backend adalah sumber kebenaran.** Browser tidak boleh menentukan sponsor, harga, aktivasi, kelayakan SKU, komisi, payout, atau hak akses.
2. **Semua operasi sensitif memakai transaksi DB dan constraint unik.** Kegagalan di tengah proses harus rollback bersih; retry menggunakan idempotency key.
3. **Keamanan level object:** `GET /members/{id}`, order, PIN, ledger, payout, dan genealogy memeriksa siapa peminta + hak pada record tersebut (antisipasi IDOR/BOLA).
4. **Anti-fraud keuangan:** jangan edit saldo atau jurnal posted; reversal = transaksi baru yang diaudit; komisi tanpa formula legal approved tidak dihitung.
5. **Anti-manipulasi PIN:** kode PIN bukan `HPxxx`; kode PIN rahasia, sekali pakai; tampilkan hanya kepada pihak berhak dan jangan mengembalikan token mentah ke log/error.
6. **Role sensitif:** MFA Superadmin/Finance; otorisasi ulang sebelum ubah sponsor default, rekening, plan komisi, payout, dan koreksi genealogy.
7. **Rahasia:** kredensial payment gateway/DB/SMTP, API key, dan password **tidak** ditulis di repository, frontend, screenshot, log, atau file yang dibagikan.
8. **Security logging:** catat actor, aksi, target, waktu, alasan, hasil, versi perubahan, correlation ID; minimalkan PII; arsip log dengan proteksi dari perubahan/penghapusan oleh pelaku yang diaudit.
9. **Secure defaults:** permission ditolak kecuali jelas diizinkan; konfigurasi debug off di produksi, security headers, cookie aman, CORS ketat, TLS, least privilege database.
10. **Perubahan kecil dan dapat dites:** jangan menambah framework keamanan yang tidak perlu; gunakan dukungan native framework/library yang terawat, dan review ancaman setiap fitur baru.

### 11.3 Implementasi bertahap (urut kerja — jangan loncat)

| Tahap | Dikerjakan | Hasil yang wajib dicek | Gate |
|---|---|---|---|
| S0 — Desain keamanan | Founder setujui risk tolerance; engineer buat role matrix, daftar data sensitif, diagram alur uang, threat model | Semua jalur PIN → aktivasi → order → komisi → payout tertulis; owner jelas | Sebelum coding fitur uang |
| S1 — Fondasi proyek | Codex/developer pasang type-check, lint, unit test runner, CI, secret/dependency scanning, pengaturan environment aman | Pull request gagal jika test/lint/secret scan bermasalah | Sebelum merge ke branch utama |
| S2 — Auth dan authorization | Backend enforce ownership, role matrix, MFA sesuai §11.8, session security, rate limit | Tes akses antar-member, antar-role, dan login abuse lulus | Sebelum anggota asli masuk |
| S3 — Anti-manipulasi bisnis | DB transaction/unique constraint, PIN redeem atomic, sponsor server-side, payment verified, config komisi versioned, maker-checker | Semua skenario konkurensi/forged request/refund/retry lulus | Sebelum transaksi riil |
| S4 — Monitoring dan recovery | Structured audit, alert, encrypted backup, restore test, incident runbook, release rollback | Bukti log, alert test, restore drill, prosedur tanggap insiden | Sebelum pilot berbayar |
| S5 — Audit eksternal dan scale | Review kode, DAST staging, pentest independen, synthetic load test 1M+ member, perbaiki temuan | Tidak ada temuan Critical/High yang belum ditangani atau ditetapkan NO-GO | Sebelum ekspansi/produksi penuh |

### 11.4 Pipeline coding aman (minimal tapi wajib)

- **Setiap perubahan kode:** formatter/linter, TypeScript strict check, unit test, integration test yang relevan, secret scan dan dependency vulnerability scan; review perubahan sensitif.
- **Saat PR menyentuh auth/finance/voucher/sponsor:** tambah negative/security tests dan skenario paralel/retry. CI tidak otomatis membuktikan sistem aman.
- **Sebelum staging → produksi:** migration test, rollback plan, backup yang bisa dipulihkan, permission check, log redaction, DAST, review konfigurasi lingkungan dan pentest independen untuk layanan finansial.
- **Release gate:** jangan rilis kalau ada critical/high security findings yang belum diperbaiki, uang bisa terposting dua kali, RBAC bisa dilewati, atau backup belum diuji. Status test harus dinyatakan jujur: `Lulus / Gagal / Belum dijalankan`.

### 11.5 Monitoring & respons insiden

- **Alert minimum:** lonjakan gagal login, percobaan redeem PIN berulang, perubahan sponsor default, koreksi genealogy, approval komisi, perubahan rekening, payment webhook invalid, payout anomali, ledger imbalance, error rate melonjak, dan backup gagal.
- **Respons:** deteksi → batasi dampak (mis. nonaktifkan endpoint payout sementara) → simpan bukti → investigasi → pulihkan → rekonsiliasi transaksi → evaluasi dan tambal penyebab. Hindari menghapus log atau mengubah ledger historis.
- **Akses darurat:** tetapkan siapa boleh membekukan pembayaran/registrasi, prosedur *break-glass* berjangka, pencatatan serta review setelah insiden; nama pemegang wewenang [TBD].

### 11.6 Security acceptance tests tambahan (belum dijalankan)

- **SEC-001:** member A mengubah ID URL/API untuk data/order milik B → ditolak tanpa bocor data.
- **SEC-002:** akun non-admin memanggil API pengubahan sponsor default/komisi → ditolak.
- **SEC-003:** dua registrasi tebus PIN sama bersamaan → maksimal satu sukses dan tidak ada akun parsial.
- **SEC-004:** browser mengubah harga/poin/komisi/sponsor/flag repeat → diabaikan/ditolak server.
- **SEC-005:** webhook palsu dan event replay → pembayaran dan komisi tidak berubah.
- **SEC-006:** maker mencoba approve komisi/payout miliknya sendiri → ditolak.
- **SEC-007:** perubahan aturan komisi tidak mengubah histori transaksi lama.
- **SEC-008:** password reset, logout semua perangkat, MFA sesuai §11.8, dan session expiry tidak bisa dibypass.
- **SEC-009:** data PII/secret/voucher tidak bocor di API, log, ekspor, atau pesan error.
- **SEC-010:** backup terenkripsi benar-benar dapat di-restore, ledger dan dedupe tetap konsisten.
- **SEC-011:** kegagalan server/timeout sebelum transaksi selesai tidak menghasilkan PIN ganda/komisi ganda.
- **SEC-012:** audit log admin/finance tidak bisa diubah/hapus oleh user aplikasi, alert terpicu untuk aktivitas abnormal.

### 11.7 Referensi teknis (verifikasi per rilis)

- [OWASP Top 10:2025](https://top10.owasp.org/2025/0x00_2025-Introduction/) — kategori ancaman web.
- [OWASP ASVS 5.0.0](https://asvs.owasp.org/) — checklist keamanan aplikasi versi stabil.
- [OWASP API Security Top 10 (2023)](https://owasp.org/projects/api-security-project) — ancaman API khususnya BOLA/IDOR.

**Catatan eksekusi:** bagian ini adalah **rencana desain, bukan laporan keamanan atau hasil pentest**. Kelayakan kontrol dan ancaman terbaru wajib diuji ulang saat implementasi dan sebelum rilis.

---


### 11.8 MFA per role dan Trusted Device [FIX — keputusan pemilik v0.22]

1. MFA **opsional secara default** untuk **Member, Stokis, Master Stokis, dan Admin**; **Superadmin wajib MFA**. Ini memperjelas/menggantikan frasa lama “MFA admin” pada §6/§11, tanpa menonaktifkan kontrol Finance atau MFA ulang untuk tindakan sensitif yang sudah FIX. Hak/peran tetap berasal dari server, bukan claim role atau pilihan browser.
2. Setelah **MFA login berhasil**, pengguna boleh memilih **“Percayai perangkat ini”**. Tanpa pilihan tersebut tidak diterbitkan kepercayaan perangkat. OTP registrasi atau persetujuan manual kontak pada §2A.10 bukan bukti MFA login dan tidak dapat dipakai untuk membuat Trusted Device.
3. Kepercayaan default **30 hari**; Superadmin dapat memilih **7, 30, atau 90 hari**, mengaktifkan/nonaktifkan Trusted Device dan mencabut perangkat. Seluruh perubahan kebijakan/pencabutan wajib mencatat aktor, alasan, waktu server dan audit atomik. Kepercayaan tidak diperpanjang otomatis saat dipakai.
4. Saat **login utama sudah terautentikasi**, perangkat terpercaya yang belum kedaluwarsa/dicabut dan masih sesuai kebijakan dapat memenuhi pemeriksaan MFA login berikutnya tanpa OTP ulang. **MFA pertama Superadmin tetap wajib**; perangkat baru, hilang token, kedaluwarsa, dicabut atau tidak memenuhi kebijakan wajib MFA ulang jika kebijakan MFA akun aktif. Menonaktifkan Trusted Device tidak menonaktifkan kewajiban MFA Superadmin.
5. Tindakan sangat sensitif tetap dapat mewajibkan **MFA baru**; keberadaan Trusted Device tidak boleh menghasilkan bukti/claim seolah OTP baru dilakukan. Kontrol otorisasi ulang pada §11.2(6) dan pemeriksaan manual Superadmin §2A.10 tetap berlaku.
6. Token perangkat harus acak, terikat akun, hanya hash disimpan server; cookie **Secure, HttpOnly, SameSite**, dengan pemeriksaan expiry/revoke/kebijakan di server. IP atau user-agent bukan bukti tunggal perangkat. Token/cookie tidak dicatat dalam log atau audit.

**Implementasi internal:** [migrasi 0009](db/migrations/0009_trusted_devices.up.sql) menambah `trusted_device_policy`, `trusted_devices`, dan `trusted_device_audit`; [modul Trusted Device](apps/web/lib/mfa/trusted-devices.ts) memakai verifier JWT, transaksi PostgreSQL dan grant Superadmin existing. Status awal feature **nonaktif** sebagai pengaman integrasi; durasi tersimpan default 30 hari. Perubahan versi kebijakan membatalkan penggunaan token versi lama, termasuk setelah disable/re-enable; durasi baru tidak memperpanjang histori token lama. Rollback menolak membuang perangkat atau audit/perubahan kebijakan yang sudah berisi data.

- Cookie `__Host-hepipro-trusted-device`: `Secure`, `HttpOnly`, `SameSite=Strict`, `Path=/`, tanpa Domain; expiry browser mengikuti expiry database. Token terdiri dari ID perangkat acak dan rahasia 256 bit; hash dibandingkan server. Token perangkat adalah kredensial bearer, bukan pembuktian hardware: token curian perlu dicabut, bukan dianggap aman hanya karena IP/user-agent sama.
- `rememberDevice` hanya menerima MFA login segar dari **issuer dan session store nyata**, dengan ikatan akun/session, `amr` MFA dan waktu MFA yang sesuai record server. `evaluateLogin` hanya memberikan keputusan pemeriksaan MFA setelah login utama terverifikasi; tidak membuat login, token akses atau sesi. `requireFreshMfa` tidak menerima cookie sebagai pengganti MFA segar. Jendela kesegaran MFA adalah parameter server eksplisit, masih TBD; tidak ditetapkan default baru.
- Adapter `ActiveSessionVerifier` wajib memeriksa sesi aktif, kebijakan MFA/peran terkini dan waktu MFA server; gunakan client transaksi yang diberikan serta lock record sesi/sumber kebijakannya hingga commit. Grant Superadmin aktif di database tetap memaksa MFA walaupun claim/browser menyatakan role lain. Verifier tidak boleh menganggap cookie Trusted Device atau hasil verifikasi kontak sebagai MFA baru.
- **P03-H1 v0.23 menghubungkan issuer internal dan adapter sesi PostgreSQL nyata (§11.9).** Tanpa adapter valid, layanan standalone tetap menolak `SESSION_UNAVAILABLE`. Tidak ada login/MFA palsu: sesi penuh hanya sesudah password dan kebijakan MFA terpenuhi. UI belum dibuat; API profil/sponsor kini memakai sesi cookie aktif dengan revoke/MFA server, bukan bearer JWT lama. Guard registrasi tetap **503**; belum ada deployment, provisioning akun nyata atau uji Email eksternal.
- Pengujian baru: [unit](apps/web/tests/trusted-devices.unit.test.ts) dan [integrasi database terisolasi](apps/web/tests/trusted-devices.integration.test.ts), mencakup expiry, revoke, pergantian perangkat/akun, kebijakan, MFA pertama/sensitif, sesi dicabut dan rollback audit. OTP/manual yang sudah diuji tidak dibangun ulang. Tidak ada perubahan komisi, PIN, pengiriman, produksi, atau deployment.

**TBD/gate yang tetap:** konfigurasi operasional issuer/session/SMTP, provisioning kredensial serta role yang sah, nilai jendela MFA segar dan retensi perangkat/audit. Implementasi login/session tersedia pada §11.9; hak bisnis role lain yang belum disetujui tetap TBD. Kebijakan default MFA serta pilihan durasi di atas sudah FIX; bukan alasan untuk mengarang provider atau kredensial.

---


### 11.9 Login email/password dan sesi server — P03-H1 [implementasi v0.23]

**Keputusan tugas P03-H1:** login email/password diverifikasi server; session cookie Secure/HttpOnly/SameSite, MFA dan Trusted Device mengikuti §11.8. Tidak ada pendaftaran akun login publik, Superadmin otomatis atau peningkatan role melalui input frontend. OTP registrasi/manual bukan MFA login. Aturan komisi, PIN, fulfillment dan guard registrasi **503** tetap.

**Penyimpanan:** [migrasi 0010](db/migrations/0010_login_sessions.up.sql) menambah `login_credentials`, `auth_sessions`, `login_mfa_consumptions`, `auth_rate_limits` dan `auth_audit`; menandai tujuan konteks OTP `registration`/`login_mfa`. Migrasi lama tidak diubah. Rolled-back schema kosong didukung; rollback berisi kredensial/sesi/audit/challenge login ditolak. Seluruh pengujian hanya pada schema disposable `hepipro_p02a_test`.

- [Password](apps/web/lib/auth/passwords.ts): scrypt bawaan Node, salt acak 128 bit, `N=131072,r=8,p=1`, verifier konstan; hash/format versi disimpan, bukan password mentah. Maksimum satu KDF aktif per proses dan antrean terbatas untuk VPS 2 GB (sekitar 128 MiB memori KDF). Pilihan mengikuti [OWASP Password Storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html#scrypt) dan [Node crypto](https://nodejs.org/docs/latest-v22.x/api/crypto.html#cryptoscryptpassword-salt-keylen-options-callback). Tidak ada dependensi baru.
- [Login/session](apps/web/lib/auth/service.ts): password sah membuat sesi primer Pending; hanya sesudah keputusan MFA server terpenuhi menjadi Active. Token cookie acak 256 bit hanya disimpan hash; cookie `__Host-hepipro-session`, Secure/HttpOnly/SameSite Strict, Path=/ tanpa Domain. Cookie dirotasi setelah MFA/step-up; sesi lama dicabut. Logout mencabut seluruh keluarga rotasi sesi yang sama, dengan lock transaksi agar respons MFA terlambat tidak menghidupkan sesi kembali. Expiry, revoke/logout, versi kredensial, role dan kewajiban MFA diperiksa database pada setiap permintaan terproteksi. Pending tidak dapat mengakses profil/aksi admin.
- MFA Email menggunakan service/provider existing, dengan tujuan `login_mfa` dan ikatan ke session yang telah membuktikan password. OTP tujuan registrasi atau approval manual tidak dapat dipakai untuk MFA login; tujuan login juga tidak dapat dipakai registrasi. Credential konteks OTP dienkripsi AES-GCM dengan ikatan ID session. Verifikasi OTP, konsumsi satu bukti, rotasi sesi dan opt-in Trusted Device/audit berada dalam transaksi yang sama; gagal salah satu membatalkan seluruhnya. SMTP absent/gagal tidak menghasilkan bukti MFA. WhatsApp tetap adapter belum aktif.
- Trusted Device existing memenuhi MFA login berikutnya hanya jika akun, hash, expiry, revoke dan versi kebijakan valid; tidak menghasilkan `amr=mfa`/timestamp MFA baru. Perubahan kebijakan/expiry/revoke juga menolak sesi yang hanya bergantung pada device tersebut. Aksi mengelola kebijakan perangkat, revoke dan pengaturan MFA akun memerlukan Superadmin server serta MFA OTP segar; device tidak menggantikannya. Superadmin/Finance tidak dapat dinonaktifkan MFA-nya lewat pengaturan akun.
- `login_credentials.role` berasal dari database, default Member; hanya izin self-profile untuk role biasa pada scope ini. Grant Superadmin existing menentukan hak mengelola MFA/Trusted Device, bukan body atau claim role pengguna. Hak bisnis Admin/Stokis/Master Stokis/Finance lainnya tetap TBD dan tidak dibuka. `enabled=false` adalah keadaan awal penyimpanan; ketersediaan login diprovisikan secara eksplisit, bukan menebak hak status Nonaktif/Pending bisnis. Pencabutan enable atau perubahan kredensial/pengaturan menaikkan versi sehingga sesi lama tidak berlaku.
- [HTTP](apps/web/lib/auth/http.ts): mutasi wajib POST JSON, Origin HTTPS sama dengan konfigurasi server, body dibatasi dan field whitelist; cookie/token tidak dikembalikan dalam body. Login mempunyai limit persisten per fingerprint email dan bucket global sebelum KDF, pesan kredensial gagal generik dan dummy KDF untuk akun tak dikenal. Header IP/user-agent pengguna diabaikan; OTP login memakai bucket global bersama, bukan menganggap header tersebut identitas tepercaya. Rate limit dan audit tidak menyimpan email, password, OTP atau token mentah.

| Endpoint baru | Fungsi |
|---|---|
| `POST /v1/auth/login` | Email/password; cookie sesi Pending/Active menurut MFA server. |
| `POST /v1/auth/mfa/send` | Kirim OTP Email ke kontak akun tersimpan; Pending atau step-up Active. |
| `POST /v1/auth/mfa/verify` | Verifikasi challenge dan opt-in `rememberDevice`; aktivasi/rotasi atomik. |
| `GET /v1/auth/session` | Identitas, role dan izin yang ditentukan server untuk sesi Active. |
| `POST /v1/auth/logout` | Cabut sesi sekarang dan hapus cookie session. |
| `POST /v1/auth/trusted-devices/policy` | Superadmin + MFA segar: enable dan durasi 7/30/90 dengan alasan/audit. |
| `POST /v1/auth/trusted-devices/revoke` | Superadmin + MFA segar: cabut device dengan alasan/audit. |
| `POST /v1/auth/mfa/settings` | Superadmin + MFA segar: pengaturan MFA akun tanpa perubahan role. |

**Operasional tanpa asumsi:** [template environment](apps/web/.env.example) hanya berisi nama variabel; secret, Origin, issuer, masa sesi/Pending/MFA segar, limit login dan minimum panjang password wajib dikonfigurasi di luar repository. Nilai yang belum disetujui tidak diberi default produksi. SMTP nyata menggunakan konfigurasi existing. `provisionLoginCredential` adalah fungsi internal operations untuk member existing dengan referensi verifikasi kontak sah, password dan enable eksplisit; tidak ada endpoint provisioning atau seed akun/grant. Jangan memasukkan kredensial ke chat/log/repository. Akun uji serta adapter pengiriman sintetis hanya di tests.

**Verifikasi P03-H1:** 15 unit dan 46 tes integrasi/regresi keamanan PASS (16 login/session, 16 OTP/manual, 14 Trusted Device); lint, typecheck dan build PASS. Migrasi/rollback kosong serta penolakan rollback berisi data lulus. Tes hanya memakai database test terisolasi; pengiriman Email provider eksternal NOT RUN.

**Status historis P03-H1:** backend dan pengujian internal tersedia, tanpa deployment. UI login/dashboard tersedia pada implementasi berikutnya; penyerahan akses akun baru kini tersedia pada §11.10. Reset/recovery Member kini mengikuti §11.10; refresh session dan aturan privasi/retensi yang belum disetujui tetap TBD. Login tidak membuka registrasi atau memenuhi gate pembayaran/consent. Bootstrap kredensial akun nyata dan konfigurasi operasional/SMTP masih diperlukan.

### 11.10 Akun otomatis, kode login Member dan pemulihan akses [FIX — v0.38 diperbarui v0.39]

1. Setelah registrasi PIN, consent, verifikasi kontak, redeem dan order produk berhasil dalam satu transaksi, member berstatus Aktif dan memperoleh satu akun login **Member** memakai Email terverifikasi. Akun tidak memakai password default dan tidak menunggu wizard/password pertama. Sponsor tidak menerima kode login atau kendali kredensial.
2. Kredensial awal dan jalur alternatif kode Email memakai **kode sekali pakai tepat 6 karakter angka tanpa spasi**, dihasilkan CSPRNG oleh OTP existing. Kode memiliki expiry, batas percobaan, cooldown, rate limit, anti-replay dan purpose **member_access** terpisah dari OTP registrasi/MFA. Database menyimpan verifier HMAC; antrean hanya menyimpan referensi dan credential proses terenkripsi, **tidak menyimpan kode plaintext**. Kode/login/cookie tidak dicatat dalam log atau analytics.
3. Email selamat datang hanya ke Email member terverifikasi: nama, kode member, Email login, kode sementara, expiry dan tautan/tombol login pada origin aplikasi yang dikonfigurasi (produksi hepipro.com/login). SMTP TLS/STARTTLS existing dipertahankan; template HTML escaped memiliki fallback teks. Kegagalan yang pasti belum diterima server SMTP dapat diulang dengan **kode baru**, tanpa menggandakan akun. Hasil penerimaan ambigu atau worker terputus setelah mulai mengirim menjadi **UNKNOWN**, tanpa retry otomatis; member dapat meminta kode baru secara eksplisit. Sumber server harus memvalidasi ulang status akun dan versi kredensial setelah pengiriman.
4. **Keputusan terbaru:** halaman login mengutamakan **Email + Password**; kode Email existing menjadi alternatif eksplisit. Akun yang belum memiliki password dapat membuatnya melalui pemulihan Email yang sah. Minimum password tidak diturunkan. Kode bukan password permanen dan bukan bukti MFA. Member/Stokis/Master Stokis dapat memakai kode; akun Admin/Finance/Superadmin tetap menggunakan password existing dan kewajiban MFA server. Superadmin tetap wajib MFA; Member lain mengikuti pengaturan. Trusted Device valid dapat memenuhi pemeriksaan MFA sesuai §11.8, tetapi tidak menghapus kebutuhan kredensial primer atau menggantikan MFA segar untuk tindakan sensitif.
5. **Lupa Password:** sistem mengirim kode pemulihan sekali pakai melalui antrean Email existing, terikat akun dan versi kredensial. Respons permintaan sama untuk Email tidak dikenal/tidak eligible; expiry, cooldown, batas percobaan, rate limit dan audit berlaku. Hanya bukti Email sah dapat mengganti hash password; proses atomik mencabut sesi/Trusted Device lama, menolak replay dan tidak menerbitkan sesi login. Login setelahnya tetap mengikuti MFA. **Kirim Kode Login Email** tetap terpisah sebagai alternatif dan tidak mengganti password. Frontend tidak menerbitkan token/sesi.
6. **Koreksi Email sebelum aktivasi:** perbaiki data dan mulai ulang konteks registrasi/verifikasi existing. Izin PIN tetap terikat Email calon member; bila berubah, pemilik PIN harus menerbitkan izin sah untuk Email yang benar. Izin lama tidak diam-diam dialihkan. Sesudah akun aktif, perubahan Email wajib memakai sesi sah + MFA segar dan OTP purpose **account_email** ke Email pengganti. Superadmin dengan MFA segar dapat membantu member kehilangan akses Email dengan memilih akun dan memverifikasi Email pengganti, tanpa memalsukan status verified atau menghapus kebijakan MFA. Perubahan harus atomik, unik dan teraudit; sesi, kode dan kepercayaan perangkat lama tidak berlaku setelah versi identitas berubah.
7. **Reset Akses Login pada detail Member:** Superadmin dengan MFA segar memilih member Aktif, mengonfirmasi, lalu menerima satu kode sementara 6 karakter untuk diserahkan hanya kepada pemilik akun. Tidak ada form pengajuan, alasan wajib atau approval tambahan. Kode hanya ditampilkan sekali dalam respons/memori UI, memiliki expiry/batas percobaan dan sekali pakai; tidak dicatat plaintext. Bukti ADMIN_ACCESS_CODE membedakan penyerahan operator dari Email OTP dan tidak mengesahkan Email baru atau MFA. Session dan Trusted Device lama dicabut; audit otomatis menyimpan admin/member/waktu. Password kuat dipertahankan. Tidak ada reset publik atau reset akun berprivilege melalui jalur Member ini; kebijakan MFA target tetap berlaku.
8. Aksi kepemilikan/penggunaan/pembelian/transfer PIN dari sesi kode memerlukan **MFA segar existing**. Dashboard/CRM tetap dapat dibuka setelah login sah sesuai role. Rekening, plan komisi dan tindakan Superadmin tetap memakai kontrol MFA existing. Keamanan tambahan ini tidak mengubah sponsor, saldo, aturan PIN, komisi atau histori.

**Implementasi:** [migrasi 0026](db/migrations/0026_member_account_access.up.sql) menambah antrean permintaan login/koreksi Email, relasi onboarding satu-per-registrasi, konsumsi proof unik, audit immutable dan pencatatan metode autentikasi primer pada session existing. [Layanan akun Member](apps/web/lib/auth/member-access.ts) memakai OTP/auth/session/MFA existing dan dipasang pada factory registrasi; [login](apps/web/app/login/login-form.tsx), [kontrol akses Member/Superadmin](apps/web/components/auth/account-access-controls.tsx) serta halaman keamanan akun memakai Brand Kit V2. Endpoint POST /v1/auth/access/request, /login, /reset, /email-request dan /email-confirm memeriksa Origin, bentuk/batas input, role dan kebijakan server. Rollback kosong didukung; histori/akun/proof yang sudah ada melindungi rollback dari kehilangan data.

**Verifikasi v0.39:** pengujian ulang auth/OTP dan kedua jalur akses **68/68 PASS**, run final akun/recovery termasuk E2E **16/16 PASS**, serta unit keamanan dan SMTP lokal **13/13 PASS**. Browser Chromium memeriksa registrasi–OTP–akun–login–Dashboard/CRM, recovery, reset Superadmin dan koreksi Email pada 320/390/1440 px; input akun minimal 16 px dan tanpa overflow. Lint, typecheck dan build PASS. Run regresi luas sempat menemukan referensi proses pada jalur password lama; sudah diperbaiki dan seluruh tes jalur terkait diuji ulang PASS. Tidak mengklaim Email eksternal atau kesiapan produksi dari hasil fixture.

**P40 — UI login v0.40:** maskot login memakai aset resmi pilihan pemilik, `apps/web/public/brand/v2/mascot/hepi-login.png`, dengan ukuran responsif dan rasio gambar asli. Form mengutamakan Email, kode enam karakter dan tombol Masuk; kode tersembunyi secara default dengan kontrol tampil/sembunyi, tautan **Lupa Kode Login?** serta pesan Indonesia singkat. Password existing tetap tersedia. Koreksi Email yang berhasil menyediakan tautan langsung **Masuk dengan Email baru** dengan target sentuh 48 px. Perubahan memakai komponen/styling existing, tanpa perubahan kontrak API atau kebijakan autentikasi.

**Verifikasi P40:** browser Chromium pada 320/390/1440 px memeriksa input minimal 16 px, label 14 px, target sentuh 48 px, keyboard, reduced motion dan tanpa overflow. Suite browser legacy/password/MFA/Trusted Device **22/22 PASS** dan akun/kode/recovery **16/16 PASS** pada run terkait; termasuk registrasi sah, welcome Email fixture, login Dashboard/CRM, loading/anti-submit ganda, kode expired, recovery, reset Superadmin dan login kembali setelah koreksi Email. Regresi auth/OTP dan SMTP lokal, lint, typecheck serta build PASS. Izin folder screenshot dan selector test yang ikut menangkap pengumuman navigasi Next diperbaiki; suite terdampak diuji ulang. Screenshot final: `/tmp/hepipro-p40-screens/code-login-{320,390,1440}.png`. Hanya fixture/schema disposable dan SMTP lokal; tanpa Email nyata, migrasi produksi, perubahan VPS/Caddy atau deploy. Registrasi produksi tetap **503**.

**Catatan historis v0.38:** [migrasi 0025](db/migrations/0025_member_login_activation.up.sql) dan jalur tautan password sekali pakai tetap tersedia untuk konteks lama yang sah. Jalur ini tidak lagi menjadi langkah wajib onboarding Member dan tidak boleh dipakai untuk mengubah password akun aktif atau melewati OTP/MFA.

**Batas operasional:** registrasi produksi serta seluruh mutasi factory registrasi tetap **503**. Dokumen resmi, konfigurasi bisnis dan persetujuan launch tetap wajib. Pengujian hanya menggunakan schema disposable dalam hepipro_p02a_test dan Email capture/SMTP lokal; tidak ada Email nyata, data/akun produksi, scheduler produksi, migrasi produksi, perubahan VPS/Caddy atau deployment. Retensi dan keputusan lain yang belum disetujui tetap TBD.

---

## 12. Rancangan kapasitas >1 juta member

### 12.1 Bedakan 4 metrik

1. **Registered members:** total entitas member, target >1.000.000.
2. **Monthly/daily active users:** belum diketahui.
3. **Peak concurrent sessions / requests per second:** belum diketahui.
4. **Orders/day, commission events/day, payout transfers/day:** belum diketahui.

**Jangan** menghitung kapasitas server dari total member terdaftar saja. Buat *workload model* sesudah marketing/sales forecast disetujui.

### 12.2 Langkah desain skala yang masuk akal

- Stateless web/API di belakang load balancer dan autoscaling berdasarkan latency/CPU/queue depth.
- CDN/WAF untuk konten statis dan cache aman; hindari cache informasi pribadi secara publik.
- Index dan query plan untuk lookup sponsor/ancestor, order/member scoped, pencarian, dan laporan.
- Bounded pagination/cursor; cache short-lived untuk read model, dan precompute ringkasan jaringan.
- Payment/order posting pada database transaksional dengan failover; read replica untuk laporan hanya jika kebutuhan terukur.
- Partitioning besar berdasarkan pola akses nyata pada tabel append-only seperti audit, order events, ledger lines; **bukan** mempartisi semua tabel secara refleks.
- Queue/backpressure untuk komisi, laporan, notifikasi; retry dengan jitter, dead-letter queue, dan runbook.
- Arsip data, retention & purge process yang menjaga kewajiban audit dan perpajakan.
- Simulasikan dataset >1 juta identitas **sintetis**, bentuk jaringan skewed (leader besar), uniform, deep, dan worst-case; tidak memakai data pribadi sungguhan.

### 12.3 Contoh kriteria performa yang harus dikonfirmasi [USULAN, bukan janji]

| Workload | SLO/target awal untuk diuji | Status |
|---|---|---|
| Dashboard transaksi member (read) | p95 <= 500 ms pada profil beban yang disepakati | [TBD workload] |
| Pencarian member scoped, indexed | p95 <= 500 ms | [TBD workload] |
| Halaman jaringan satu level | 50–100 node per page; tidak memuat semua keturunan | [USULAN] |
| Order/payment core | Tidak boleh ada duplikasi order paid/jurnal pada retry | [P0 invariant] |
| Commission runs | Selesai dalam window bisnis yang disepakati, tanpa alokasi duplikat | [TBD window] |
| Availability | SLO produksi awal kandidat 99,9%; disesuaikan biaya & risiko | [TBD] |
| RPO / RTO | Diusulkan <=15 menit / <=4 jam; **belum dijanjikan** | [TBD] |
| Benchmark volume | Seed 1.000.000+ member sintetis, stress traffic & chaos tests | [P0 sebelum scale claim] |

Data generator harus menguji skenario jaringan tidak seimbang, leader dengan ratusan ribu keturunan, banyak komisi saat event promosi, dan proses pembayaran saat provider gagal. Hasil pengujian wajib mengungkap hardware, data size, mix traffic, concurrency, query p95/p99, error rate, queue lag, dan biaya.

---

## 13. Rancangan API (kontrak tingkat tinggi)

Semua endpoint memerlukan otorisasi dan scope kecuali katalog/registrasi publik yang memang disetujui. Versi `/v1` adalah usulan.

| Aksi | Contoh endpoint | Catatan |
|---|---|---|
| Registrasi/login | `POST /v1/auth/register`, `POST /v1/auth/login` | abuse prevention + verifikasi |
| Daftar member | `GET /v1/members/me` | PII sesuai kebijakan |
| Aktivasi saat registrasi | `POST /v1/membership/register-with-voucher` | Sponsor valid/default, pembayaran PIN sah, atomic redeem -> Aktif |
| Lihat jaringan | `GET /v1/genealogy/children?cursor=...` | pagination & authorization |
| Beli PIN | `POST /v1/voucher-orders` | Payment verification sebelum PIN available |
| Beli lagi | `POST /v1/orders/reorder` | Membuat order baru dari pilihan item historis; validasi harga/stok/izin ulang; idempotency |
| Atur dan aktifkan plan komisi per paket | `POST /v1/superadmin-operations` (`commissionPlanActivate`) | Superadmin + MFA segar; validasi tarif, versi, audit dan aktivasi atomik (§24.9) |
| Sponsor default | `PUT /v1/superadmin/settings/default-sponsor` | Superadmin saja; berlaku hanya ke registrasi baru |
| Cari ancestor | `GET /v1/genealogy/ancestors?depth=...` | bounded query |
| Katalog | `GET /v1/catalog/products` | informasi produk dan klasifikasi legal |
| Order | `POST /v1/orders` | idempotency key client |
| Pembayaran | `POST /v1/payments/provider-webhook` | signature, replay protection, inbox dedupe |
| Fulfillment | `GET /v1/orders/{id}/fulfillment` | itemized status |
| Komisi member | `GET /v1/commissions/me` | sumber dan plan version |
| Simulasi admin | `POST /v1/admin/commission-simulations` | **sandbox only** sebelum sign-off |
| Approve run | `POST /v1/admin/commission-runs/{id}/approve` | maker-checker |
| Pengajuan payout | `POST /v1/payout-requests` | step-up auth dan policy |
| Approval payout | `POST /v1/admin/payout-requests/{id}/approve` | role dan separation of duties |
| Audit pencarian | `GET /v1/admin/audit-events` | scoped, retention, export controls |

**Operasional API:** OpenAPI schema, request validation, request-id/trace-id, versioned error contract, pagination, audit trail, consumer-driven contract tests untuk provider eksternal.

---

## 14. Definisi MVP dan acceptance gates

### 14.1 MVP yang aman untuk pilot (bukan otomatis seluruh 1M)

**MVP-0 — Dokumen dan sandbox (boleh dimulai sekarang):**

- Spesifikasi bisnis, legal SKU, versi marketing plan, proses registrasi, SOP refund/payout, dan contoh perhitungan resmi.
- Prototipe UI statis, diagram arsitektur/ERD, test data sintetis, simulation sandbox.
- Legal review dan threat model.

**MVP-1 — Pilot operasional terkontrol (setelah sign-off yang relevan):**

- Identity, membership, verified unique seller identity, sponsor genealogy.
- Produk **fisik yang jelas legalitasnya**, katalog, order/payment, invoice, fulfillment dan refund.
- **Repeat Order:** pembelian ulang melalui order engine yang sama, histori pesanan dan penandaan repeat, refund dan anti-duplikasi. Komisi repeat hanya setelah parameter resmi dan legal gate disetujui.
- Produk digital **hanya** sesuai hasil klasifikasi legal; opsional menunda digital dari pilot bila belum jelas.
- Commission engine dengan rule version **hanya sesudah dokumen resmi** dan simulasi disetujui; jika belum, jalankan read-only sandbox, **tanpa accrual/payout komisi**.
- Ledger, payout maker-checker, reporting dan reconciliation setelah aturan finance disetujui.
- Admin, audit, support minimal, security baseline, monitoring, backup/restore test.

**MVP-2 — Penskalaan dan ekspansi:**

- Read models/counters genealogy, optimized queries, peak campaign jobs, fraud advanced, self-service support, provider redundancy, DR drills, load optimization.

### 14.2 Definition of Ready (DoR) untuk fitur finansial

- Ada dokumen kebijakan versi dan tanggal efektif.
- Ada hasil legal untuk SKU/jenis transaksi.
- Ada contoh kasus input-output beserta kalkulasi manual dan edge cases disetujui Finance.
- Ada alur reversal/chargeback, kontrol approval dan rekonsiliasi.
- Ada migration strategy, observability, security review, dan regression tests.

### 14.3 Definition of Done (DoD) untuk production

- Functional acceptance dan API contract tests lulus.
- Permission tests (IDOR, vertical/horizontal privilege) lulus.
- Idempotency/retry/refund/reversal/ledger reconciliation lulus.
- Audit trace per komisi dan transfer dapat dilihat.
- Backup berhasil **dipulihkan** pada lingkungan test.
- Load test pada workload yang disepakati dan SLO disetujui.
- Runbook on-call, incident, payout exceptions, reconciliation, rollback tersedia.
- Sign-off: Product Owner, Legal, Finance, Security, Engineering.

### 14.4 Kriteria stop/go produksi

**NO-GO jika:** keamanan belum lulus gate S1–S5 sesuai fase; ada celah Critical/High yang belum ditangani; auth/otorisasi bisa dilewati; voucher/komisi/payout bisa dimanipulasi; atau backup tidak berhasil dipulihkan. Juga NO-GO jika marketing plan belum disetujui; klasifikasi digital belum jelas tetapi komisi digital hidup; ada komisi dari pendaftaran; jurnal tidak seimbang; transfer bisa ganda; pembayaran tidak direkonsiliasi; ada celah akses data jaringan; refund tidak bisa membalik komisi; atau kewajiban izin/privasi yang berlaku belum dipenuhi.

---

## 15. Rencana QA dan simulasi wajib

| Case ID | Skenario | Hasil yang harus terbukti |
|---|---|---|
| QA-001 | Registrasi paralel dengan identitas legal yang sama | Tidak lahir dua membership terlarang; ada audit attempt |
| QA-002 | Redemption PIN sama bersamaan oleh dua registrasi | Satu sukses, lainnya ditolak |
| QA-003 | Input sponsor menjadikan cycle | Ditolak dengan pesan aman |
| QA-004 | Sponsor view downline yang bukan haknya | Ditolak (403/404 menurut kebijakan) |
| QA-005 | 20 webhook pembayaran identik | Satu order confirmation dan satu set jurnal terkait |
| QA-006 | Order dua SKU: fisik eligible + digital pending legal | Tidak menghitung digital sebagai basis komisi |
| QA-007 | Payment confirmed, shipment gagal | Order tetap konsisten; antrean retry; tidak menipu status delivered |
| QA-008 | Refund satu line dari mixed order | Only affected amount/item reversed, audit retained |
| QA-009 | Commission worker crash setelah DB commit | Retry aman tanpa hasil duplikat |
| QA-010 | Marketing plan berganti di tengah periode | Perhitungan mengikuti version/effective rules resmi; histori tidak berubah diam-diam |
| QA-011 | Recalculate input sama | Output deterministik dan bisa dibandingkan hasil manual |
| QA-012 | Persetujuan pencairan oleh actor maker yang sama | Ditolak sesuai dual control pencairan; aktivasi plan oleh Superadmin mengikuti §24.9 |
| QA-013 | Transfer timeout dengan status unknown | Tidak otomatis mentransfer kedua kali |
| QA-014 | Refund setelah komisi dibayarkan | Proses penyesuaian/clawback hanya berdasarkan kebijakan resmi, jurnal transparan |
| QA-015 | Load 1M+ synthetic members, highly skewed tree | Pagination, latency, queue lag dan indeks terdokumentasi |
| QA-016 | DB restore drill, payment callback setelah restore | Invariant jurnal dan dedupe tetap terjaga |
| QA-017 | Data export/deletion request | Dikelola sesuai hak pengguna dan kewajiban retensi |
| QA-018 | Backfill commission event sengaja diulang | Tidak membuat alokasi ganda |
| QA-019 | Member membeli produk untuk kedua kalinya | Order baru tercatat; histori dan klasifikasi repeat benar menurut aturan resmi; PIN registrasi tidak diminta |
| QA-020 | Admin mengubah nilai/rule repeat di tengah periode | Versi baru berlaku sesuai tanggal efektif; histori dan komisi lama tidak berubah |
| QA-021 | Repeat order menerima webhook identik berulang | Hanya satu pembayaran sah dan satu alokasi tiap penerima/aturan/event |
| QA-022 | Repeat order di-refund sesudah komisi diproses | Reversal ter-audit sesuai aturan; jurnal tetap seimbang |
| QA-023 | SKU digital belum legal eligible dan komisi repeat belum disetujui | Order boleh diproses sesuai izin; tidak ada accrual/payout komisi ilegal/belum disetujui |
| QA-024 | Security suite `SEC-001` s.d. `SEC-012` (§11.6) | Semua kasus negatif, konkurensi, dan pemulihan lulus sebelum go-live; status tes belum dijalankan |

---

## 16. Tahap implementasi dan deliverables

| Fase | Aktivitas | Output | Gate |
|---|---|---|---|
| F0 — Business & Legal | Kunci produk, izin, hak distribusi, kanal, kode etik, marketing plan lengkap, simulasi & pajak | Dokumen resmi dan signed decision register | [GATE L0] |
| F1 — Domain & Threat Modeling | DDD boundaries, state machine, money movement, genealogy rule, SLO, role matrix | PRD + domain map + security model | [GATE A1] |
| F2 — Schema & Prototype | ERD, constraints, OpenAPI, migrasi awal, UI flows, synthetic data generator | Detailed system design + API contracts | [GATE A2] |
| F3 — Core Platform | Auth, member, genealogy, product, orders, payment, fulfillment, refunds | Operational dry-run | [GATE P1] |
| F4 — Financial Engine | Approved commission formulas, test vectors, ledger, payout, reconciliation | Finance E2E sandbox | [GATE F1] |
| F5 — Pilot | Feature flag, limited members, real-world operations, controlled payout & support | Pilot report + incident log | [GATE P2] |
| F6 — Scale Readiness | 1M synthetic load test, optimisasi, DR, security audit, monitoring | Capacity report + go-live plan | [GATE S1] |
| F7 — Rollout | Phased cohorts, reconciliation daily, rollback/kill switch | Production sign-off | [GATE G1] |

**Jangan melewati gate** hanya karena prototype UI sudah bagus. Pemecahan sprint dilakukan sesudah F0/F1 disetujui, bukan menebak durasi dari sekarang.

---

## 17. Struktur repository dan dokumen yang harus dibuat

```text
mlm-platform/
├── AGENTS.md
├── README.md
├── apps/
│   ├── web/
│   ├── api/
│   └── worker/
├── packages/
│   ├── shared/
│   ├── database/
│   └── contracts/
├── docs/
│   ├── 00-PROJECT_BLUEPRINT.md            # dokumen ini
│   ├── 01-BUSINESS_REQUIREMENTS.md         # persona, alur, status, pricing
│   ├── 02-COMPLIANCE_MATRIX.md             # legal sources, evidence, signoffs
│   ├── 03-PRODUCT_CLASSIFICATION.md        # review fisik/digital tiap SKU
│   ├── 04-MARKETING_PLAN_HYBRID.md         # BELUM BOLEH DIISI ASUMSI
│   ├── 05-COMMISSION_TEST_VECTORS.md       # contoh resmi, rekonsiliasi manual
│   ├── 06-GENEALOGY_POLICY.md              # sponsor tunggal, koreksi admin
│   ├── 07-COMMERCE_FULFILLMENT.md          # payment, stock, digital entitlement
│   ├── 08-FINANCIAL_LEDGER_AND_PAYOUT.md   # journal, approval, reconciliation
│   ├── 09-SYSTEM_ARCHITECTURE.md           # context/container/deployment
│   ├── 10-DATABASE_ERD_AND_INDEXES.md      # skema, constraints, performance
│   ├── 11-API_CONTRACTS.md                 # OpenAPI + event contracts
│   ├── 12-SECURITY_PRIVACY_THREAT_MODEL.md # RBAC, PII, incident
│   ├── 13-SCALE_SLO_CAPACITY_PLAN.md       # 1M+ synthetic workloads
│   ├── 14-QA_REGRESSION_PLAN.md            # deterministic + finance tests
│   ├── 15-RUNBOOKS_AND_DR.md               # support, restore, on-call
│   ├── 16-PRD_MVP_BACKLOG.md               # epics, stories, acceptance
│   ├── 17-DECISION_REGISTER.md             # ADR, signoff, open decisions
│   └── adr/
├── .agents/
│   └── skills/
│       ├── mlm-domain/SKILL.md
│       ├── genealogy-engine/SKILL.md
│       ├── commission-engine/SKILL.md
│       ├── financial-ledger/SKILL.md
│       ├── security-review/SKILL.md
│       └── qa-regression/SKILL.md
└── tests/
    ├── integration/
    ├── security/
    ├── finance/
    └── load/
```

**Status dokumen pendamping:** mayoritas masih rencana; `DECISION_REGISTER_v0.7.md` telah dibuat sebagai catatan persetujuan desain. Belum ada klaim implementasi atau pengujian sistem.

### Aturan untuk Codex / `AGENTS.md` (usulan)

**Prioritas eksekusi:** ikuti prinsip ringkas & clean coding pada §0.1; jangan menjadikan rancangan blueprint alasan menambah fitur yang belum diminta.

1. Baca dokumen blueprint dan setiap policy relevan sebelum coding.
2. Jangan buat atau tebak formula hybrid, level bonus, nilai persentase, biaya member atau minimum payout.
3. Jangan membuat komisi dari perekrutan dan jangan mengaktifkan komisi SKU digital tanpa persetujuan legal SKU.
4. Jangan mengubah saldo komisi langsung; gunakan immutable, balanced ledger.
5. Semua perubahan uang butuh transaksi DB, idempotency, audit, dan tes regresi.
6. Sponsor adalah parent langsung; jangan tambahkan placement manual. Koreksi sponsor hanya oleh admin dengan bukti dan audit.
7. Kunci kepercayaan: semua angka/ID sensitif dihitung dan dicek di server; izin per-record; idempotency + transaksi DB; MFA + maker-checker untuk aksi berisiko; jalankan security tests §11.6.
8. Pembacaan genealogy harus dibatasi depth/pagination; hindari N+1 dan full-tree browser.
9. Setiap perubahan aturan harus versioned dan punya effective dates.
10. Dilarang log secret/NIK/rekening/token. Jangan menggunakan data real untuk load test.
11. Jika spesifikasi [TBD]/[BLOCKER], hasilkan pertanyaan/ADR, **bukan implementasi spekulatif**.
12. Implementasi finance butuh review manusia dan *no-go* jika invariant gagal.
13. Lakukan perubahan bertahap; jangan merusak alur lama tanpa migrasi dan regression tests.
14. Untuk setiap task, ubah file seminimal mungkin, gunakan nama yang deskriptif, hindari abstraksi/dependensi tanpa kebutuhan nyata.
15. Selesai tiap task: laporkan file diubah, test benar-benar dijalankan, hasil, risiko, dan next step dalam format singkat (§0.1).

---
## 18. Risiko utama dan mitigasi

| Risiko | Tingkat | Mitigasi sebelum go-live |
|---|---|---|
| Produk digital ternyata jasa/lisensi tidak memenuhi ketentuan penjualan langsung | Kritis | Klasifikasi SKU dengan legal opinion; default deny commission |
| Marketing plan hybrid tidak jelas, melanggar larangan skema piramida | Kritis | Marketing plan tertulis, model pendapatan dari penjualan barang, simulasi dan sign-off legal |
| Salah hitung atau komisi ganda | Kritis | Deterministic engine, idempotency, test vectors, ledger, run approval |
| Ketidaksesuaian nominal bank vs ledger | Kritis | Maker-checker, bank reconciliation, exception queue, payout freeze |
| Data pribadi jaringan bocor lewat genealogy | Kritis | Scoped authorization, field-level permissions, audit, privacy tests |
| Query turunan member membuat DB lambat | Tinggi | Bounded queries, indexed ancestry, denormalized read model, synthetic load |
| Traffic naik saat kampanye/pendaftaran massal | Tinggi | WAF, rate limit, queue/backpressure, autoscale, load test |
| Perubahan marketing plan merusak histori | Tinggi | Versioned plans, effective dates, snapshot, migration plan |
| Refund produk digital tidak bisa menghapus akses | Tinggi | Entitlement revocation, license audit, refund policy |
| Vendor payment/courier/digital provider gagal | Tinggi | Outbox/inbox, retry, circuit breaker, manual queue, reconciliation |
| Tim membuat UI/fitur sebelum aturan resmi disetujui | Tinggi | Gate F0 dan Definition of Ready |

---

## 19. Agenda keputusan pertama (workshop F0)

**Sesi A — Legal & Produk**

1. Siapa badan usaha, KBLI/NIB/izin, dan siapa legal reviewer?
2. SKU fisik apa saja; adakah hak distribusi eksklusif dan izin/standar produk?
3. Produk digital sebenarnya *apa* (unduhan, lisensi, kursus, akses SaaS, langganan, PIN, layanan)? Apakah kepemilikan dapat dialihkan?
4. Produk mana boleh masuk saluran penjualan langsung dan menjadi basis komisi? Apa saja yang harus dikecualikan?

**Sesi B — Jaringan & Hybrid Plan**

5. Hybrid berarti gabungan struktur atau gabungan jenis bonus apa? Sediakan dokumen marketing plan **resmi**.
6. Sponsor tree tunggal [FIX]. Pastikan prosedur koreksi admin, pembatalan PIN, dan aturan rank yang belum diputuskan.
7. Contoh 10–30 member dan beberapa transaksi; tunjukkan expected payout **dari keputusan bisnis**, bukan hasil karangan developer.

**Sesi C — Keuangan & Operasional**

8. Kapan penjualan dianggap eligible? Bagaimana refund, retur, keterlambatan dan chargeback?
9. Kebijakan bank, tax, pencairan, pembukuan, rekonsiliasi dan dispute?
10. Berapa proyeksi DAU, orders/day, peak concurrent users dan peak RPS pada masa pertumbuhan?

**Output workshop:** satu signed decision register, product eligibility matrix, marketing plan & manual test vectors, legal/compliance matrix, dan persetujuan membuka F1.

---

## 20. Rencana kerja berikutnya (urutan eksekusi yang konkret)

**Langkah 1 — Sekarang:** 21 keputusan desain sudah disahkan pada v0.7. Berikutnya isi `O-001` sampai `O-005` minimal, dan tunjuk penanggung jawab Legal/Finance/Product/Engineering.

**Langkah 2:** buat `02-COMPLIANCE_MATRIX.md` dan `03-PRODUCT_CLASSIFICATION.md` dari daftar SKU nyata, termasuk larangan dan eligibility per item. Jangan menyamaratakan semua digital.

**Langkah 3:** buat `04-MARKETING_PLAN_HYBRID.md` **berdasarkan dokumen bisnis** berikut contoh resmi perhitungan; belum perlu coding commission engine.

**Langkah 4:** tetapkan alur PIN dibeli → ditebus → aktivasi, **Repeat Order** dan definisi eligible purchase, state machine order/refund/ledger, lalu buat ERD versi pertama dan OpenAPI. Sponsor tree tunggal sudah [FIX].

**Langkah 5:** baru berikan Codex task kecil untuk skeleton repo, identity, member, genealogy dan commerce, dengan unit tests dan tanpa komisi aktif.

**Langkah 6:** setelah Legal+Finance menyetujui plan & test vectors, implementasikan simulator komisi dulu, lalu accrual, reversal, ledger dan payout dengan audit/regression gate.

**Langkah 7:** pilot terbatas kemudian benchmark data sintetik 1 juta+ dan siapkan rollout bertahap.

### Definisi keberhasilan STEP 1

- [x] Visi, skala, model perusahaan, tipe produk, dan label plan dicatat.
- [x] Rancangan modul, domain, arsitektur, ERD konseptual, dan acceptance gates ditulis.
- [x] Daftar risiko, kriteria MVP, bahan QA dan dokumen lanjutan tersedia.
- [x] Keputusan yang belum diketahui ditandai secara eksplisit.
- [ ] Identitas perusahaan, daftar SKU, marketing plan resmi, izin/legal review, dan angka workload **BELUM DITERIMA**.
- [ ] Blueprint belum mendapatkan sign-off bisnis, legal, finance dan engineering.

---

**Pernyataan akhir:** Blueprint ini adalah **baseline diskusi teknis dan compliance**. Sistem produksi, khususnya *digital commission eligibility*, *hybrid compensation calculation* dan *payout*, tetap dalam status **BLOCKED** sampai sumber aturan dan persetujuan resmi diterima. 

---


## 21. Infrastruktur HepiPro — status aktual [SIAP UNTUK DEVELOPMENT, BELUM PRODUKSI]

### 21.1 Checkpoint yang sudah selesai

| Pekerjaan | Status / bukti |
|---|---|
| VPS IDCloudHost `hepipro-server-01` | **Running**, IP `103.181.142.34` |
| SSH key ED25519 dibuat di Windows dan public key dipasang di provider | **DONE** |
| SSH dari PowerShell Windows menggunakan key dan passphrase | **DONE**; login sebagai `hepiproadmin` berhasil |
| VS Code Remote - SSH ke `hepipro-vps` | **DONE**; indikator `SSH: hepipro-vps` terlihat |
| Tes terminal `whoami && hostname && pwd` | **DONE menurut konfirmasi pengguna** |
| `sudo apt update` | **DONE**; daftar paket diperbarui |
| `sudo apt upgrade -y` | **DONE menurut konfirmasi pengguna** |
| UFW diaktifkan setelah mengizinkan `22/tcp` | **DONE**; `Status: active` dilaporkan |
| Login SSH key baru setelah UFW aktif | **DONE**; koneksi PowerShell berhasil |
| Konfigurasi `/etc/ssh/sshd_config.d/00-hepipro.conf` | Ditulis `PasswordAuthentication no` dan `PermitRootLogin no`; `sshd -t` dan reload tanpa error |
| Uji koneksi SSH key setelah reload | **DONE**; koneksi berhasil dengan passphrase |
| Folder `/home/hepiproadmin/hepipro-platform` | **DONE menurut konfirmasi pengguna** |

**Kualifikasi keamanan:** tes login key berhasil. Belum ada verifikasi independen hasil efektif `sshd -T` setelah pengaturan, tes penolakan password, audit menyeluruh, backup, atau monitoring. Jangan menyebut server aman 100% atau siap produksi. Fingerprint host yang terlihat saat koneksi pertama belum diverifikasi independen ke provider.

### 21.2 Konfigurasi VS Code Remote SSH — referensi

File di Windows: `C:/Users/User/.ssh/config`

```sshconfig
Host hepipro-vps
    HostName 103.181.142.34
    User hepiproadmin
    IdentityFile C:/Users/User/.ssh/hepipro_vps_id_ed25519
    IdentitiesOnly yes
```

Buka VS Code → `Ctrl+Shift+P` → **Remote-SSH: Connect to Host** → `hepipro-vps`. Masukkan **passphrase** bila diminta. Jangan memasukkan isi private key ke repo atau prompt Codex.

### 21.3 Status koneksi domain

- **[FIX]** domain: `hepipro.com`.
- **[FIX — diperbarui v0.17]** Member Area menggunakan `https://hepipro.com/dashboard` (§2A.5), menggantikan rekomendasi `/app` sebelumnya; ini keputusan URL, bukan status deployment.
- **[BELUM]** DNS A record ke `103.181.142.34`, aturan `www`, reverse proxy, sertifikat HTTPS/TLS, dan aplikasi web. Jangan arahkan domain seolah website sudah berjalan.
- **[BELUM]** instalasi dan integrasi Codex di workspace remote.

### 21.4 Scope VPS tahap pertama

VPS 2 GB RAM digunakan untuk development, pembelajaran, dan pilot ringan. **Jangan mengartikan kapasitas ini memadai untuk 1 juta member aktif secara bersamaan.** Sebelum transaksi riil, diperlukan pengujian beban, backup+restore, observabilitas, dan pengamanan aplikasi.

## 22. Langkah selanjutnya — Codex & folder proyek [CATATAN SEBELUM P01]

> **Pembaruan P01 (6 November 2026):** Git repo sudah diinisialisasi dan kerangka `apps/web` (Next.js, TypeScript, Tailwind CSS) tersedia. Lint, type-check, build, dan respons halaman lokal telah lulus. Bagian langkah di bawah adalah catatan rencana sebelum P01; fitur bisnis dan UI berdasarkan keputusan 0D belum dikerjakan.

**Satu langkah berikutnya untuk pengguna:** pada VS Code yang indikatornya `SSH: hepipro-vps`, pilih **File → Open Folder**, masukkan `/home/hepiproadmin/hepipro-platform`, lalu pastikan folder tersebut terlihat di Explorer.

Setelah folder terbuka, kerjakan satu per satu (jangan otomatis menjalankan semua):

1. **Pasang Codex** dari extension resmi OpenAI di VS Code remote. Jika dibutuhkan pilih instal pada SSH Host. Login memakai akun yang berhak memakai Codex. **[BELUM]**
2. **Masukkan `PROJECT_BLUEPRINT.md` ke folder proyek**; pastikan Codex dapat membacanya. **[BELUM]**
3. **Inisialisasi Git/repository**, `.gitignore`, `README.md`, dan `AGENTS.md` berisi guardrail tanpa rahasia. **[BELUM]**
4. **Prompt awal Codex:** audit folder/blueprint dan usulkan struktur proyek; jangan membuat rumus komisi, database produksi, atau deploy tanpa tugas eksplisit. **[BELUM]**
5. **Kerangka MVP** baru dibuat bertahap, dites, dan dicatat. **[BELUM]**

**Aturan pemilik proyek nol coding:** setiap giliran hanya satu perintah atau satu aksi jelas. Setelah DONE, verifikasi hasil baru lanjut. Jangan terlalu banyak langkah atau konfigurasi tambahan yang belum mendukung MVP.

**Tetap diblokir:** aktivasi komisi Hybrid/Repeat Order, sumber bonus dari PIN pendaftaran, eligibility produk digital, hukum/perizinan, aturan payout, dan data/member produksi sampai dokumen bisnis serta legal disetujui. Mekanisme dasar dan konfigurasi RO yang sudah [FIX] ada di §24; nominal final dan keputusan lain tetap `[TBD]`.

---

## 23. Smart CRM, Funnel & Communication Automation [fondasi Member §23.11, automasi/pengingat internal §23.12–§23.13; lainnya USULAN]

**Sumber:** `HEPIPRO_CRM_FUNNEL_SPEC_v0.1.md` (6 November 2026). Bab ini mengadopsi gagasan alur umum dari addendum, bukan source code, lisensi, kredensial, atau mesin WhatsApp ChatLoop/WA Blast. Usulan awal tetap **[USULAN]**, kecuali scope fondasi Member yang diminta pemilik dan diimplementasikan pada §23.11–§23.13. Keputusan [FIX], [TBD], [BLOCKER], gate terdahulu dan P01 tetap berlaku; implementasi internal bukan izin go-live.

### 23.1 Pembagian tanggung jawab [USULAN]

- **Core HepiPro** tetap sumber kebenaran untuk identitas/member, sponsor, PIN, produk, order, pembayaran, refund, ledger, komisi, dan status akun. CRM/Funnel/AI tidak boleh mengubah data inti secara mandiri.
- **CRM** mengelola prospek, kontak minimum, histori interaksi, tugas follow-up, pipeline, dan tautan ke customer/member setelah verifikasi identitas. Lead dari link referral terkait dengan **pemilik link referral dan CS sebagai perwakilan perusahaan**; keduanya ikut menangani lead. Rincian hak akses dan penugasan masih [TBD].
- **Funnel** mengelola landing page/CTA, capture lead, atribusi referral/kampanye, edukasi TOFU/MOFU/BOFU, dan metrik perjalanan prospek. Tahap funnel bukan status member atau penempatan sponsor.
- **Automation** mengusulkan pola `trigger → condition → action` untuk tugas, reminder, lifecycle, dan notifikasi yang memenuhi izin, dengan outbox, retry terbatas, dan audit.
- **Communication Gateway** mengusulkan adapter netral terhadap channel/provider dengan policy yang dapat menolak pengiriman. In-app/email yang sah adalah kandidat; provider luar opsional, bukan dependensi inti.
- **Academy/Insight [USULAN P2]** dapat menjadi pustaka materi edukasi yang disetujui dan analitik konversi sesuai izin akses.

### 23.2 Perjalanan prospek TOFU/MOFU/BOFU [USULAN]

`Sumber sah / referral / landing page → formulir dan consent sesuai tujuan → lead CRM → pemilik link referral dan CS perusahaan (jika dari referral) serta tugas follow-up → TOFU → MOFU → BOFU → order resmi atau registrasi sesuai aturan FIX → onboarding/layanan → repeat order jika terjadi.`

- **TOFU (pengenalan):** edukasi produk yang faktual; klaim penghasilan atau kesehatan memerlukan persetujuan sebelum ditampilkan.
- **MOFU (pertimbangan):** FAQ, materi relevan, konsultasi manusia, dan tugas follow-up. Prospek yang tidak merespons tidak otomatis memberi izin pesan baru.
- **BOFU (keputusan):** mengarahkan ke checkout resmi atau registrasi menurut §2A.1–§2A.2. Status percakapan/funnel tidak menciptakan member, pembayaran, atau komisi.
- **After-sales:** notifikasi order yang sah, onboarding, bantuan pelanggan, dan riwayat/repeat order mengikuti §2A.2B serta kebijakan channel/consent.
- **Penghentian:** `not_interested`, `opted_out`, permintaan human handoff, keluhan, atau masalah pembayaran menghentikan automation yang tidak relevan. Kegagalan pengiriman pesan tidak mengubah hasil transaksi.

### 23.3 Batas dengan sponsor, PIN, order, dan komisi [USULAN; mengikuti FIX lama]

1. `referral_ref` pada lead mengaitkan prospek dengan pemilik link referral dan mencatat sumbernya. Sponsor final tetap ditentukan server menurut §2A.1 dan §2A.6: pada jalur mandiri, referral valid dan Aktif atau sponsor default Superadmin bila tanpa referral; pada menu **Daftarkan Member Baru**, member yang login menjadi sponsor sesuai syarat merekrut. Referral dipertahankan sepanjang funnel dan divalidasi ulang saat registrasi; referral tidak valid/nonaktif tetap error tanpa fallback diam-diam. URL dan One-Flow Registration mengikuti §2A.5–§2A.7; fitur CRM lainnya tetap [USULAN].
2. **Lead referral terkait dengan dua pihak: pemilik link referral dan CS perusahaan.** Penugasan atau pergantian CS tidak mengubah sponsor final, genealogy, downline, PIN, order, ledger, atau komisi. Hak melihat, mengubah, dan menindaklanjuti lead oleh masing-masing pihak masih [TBD].
3. Registrasi tetap memerlukan PIN berbayar yang sah, redeem atomik, dan syarat lain §2A.2. Funnel/AI tidak dapat mengaktifkan member.
4. Repeat Order tetap order baru melalui checkout resmi; mekanisme dasar RO ada di §24, sedangkan nominal final dan aktivasi komisi masih [TBD]/[BLOCKER]. Komisi tidak berasal dari tahap funnel, lead, kontak, atau perekrutan (§9 dan §14).
5. Prospek dapat menjadi customer tanpa menjadi member sesuai pemisahan konsep §4.1; tautan identitas/customer/member perlu verifikasi dan audit. Aturan konsumen nonmember tetap [TBD].

### 23.4 Consent, komunikasi, dan keamanan [USULAN; prasyarat rilis belum dipenuhi]

- Pengiriman outbound berinisiatif sistem ditolak secara default sampai channel, tujuan, dasar/bukti izin, penerima, dan opt-out dapat diperiksa saat pengiriman. Kebijakan pesan transaksional dan marketing harus dibedakan; detail legal/privacy masih [TBD].
- Catatan consent yang diusulkan: kontak, channel, purpose, sumber, waktu, versi/bukti, dan waktu pencabutan. Suppression terpusat harus menghentikan pesan relevan yang sudah mengantre setelah opt-out.
- **WhatsApp untuk promosi/penawaran/rekrutmen MLM tetap tidak diaktifkan** sampai kajian kebijakan channel dan persetujuan legal/operasional tertulis. Unofficial client, blast, rotasi nomor, atau jeda acak bukan solusi kepatuhan. Tidak ada integrasi atau kode ChatLoop/NgertiKode/ChatDeal/WA Blast.
- Data prospek dan konsultasi memerlukan scope pemilik link referral/CS sesuai hak yang kelak disetujui, minimisasi, retensi [TBD], ekspor terkontrol, audit tanpa rahasia, rate limit, validasi, dan tes anti-IDOR. Kaitan bersama tidak berarti akses bebas ke seluruh data pribadi prospek atau data member lain (§11).
- Provider/webhook kelak memerlukan autentikasi, pemeriksaan signature/timestamp bila tersedia, deduplikasi, perlindungan replay, dan persist event sebelum proses asinkron. URL/media luar perlu pemeriksaan SSRF.
- Implementasi yang kelak disetujui dapat diuji dengan mock provider; bab ini tidak menambahkan dependensi atau mengaktifkan channel mana pun.

### 23.5 Kontrak data konseptual [USULAN — nama belum dikunci]

| Entitas kandidat | Tujuan | Batas penting |
|---|---|---|
| `crm_leads`, `crm_contacts` | Prospek, relasi pemilik link referral dan CS, sumber, kontak minimum, tautan opsional ke customer/member | Lead bukan member; penugasan CS bukan penetapan sponsor; dedup berhati-hati |
| `crm_activities`, `consultation_assignments` | Timeline, tugas, catatan, handoff manusia | Perubahan penting dan reassignment diaudit; akses terbatas |
| `funnel_campaigns`, `funnel_events` | Versi funnel, sumber, event dan atribusi | Atribusi terpisah dari sponsorship |
| `crm_consents`, `crm_suppression` | Bukti izin, pencabutan dan opt-out | Periksa lagi saat kirim; opt-out didahulukan |
| `automation_rules`, `automation_runs` | Versi rule, trigger, kondisi dan status eksekusi | Eksekusi dibatasi, anti-loop, fail-closed |
| `communication_outbox`, `delivery_events` | Niat kirim dan status provider | Idempotency, retry terbatas, audit tanpa kredensial |

### 23.6 Dashboard dan UX CRM [USULAN]

Arah visual mengikuti keputusan **Clean Light [FIX] §0D**; menu, komponen, dan alur CRM berikut tetap [USULAN]. Kandidat menu: Overview, My Leads, Pipeline, Follow-up Tasks, Funnels, Content Library, Conversations/Consultations, Analytics, Settings & Privacy. Admin CRM terpisah memerlukan scope role yang disahkan.

KPI kandidat: lead baru, tugas terlambat, contact rate, qualified rate, conversion ke order terverifikasi, repeat customer, opt-out, dan automation gagal. Rumus, denominator, rentang waktu, atribusi, dan hak melihatnya masih [TBD]. Perubahan pipeline memerlukan permission dan log; desain perlu state kosong, gagal, loading, dan akses ditolak. Builder automation awal yang diusulkan berupa aturan sederhana draft/publish dengan preview tanpa mengirim pesan; canvas kompleks menunggu kebutuhan terbukti.

### 23.7 AI Assistant [USULAN]

AI hanya kandidat **bantuan** untuk merangkum interaksi, mencari materi edukasi yang disetujui, dan menyiapkan draf jawaban atau tugas bagi manusia. AI tidak menetapkan sponsor, mengaktifkan member, mengubah voucher/order/komisi, membuat klaim produk atau penghasilan yang belum disetujui, atau mengirim pesan otomatis. Data yang boleh dipakai, kebijakan jawaban, review manusia, handoff, privasi, biaya, serta vendor/model tetap [TBD]. Terapkan batas akses dan minimisasi §11; tidak ada model lokal atau provider AI yang dipasang pada P01.

### 23.8 Tahap implementasi kandidat [USULAN]

| Tahap | Scope kandidat | Prasyarat |
|---|---|---|
| C0 — Product spec | Journey, role/owner, consent, channel dan use-case | Putuskan pertanyaan terbuka; desain saja |
| C1 — CRM core | Lead, pipeline, timeline, tugas, analitik dasar | Identity/auth/RBAC dan migrasi DB siap |
| C2 — Funnel | Landing page, lead capture, conversion event, edukasi | Tidak mengubah registrasi, PIN, atau order |
| C3 — Automation aman | Reminder internal, outbox, mock adapter | Consent guard, retry, dan uji worker; WA promosi MLM tetap nonaktif |
| C4 — Human assistance | Konsultasi, handoff, materi edukasi | Kebijakan konten dan privasi disetujui |
| C5 — Provider & AI | Provider sah, AI bantu, analitik lanjutan | Gate legal, channel policy, vendor, keamanan, biaya, performa |

Arsitektur tetap mengikuti §7: modular monolith + worker dan PostgreSQL; A05 Redis + BullMQ masih [USULAN]. Jangan menambah ChatLoop, MySQL, WhatsApp bot, n8n, AI lokal, microservice, atau queue baru hanya karena bab ini. VPS 2 vCPU/2 GB pada §21.4 untuk development/pilot ringan; ukur beban sebelum memilih infrastruktur tambahan.

### 23.9 Acceptance dan negative tests kandidat [USULAN — belum dijalankan]

- `CRM-001`: lead dari formulir valid tersimpan dengan sumber; tidak membuat member otomatis.
- `CRM-002`: pemilik link referral dan CS hanya dapat membaca atau mengubah data lead sesuai hak yang disetujui; user/member lain ditolak melalui API/UI.
- `CRM-003`: perubahan penugasan CS/pipeline tidak mengubah sponsor, PIN, ledger, komisi, atau order.
- `CRM-004`: referral invalid/nonaktif tetap ditolak pada registrasi; funnel tidak menimpa aturan sponsor.
- `CRM-005`: callback/webhook berulang tidak menggandakan lead, event, atau outbox.
- `CRM-006`: outbound tanpa channel/purpose/consent yang memenuhi kebijakan ditolak; opt-out menghentikan pesan dalam antrean.
- `CRM-007`: pesan belum terkirim tidak diberi status sukses; gagal/retry dicatat dengan batas percobaan.
- `CRM-008`: human handoff menghentikan automation percakapan yang bertabrakan.
- `CRM-009`: landing page tidak menampilkan klaim kesehatan/pendapatan yang belum disetujui.
- `CRM-010`: tahap BOFU/converted tidak menciptakan transaksi paid; hanya verifikasi order/payment server yang melakukannya.
- `CRM-011`: ekspor, pencarian, catatan, AI, dan dashboard mematuhi izin akses dan minimisasi data.
- `CRM-012`: mock provider membuktikan idempotency, suppression, kegagalan aman, dan audit.

**Status daftar kandidat CRM-001–012:** belum seluruhnya dijalankan; bagian CS, outbound, AI/handoff dan provider tetap usulan. Pengujian fondasi Member pada §23.11 memeriksa akses pemilik, capture, pipeline, histori, follow-up, konversi registrasi, concurrency dan rollback; bukan klaim bahwa seluruh kandidat atau integrasi eksternal telah lulus.

### 23.10 Keputusan terbuka dan gate kandidat [USULAN]

| Pertanyaan yang harus diputuskan | Status | Pemilik usulan |
|---|---|---|
| Rincian hak akses dan tugas pemilik link referral serta CS; scope data dan reassignment CS | [TBD] | Product + Legal/Privacy |
| Funnel enam tahap (§23.14), histori fondasi §23.11 dipertahankan; kategori/aturan tambahan di luar scope | [FIX funnel v0.37; tambahan lain TBD] | Product + Sales Ops |
| Konten/klaim, materi edukasi, batas konsultasi, approval template | [TBD] | Product + Compliance |
| Channel/purpose, consent, opt-out, dan retensi (prasyarat komunikasi) | [TBD] | Legal/Privacy + Channel Policy |
| Vendor, lisensi, API/webhook, dan biaya komunikasi | [TBD] | Engineering + Legal + Finance |
| Atribusi, definisi KPI/conversion, histori, dan dedup | [TBD] | Product + Data + Privacy |
| AI: data, jawaban, review/handoff, vendor dan biaya | [TBD] | Product + Security/Privacy |

**Gate kandidat:** Product scope → Legal/privacy/channel policy → Engineering security review dan tes → performa/operasional → pilot. Bab ini tidak mengesahkan marketing plan, komisi, PIN, produk digital, atau kesiapan produksi; gate §5, §11, dan §14 tetap berlaku.

### 23.11 Fondasi CRM Member [implementasi v0.33 — scope pemilik]

- `/dashboard/crm` dan `GET/POST /v1/crm` memakai sesi/MFA existing, status member Aktif dan scope pemilik pada setiap query. Data member lain tidak dapat dibaca/diubah melalui ID prospek, tugas atau template. Hubungan lead referral dengan CS perusahaan pada §23.1/§23.3 tetap; akses, penugasan dan reassignment CS belum diaktifkan karena rinciannya masih TBD.
- Pipeline fondasi semula **Prospek → Dihubungi → Follow Up → Tertarik → Terdaftar**; funnel/label terbaru mengikuti §23.14 tanpa menulis ulang histori. Member dapat memperbarui lima tahap sebelum registrasi sesuai §23.14 dengan pemeriksaan versi; Terdaftar hanya berasal dari registrasi sah. Kontak minimum nama/Email, sumber Manual/Referral, catatan interaksi, histori perubahan dan jadwal follow-up disimpan di PostgreSQL (`0020_member_crm`). Identitas/kepemilikan tidak dapat dipindahkan melalui input browser. Dedup hanya Email yang sama pada pemilik yang sama; tidak menyatukan data antar-member atau mengasumsikan first-click/last-click.
- Pengingat internal menghitung jadwal pending yang jatuh tempo dari waktu server, ditampilkan otomatis saat membuka/memperbarui dashboard dan dibaca ulang setiap menit ketika tab terlihat. Tidak memerlukan worker/cron atau kanal eksternal. Jadwal dapat diselesaikan/dibatalkan; histori permanen. Registrasi yang cocok membatalkan follow-up pending agar tidak terus mengingatkan prospek yang sudah terdaftar.
- Link referral existing menyediakan formulir **opsional** permintaan informasi. `GET/POST /v1/crm/referral` memvalidasi referral Aktif, permintaan dihubungi, dokumen privasi resmi Published dan OTP Email melalui adapter existing. Purpose OTP `crm_capture` terpisah dari `registration`/`login_mfa`, tidak dapat menjadi bukti aktivasi atau approval manual. Cookie context terenkripsi, Secure/HttpOnly/SameSite, terikat data/proses/referral dan expiry; tidak mengungkap wallet, token proses atau OTP. Provider gagal tidak dianggap terkirim dan tidak membuat lead/izin. Bukti request mencatat versi/hash dokumen, consent existing dan waktu server; ini bukan izin pemasaran massal.
- Konversi memakai **Email yang terverifikasi** dan sponsor final dari core registrasi, bukan ID prospek atau flag dari browser. Pada direct submission v0.41, konversi menunggu kode login Email sah dikonsumsi untuk member hasil registrasi yang sama; submit Email saja dan kode reset operator tidak cukup. Trigger setelah konsumsi bukti registrasi memeriksa aktivasi, redeem PIN berbayar, order dan snapshot pengiriman/consent dalam transaksi yang sama. Sumber Email OTP/manual Email yang sah dapat dicocokkan; kanal lain tidak diasumsikan memverifikasi Email. Retry tidak menambah konversi, rollback registrasi juga membatalkan perubahan CRM. Engine komisi dan aturan sponsor tidak diubah.
- Template Sharing/Edukasi/Nurturing berupa **draf pribadi yang dapat disimpan dan disalin**, berversi dan terisolasi per pemilik; `{referral}` disisipkan dari kode member server. Tidak ada seed materi resmi, klaim produk/penghasilan atau fitur kirim. Pengiriman otomatis CRM ke prospek tetap nonaktif; rangkuman internal ke member mengikuti §23.13. Untuk kanal prospek, izin penerima, kanal resmi, suppression/opt-out dan persetujuan konten tetap prasyarat sebelum integrasi pengiriman.
- Ringkasan hanya angka nyata milik member: jumlah prospek per tahap, jumlah Terdaftar dari total prospek dan jadwal jatuh tempo. Ini bukan metrik atribusi lintas-channel atau klaim pendapatan. Query daftar memakai batas/keyset dan indeks pemilik; mutasi idempotent dan perubahan/audit atomik. Tidak ada dependensi baru, perubahan VPS/Caddy/production DB atau deploy. Registrasi produksi tetap **503**.


### 23.12 Automasi CRM internal dan follow-up harian [FIX pemilik; implementasi v0.34–v0.35]

- **[FIX v0.35] Follow-up harian menggantikan pola Hari 0/3/7. Default maksimal satu pengingat/aktivitas per prospek per hari.** Penyajian awal Dashboard Member memakai **Kenalkan → Sapa → Dampingi** (diperbarui §23.14), menampilkan aktivitas hari ini dan tindakan yang disarankan. Urutan tetap memakai engine/tugas existing, bukan scheduler baru. Pengingat muncul saat dashboard dibuka/diperbarui; tidak mengirim notifikasi eksternal ketika tab ditutup.
- Auto Follow-Up membuat tugas pada tabel `crm_followups` existing saat prospek dibuat/berpindah tahap sesuai workflow aktif. Prospek yang sudah ada dan belum pernah diproses pada tahap tersebut diikutkan saat CRM dibuka/diperbarui, maksimal 25 per pembaruan. Satu entri tahap hanya memiliki satu run; satu langkah hanya memiliki satu tugas. Retry/concurrency dan kegagalan pembuatan tugas tidak menghasilkan duplikasi/hasil parsial.
- Auto Nurturing menyiapkan urutan materi pribadi pada tugas. Langkah berikutnya baru bisa diselesaikan setelah langkah sebelumnya selesai dan waktu server telah jatuh tempo. Pengingat dashboard hanya menawarkan langkah yang sudah terbuka; jadwal berikutnya tetap dapat dilihat di detail. **Selesai aktivitas bukan bukti pesan terkirim atau diterima.**
- Perubahan tahap membatalkan tugas otomatis yang masih pending dari tahap lama; workflow tahap baru mengikuti konfigurasi yang berlaku. Menonaktifkan workflow atau memilih **Hentikan urutan** menghentikan sisa tugas otomatis tanpa menghapus histori. Run yang sudah selesai/dihentikan tidak diulang saat refresh pada entri tahap yang sama. Tugas manual tetap mengikuti aturan existing; setelah registrasi sah, seluruh pending follow-up dihentikan sesuai §23.11.
- Auto Funneling memakai capture referral/OTP existing, jejak sumber dan tahap prospek, serta tombol **Daftarkan prospek** menuju alur Member Area existing. Tidak mengubah sponsor, registrasi, PIN atau pengakuan komisi. Auto Sharing menyiapkan materi dan link referral personal untuk disalin/dibagikan secara manual; tidak melakukan pengiriman Email/WA. Dokumen privasi dan bukti permintaan kontak tetap mengikuti §23.11.
- **[FIX v0.35] Superadmin mengelola jadwal, jeda, urutan, aktivasi dan materi per tahap melalui `/superadmin/crm`** dengan sesi sah dan MFA segar. Form member berfokus pada aktivitas, bukan konfigurasi workflow. Workflow pribadi versi lama dan histori tetap tersimpan; API legacy tidak dapat menimpa tahap yang sudah dikelola Superadmin. Pola resmi disalin secara internal ke versi engine milik member saat diperlukan, tanpa menyalin prospek/data member lain atau mengesahkan akses CS yang masih TBD.
- **[FIX v0.35] Materi mendukung teks, URL gambar, URL video dan link HTTPS**, tanpa isi/claim resmi bawaan. Variabel `{nama_prospek}`, `{nama_sponsor}` dan `{referral}` diisi dari data server; sponsor dalam pesan adalah member pemilik referral/prospek. Nama sponsor memakai snapshot penerima registrasi existing jika tersedia, selain itu kode member (bukan nama rekaan). Media dibuka melalui tautan oleh pengguna; tidak diambil otomatis oleh server. Pesan dan tautan disiapkan untuk ditinjau/disalin/kirim manual, bukan bukti delivery.
- Pengaturan harian memakai waktu UTC yang ditampilkan jelas (WIB = UTC+7), jeda awal sejak masuk tahap dan default jeda berikutnya **1 hari**; Superadmin dapat memperpanjang jeda dan mengurutkan materi. Maksimal 20 langkah per versi tetap membatasi beban. Jadwal yang terlewat tidak menumpuk menjadi beberapa tindakan di hari yang sama; ledger unik prospek/hari dan kunci transaksi menahan penyelesaian kedua, termasuk tugas manual, pergantian tahap dan concurrency. Jadwal belum jatuh tempo tidak bisa diselesaikan. Setelah urutan selesai, materi tidak diulang otomatis tanpa konfigurasi perjalanan baru.
- **[FIX v0.35] Respons yang benar-benar diterima dapat dicatat member** sebagai Dihubungi/Follow Up/Tertarik dan memindahkan tahap/urutan berikutnya. Penolakan atau opt-out mencatat suppression permanen untuk lead tersebut, membatalkan seluruh tugas pending dan mencegah penjadwalan/aktivasi ulang melalui UI/API member. Pencatatan ini bukan bukti respons kanal dari provider. Terdaftar tetap hanya dari registrasi sah (§23.11); tidak ada perubahan core registrasi. Opt-out tercatat tidak berubah menjadi izin baru hanya karena tahap berubah.
- Revisi materi/jadwal append-only mencatat versi, Superadmin, alasan dan timestamp server; run lama mempertahankan snapshot materi. Menonaktifkan program langsung menahan tugas pada pemeriksaan server, lalu membatalkan run terkait secara terbatas saat dashboard diperbarui; versi lama tidak diam-diam aktif kembali. Rollback ditolak jika audit/histori baru sudah ada. Adapter kanal menyediakan pesan manual siap salin; **Email/WA otomatis ke prospek tetap nonaktif**; pengecualian rangkuman internal ke member mengikuti §23.13, tanpa scraping, blast atau pengiriman tanpa izin. Mengaktifkan kanal memerlukan izin penerima dan provider resmi; tidak ada integrasi outbound dalam scope ini.
- Auto Tracking memakai angka nyata dari database: prospek/konversi registrasi existing, workflow berjalan/selesai/dihentikan, tugas yang ditandai selesai dan catatan interaksi. Tidak menambah klaim penghasilan atau metrik delivery pemasaran. Kanal outbound, consent/opt-out pengiriman, konten resmi dan hak CS tetap memenuhi gate/TBD terdahulu.
- Migrasi `0021_crm_internal_automation` menambah versi/langkah/run/event workflow dan relasi ke tugas existing. Migrasi tambahan `0022_crm_daily_followup` memperluas engine tersebut tanpa mengubah migrasi lama. Eksekusi memakai trigger, transaksi dan query terbatas di PostgreSQL; tidak menambah dependensi, worker, cron, Redis atau konfigurasi VPS. Seluruh otorisasi/status member tetap diperiksa server. Pengujian hanya database terisolasi; tanpa deploy, registrasi produksi tetap **503**.

### 23.13 Smart Reminder Email untuk member [FIX pemilik; implementasi v0.36]

- Maksimal **satu rangkuman CRM per member per hari menurut zona waktu konfigurasi**. Guard 24 jam tambahan mencegah pengiriman kedua akibat perubahan zona waktu/DST. Penerima hanya Email akun existing yang diprovisikan server dengan referensi verifikasi kontak sah (`login_credentials.contact_verification_ref`), credential aktif dan status member Aktif. Alamat browser/kontak prospek tidak pernah menjadi tujuan Email.
- Member memilih mengaktifkan/menonaktifkan rangkuman melalui sesi sah di CRM. Pilihan berversi, timestamp server, hash Email dan versi kredensial mengikat izin ke akun/kontak yang telah diverifikasi; perubahan kredensial/alamat memerlukan pilihan baru. Tidak ada opt-in otomatis. Izin ini **bukan** izin pemasaran atau pesan otomatis kepada prospek.
- Superadmin dengan MFA segar mengelola aktivasi, zona waktu IANA, jam rangkuman, awal/akhir jam tenang, subjek dan template melalui UI CRM existing. Konfigurasi append-only mencatat versi, aktor, alasan dan waktu server. Jadwal tidak boleh berada dalam jam tenang; pengiriman tidak aktif sebelum konfigurasi disimpan dan member mengizinkan. Template operasional hanya memakai `{member}`, `{activities}` dan `{dashboard}`, bukan teks legal atau klaim penghasilan.
- Isi berasal dari tugas CRM pending/jatuh tempo, urutan yang terbuka, kepemilikan member dan materi tersimpan. Maksimal 10 prospek per rangkuman, satu tugas per prospek. Nama, alasan faktual berupa jadwal/tahap dan saran pesan dipersonalisasi dari data existing; tidak menebak percakapan, kebutuhan atau kondisi emosional. Prospek Terdaftar, menolak, opt-out, tugas batal/selesai atau konfigurasi yang tidak lagi mengizinkan dikeluarkan. Jika bukti izin prospek atau materi tidak lengkap/ambigu, seluruh pesan menjadi arahan singkat membuka dashboard tanpa detail personal.
- Worker memvalidasi ulang konfigurasi, jam/zona, izin member, verifikasi/alamat akun, status/kepemilikan serta kelayakan tugas **tepat sebelum SMTP**. Lock transaksi menahan perubahan yang bertentangan selama pengiriman terbatas; snapshot dibaca ulang setelah menunggu lock prospek. Jam tenang/hari diperiksa lagi sebelum SMTP DATA. Tidak menyimpan body/Email/prospek mentah pada audit pengiriman.
- Migrasi tambahan `0023_crm_smart_reminders` menyimpan versi kebijakan/izin, satu delivery unik member/hari dan audit attempt. Job mengikat versi izin penerima serta template, memakai Message-ID stabil dan klaim transaksi untuk worker bersamaan. SMTP acceptance dicatat sebagai diterima server SMTP, **bukan bukti diterima/dibaca penerima**. Retry hanya jika terbukti tidak diterima SMTP, maksimal tiga attempt dengan jeda retry 15 lalu 30 menit dan tetap memeriksa seluruh kelayakan. Timeout setelah DATA, crash, atau kegagalan commit setelah SMTP menghasilkan **UNKNOWN**, tidak otomatis dikirim ulang. Lease attempt yang kedaluwarsa juga UNKNOWN; histori tidak dihapus dan rollback berisi audit/izin/config ditolak.
- `bin/crm-smart-reminders.ts` adalah worker internal berbatas batch, memakai SMTP TLS/STARTTLS existing dan environment privat; tidak ada endpoint dispatch publik, cron/service baru yang dipasang atau deploy dalam pekerjaan ini. Pengujian adapter/protokol hanya fixture terisolasi, tanpa Email nyata. Adapter WhatsApp tersedia sebagai kontrak belum aktif; **blast, scraping dan outbound otomatis ke prospek tidak dibuka**. Aktivasi operasional worker dilakukan terkontrol setelah konfigurasi/izin tersedia. Registrasi produksi tetap **503**.

---


### 23.14 Smart CRM bisnis enam tahap [FIX pemilik — v0.37]

- Funnel: **Prospecting → Inviting → Presenting → Follow-Up → Closing → Duplication**. Training & Event mendukung seluruh tahapan. UI Member menyediakan **Cari & Undang Prospek**, **Follow-Up Hari Ini**, dan **Closing & Mulai Bisnis**. Ini memperbarui penyajian Kenalkan/Sapa/Dampingi dan pipeline fondasi pada §23.10–§23.12; batas satu aktivitas per prospek per hari, scope pemilik, penolakan/opt-out dan izin kanal tetap berlaku.
- Kode tersimpan dipertahankan demi histori: `PROSPECT` = Prospecting, `CONTACTED` = Inviting, `PRESENTING` = Presenting (tambahan), `FOLLOW_UP` = Follow-Up, `INTERESTED` = fase Closing/siap registrasi, `REGISTERED` = registrasi sah dan akses menuju Duplication. **Perubahan tahap manual bukan penjualan atau closing terverifikasi.** `REGISTERED` tetap hanya dari core registrasi PIN berbayar, kode redeem rahasia sesuai §2A.7B, bukti kontak yang sah untuk pencocokan CRM (menyusul saat login Email pada direct submission §2A.7B), consent, aktivasi serta order pengiriman atomik existing (§2A/§24.8); guard publik tetap **503**.
- Duplication berarti member baru dapat memakai pola bisnis dan materi resmi yang sama di CRM miliknya, setelah autentikasi existing sah; bukan klaim bahwa member telah melakukan aktivitas duplikasi. Prospek/data pribadi tidak disalin antar-member. Program resmi diambil engine existing ketika prospek milik member mulai ditangani. Tidak membuat kredensial atau bypass onboarding/login.
- Superadmin + MFA segar mengelola materi, template isi pesan, urutan, ritme/jeda, waktu dan aktivasi di keenam tahap melalui program berversi existing. Setiap materi dapat ditandai Materi Tahap, Training, atau Event, memakai teks/gambar/video/link existing. Tidak menambah event booking, provider, materi/klaim resmi bawaan, atau pengiriman otomatis.
- Program Duplication dipakai sebagai sumber pembelajaran member; tidak membuat kembali follow-up untuk prospek yang sudah terdaftar. `REGISTERED`, penolakan, dan opt-out tetap disaring oleh guard/engine/reminder server existing. Selesai tugas bukan bukti pesan terkirim; pengiriman prospek tetap manual setelah meninjau izin. Smart Reminder member tetap mengikuti §23.13.
- Migrasi tambahan `0024_crm_business_funnel` memperluas constraint tanpa mengubah kode/histori lama; kategori materi ikut snapshot saat engine menyalin program. Rollback menolak menghilangkan histori fitur baru. UI memakai Brand Kit V2, navigasi tiga aktivitas pada mobile, teks/tombol lebih besar, detail tambahan dapat dibuka saat dibutuhkan. Tracking hanya jumlah prospek, jadwal, aktivitas dan registrasi sah dari data existing.
- Implementasi dan tes hanya source/schema disposable `hepipro_p02a_test`. Tidak mengubah engine komisi, bisnis FIX lainnya, Caddy, database produksi maupun build preview live; belum deploy.


## 24. Rancangan komisi HepiPro — HS, HG, HSU [PRD v0.4; belum aktif]

**Sumber:** `HEPIPRO_PRD_KOMISI_TERPADU_v0.4.md`. Nama resmi **Hepi Sponsor (HS)**, **Hepi Generation (HG; dahulu BoGen)**, dan **Hepi Step Up (HSU; dahulu bonus Matrix 5/Push-Up/BPU)** adalah [FIX] untuk penamaan. Bab ini mencatat rancangan mekanisme dan nominal/default contoh tanpa mengubah gate §5, §9, §14 atau keputusan terbuka §3. Tidak ada komisi yang boleh dihitung atau diposting produksi hanya karena bab ini ditambahkan.

### 24.1 Definisi closing dan sumber bonus

**Closing Registrasi:** member baru mendaftar sekaligus membeli paket produk suplemen HepiPro. **Pemicu HS/HG/HSU Registrasi adalah pembelian paket produk yang valid dan memenuhi syarat pengakuan penjualan**, bukan event `member_registered`, `registration_fee_paid`, atau pendaftaran semata. Pembelian PIN pendaftaran saja **tidak menghasilkan komisi**. PIN tetap diwajibkan untuk aktivasi member menurut §2A.2. **[FIX O-009 — v0.31]** penjualan produk Registrasi diakui ketika redeem PIN terbayar sah, aktivasi member dan pembuatan order paket produk berhasil dalam satu transaksi. Pembayaran PIN asal merupakan penyelesaian hak produk, termasuk setelah transfer, tanpa pembayaran/bukti paket terpisah. Pembelian atau transfer PIN sendiri bukan sumber komisi. Kelayakan SKU serta plan resmi aktif tetap mengikuti gate §3 O-002/O-003/O-004 dan §9.4; waktu pengakuan telah ditutup oleh §24.8.

Satu closing Registrasi yang valid dihitung sekali pada urutan closing lifetime sponsor langsung. Repeat Order (RO) dapat dilakukan berulang kali menurut §2A.2B; setiap transaksi valid dievaluasi tersendiri dan **tidak** menambah hitungan closing Registrasi atau mengubah status Qualified. Perubahan nominal berlaku untuk peristiwa berikutnya dan tidak menghitung ulang histori secara otomatis.

### 24.2 Hepi Sponsor (HS)

- Penerima: sponsor langsung pada sponsor tree tunggal §2A.1. Jumlah sponsor langsung dan downline tetap tanpa batas.
- Nominal default PRD per Paket Registrasi: closing langsung **ke-1 sampai ke-5 Rp800.000**; **ke-6 dan seterusnya Rp1.000.000**. Closing ke-5 tetap Rp800.000; tarif ke-6 tidak berlaku retroaktif.
- Sponsor menjadi **Qualified (Q) setelah 5 closing langsung lifetime** pada ambang default. Hitungan lifetime tidak reset dan tidak punya batas maksimal closing; ambang Q dapat dikonfigurasi Superadmin menurut PRD. Dampak jika ambang diubah masih [TBD].
- Maksimal satu alokasi HS per closing Registrasi valid; RO tidak memicu HS Registrasi.
- HS RO [FIX]: bonus flat kepada sponsor langsung pembeli pada setiap transaksi RO valid, memakai satu field nominal Paket RO (§24.7). Tier closing First Order/Registrasi ke-1–5 dan ke-6+ tidak dipakai pada RO.

### 24.3 Hepi Generation (HG)

- Gen 1 adalah sponsor langsung; Gen 2 sponsornya, dan seterusnya pada sponsor tree yang sama. **HG maksimal Gen 1–10** untuk penerima dari satu transaksi; Gen 11+ tidak memperoleh HG dari transaksi itu. Kedalaman jaringan sendiri tetap tanpa batas.
- HG Registrasi bersumber dari pembelian paket produk valid pada closing Registrasi. HG RO [FIX] mengikuti struktur sponsor Gen 1–10 seperti First Order pada setiap transaksi RO valid; sepuluh field nominal Gen 1–10 per Paket RO terpisah dari Registrasi (§24.7). Nilai positif tetap mengikuti kelayakan yang berlaku.
- Nominal tiap `paket × Gen 1..10` dapat berbeda dan dikonfigurasi Superadmin. **Rp25.000 per Gen untuk Registrasi hanya contoh audit**: sepuluh alokasi maksimal Rp250.000; nominal final tiap paket/Gen masih [TBD].
- Maksimal satu alokasi HG pada masing-masing Gen 1–10 per transaksi yang memenuhi syarat.

### 24.4 Hepi Step Up (HSU) — Matrix 5

- Hanya member **Qualified** dapat menerima HSU. Sponsor langsung urutan **ke-6 dan seterusnya** milik member Q masing-masing menjadi **akar matrix tersendiri** bagi Q; pendaftaran akar itu sendiri **tidak** membayar HSU.
- Pada setiap node dalam matrix, hanya **lima closing langsung pertama** yang masuk sebagai cabang matrix penerima di atasnya. Lebar maksimum 5 per node, **kedalaman tanpa batas**; ini bukan batas jumlah sponsor atau placement manual pada jaringan §2A.1.
- Cabang closing langsung **ke-6+ dari suatu node**, termasuk seluruh turunannya, keluar dari matrix upline tersebut. Cabang itu dapat menjadi akar matrix untuk node sendiri bila node Qualified.
- Setiap closing Registrasi yang masuk posisi matrix memicu **maksimal satu HSU untuk satu pemilik matrix Q**, tanpa menunggu lima posisi penuh. Closing langsung ke-6+ adalah akar baru dan menghasilkan **HSU Rp0 untuk pendaftaran akar**.
- **Rp200.000 per posisi Registrasi hanya nominal contoh/default sementara [TBD]**. HSU RO [FIX mekanisme dasar] memakai Matrix 5 berkedalaman tanpa batas yang sudah terbentuk dari First Order/Registrasi; RO tidak membuat matrix, akar, cabang, atau posisi baru. Hanya pemilik matrix yang Qualified dapat menerima HSU RO sesuai struktur yang sudah ada. Satu field nominal per Paket RO tersedia (§24.7); detail atribusi transaksi RO ke penerima matrix dalam kasus yang belum dijelaskan tetap [TBD].

### 24.5 Batas alokasi dan simulasi nominal contoh

Per satu closing Registrasi valid: **HS maksimal 1 alokasi, HG maksimal 10 alokasi, HSU maksimal 1 alokasi** (maksimal 12 alokasi dari tiga jenis bonus). HS Rp1.000.000 pada closing ke-6+ dan HSU Rp200.000 **tidak dibayar bersama** untuk satu closing karena closing ke-6+ menjadi akar baru, bukan posisi HSU.

| Posisi closing sponsor langsung | HS | HG contoh 10 × Rp25.000 | HSU contoh | Total contoh |
|---|---:|---:|---:|---:|
| Ke-1–5, di luar matrix Q | Rp800.000 | Rp250.000 | Rp0 | Rp1.050.000 |
| Ke-1–5, masuk matrix Q | Rp800.000 | Rp250.000 | Rp200.000 | **Rp1.250.000** |
| Ke-6+, akar matrix baru | Rp1.000.000 | Rp250.000 | Rp0 | **Rp1.250.000** |

**Rp1.250.000 adalah maksimum simulasi dengan nominal contoh, bukan hard cap permanen atau tarif semua paket.** Untuk paket `p`, rumus audit PRD tetap `MAX_BONUS[p] = max(S_first5[p] + P[p], S_6plus[p]) + Σ G[p,g]` untuk `g=1..10`, memakai tarif aktual yang kelak disetujui. Keputusan menjadikan angka contoh sebagai hard cap masih [TBD]. Simulasi duplikasi 10 closing/member sampai Gen 10 ada di PRD §8; itu ilustrasi matematika, bukan proyeksi.

### 24.6 Keputusan yang tetap terbuka

Semua [TBD] PRD §9 tetap berlaku: nominal final RO (HS, HG, HSU) dan HG tiap paket/Gen Registrasi sampai diisi Superadmin; detail atribusi HSU RO ke pemilik Matrix 5 Qualified dalam kasus yang belum dijelaskan dan nilai final HSU Registrasi; dampak pembatalan terhadap urutan closing, Q, dan matrix; akibat perubahan ambang Q default 5 terhadap akar ke-6 dan histori; hard cap atau sekadar contoh Rp1.250.000; serta syarat HG tambahan di luar posisi Gen 1–10. Keputusan terbuka blueprint §3, termasuk O-004, O-008 dan O-021–O-022 tidak otomatis ditutup oleh rangkuman ini; alur O-023 mengikuti §24.9 [FIX v0.44], sedangkan koreksi histori tetap TBD. O-009 tetap mengikuti §24.8, tanpa mengarang nominal atau formula refund.

### 24.7 Konfigurasi nominal setiap Paket RO [FIX konfigurasi; kelayakan TBD]

| Komisi | Field nominal Rupiah per Paket RO |
|---|---|
| HS | 1 field `HS` |
| HG | 10 field terpisah: `HG Gen 1`, `HG Gen 2`, `HG Gen 3`, `HG Gen 4`, `HG Gen 5`, `HG Gen 6`, `HG Gen 7`, `HG Gen 8`, `HG Gen 9`, `HG Gen 10` |
| HSU | 1 field `HSU` |

- Total **12 field nominal per Paket RO** dapat diedit Superadmin. Konfigurasi Paket RO dan Paket Registrasi terpisah; perubahan salah satunya tidak mengubah nominal yang lain.
- Nilai awal setiap field RO **Rp0**. Nominal final RO tetap [TBD]; tidak ada nilai positif default. **Rp0** berarti komisi terkait nonaktif/tidak diberikan; nilai **lebih dari Rp0** hanya dapat dihitung bila syarat kelayakan yang berlaku telah dipenuhi.
- RO dapat dilakukan berulang kali; setiap transaksi valid dievaluasi tersendiri. RO tidak menambah closing langsung lifetime, mengubah status Qualified, atau membuat posisi Matrix 5. Perubahan konfigurasi berlaku untuk transaksi berikutnya melalui versi/tanggal efektif, tanpa mengubah histori komisi.
- HS RO flat kepada sponsor langsung tanpa tier First Order; HG RO mengikuti Gen 1–10; HSU RO memakai Matrix 5 First Order yang sudah terbentuk, hanya untuk pemilik matrix Qualified. Detail atribusi HSU RO yang belum ditetapkan tetap [TBD]. Field nominal tidak mengaktifkan pembayaran sebelum aturan terkait disetujui.


### 24.8 Pengakuan penjualan dan sumber engine [FIX O-009 — v0.31]

1. **Registrasi:** penjualan diakui setelah redeem PIN terbayar sah, aktivasi member dan order paket produk beserta detail pengiriman berhasil **dalam satu transaksi PostgreSQL**. Consent dan aturan akses Email/verifikasi existing mengikuti keputusan direct submission v0.41 (§2A.7B, §2A.12); tidak ada OTP/approval pendaftar tambahan sebelum submit. Sumber server menelusuri receipt/event pembayaran asal PIN, issuance dan kecocokan paket; perpindahan pemilik PIN tidak menghilangkan provenance pembayaran. Tidak ada penagihan atau bukti pembayaran paket terpisah.
2. **Pembelian atau transfer PIN saja tidak menghasilkan komisi. RO:** keputusan terbaru pemilik menetapkan pembayaran PIN yang telah diverifikasi perusahaan sebagai bukti pembayaran produk RO **ketika** PIN milik member Aktif ditebus untuk satu paket RO kompatibel dan order beserta detail pengiriman berhasil atomik. Tidak ada tagihan kedua. Bukti upload, flag `paid`, atau input pengguna tanpa provenance pembayaran PIN bukan bukti. RO tidak menambah closing lifetime atau posisi matrix. Jalur receipt pembayaran RO existing tetap berlaku untuk order lama; tidak menjadi syarat tambahan bagi RO yang memakai PIN.
3. Perubahan status pengiriman tidak menjadi penjualan atau komisi kedua. Satu order memiliki satu run; retry mengembalikan snapshot semula, bukan memilih plan atau mengalokasikan lagi.
4. **Plan yang dipakai harus aktif pada waktu pengakuan penjualan server**, bukan sekadar konfigurasi terbaru atau waktu pembuatan order. Superadmin mengaktifkan versi plan langsung melalui §24.9 [FIX v0.44]; sistem mematok SKU dari Paket Produk, versi konfigurasi, identitas Superadmin dan waktu aktivasi dalam histori ter-audit. Referensi persetujuan Business/Finance, referensi SKU, SHA-256 manual dan dokumen wajib tidak lagi menjadi syarat aktivasi plan. Histori plan lama beserta bukti lamanya tetap utuh.
5. **Tanpa plan resmi aktif: tidak ada perhitungan/alokasi komisi nyata, dan angka contoh PRD tidak digunakan.** Penjualan sah dicatat sebagai `NO_ACTIVE_PLAN` dengan alokasi kosong; closing lifetime dan struktur Matrix 5 tetap tercatat dari penjualan Registrasi yang sah. Publikasi plan berikutnya tidak otomatis menghitung ulang penjualan lama.
6. Pembatalan/refund tidak boleh menghapus atau menimpa histori. Penyesuaian hanya berdasarkan aturan dan otorisasi yang telah disahkan, dengan audit yang mengacu ke transaksi asal. Formula/nominal reversal dan dampak pada Q/urutan/matrix yang belum disahkan tetap [TBD]; tidak ada penyesuaian otomatis dalam implementasi ini.

**Implementasi:** migrasi `0018_eligible_product_sales` dan `0031_pin_types_repeat_order`, registry plan resmi serta sumber PostgreSQL di [plans.ts](apps/web/lib/commissions/plans.ts)/[sales.ts](apps/web/lib/commissions/sales.ts); registrasi memakai [flow.ts](apps/web/lib/registration/flow.ts) dan engine HS/HG/HSU/RO yang sama. Receipt RO terpisah tetap tersedia untuk order lama; RO dengan PIN memakai provenance pembayaran pembelian PIN, redeem dan pengiriman atomik sebagai sumber. Line paket yang sudah diselesaikan lewat PIN mencatat **tambahan tagihan Rp0**, bukan menetapkan harga ritel atau menagih ulang. Event penjualan append-only mematok timestamp/plan dari server sebelum engine; tidak dibuat dari frontend atau status pengiriman. Metadata run lama tetap `LEGACY`; atribusi HSU RO belum ditetapkan tetap menolak perhitungan bila nominal positif. Registrasi produksi tetap **503**; tanpa migrasi produksi atau deploy.


### 24.9 Dashboard plan komisi resmi [FIX — v0.44; menggantikan alur v0.32]

- Superadmin mengelola nominal dengan konfigurasi existing: HS Registrasi closing kumulatif 1–5/6+, HG Gen 1–10, HSU dan 12 nominal RO terpisah per paket yang terhubung ke SKU. Tidak ada nominal/SKU/plan contoh yang dimasukkan sebagai data resmi. Matrix 5, kedalaman unlimited dan Qualified default 5 tetap; dampak perubahan ambang yang belum disahkan tetap TBD dan tidak ditambahkan sebagai input yang dapat mengubah engine.
- **Superadmin → Pengaturan Komisi → pilih Paket Produk → isi HS/HG/HSU/RO → Simpan & Aktifkan.** Satu tindakan menyimpan tarif Rupiah lengkap dan langsung mengaktifkan versi plan baru. SKU, jenis produk dan nilai paket mengikuti Paket Produk existing; tidak diinput ulang. Detail HG dapat dibuka saat perlu. Status plan terlihat di halaman yang sama.
- Hanya Superadmin dengan sesi sah dan **MFA segar** dapat mengaktifkan. Server memeriksa seluruh tarif sebagai bilangan Rupiah valid, paket aktif, SKU paket yang tersedia, versi konfigurasi dan versi plan; perubahan bersamaan yang memakai versi lama ditolak. Aktivasi, konfigurasi dan audit commit/rollback dalam satu transaksi. Tidak ada approval tambahan, alasan wajib, upload bukti, hash manual atau konfirmasi berlapis.
- Versi konfigurasi dan plan bertambah otomatis; identitas Superadmin, waktu efektif serta perubahan tercatat otomatis. Plan lama, draft lama, referensi historis dan alokasi komisi tetap immutable. Tarif baru hanya dipakai transaksi eligible berikutnya sesuai waktu efektif; transaksi lama tidak dihitung ulang. Aktivasi plan tidak membuka pencairan, pembayaran atau transaksi produksi yang masih terkunci. Produk digital yang eligibility SKU-nya masih [TBD] tetap tidak dapat diaktifkan melalui alur langsung.
- Migrasi `0032_direct_commission_activation` melonggarkan kolom approval legacy pada release baru tanpa menghapus histori lama. Engine, formula HS/HG/HSU/RO, O-009 dan register plan existing tetap dipakai. Tidak ada seed nominal atau SKU; adapter pembayaran RO boleh pending; registrasi tetap **503**, tanpa deploy atau perubahan VPS/Caddy/database produksi.

---

## Riwayat perubahan

| Versi | Tanggal | Perubahan |
|---|---|---|
| 0.1 | 6 Nov 2026 | Blueprint awal single-company MLM, hybrid TBD, skala 1 juta+. |
| 0.2 | 6 Nov 2026 | Standar proses & coding: to the point, clean code, minimal diff, no overengineering, no breaking changes, disiplin test, template Codex. |
| 0.3 | 6 Nov 2026 | Panduan untuk pemilik proyek nol coding: langkah klik-per-klik, salin-tempel, verifikasi, penanganan error, dan checkpoint. |
| 0.4 | 6 Nov 2026 | Sinkronisasi STEP 2: sponsor langsung, tanpa placement, tanpa batas downline/kedalaman, HP code dinamis, sponsor default, admin correction, member Aktif saja merekrut, registrasi/aktivasi otomatis dengan voucher berbayar, dan legal gate voucher. |
| 0.5 | 6 Nov 2026 | Tambah Repeat Order menggunakan order engine existing, komisi yang bisa dikonfigurasi via versioned rule, legal gate, aturan refund/idempotency, API, QA, dan keputusan TBD. |
| 0.6 | 6 Nov 2026 | Tambah Security & Anti-Fraud Plan: threat matrix, guardrails Codex, CI/security tests, pengamanan voucher/sponsor/komisi/payout, incident response, release gate dan tes SEC-001–012. |
| 0.7 | 6 Nov 2026 | Persetujuan 21 usulan teknis A01–D07 sebagai FIX (sebagian FIX konsep/prinsip); A05 Redis + BullMQ tetap USULAN; tambah decision register dan daftar TBD yang dilindungi. |
| 0.8 | 6 Nov 2026 | Branding platform diganti menjadi HepiPro, kode member tetap `HP`. |
| 0.9 | 6 Nov 2026 | Catat SSH Key IDCloudHost dan SOP koneksi VS Code Remote-SSH secara aman; saat itu IP/status koneksi belum terverifikasi. |
| 0.10 | 6 Nov 2026 | Catat VPS Running, domain hepipro.com, IP, Remote-SSH berhasil, update OS/firewall/SSH, folder proyek sudah dibuat, serta tugas berikutnya untuk Codex. Komisi/legal tetap TBD. |
| 0.11 | 6 Nov 2026 | Tetapkan arah visual Clean Light, putih/abu-abu dengan aksen emerald/teal, mobile-first, ringan, dan konsisten; catat hasil P01 tanpa memulai coding UI. |
| 0.12 | 6 Nov 2026 | Integrasi addendum `HEPIPRO_CRM_FUNNEL_SPEC_v0.1.md` sebagai bab 23 [USULAN]: CRM, funnel TOFU/MOFU/BOFU, automation, AI Assistant, Communication Gateway, consent dan gate; keputusan lama tetap. |
| 0.13 | 6 Nov 2026 | Klarifikasi konsep lead referral terkait bersama pemilik link dan CS perusahaan; penugasan CS tidak menetapkan sponsor, detail akses tetap TBD. |
| 0.14 | 6 Nov 2026 | Sinkronkan PRD Komisi v0.4 sebagai bab 24: closing berbasis pembelian paket valid, bukan pendaftaran/voucher; catat HS/HG/HSU, Qualified default 5, HG 10 Gen, HSU Matrix 5, dan maksimum simulasi Rp1.250.000. Semua TBD/gate tetap. |
| 0.15 | 6 Nov 2026 | Tetapkan 12 field nominal Rupiah per Paket RO untuk HS/HG/HSU, Superadmin dapat mengedit, nilai awal Rp0/nonaktif, terpisah dari Registrasi dan tanpa perubahan histori; mekanisme HS dan HSU RO tetap TBD. Sinkron dengan PRD v0.4. |
| 0.16 | 6 Nov 2026 | Sinkronkan mekanisme RO dari PRD v0.4: HS flat ke sponsor langsung tanpa tier First Order; HG Gen 1–10; HSU memakai Matrix 5 First Order yang sudah terbentuk tanpa posisi baru, hanya pemilik matrix Qualified. RO dapat berulang tanpa mengubah closing/Q; nominal final dan detail atribusi HSU RO tetap TBD. |
| 0.17 | 6 Nov 2026 | Tetapkan URL Landing Page/referral, `/register`, `/login`, dan `/dashboard` menggantikan arah `/app`; referral kode HP case-insensitive dipertahankan sepanjang funnel dan divalidasi ulang server. Catat menu Daftarkan Member Baru dengan sponsor member login Aktif dan dropdown voucher Available miliknya yang dibeli dari stokis; pertahankan One-Flow Registration. Tambah batas implementasi P03-A/B/D1, gap kepemilikan voucher/pembayaran/identitas, dan TBD terkait; endpoint registrasi tetap 503. Aturan sponsor, voucher sekali pakai, dan komisi sebelumnya tidak diubah. |
| 0.18 | 6 Nov 2026 | Tetapkan voucher universal 1 VC = 1 paket dari kelompok nilai setara, pilihan produk saat registrasi dan pengiriman perusahaan. Catat pembeli langsung Member/Stokis/Master Stokis, konfigurasi minimum order/grup/harga/rabat oleh Superadmin tanpa default atau rabat kelipatan otomatis, penjualan grup Master Stokis ke Stokis, transfer antar member satuan/massal, satu pemilik aktif dan sekali redeem, serta fitur voucher Member Area. Selaraskan TBD lama dan perluas dropdown milik member dari pembatasan asal stokis v0.17; bedakan transfer dari jual-beli/bukti pembayaran. Catat kebutuhan migrasi schema/P03 dan keamanan tampilan kode; sponsor, komisi dan One-Flow tetap, endpoint registrasi 503. |
| 0.19 | 7 Nov 2026 | Tambah §2A.9 [FIX]: VC Available dengan kepemilikan/otorisasi sah; redeem dan aktivasi otomatis membuat tepat satu order pengiriman secara atomik/idempotent ke antrean Admin. Paket sesuai pilihan registrasi, data pengiriman dari penerima yang didaftarkan; Admin mengisi kurir/resi dan status Menunggu Proses → Diproses → Dikirim → Selesai, dipantau member. Pengiriman gagal tidak mengaktifkan kembali VC; referral publik tidak menampilkan voucher sponsor. Catat batas implementasi P03 dan TBD fulfillment, tanpa perubahan sponsor/komisi/One-Flow atau aktivasi endpoint 503. |
| 0.20 | 7 Nov 2026 | Catat §2A.10 [FIX]: OTP jalur utama, fase Email-first selama WA API belum tersedia dan WhatsApp-ready; cukup satu kanal, kanal kedua dapat menyusul. Tambah alternatif manual oleh Superadmin terautentikasi ketika OTP tidak dapat digunakan, status Pending/Approved/Rejected, alasan/bukti/admin/timestamp/audit wajib dan tanpa bypass frontend. Manual hanya menggantikan verifikasi kontak; pembayaran, VC, sponsor, consent dan gate lain tetap. Sinkronkan desain OTP; dokumentasi saja, endpoint 503. |
| 0.21 | 7 Nov 2026 | Implementasi internal verifikasi: migrasi 0008, OTP Email SMTP TLS/STARTTLS, adapter WhatsApp belum aktif, expiry/attempts/cooldown/limit PostgreSQL, manual Superadmin dengan JWT/MFA/grant aktif serta audit atomik. Bukti kontak terikat subjek/proses dan dikonsumsi dalam transaksi registrasi; guard publik tetap 503. Parameter/provider/session/bukti yang belum disetujui tetap TBD, tanpa rahasia atau default produksi; tanpa deployment atau perubahan aturan komisi/VC/pengiriman. |
| 0.22 | 7 Nov 2026 | Tetapkan MFA opsional default Member/Stokis/Master Stokis/Admin dan wajib Superadmin; Trusted Device opt-in setelah MFA, default 30 hari dengan pilihan 7/30/90, kontrol dan revoke Superadmin serta audit. Selaraskan frasa MFA admin sebelumnya. Tambah fondasi internal migrasi 0009, hash token/cookie aman, validasi akun/kebijakan/expiry/revoke dan kebutuhan MFA segar untuk tindakan sensitif. Gunakan verifier existing; tanpa login/issuer/sesi nyata layanan menolak dan tidak mengaktifkan bypass. OTP/manual, komisi/VC/pengiriman, produksi dan endpoint registrasi 503 dipertahankan. |
| 0.23 | 7 Nov 2026 | Implementasi P03-H1: login email/password scrypt, sesi PostgreSQL/cookie aman, expiry/logout/revoke, role/izin server, rate limit dan CSRF. Reuse OTP/MFA/Trusted Device dengan tujuan login terpisah dan transaksi atomik OTP–sesi–kepercayaan perangkat. Tambah migrasi 0010, endpoint auth dan konfigurasi tanpa rahasia/default policy; API profil/sponsor memakai sesi aktif. Perbaiki timestamp enrollment Trusted Device agar expiry konsisten. Tanpa provisioning Superadmin otomatis, perubahan bisnis, produksi atau deployment; registrasi tetap 503. |
| 0.24 | 7 Nov 2026 | Implementasi internal pembelian VC perusahaan memakai order/item dan kepemilikan existing: migrasi 0011, grup versi per role dengan harga/rabat eksplisit tanpa default, pencatatan pembayaran/event, penerbitan atomik/idempotent, kode hash/enkripsi serta wallet yang mengikuti transfer. Reuse sesi/MFA P03-H1 dalam transaksi. Adapter runtime pembayaran tetap unavailable; tidak ada pembayaran nyata, perubahan formula bisnis/komisi/CRM, migrasi produksi atau deploy. Seluruh TBD dan registrasi 503 dipertahankan. |
| 0.25 | 7 Nov 2026 | Tetapkan dan implementasikan pembayaran VC transfer bank manual: rekening berversi oleh Superadmin, upload bukti privat, empat status pembayaran, pencocokan mutasi oleh Superadmin dengan MFA segar dan audit, deduplikasi mutasi/approval serta penerbitan lewat core existing dalam satu transaksi. Tambah migrasi 0012, API terproteksi dan outbox Email dengan retry saat SMTP gagal; reuse SMTP TLS/STARTTLS dan adapter WhatsApp unavailable. Lengkapi UI Superadmin rekening (daftar/tambah/edit/aktif/nonaktif), daftar pengelolaan terpisah dengan MFA segar, serta tes audit, visibilitas rekening dan snapshot order. Tidak ada gateway wajib, rekening/harga default, pembayaran/bukti palsu, perubahan komisi/CRM, konfigurasi VPS, migrasi produksi atau deploy; registrasi tetap 503. |
| 0.26 | 7 Nov 2026 | Implementasikan UI registrasi/referral dan menu Daftarkan Member Baru dengan Brand Kit V2 FIX sesuai pilihan pemilik. Tambahkan adapter internal ke core sesi/VC/OTP/manual/consent/pengiriman; context cookie terikat subjek/data, consent dan aktivasi atomik, retry/concurrency serta E2E HTTP test terisolasi. Factory tanpa sumber consent/pemetaan/pembayaran paket tepercaya tetap menolak seluruh mutasi 503. Tidak menetapkan aturan bisnis TBD, menyerahkan akun baru otomatis, mengubah migrasi lama, memicu komisi, mengubah VPS atau deploy. |
| 0.27 | 7 Nov 2026 | Sederhanakan ketentuan menjadi satu tombol Daftar & Aktifkan dengan tautan Syarat Keanggotaan/Privasi, tanpa halaman/checkbox consent wajib terpisah. Tambahkan pengelolaan dokumen/versi/pemetaan/sponsor default oleh Superadmin dengan MFA/audit, adapter receipt-paket tanpa tagihan ulang serta izin VC khusus Email untuk calon member tanpa akun. Konfirmasi calon member memakai tautan privat terpisah dari sesi sponsor; uji hanya terisolasi. Migrasi 0013 append-only dan rollback aman; migrasi lama, komisi dan gate produksi 503 dipertahankan. Isi dokumen resmi, dasar pembayaran yang belum diputuskan dan konfigurasi bisnis tidak dibuat-buat. |
| 0.28 | 7 Nov 2026 | Finalisasi aturan FIX pembayaran VC sebagai hak redeem 1 paket sesuai kelompok: tanpa pembayaran/bukti paket terpisah atau penagihan ulang. Dasar pembayaran dipatok server; pilihan alternatif di UI/API konfigurasi ditutup. Validasi receipt/event/provider, nominal snapshot, issuance dan pemilik terbaru tetap berlaku setelah transfer. Tambah tes provenance, redeem pascatransfer, retry tanpa pembayaran baru serta rollback pengiriman. Core OTP/konfirmasi/consent/redeem/pengiriman dan UI satu tombol dipertahankan; dokumen resmi tetap blocker publikasi, endpoint produksi 503, tanpa migrasi/deploy atau perubahan komisi. |
| 0.29 | 7 Nov 2026 | Lengkapi pengelolaan dokumen existing melalui dashboard Superadmin: judul/isi/versi Syarat Keanggotaan dan Privasi, Draft/Published, edit Draft dengan snapshot audit, penerbitan oleh Superadmin/MFA dengan referensi pengesahan, timestamp/aktor server, Published immutable dan versi berlaku publik. Migrasi 0014 tidak mengesahkan dokumen legacy otomatis; rollback melindungi histori. Consent/core registrasi/pembayaran tetap existing, tanpa teks legal contoh, produksi, deployment atau pembukaan gate 503. |
| 0.30 | 7 Nov 2026 | FIX Active ↔ Suspended (§2A.3), memakai nilai existing Aktif/Suspend. Superadmin/MFA/alasan/audit wajib; Pending hanya aktif lewat registrasi sah. Guard transaksi Suspended pada registrasi, pembelian, redeem, transfer dan izin VC; jaringan/kepemilikan/histori/order/pengiriman tetap utuh. Form status terintegrasi pada Superadmin dan migrasi 0016 tanpa seed/ubah data lama; registrasi tetap 503 dan belum deploy. |
| 0.31 | 7 Nov 2026 | Tetapkan O-009: pengakuan Registrasi atomik dari redeem VC terbayar sah + aktivasi + order produk, RO dari pembayaran produk sah; pembelian/transfer VC dan pengiriman bukan pemicu tambahan. Hubungkan sumber PostgreSQL ke engine existing, pin release plan resmi aktif saat penjualan, catat penjualan tanpa plan tanpa accrual, pertahankan konfigurasi/histori dan audit publikasi. Tambah migrasi 0018, receipt RO terverifikasi, deduplikasi lintas pembayaran VC/RO dan tes integrasi/rollback/concurrency; tanpa nominal contoh/default positif, formula refund, perubahan gate SKU/plan, produksi atau deploy; registrasi 503. |
| 0.32 | 8 Nov 2026 | Lengkapi Dashboard Superadmin dengan draft plan berversi, keterkaitan paket/SKU dan konfigurasi existing, peninjauan snapshot tarif serta pengesahan MFA segar yang menerbitkan Active melalui registry existing. Tambah migrasi 0019 dengan audit immutable, optimistic concurrency, retry dan rollback aman; isi dokumen, nominal, SKU serta bukti pengesahan tidak dibuat-buat. Engine, formula FIX, O-009, komisi historis, gate registrasi 503 dan produksi dipertahankan; adapter pembayaran RO tetap dapat pending, tanpa deploy. |
| 0.33 | 8 Nov 2026 | Implementasikan fondasi CRM Member (§23.11): prospek privat, pipeline lima tahap, interaksi, jadwal/pengingat internal, draf template dan referral terintegrasi. Capture publik memakai privasi Published dan OTP purpose terpisah; konversi hanya dari registrasi sah dengan Email terverifikasi/sponsor final dan rollback atomik. Hak CS, outbound, AI, retensi dan aturan lanjutan tetap TBD/USULAN. Komisi dan registrasi 503 tidak berubah; tanpa deploy. |
| 0.34 | 8 Nov 2026 | Implementasikan automasi CRM internal (§23.12): workflow per tahap berversi, follow-up/nurturing/sharing memakai tugas dan template existing, urutan/jadwal server, reminder, salin pola sendiri dan tracking nyata. Trigger + backfill terbatas, snapshot, idempotency dan penghentian ter-audit; tanpa jadwal/materi bawaan, outbound Email/WA atau perubahan core bisnis. Tambah migrasi 0021; registrasi 503, tanpa deploy. |
| 0.35 | 8 Nov 2026 | FIX follow-up harian (§23.12): default satu pengingat per prospek/hari, materi/jadwal/urutan Superadmin berversi dan MFA, teks/gambar/video/link serta personalisasi; UI Kenalkan → Sapa → Dampingi dan aktivitas hari ini. Respons tahap, penolakan/opt-out menghentikan tugas, ledger harian anti-duplikasi dan adapter manual. Reuse engine CRM, migrasi tambahan 0022; tanpa outbound Email/WA, perubahan core bisnis atau deploy; registrasi tetap 503. |
| 0.36 | 8 Nov 2026 | FIX Smart Reminder Email member (§23.13): rangkuman maksimal sekali/hari, opt-in akun terverifikasi, zona/jam tenang dan template Superadmin; validasi ulang CRM, suppression dan fallback privat. Tambah migrasi 0023, worker internal, audit/versi izin, anti-duplikasi, retry hanya nonacceptance dan UNKNOWN tanpa retry otomatis; MIME Unicode pada SMTP existing dan adapter WA nonaktif. Tes terisolasi, tanpa Email nyata/deploy; registrasi 503. |
| 0.37 | 8 Nov 2026 | FIX funnel Smart CRM enam tahap dan tiga aktivitas Member (§23.14); program Superadmin dan Training/Event memakai engine, reminder, template serta tracking existing. Tambahan Presenting dan metadata materi melalui migrasi 0024; histori, otorisasi, opt-out, registrasi VC sah dan guard 503 dipertahankan. Tanpa deploy atau perubahan komisi. |
| 0.38 | 8 Nov 2026 | FIX akses login member baru: akun Member pending tanpa password disiapkan atomik dalam registrasi sah, Email terverifikasi, tautan expiring/single-use untuk password pribadi, retry SMTP aman, audit dan pencegahan akun ganda. Reuse scrypt/login/MFA/Trusted Device/consent/VC/pengiriman existing; aktivasi tidak mengganti sesi sponsor. Tambah migrasi 0025 dan UI aktivasi, tanpa password default, akun produksi, Email nyata, migrasi produksi atau deploy; registrasi tetap 503. |
| 0.39 | 8 Nov 2026 | FIX penyederhanaan akses Member: akun aktif otomatis pada registrasi sah, kode login CSPRNG enam karakter sekali pakai melalui Email terverifikasi tanpa password pertama, recovery dan retry aman tanpa kode plaintext. Reuse OTP/session/MFA/Trusted Device; password kuat dan MFA berprivilege dipertahankan. Tambah koreksi Email terverifikasi serta reset akses Superadmin/MFA sekali tampil dengan pencabutan sesi/perangkat dan audit otomatis; pengiriman ambigu tidak diulang otomatis. Migrasi tambahan 0026, UI login dan kontrol akses terintegrasi; data bisnis/histori tetap, registrasi 503, tanpa Email nyata, migrasi produksi atau deploy. |
| 0.40 | 8 Nov 2026 | Finalisasi UI login P40: maskot resmi hepi-login.png pilihan pemilik, tampil/sembunyi kode enam karakter, Masuk sebagai aksi utama, pemulihan singkat dan tautan login setelah koreksi Email. Reuse Auth/MFA/Trusted Device tanpa perubahan kontrak atau kebijakan; verifikasi browser 320/390/1440, recovery/expiry/reset/koreksi Email, regresi dan SMTP lokal serta lint/typecheck/build. Tidak ada Email nyata, perubahan VPS/Caddy, migrasi produksi atau deploy; registrasi tetap 503. |

| 0.41 | 8 Nov 2026 | FIX direct VC redeem lintas pemilik tanpa izin/transfer, secret redeem 256-bit dan pembatasan lookup; sponsor/owner tetap terpisah. Tambah Smart Address lokal dengan sumber/lisensi/checksum terpin, validasi hierarki dan fallback manual tanpa kode tebakan. Sumber FIX mengikuti pilihan pemilik: snapshot Emsifa v2, checksum per berkas, serta lookup geografis GET terpisah dari gate transaksi registrasi. Alamat registrasi otomatis menjadi snapshot pengiriman dan alamat profil; satu transaksi/idempotency existing, audit dan retry Email akun dipertahankan. Tandai aturan izin lama digantikan §2A.7B. Migrasi tambahan 0027–0028 dan tes terisolasi. FIX UX: popup alamat, saran wilayah dan validasi VC otomatis tanpa tombol cari/periksa, nama sponsor, label Sumber/Kode Voucher, format Email dengan peringatan, serta submit langsung yang disetujui eksplisit tanpa OTP/approval pendaftar; Email belum terverifikasi sampai login kode Email sah. Tanpa perubahan formula komisi, migrasi produksi atau deploy. Registrasi publik tetap 503. |
| 0.42 | 8 Nov 2026 | FIX penamaan produk Voucher/VC menjadi PIN pada UI, label aksesibilitas, metadata, label pilihan dan notifikasi Email baru. Pertahankan kode/identifier internal, API, schema, histori, aturan bisnis dan istilah Kode Login/OTP. Tanpa migrasi atau pembukaan registrasi produksi. |
| 0.43 | 9 Nov 2026 | FIX Jenis PIN multi-nilai, Paket Produk dan kompatibilitas berversi, Harga & Rabat PIN per kategori/jumlah, registrasi lintas pemilik tanpa approval, dan Repeat Order memakai PIN terbayar milik member Aktif sebagai bukti pembayaran paket tanpa tagihan kedua. O-009 diperbarui oleh keputusan eksplisit pemilik; pembelian/transfer PIN sendiri bukan komisi. Migrasi 0031, order/pengiriman existing, anti-duplikasi dan gate produksi 503; tanpa nilai resmi, migrasi produksi atau deploy. |
| 0.44 | 9 Nov 2026 | FIX Superadmin mengatur dan langsung mengaktifkan plan komisi lewat satu tombol. SKU/nilai paket otomatis, versi/effective date/audit server otomatis; kolom approval lama menjadi opsional untuk rilis baru dan histori lama utuh. Tarif wajib lengkap dan valid, MFA segar, transaksi atomik/anti-konkurensi; tanpa angka contoh, perubahan formula, pencairan, migrasi produksi atau deploy. |

**Pembaruan keputusan 8 November 2026 — keamanan profil:** tambah §2A.11 [FIX]: nama akun tidak editable oleh member, form rekening member hanya bank/nomor dengan nama dari server, dan NIK wajib pada profil. Detail koreksi/verifikasi tetap TBD; dokumentasi saja.

**Pembaruan keputusan 8 November 2026 — NIK pascaregistrasi:** §2A.11: sementara NIK saja, dilengkapi/diperiksa setelah daftar; format 16 digit dan unik per member, nama boleh sama. Keaslian/kepemilikan NIK tidak dianggap terverifikasi hanya dari format/duplikasi. Implementasi belum dilakukan.

**Operasional 9 November 2026 — NIK pascaregistrasi:** implementasi §2A.11 diterapkan ke produksi dengan migrasi tambahan 0030, backup terenkripsi tervalidasi katalog, hak runtime minimum dan rollback aplikasi. Tes terisolasi termasuk browser 5/5 PASS; lint/typecheck/build PASS; smoke HTTPS 80/80 PASS. Tidak membuat NIK fixture di produksi, tidak mengklaim identitas resmi terverifikasi, dan tidak menambah rekening member. Caddy/runtime tetap, registrasi dan transaksi yang belum siap tetap 503.
