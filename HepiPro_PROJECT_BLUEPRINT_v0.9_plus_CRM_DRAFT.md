# PROJECT BLUEPRINT — HEPIPRO | PLATFORM MLM SATU PERUSAHAAN

> **Status:** DRAFT v0.9 — 21 keputusan desain FIX; spesifikasi bisnis/legal belum disetujui  
> **Tanggal:** 6 November 2026 (Asia/Jakarta)  
> **Pemilik dokumen:** Product Owner / Founder (belum ditunjuk namanya)  
> **Nama resmi platform:** HepiPro (teknis: `hepipro`)  
> **Jenis platform:** MLM satu perusahaan (*single-company*)  
> **Produk:** Campuran fisik dan digital  
> **Marketing plan:** Hybrid — **BELUM ADA FORMULA BONUS YANG DISETUJUI**  
> **Sasaran skala:** **>1.000.000 member terdaftar** (bukan asumsi 1 juta pengguna bersamaan)  
> **Penggunaan dokumen:** Acuan diskusi bisnis, legal, arsitektur, backlog, dan Codex. **Bukan izin untuk langsung go-live.**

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
- **Sekarang:** finalisasi alur pembelian/penukaran voucher pendaftaran, klasifikasi hukumnya, dan syarat teknis aktivasi; sponsor tree sudah dikunci, sedangkan formula komisi tetap `[TBD]`.
- **Setelah keputusan bisnis siap:** siapkan laptop, akun dan repository dengan panduan klik-per-klik; baru minta Codex membuat kerangka proyek.
- **Setiap tahap berikutnya:** satu prompt Codex kecil → jalankan → cek output → tes → catat hasil → lanjut.

**Template jawaban praktis:** `Tujuan → Klik/Buka → Salin-tempel → Cek hasil → Kalau error → Next`.

## 0B. Persetujuan desain v0.7 — [21 FIX + 1 USULAN]

Pada 6 November 2026, pemilik proyek menyetujui **21 dari 22 usulan desain A01–D07**. **A05 (Redis + BullMQ) tetap [USULAN]**. Persetujuan ini tidak mengesahkan marketing plan, angka komisi, legalitas voucher/produk, kesiapan produksi, atau hasil pengujian.

**Dokumen sumber keputusan:** `DECISION_REGISTER_v0.7.md` (memuat tabel semua item, detail batasan, TBD, dan gate).

**FIX konsep:** kategori/status atau pemisahan domain disetujui, sedangkan hak akses dan aturan transisinya masih [TBD]. **FIX prinsip:** tujuan kontrol disetujui, implementasi/vendor/ambang belum diputuskan.

---

## 0C. Identitas proyek HepiPro [FIX — 6 November 2026]

| Komponen | Standar nama | Keterangan |
|---|---|---|
| Nama brand | **HepiPro** | Penulisan di website dan dokumen |
| Nama teknis | `hepipro` | Huruf kecil, tanpa spasi |
| Repository Git (rekomendasi) | `hepipro-platform` | Belum dibuat; nama bisa dipakai saat setup |
| Resource VPS IDCloudHost (rekomendasi) | `hepipro-server-01` | Diisi di kolom Resource name |
| Username VPS (rekomendasi) | `hepiproadmin` | Diisi di Username; bukan nama member MLM |
| File SSH key lokal (rekomendasi) | `hepipro_vps_id_ed25519` | Kunci pribadi tetap hanya di laptop pemilik |
| Database (rekomendasi) | `hepipro_db` | Buat saat tahap implementasi |
| Aplikasi web (rekomendasi) | `hepipro-web` | Nama service internal |
| Aplikasi API (rekomendasi) | `hepipro-api` | Nama service internal |
| Kode member [FIX, tidak berubah] | `HP001`, `HP002`, ..., `HP1000` | Prefix HP, nomor otomatis min. 3 digit |
| Domain publik | **[TBD]** | Belum ada keputusan domain resmi; jangan mengarang |

**Batasan:** identitas server/aplikasi adalah nama teknis, **bukan** rahasia keamanan. Password, passphrase, dan private SSH key tidak boleh dicantumkan di dokumen atau dikirim melalui chat. Seluruh nama teknis di atas adalah rekomendasi untuk setup, bukan klaim resource sudah dibuat. Seluruh 21 persetujuan desain v0.7 tetap berlaku; A05 tetap [USULAN], formula komisi dan kebijakan legal tetap [TBD].

---

## 0. Aturan membaca dokumen

- **[FIX]** = dikonfirmasi oleh pemilik proyek.
- **[USULAN]** = rekomendasi arsitektur/produk, perlu persetujuan.
- **[TBD]** = belum diputuskan; dilarang diisi berdasarkan asumsi AI/developer.
- **[BLOCKER]** = keputusan atau bukti yang **wajib** tersedia sebelum fitur terkait dibuat/diaktifkan.
- **[GATE]** = pemeriksaan resmi dengan *sign-off* bisnis/legal/finance/engineering.
- Prioritas **P0** wajib untuk MVP/pilot yang menyentuh uang/data; **P1** penting; **P2** fase lanjutan.
- Dokumen ini tidak menetapkan persentase, nominal, level, cap, masa aktif, atau jadwal bonus/komisi apa pun.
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
| D-015 | Pendaftaran mandiri atau didaftarkan upline memerlukan **voucher yang dibeli** | [FIX] | Satu voucher valid wajib untuk satu aktivasi pendaftaran; jenis/nominal voucher [TBD]. |
| D-016 | Voucher valid berhasil ditebus dalam registrasi => member otomatis `Aktif` | [FIX] | Redeem dan pembuatan member harus atomik/idempotent; verifikasi syarat wajib tetap diberlakukan. |
| D-017 | Mendukung **Repeat Order** (pembelian ulang) produk setelah member terdaftar | [FIX] | Gunakan modul order/checkout yang sama, bukan pendaftaran/voucher kedua; catat histori pembelian dan sumber komisi per order item. |
| D-018 | Nilai/aturan komisi Repeat Order **dapat disesuaikan oleh admin berwenang** | [FIX: kemampuan konfigurasi] | Aturan disimpan per versi dengan tanggal efektif dan audit; tarif, basis, penerima, level, syarat, dan siapa tepatnya yang boleh mengubah **[TBD]**. |
| D-019 | Security, pencegahan bug, anti-peretasan, dan anti-manipulasi menjadi kebutuhan desain utama | [FIX: tujuan keamanan] | Wajib ada secure-by-default, kontrol anti-fraud finansial, tes otomatis, audit, backup dan verifikasi independen sesuai risiko. Detail tool/policy pada §11 adalah [USULAN]. |




## 2A. STEP 2 — Aturan jaringan dan voucher (baseline terkini)

### 2A.1 Registrasi dan sponsor [FIX]

1. Pendaftaran mandiri melalui link referral: gunakan sponsor dari `ref` yang **valid dan Aktif**.
2. Pendaftaran mandiri tanpa link referral: gunakan **ID sponsor default** yang ditentukan Superadmin.
3. Pendaftaran oleh upline: upline yang mendaftarkan menjadi sponsor langsung **jika memenuhi syarat merekrut**; jangan beri pilihan memasukkan member ke bawah downline lain.
4. Link referral dengan kode tidak valid/nonaktif: berikan pesan error, **jangan** diam-diam memakai sponsor default.
5. Setiap member baru berada tepat satu level di bawah sponsornya. Tidak ada pemilihan placement oleh leader/member.
6. Sponsor default dapat diganti hanya oleh Superadmin, berlaku untuk **pendaftaran baru** dan tercatat di audit log.
7. Sponsor member lama tidak bisa diganti oleh member/leader. Koreksi admin hanya untuk kesalahan terverifikasi dan harus punya bukti, alasan, jejak audit, serta evaluasi dampak.
8. Kode member publik: `HP` + nomor berurutan minimum 3 digit (`HP001` sampai `HP999`, lalu `HP1000` dan seterusnya); **jangan pakai kode ini sebagai identitas database atau rahasia autentikasi**.

### 2A.2 Voucher pendaftaran dan aktivasi [FIX + TBD]

**Aturan sudah disepakati:** pendaftaran **mandiri** maupun **oleh upline** membutuhkan kode voucher yang **dibeli dengan nilai tertentu**. Setelah sistem memvalidasi dan menebus voucher yang sudah sah dibayar dalam pendaftaran, akun member **otomatis berstatus `Aktif`**.

**Alur yang wajib didukung:**
1. Pembelian voucher dicatat dan pembayaran dikonfirmasi (bukan berdasarkan klaim browser semata).
2. Voucher diterbitkan dengan kode rahasia unik, terlindung, dan status `available`; jangan diterbitkan sebagai siap pakai jika pembayarannya belum sah.
3. Registran/upline mengisi data member, sponsor ditentukan sesuai aturan 2A.1, serta memasukkan voucher.
4. Server memvalidasi sponsor Aktif, keunikan identitas, persyaratan legal/consent, voucher aktif, pembayaran sah, belum pernah digunakan, dan ketentuan voucher lainnya.
5. Dalam **satu database transaction**, buat member dan relasi sponsor, tandai voucher `redeemed`, catat `redeemed_by_member_id`, tanggal, sumber pendaftaran, lalu set status member `Aktif`.
6. Jika ada kegagalan, rollback agar **tidak** ada member setengah jadi dan voucher tidak hangus. Permintaan ulang harus idempotent agar voucher tidak ditebus ganda.
7. Kirim notifikasi dan tulis audit event setelah transaksi berhasil. Jangan pernah mencatat kode voucher mentah pada log.

**Aturan keamanan utama:** voucher hanya dapat ditebus **sekali**, kode dihasilkan acak dan tidak mudah ditebak, validasi/rate limit dilakukan pada server, serta penyimpanan kode harus menggunakan hash/token verifier yang sesuai. Angka sequence `HP` bukan kode voucher.

**Belum ditentukan [TBD]:** nominal/harga voucher dan jenis paket, apa manfaat/produk yang benar-benar diterima pembeli voucher, siapa yang bisa membeli atau mentransfer voucher, masa berlaku, pembatalan/refund, metode pembayaran, kewajiban verifikasi tambahan, serta apakah per member hanya sekali aktif atau ada perpanjangan.

**Gerbang hukum wajib [BLOCKER]:** voucher berbayar yang menjadi syarat mendaftar bisa dipandang sebagai biaya keanggotaan/perekrutan. Berdasarkan PP 3/2026 Pasal 51A, **komisi/bonus dari iuran atau perekrutan tidak diperbolehkan** dan iuran tidak wajar juga merupakan indikator skema piramida. Jangan menganggap nilai voucher sebagai transaksi penjualan barang yang otomatis berhak menghasilkan komisi. Struktur biaya voucher, manfaat riil, dan pemisahan dari pembayaran komisi harus dikaji hukum sebelum peluncuran. Produk digital juga perlu klasifikasi terpisah (barang vs jasa).

### 2A.2B Repeat Order (pembelian ulang) [FIX + TBD]

**[FIX]** Sistem mendukung **Repeat Order** untuk member yang sudah terdaftar. Komisi atas penjualan ulang harus **dapat dikonfigurasi**, tetapi **tidak ada angka, persentase, formula, level atau syarat yang diasumsikan**. Pembelian ulang **bukan** pendaftaran ulang dan **tidak** mewajibkan voucher registrasi baru.

**Alur minimum [USULAN]:**
1. Member membuka daftar produk atau riwayat pesanan lalu memilih **Beli Lagi**; sistem membuat **order baru**, bukan menyalin pembayaran atau mengubah order lama.
2. Checkout mencatat pembeli, sumber transaksi, SKU, kuantitas, harga/tax snapshot, dan status order. Item fisik dan digital mengikuti fulfillment masing-masing.
3. Server menentukan apakah order termasuk **repeat** sesuai definisi bisnis yang belum diputuskan (contoh kriteria yang perlu dipilih: pernah membeli produk apa pun, SKU yang sama, atau paket tertentu). **Jangan percaya flag dari browser.**
4. Setelah pembayaran dan syarat pengakuan penjualan terpenuhi, sistem menerbitkan event penjualan per **order item**, dengan klasifikasi `first_order` / `repeat_order` yang dapat diaudit; **hanya SKU yang legal-eligible** masuk simulasi komisi.
5. Commission Engine memilih **versi aturan Repeat Order yang sudah disetujui dan berlaku saat event pengakuan**; keluarkan rincian penerima dan nominal hanya jika formula resmi tersedia. Jika belum, order tetap berjalan tanpa accrual komisi.
6. Jika order dibatalkan, diretur, atau di-refund, sistem membalik dampak komisi dengan reversal ter-audit dan tidak menggandakan pembayaran.

**Pengaturan komisi [FIX kemampuan; parameter TBD]:** admin berwenang dapat mengusulkan/mengatur aturan repeat order (mis. per SKU/kategori/periode menurut keputusan bisnis). Perubahan harus melalui validasi, approval sesuai pemisahan tugas, **versi aturan dan tanggal efektif**; **tidak mengubah histori komisi lama secara diam-diam**. Antarmuka menampilkan versi aktif dan jadwal berikutnya; persentase/nominal default **tidak ditentukan**.

**Belum diputuskan [TBD]:** produk eligible; definisi repeat order; apakah hanya member atau juga pelanggan nonmember; komisi untuk pembeli/penjual/sponsor/upline dan kedalamannya; dasar perhitungan (nilai tetap/persentase/poin); tarif, batas, masa berlaku, kualifikasi, status member saat repeat order; ketentuan refund, pajak, dan siapa yang punya otoritas final mengubah kebijakan.

**Gerbang kepatuhan [BLOCKER]:** komisi repeat order hanya dapat diaktifkan untuk penjualan riil produk yang memenuhi hukum dan marketing plan yang disahkan. **Voucher pendaftaran, biaya merekrut, atau pembelian yang sekadar membuka hak keanggotaan tidak otomatis menjadi dasar komisi.** Kelayakan SKU digital diperiksa terpisah.

### 2A.3 Status dan batas akses

- **[FIX]** Registrasi berhasil + voucher sah ditebus → `Aktif`; hanya member `Aktif` boleh menjadi sponsor pendaftaran baru.
- **[FIX KONSEP B01]** Status `Pending`, `Nonaktif`, `Suspend`, `Blocked` dapat ada untuk kondisi lain; detail hak login dan masa berlaku belum disetujui.
- **[TBD]** Aturan kapan member menjadi `Nonaktif`/kedaluwarsa, reaktivasi, refund voucher setelah aktivasi, dan apakah ada pengaruh pada jaringan yang sudah terbentuk.
- Kedalaman jaringan **tidak** sama dengan kedalaman komisi (masih [TBD]).

### 2A.4 Entitas dan acceptance minimum untuk voucher

Tabel [USULAN]: `voucher_products` (nominal dan klasifikasi legal), `voucher_orders` (pembelian), `vouchers` (kode hash, status, order pemilik), `voucher_redemptions` (pemakaian unik dan audit). `members` menyimpan status dan `sponsor_id` dengan constraint serta histori koreksi.

**Acceptance P0:**
- Satu voucher dipakai dua pendaftaran bersamaan → hanya satu berhasil; yang lain error aman.
- Registrasi gagal sesudah validasi → voucher tetap dapat dipakai, tidak ada member parsial.
- Voucher belum dibayar/diblokir/sudah terpakai → ditolak.
- Registrasi mandiri maupun oleh upline dengan voucher valid → status `Aktif`, sponsor tepat.
- Tanpa link referral → sponsor default; link invalid tidak jatuh ke default.
- Sponsor nonaktif → ditolak; koreksi sponsor hanya melalui workflow admin ter-audit.
- Pemanggilan ulang request yang sama tidak membuat dua member atau dua redemption.


---

## 3. Hal yang belum ditentukan — jangan dikarang

| ID | Keputusan terbuka | Dampak jika kosong | Penanggung jawab yang disarankan | Status |
|---|---|---|---|---|
| O-001 | Nama PT, legalitas, KBLI, NIB, izin usaha penjualan langsung | Go-live terhambat | Legal + Founder | [BLOCKER] |
| O-002 | Daftar produk/SKU fisik, sertifikasi dan hak distribusi eksklusif | Tidak boleh dianggap eligible untuk program | Product + Legal | [BLOCKER] |
| O-003 | Daftar SKU digital: barang tak berwujud, lisensi, langganan, akses, atau jasa | Kelayakan penjualan langsung dan komisi berbeda | Legal + Product | [BLOCKER] |
| O-004 | Definisi resmi marketing plan hybrid, jenis bonus dan rumus | Commission engine belum boleh diaktifkan | Founder + Finance + Legal | [BLOCKER] |
| O-005 | Sponsor dan placement | Sponsor = parent langsung; tidak ada placement terpisah | Business Owner | [FIX — D-009] |
| O-006 | Kedalaman, direct downline, koreksi sponsor | Tanpa batas; hanya admin koreksi dengan audit. Kebijakan dampak komisi [TBD] | Business Owner | [SEBAGIAN FIX] |
| O-007 | Aktivasi dengan voucher dibeli [FIX]; nominal, masa aktif, refund, identitas dan legalitas [TBD] | Registrasi dan compliance | Business Owner + Legal | [BLOCKER legal/nominal] |
| O-008 | Rank, syarat kualifikasi, poin/volume, reset/carry-over, periode | Perhitungan dan jadwal | Business Owner + Finance | [TBD] |
| O-009 | Eligible sales event: paid/delivered/return window dan waktu pengakuan | Komisi/reversal | Finance + Legal | [BLOCKER] |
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
| O-022 | Parameter komisi Repeat Order: nilai/persentase, penerima, level, basis, cap, kualifikasi dan tanggal efektif | Commission Engine; **belum boleh posting ke ledger** | Founder + Finance + Legal | [BLOCKER] |
| O-023 | Otoritas edit/approval komisi Repeat Order dan aturan retroaktivitas | RBAC, versioning dan audit | Superadmin + Finance | [TBD] |
| O-024 | Kriteria pelanggan nonmember, SKU digital dan status akun saat beli ulang | Checkout, komisi dan compliance | Product + Legal | [TBD] |
| O-025 | Pilihan penyedia hosting, WAF, identity/MFA, secret manager, dan pemantauan | Konfigurasi keamanan & biaya | Engineering + Security | [TBD] |
| O-026 | Matriks RBAC, pemisahan tugas approval, batas transaksi, SOP break-glass | Risiko insider fraud dan penyalahgunaan admin | Founder + Finance + Security | [BLOCKER sebelum transaksi riil] |
| O-027 | Retensi audit, kebijakan backup, RPO/RTO, penanganan insiden dan pelaporan kebocoran | Pemulihan dan kepatuhan PDP | Security + Legal + Engineering | [BLOCKER go-live] |

**Aturan perubahan:** setiap keputusan menjadi `Approved` hanya setelah memiliki *owner*, tanggal, referensi dokumen, dan penanda tangan; perubahan setelah itu memerlukan ADR/Change Request, penilaian dampak, dan migrasi/regression test.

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

**Status kritis [BLOCKER]:** voucher pendaftaran berbayar **belum lolos legal review**, dan tidak boleh otomatis menghasilkan komisi jaringan. Keputusan "campuran fisik dan digital" tidak otomatis berarti kedua jenis produk dapat dimasukkan sebagai dasar komisi MLM. Sampai hasil legal tertulis tersedia, **jangan membayar komisi atas produk digital**. Bahkan untuk barang fisik, aktifkan komisi hanya untuk SKU dan alur penjualan yang lolos pemeriksaan.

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
| FR-001 | Identity | Registrasi, verifikasi kontak, login/logout, session revoke, reset password, MFA admin | P0 |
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
| FR-023 | Voucher | Pembelian voucher, verifikasi pembayaran, penerbitan voucher unik, pencarian status | P0; penerbitan produksi menunggu legal gate |
| FR-024 | Voucher | Redemption atomik satu voucher satu member; penolakan replay/duplikasi | P0 |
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
- Repeat Order menghasilkan **order ID baru** dan tidak meminta voucher pendaftaran baru; retry checkout/webhook tidak menciptakan order/komisi ganda.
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

- **Strong consistency** untuk penetapan sponsor, penebusan voucher, aktivasi member, stok reservasi, status pembayaran yang diakui, jurnal ledger dan approval payout.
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
| Voucher | `voucher_products`, `voucher_orders`, `vouchers`, `voucher_redemptions` | Token hash + unique redemption, payment confirmed, atomic transaction, audit |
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
6. Dalam proses join, transaksi dan constraint unik harus menjamin pembuatan sponsor edge dan redemption voucher atomik saat traffic bersamaan.
7. Reparenting/pindah sponsor **bukan operasi CRUD biasa**: workflow approval, validasi impact, immutable audit dan rekalkulasi hanya sesuai kebijakan legal/finance.
8. Dashboard statistik besar menggunakan precomputed counters/read models dengan penanda *last updated* dan mekanisme rebuild/reconcile.

### 8.4 Order fisik vs digital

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
8. **Repeat Order rule registry:** aturan repeat dikonfigurasi dan disetujui sebagai versi efektif; mendukung override per SKU/kategori **jika ditetapkan**. Sistem tidak mengisi tarif default, dan memperlakukan order tanpa aturan resmi sebagai non-accrual.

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

- Komponen hybrid apa saja? Gunakan sponsor tree tunggal [FIX]; jenis bonus hybrid masih [TBD].
- Jenis komisi yang sah dan **berasal dari penjualan barang** mana?
- Rumus masing-masing bonus, variabel, pembulatan, cap, maksimum liability, budget/margin, pajak.
- Level/kedalaman, volume pribadi/jaringan, rank, syarat aktif, carry-over, periode, cut-off, timezone.
- Sumber transaksi yang sah, kapan diakui, apa yang terjadi jika retur, chargeback, atau member berubah status.
- **Repeat Order:** definisi order ulang, SKU yang memenuhi syarat, siapa penerima komisi, jumlah/nilai/persentase, batas level, cara menghitung, sumber margin, tanggal efektif dan approval; semuanya **[TBD]**.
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
| Login dibobol/brute force | Password hash kuat (Argon2id atau ekuivalen yang dikaji), MFA untuk admin/finance, rate limit, deteksi login anomali | P0 | Tes brute force, MFA bypass, reset password dan session invalidation |
| Member membaca data member lain | Deny-by-default; RBAC/record ownership pada **setiap** API/query, bukan sekadar tombol disembunyikan | P0 | Horizontal/vertical authorization tests lulus |
| Voucher ditebak/dicuri/dipakai ganda | Token voucher acak berentropi tinggi, verifier hash, tidak dicatat mentah; validasi pembayaran dan unique redemption dalam satu DB transaction | P0 | 100 request paralel terhadap satu voucher menghasilkan paling banyak 1 redemption |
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
3. **Keamanan level object:** `GET /members/{id}`, order, voucher, ledger, payout, dan genealogy memeriksa siapa peminta + hak pada record tersebut (antisipasi IDOR/BOLA).
4. **Anti-fraud keuangan:** jangan edit saldo atau jurnal posted; reversal = transaksi baru yang diaudit; komisi tanpa formula legal approved tidak dihitung.
5. **Anti-manipulasi voucher:** kode voucher bukan `HPxxx`; kode voucher rahasia, sekali pakai; tampilkan hanya kepada pihak berhak dan jangan mengembalikan token mentah ke log/error.
6. **Role sensitif:** MFA Superadmin/Finance; otorisasi ulang sebelum ubah sponsor default, rekening, plan komisi, payout, dan koreksi genealogy.
7. **Rahasia:** kredensial payment gateway/DB/SMTP, API key, dan password **tidak** ditulis di repository, frontend, screenshot, log, atau file yang dibagikan.
8. **Security logging:** catat actor, aksi, target, waktu, alasan, hasil, versi perubahan, correlation ID; minimalkan PII; arsip log dengan proteksi dari perubahan/penghapusan oleh pelaku yang diaudit.
9. **Secure defaults:** permission ditolak kecuali jelas diizinkan; konfigurasi debug off di produksi, security headers, cookie aman, CORS ketat, TLS, least privilege database.
10. **Perubahan kecil dan dapat dites:** jangan menambah framework keamanan yang tidak perlu; gunakan dukungan native framework/library yang terawat, dan review ancaman setiap fitur baru.

### 11.3 Implementasi bertahap (urut kerja — jangan loncat)

| Tahap | Dikerjakan | Hasil yang wajib dicek | Gate |
|---|---|---|---|
| S0 — Desain keamanan | Founder setujui risk tolerance; engineer buat role matrix, daftar data sensitif, diagram alur uang, threat model | Semua jalur voucher → aktivasi → order → komisi → payout tertulis; owner jelas | Sebelum coding fitur uang |
| S1 — Fondasi proyek | Codex/developer pasang type-check, lint, unit test runner, CI, secret/dependency scanning, pengaturan environment aman | Pull request gagal jika test/lint/secret scan bermasalah | Sebelum merge ke branch utama |
| S2 — Auth dan authorization | Backend enforce ownership, role matrix, MFA admin, session security, rate limit | Tes akses antar-member, antar-role, dan login abuse lulus | Sebelum anggota asli masuk |
| S3 — Anti-manipulasi bisnis | DB transaction/unique constraint, voucher redeem atomic, sponsor server-side, payment verified, config komisi versioned, maker-checker | Semua skenario konkurensi/forged request/refund/retry lulus | Sebelum transaksi riil |
| S4 — Monitoring dan recovery | Structured audit, alert, encrypted backup, restore test, incident runbook, release rollback | Bukti log, alert test, restore drill, prosedur tanggap insiden | Sebelum pilot berbayar |
| S5 — Audit eksternal dan scale | Review kode, DAST staging, pentest independen, synthetic load test 1M+ member, perbaiki temuan | Tidak ada temuan Critical/High yang belum ditangani atau ditetapkan NO-GO | Sebelum ekspansi/produksi penuh |

### 11.4 Pipeline coding aman (minimal tapi wajib)

- **Setiap perubahan kode:** formatter/linter, TypeScript strict check, unit test, integration test yang relevan, secret scan dan dependency vulnerability scan; review perubahan sensitif.
- **Saat PR menyentuh auth/finance/voucher/sponsor:** tambah negative/security tests dan skenario paralel/retry. CI tidak otomatis membuktikan sistem aman.
- **Sebelum staging → produksi:** migration test, rollback plan, backup yang bisa dipulihkan, permission check, log redaction, DAST, review konfigurasi lingkungan dan pentest independen untuk layanan finansial.
- **Release gate:** jangan rilis kalau ada critical/high security findings yang belum diperbaiki, uang bisa terposting dua kali, RBAC bisa dilewati, atau backup belum diuji. Status test harus dinyatakan jujur: `Lulus / Gagal / Belum dijalankan`.

### 11.5 Monitoring & respons insiden

- **Alert minimum:** lonjakan gagal login, percobaan redeem voucher berulang, perubahan sponsor default, koreksi genealogy, approval komisi, perubahan rekening, payment webhook invalid, payout anomali, ledger imbalance, error rate melonjak, dan backup gagal.
- **Respons:** deteksi → batasi dampak (mis. nonaktifkan endpoint payout sementara) → simpan bukti → investigasi → pulihkan → rekonsiliasi transaksi → evaluasi dan tambal penyebab. Hindari menghapus log atau mengubah ledger historis.
- **Akses darurat:** tetapkan siapa boleh membekukan pembayaran/registrasi, prosedur *break-glass* berjangka, pencatatan serta review setelah insiden; nama pemegang wewenang [TBD].

### 11.6 Security acceptance tests tambahan (belum dijalankan)

- **SEC-001:** member A mengubah ID URL/API untuk data/order milik B → ditolak tanpa bocor data.
- **SEC-002:** akun non-admin memanggil API pengubahan sponsor default/komisi → ditolak.
- **SEC-003:** dua registrasi tebus voucher sama bersamaan → maksimal satu sukses dan tidak ada akun parsial.
- **SEC-004:** browser mengubah harga/poin/komisi/sponsor/flag repeat → diabaikan/ditolak server.
- **SEC-005:** webhook palsu dan event replay → pembayaran dan komisi tidak berubah.
- **SEC-006:** maker mencoba approve komisi/payout miliknya sendiri → ditolak.
- **SEC-007:** perubahan aturan komisi tidak mengubah histori transaksi lama.
- **SEC-008:** password reset, logout semua perangkat, MFA admin, dan session expiry tidak bisa dibypass.
- **SEC-009:** data PII/secret/voucher tidak bocor di API, log, ekspor, atau pesan error.
- **SEC-010:** backup terenkripsi benar-benar dapat di-restore, ledger dan dedupe tetap konsisten.
- **SEC-011:** kegagalan server/timeout sebelum transaksi selesai tidak menghasilkan voucher ganda/komisi ganda.
- **SEC-012:** audit log admin/finance tidak bisa diubah/hapus oleh user aplikasi, alert terpicu untuk aktivitas abnormal.

### 11.7 Referensi teknis (verifikasi per rilis)

- [OWASP Top 10:2025](https://top10.owasp.org/2025/0x00_2025-Introduction/) — kategori ancaman web.
- [OWASP ASVS 5.0.0](https://asvs.owasp.org/) — checklist keamanan aplikasi versi stabil.
- [OWASP API Security Top 10 (2023)](https://owasp.org/projects/api-security-project) — ancaman API khususnya BOLA/IDOR.

**Catatan eksekusi:** bagian ini adalah **rencana desain, bukan laporan keamanan atau hasil pentest**. Kelayakan kontrol dan ancaman terbaru wajib diuji ulang saat implementasi dan sebelum rilis.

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
| Aktivasi saat registrasi | `POST /v1/membership/register-with-voucher` | Sponsor valid/default, pembayaran voucher sah, atomic redeem -> Aktif |
| Lihat jaringan | `GET /v1/genealogy/children?cursor=...` | pagination & authorization |
| Beli voucher | `POST /v1/voucher-orders` | Payment verification sebelum voucher available |
| Beli lagi | `POST /v1/orders/reorder` | Membuat order baru dari pilihan item historis; validasi harga/stok/izin ulang; idempotency |
| Konfigurasi komisi repeat | `POST /v1/admin/repeat-commission-configs` | Draft proposal; versi/otorisasi/audit; tidak otomatis mengaktifkan komisi |
| Aktifkan versi komisi repeat | `POST /v1/admin/repeat-commission-configs/{id}/approve` | Finance+legal approval, aturan efektif, maker-checker |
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
| QA-002 | Redemption voucher sama bersamaan oleh dua registrasi | Satu sukses, lainnya ditolak |
| QA-003 | Input sponsor menjadikan cycle | Ditolak dengan pesan aman |
| QA-004 | Sponsor view downline yang bukan haknya | Ditolak (403/404 menurut kebijakan) |
| QA-005 | 20 webhook pembayaran identik | Satu order confirmation dan satu set jurnal terkait |
| QA-006 | Order dua SKU: fisik eligible + digital pending legal | Tidak menghitung digital sebagai basis komisi |
| QA-007 | Payment confirmed, shipment gagal | Order tetap konsisten; antrean retry; tidak menipu status delivered |
| QA-008 | Refund satu line dari mixed order | Only affected amount/item reversed, audit retained |
| QA-009 | Commission worker crash setelah DB commit | Retry aman tanpa hasil duplikat |
| QA-010 | Marketing plan berganti di tengah periode | Perhitungan mengikuti version/effective rules resmi; histori tidak berubah diam-diam |
| QA-011 | Recalculate input sama | Output deterministik dan bisa dibandingkan hasil manual |
| QA-012 | Finance approval oleh actor maker yang sama | Ditolak sesuai dual control |
| QA-013 | Transfer timeout dengan status unknown | Tidak otomatis mentransfer kedua kali |
| QA-014 | Refund setelah komisi dibayarkan | Proses penyesuaian/clawback hanya berdasarkan kebijakan resmi, jurnal transparan |
| QA-015 | Load 1M+ synthetic members, highly skewed tree | Pagination, latency, queue lag dan indeks terdokumentasi |
| QA-016 | DB restore drill, payment callback setelah restore | Invariant jurnal dan dedupe tetap terjaga |
| QA-017 | Data export/deletion request | Dikelola sesuai hak pengguna dan kewajiban retensi |
| QA-018 | Backfill commission event sengaja diulang | Tidak membuat alokasi ganda |
| QA-019 | Member membeli produk untuk kedua kalinya | Order baru tercatat; histori dan klasifikasi repeat benar menurut aturan resmi; voucher registrasi tidak diminta |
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
3. Produk digital sebenarnya *apa* (unduhan, lisensi, kursus, akses SaaS, langganan, voucher, layanan)? Apakah kepemilikan dapat dialihkan?
4. Produk mana boleh masuk saluran penjualan langsung dan menjadi basis komisi? Apa saja yang harus dikecualikan?

**Sesi B — Jaringan & Hybrid Plan**

5. Hybrid berarti gabungan struktur atau gabungan jenis bonus apa? Sediakan dokumen marketing plan **resmi**.
6. Sponsor tree tunggal [FIX]. Pastikan prosedur koreksi admin, pembatalan voucher, dan aturan rank yang belum diputuskan.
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

**Langkah 4:** tetapkan alur voucher dibeli → ditebus → aktivasi, **Repeat Order** dan definisi eligible purchase, state machine order/refund/ledger, lalu buat ERD versi pertama dan OpenAPI. Sponsor tree tunggal sudah [FIX].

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


## 21. Infrastruktur HepiPro — akses VPS dari VS Code [KONFIGURASI DISIAPKAN, BELUM TERVERIFIKASI]

**Tujuan:** laptop Windows milik pengelola dapat terhubung aman ke VPS IDCloudHost menggunakan VS Code Remote - SSH.

### Identitas server dan SSH

| Item | Nilai | Status |
|---|---|---|
| Provider | IDCloudHost | FIX pemilihan provider |
| Nama resource VPS | `hepipro-server-01` | Rencana isian; cek setelah VPS dibuat |
| OS | Ubuntu 24.04 LTS | Rekomendasi; verifikasi pada detail VPS |
| User Linux | `hepiproadmin` | Rencana isian; verifikasi setelah dibuat |
| Nama SSH Key di IDCloudHost | `hepipro_vps_id_ed25519` | Sudah ditambahkan dan dipilih pada form |
| Tipe SSH Key | ED25519 | Dibuat di PowerShell Windows |
| Fingerprint publik | `SHA256:dkUR7SIaTIOn6NZRK0KtpCufNlHVRNQCxUNSN58sQRM` | Identifikasi, bukan data rahasia |
| Lokasi private key di laptop | `%USERPROFILE%\\.ssh\\hepipro_vps_id_ed25519` | Lokal laptop pengguna, JANGAN diunggah |
| Lokasi public key di laptop | `%USERPROFILE%\\.ssh\\hepipro_vps_id_ed25519.pub` | Dapat ditempel ke IDCloudHost |
| IP publik VPS | `[TBD: isi setelah VPS dibuat]` | Belum ada |
| Port SSH | `22` (default; konfirmasi dari server) | Belum diverifikasi |

**PERINGATAN KEAMANAN:** Dokumen ini **tidak** menyimpan isi public key, private key, password, passphrase, atau token. Jangan memasukkan private key ke repository, chat, screenshot atau Codex prompt. Yang disimpan adalah nama key dan jalur file **lokal** saja.

### Setelah VPS berstatus Running — hubungkan VS Code

1. Buka **VS Code** → **Extensions** (`Ctrl+Shift+X`) → pasang ekstensi resmi **Remote - SSH** (Microsoft).
2. Tekan `Ctrl+Shift+P` → ketik **Remote-SSH: Open SSH Configuration File** → pilih `C:\\Users\\User\\.ssh\\config` (atau file `~/.ssh/config` untuk akun Windows yang sedang dipakai).
3. Tambahkan konfigurasi di bawah. **Ganti `IP_VPS_NANTI` dengan IPv4 publik VPS yang benar** dan periksa `User` sebelum koneksi:

```sshconfig
Host hepipro-vps
    HostName IP_VPS_NANTI
    User hepiproadmin
    IdentityFile ~/.ssh/hepipro_vps_id_ed25519
    IdentitiesOnly yes
    Port 22
```

4. Simpan file → `Ctrl+Shift+P` → **Remote-SSH: Connect to Host...** → pilih `hepipro-vps`.
5. Saat pertama tersambung, **periksa fingerprint host server** dengan sumber tepercaya sebelum memilih *Continue*. Masukkan **passphrase lokal SSH** jika diminta, jangan password server ke chat.
6. Setelah terbuka terminal remote di VS Code, verifikasi `whoami` menghasilkan `hepiproadmin` (jika user ini yang digunakan saat membuat VPS) dan `hostname` menunjukkan server yang benar.

**Cek berhasil:** VS Code menampilkan indikator koneksi `SSH: hepipro-vps` dan terminal remote dapat menjalankan `whoami`. Belum dilakukan; status **BELUM DIUJI**.

**Jika error:** catat teks error (tanpa password/kunci). Periksa IP publik, username, port 22, keamanan jaringan/firewall, key terpasang, dan apakah VPS sedang Running. **Jangan menonaktifkan autentikasi, menghapus firewall, atau menjalankan perintah acak untuk mengatasi masalah.**

### Hardening setelah SSH berhasil (rencana, belum dilakukan)

- Update sistem dan paket keamanan; gunakan akun non-root dengan `sudo` seperlunya.
- Aktifkan firewall, izinkan SSH sebelum mengaktifkan pembatasan, lalu batasi port aplikasi.
- Pastikan login berbasis key bekerja **sebelum** menonaktifkan login password SSH.
- Atur update keamanan, audit login, backup dan monitoring.
- Jangan membuka port database PostgreSQL ke internet publik tanpa kebutuhan dan pengamanan khusus.

**Keputusan bisnis sebelumnya tidak berubah:** 21 item FIX, A05 tetap USULAN, dan seluruh keputusan komisi/legal yang belum ditetapkan tetap TBD.

---

## 22. HepiPro Smart CRM, Funnel & Communication Automation [USULAN — belum diimplementasikan]

> **Asal gagasan:** diskusi HepiPro 6 November 2026 dan pembelajaran alur umum dari audit statis ChatLoop v1.11.0. **Ambil konsep/alur yang bermanfaat saja.** Tidak mengimpor kode, arsitektur Go/MySQL, koneksi WhatsApp tidak resmi, desain berlisensi, kredensial, atau komponen pihak ketiga ke repository HepiPro. Spesifikasi detail: `HEPIPRO_CRM_FUNNEL_SPEC_v0.1.md`.
>
> **Status:** pemilik proyek menyetujui **arah desain inspirasi alur**, bukan menyetujui seluruh detail fitur/role, vendor, kebijakan komunikasi, atau jadwal implementasi. Semua rincian bagian ini **[USULAN]** kecuali mewarisi keputusan [FIX] dari bagian terdahulu. **P01/fondasi tetap prioritas; tidak ada perintah langsung coding, memasang software, atau mengubah VPS.**

### 22.1 Prinsip pembagian tanggung jawab [USULAN]

- **HepiPro Core = sumber kebenaran:** `member`, sponsor tunggal, registrasi dan redeem voucher, produk, order, pembayaran, refund, ledger, aturan komisi yang belum disahkan, serta status akun. CRM/Funnel tidak berwenang mengubahnya sendiri.
- **HepiPro CRM:** prospek/kontak, owner menurut kebijakan akses, histori aktivitas, tugas konsultasi/FU, tahap pipeline, keterkaitan opsional dengan customer/member setelah identitas terverifikasi.
- **HepiPro Funnel:** landing page/CTA, capture lead, atribusi referral/kampanye, pendidikan TOFU/MOFU/BOFU, metrik perjalanan prospek. Tahap funnel **bukan** status member dan **bukan** dasar penempatan sponsor.
- **HepiPro Automation:** aturan `trigger → condition → action`, penjadwalan tugas/reminder, lifecycle pelanggan dan notifikasi dengan persetujuan, outbox, retry dan pencatatan audit.
- **Communication Gateway:** abstraksi channel/provider dan policy yang dapat menolak kirim secara aman; kandidat awal in-app/email yang sah. Penyedia pesan luar **opsional**, bukan dependensi inti.
- **HepiPro Academy/Insight [USULAN P2]:** perpustakaan edukasi/skrip yang disetujui dan analitik konversi berbasis izin akses.

### 22.2 Alur produk end-to-end [USULAN]

`Referral / landing page / sumber sah → formulir + consent yang sesuai → lead CRM → owner/tugas follow-up → TOFU (awareness) → MOFU (pertimbangan) → BOFU (keputusan) → (a) order produk atau (b) registrasi member sesuai aturan FIX → onboarding/layanan pelanggan → repeat order jika terjadi.`

- **TOFU:** konten pengenalan produk dan edukasi faktual, tidak menggunakan klaim penghasilan/medis tanpa verifikasi.
- **MOFU:** FAQ, materi yang relevan, konsultasi oleh manusia, tugas follow-up; nonrespons tidak otomatis menjadi izin mengirim pesan baru.
- **BOFU:** arahkan ke checkout resmi atau registrasi melalui alur sponsor + voucher yang sudah FIX; tidak ada pembuatan member/pencatatan pembayaran dari status chat semata.
- **After-sales:** notifikasi order yang sah, onboarding, bantuan pelanggan, histori transaksi dan repeat order; hormati batasan channel, consent, dan opt-out.
- **Cabang & penghentian:** `not_interested`, `opted_out`, permintaan human handoff, keluhan, atau masalah pembayaran menghentikan automation yang tidak relevan; kegagalan delivery **bukan** kegagalan transaksi.

### 22.3 Batas integrasi dengan jaringan MLM [MENGIKUTI FIX YANG ADA]

1. Form referral dan CRM boleh menyimpan `referral_ref` sebagai **atribusi**, tetapi sponsor final ditentukan hanya di server memakai aturan §2A.1: referral aktif sah atau sponsor default Superadmin saat tanpa referral; referral invalid dinyatakan error, tidak fallback diam-diam.
2. **CRM owner ≠ sponsor MLM**; pemindahan assignment lead tidak dapat mengubah sponsor, genealogy, downline, atau komisi. Hak melihat lead lintas owner harus dibatasi role/policy terverifikasi [TBD].
3. Registrasi tetap mensyaratkan voucher berbayar yang terverifikasi serta atomic redeem; funnel/AI tidak boleh mengaktifkan member secara langsung.
4. Order/Repeat Order dibuat hanya lewat order/checkout resmi; komisi tetap `[TBD]`, tidak boleh diasumsikan berbasis tahap funnel, jumlah kontak, lead, atau rekrutmen.
5. Satu prospek dapat membeli sebagai customer tanpa menjadi member; hubungan identity→customer→member harus diverifikasi, auditabel, dan tidak diduplikasi sembarangan.

### 22.4 Consent, komunikasi, dan keamanan [BLOCKER + USULAN]

- Semua pengiriman outbound berinisiatif sistem **default deny** sampai channel, tujuan/purpose, dasar dan bukti izin, penerima, serta pengecualian/opt-out dapat diverifikasi pada saat pengiriman. Pesan transaksional dan marketing punya dasar/policy berbeda; jangan disamakan.
- Simpan catatan consent minimal: `contact_id`, channel, purpose/category, sumber, waktu, evidence/version, withdrawn_at. Catat opt-out di suppression list terpusat; tindakan opt-out harus menghentikan pesan yang relevan walau sudah masuk antrean.
- **Khusus WhatsApp untuk promosi/penawaran/rekrutmen MLM: [BLOCKED]** sampai ada kajian kebijakan penyedia channel dan persetujuan hukum/operasional tertulis. Penggunaan unofficial WA client, blast, rotasi nomor, atau delay acak **tidak** dianggap penyelesaian compliance.
- Tidak ada integrasi ChatLoop/NgertiKode/ChatDeal atau pemindahan kodenya. Pelajaran yang diadopsi hanya pola CRM, status interaksi, workflow dan human handoff. Implementasi asli HepiPro menggunakan provider-neutral adapter + mock provider saat tahap pengujian.
- Data prospek/konsultasi sensitif: akses `owner-scope` / tim terotorisasi, penghapusan/retensi [TBD], ekspor terkontrol, audit log tanpa secret, rate limiting, anti-IDOR, validasi input, enkripsi sesuai risiko. Tidak boleh bocor antar member.
- Webhook/provider kelak harus terautentikasi, diverifikasi signature/timestamp bila ada, dideduplikasi, dilindungi replay, dan diproses asinkron setelah persist event. External link/URL media harus diuji SSRF.

### 22.5 Kontrak domain data konseptual [USULAN, nama belum dikunci]

| Entitas | Peran minimum | Invariant penting |
|---|---|---|
| `crm_leads` | lead_id, owner_id, source, lead_status, linked_customer_id/member_id nullable | lead tidak otomatis member, owner bukan sponsor |
| `crm_contacts` | identitas dan channel yang minimum | dedup dengan kehati-hatian; bukan primary key member |
| `crm_activities` | timeline interaksi/tugas/manual note | append-only audit untuk kejadian penting |
| `funnel_campaigns` / `funnel_events` | step/versi funnel, source, event_id | identitas dan atribusi terpisah dari sponsorship |
| `crm_consents` / `crm_suppression` | izin, withdraw, opt-out | check ulang saat kirim, prioritas opt-out |
| `automation_rules` / `automation_runs` | rule version, trigger, condition, state | bounded executions, anti-loop, fail-closed |
| `communication_outbox` / `delivery_events` | intent dan status provider | idempotency key unik, retry terbatas, audit tanpa kredensial |
| `consultation_assignments` | human handoff, owner, status | audit reassignment dan scope akses |

### 22.6 Dashboard dan UX Clean Light [USULAN]

- **Menu kandidat:** Overview, My Leads, Pipeline, Follow-up Tasks, Funnels, Content Library, Conversations/Consultations, Analytics, Settings & Privacy. Tampilan Admin CRM terpisah hanya setelah scope role disahkan.
- **KPI kandidat:** new leads, overdue tasks, contact rate, qualified rate, conversion to verified order, repeat customers, opt-outs, failed automations. Rumus, denominator, filter waktu, atribusi dan role visibility **[TBD]**; jangan menyajikan angka contoh sebagai realisasi.
- **Pipeline:** drag/drop atau ubah status harus punya permission, alasan bila dibutuhkan, log perubahan, dan fitur undo hanya bila aman. Empty/error/loading/scope-denied states wajib didesain.
- **Automation builder MVP:** rule sederhana dengan toggle draft/publish, preview/simulasi tanpa mengirim pesan; visual canvas kompleks ditunda kecuali dibuktikan perlu.

### 22.7 Tahap implementasi tanpa mengganggu fondasi [USULAN]

| Fase | Scope | Prasyarat / catatan |
|---|---|---|
| C0 — Product spec | Journey, role/owner, consent, klasifikasi channel dan use-case | Diskusi/desain saja; selesaikan keputusan TBD |
| C1 — CRM core | Lead, pipeline, timeline, tasks, basic analytics | Setelah identity/auth/RBAC dan migrasi DB siap |
| C2 — Funnel | Referral landing page, lead capture, conversion event, edukasi | Tidak mengubah registrasi/voucher/order |
| C3 — Automation aman | Trigger/condition/action, reminder internal, outbox dan mock adapter | Load test worker & consent guard; kanal promosi MLM WA tetap blocked |
| C4 — Human assistance | konsultasi, handoff, template materi edukasi | Kebijakan konten/privasi disetujui |
| C5 — Provider & AI | integrasi provider yang diizinkan, AI assistive, analytics lanjutan | Gate legal, policy, vendor, security, budget, performance |

**Infrastruktur:** tetap modular monolith + worker / PostgreSQL sebagai keputusan arsitektur sebelumnya. Jangan menginstal ChatLoop, MySQL, WhatsApp bot, AI model lokal, Redis/BullMQ, n8n atau microservice baru di VPS utama 2 vCPU/2 GB hanya karena modul CRM. **A05 Redis + BullMQ masih [USULAN].** Benchmark dahulu bila ada kebutuhan operasional yang nyata.

### 22.8 Acceptance criteria & security negative tests [USULAN, belum dijalankan]

- `CRM-001` lead disimpan dari formulir valid dengan atribusi sumber; tidak menciptakan member otomatis.
- `CRM-002` user/member lain tidak dapat melihat/mengubah lead yang bukan haknya (API & UI).
- `CRM-003` perubahan CRM owner/pipeline tidak memengaruhi sponsor, voucher, ledger, komisi, atau order.
- `CRM-004` referral invalid/nonaktif tetap ditolak pada registrasi; funnel tidak menimpa rule sponsor.
- `CRM-005` duplikasi callback/webhook tidak menciptakan lead/event/outbox ganda.
- `CRM-006` sistem menolak pesan outbound jika channel/purpose/consent tak memenuhi kebijakan; opt-out menghentikan queued message.
- `CRM-007` pesan yang belum terkirim tidak diberi status sukses; gagal/retry tercatat dengan batas percobaan.
- `CRM-008` handoff ke manusia menonaktifkan otomatisasi percakapan yang berpotensi bertabrakan.
- `CRM-009` landing page tidak menampilkan atau mengizinkan klaim kesehatan/pendapatan yang belum disetujui.
- `CRM-010` stage BOFU/converted tidak menciptakan transaksi paid; hanya payment/order server terverifikasi yang mengubah transaksi.
- `CRM-011` endpoint export, search, notes, AI, dan dashboard mematuhi izin akses dan prinsip minimisasi data.
- `CRM-012` pengujian dengan provider mock membuktikan idempotency, suppression, graceful failure dan audit.

**Status seluruh acceptance tests: BELUM DIJALANKAN.** Tidak ada implementasi dalam pembaruan dokumen ini.

### 22.9 Keputusan yang masih [TBD] dan gate rilis

| Keputusan | Status | Pemilik keputusan |
|---|---|---|
| Apakah CRM untuk setiap member, admin pusat, atau keduanya; batas scope dan reassignment | [TBD] | Product + Legal/Privacy |
| Kategori lead, tahapan pipeline, kriteria otomatis pindah tahap | [TBD] | Product / Sales Ops |
| Konten/klaim produk, skrip edukasi, batasan konsultasi, approval template | [TBD] | Product + Compliance |
| Kanal dan purpose yang diperbolehkan serta pengaturan consent/opt-out/retensi | [BLOCKER] | Legal/Privacy + Channel Policy |
| Vendor komunikasi, lisensi, endpoint API/webhook dan biaya | [TBD] | Engineering + Legal + Finance |
| Aturan atribusi, definisi conversion/KPI, retensi histori, aturan dedup | [TBD] | Product + Data + Privacy |
| AI assistant: data boleh dipakai, kebijakan jawaban, review/handoff, biaya | [TBD] | Product + Security/Privacy |

**Release gate:** Product sign-off scope → Legal/privacy/policy sign-off → Engineering security review + test → performa/operasional → pilot. **Tidak mengesahkan marketing plan, komisi, legalitas voucher, atau kesiapan produksi.**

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
| 0.9 | 6 Nov 2026 | Catat SSH Key IDCloudHost dan SOP koneksi VS Code Remote-SSH secara aman; IP/status koneksi tetap belum terverifikasi. |
| 0.9 + Addendum CRM v0.1 (draft) | 6 Nov 2026 | Tambahan bab 22 CRM, TOFU/MOFU/BOFU, automation, consent, dashboard, gate dan acceptance. Berbasis file v0.9 yang tersedia; **bukan klaim sudah menggabungkan v0.10**. Semua detail baru [USULAN]. |
