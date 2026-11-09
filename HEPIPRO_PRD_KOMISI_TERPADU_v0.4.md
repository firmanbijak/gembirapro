# PRD — HepiPro: Hepi Sponsor, Hepi Generation & Hepi Step Up v0.4

> **Istilah FIX terbaru:** PIN menggantikan istilah Voucher/VC. Aturan dan nominal komisi tidak berubah; identifier teknis dan riwayat revisi tetap.

**Status:** Draft aturan bisnis terkini — audit per closing Registrasi dan simulasi duplikasi sempurna Gen 1–10 telah didokumentasikan; disinkronkan ke `PROJECT_BLUEPRINT.md` §24, belum coding atau disahkan untuk produksi.
**Cakupan:** Tiga jenis bonus, paket Registrasi/RO, konfigurasi Superadmin, batas total bonus per pendaftaran, serta ilustrasi 10 generasi untuk member teratas.

**Keputusan penamaan [FIX]:** Hepi Sponsor (**HS**) = bonus sponsor langsung; Hepi Generation (**HG**) = bonus generasi (nama lama: BoGen); Hepi Step Up (**HSU**) = bonus Matrix 5 (nama lama: Push-Up/BPU). Penamaan saja yang berubah pada v0.4; seluruh mekanisme, angka, contoh, dan batasan tetap mengikuti v0.3.

## 1. Ketentuan bersama

- **Sponsor langsung:** member yang langsung mensponsori member baru, mengikuti sponsor tree HepiPro yang sudah ditetapkan.
- **1 closing Registrasi:** satu member baru mendaftar sekaligus membeli paket produk suplemen HepiPro. Bonus hanya dipicu oleh **pembelian paket produk yang valid** dan memenuhi syarat pengakuan penjualan; event pendaftaran atau pembayaran biaya registrasi saja tidak memicu bonus. Closing satu member baru dihitung satu kali untuk sponsor langsung.
- **PIN pendaftaran:** tetap diperlukan sesuai blueprint, tetapi pembelian PIN saja tidak menghasilkan HS, HG, atau HSU. Syarat sah pembelian paket dan waktu pengakuan penjualan tetap mengikuti keputusan yang masih [TBD] di blueprint.
- **Paket Registrasi:** A, B, C, dst. **Paket Repeat Order (RO):** paket terpisah untuk pembelian ulang, misalnya RO A, RO B, RO C, dst.
- **RO dapat dilakukan berulang kali.** Setiap transaksi RO valid dievaluasi tersendiri; RO tidak menambah closing langsung lifetime, tidak mengubah status Qualified, dan tidak membuat pendaftaran baru.
- Paket, harga, dan **nominal** bonus dapat dikelola Superadmin. Nilai untuk paket berbeda boleh berbeda.
- Jumlah sponsor langsung maupun jumlah member jaringan **unlimited**. Batas 5 pada Matrix 5 HSU **bukan** batas sponsor/downline.
- Pengaturan bonus yang berubah berlaku ke peristiwa berikutnya; pencatatan bonus yang sudah dihitung tidak diubah secara otomatis.
- Pada satu registrasi, tiga **jenis** bonus boleh terpicu bersamaan, dengan batas **HS ≤1 pembayaran, HG ≤10 pembayaran (Gen 1–10), HSU ≤1 pembayaran**. Ada maksimum 12 pembayaran/registrasi, bukan 3 pembayaran.

## 2. Hepi Sponsor (HS)

**Pemicu:** pembelian paket produk valid pada closing Registrasi oleh member baru yang disponsori **langsung**; pembelian RO tidak menambah hitungan closing Registrasi.

| Urutan closing langsung (lifetime) | Nominal default per closing | Status |
|---|---:|---|
| Ke-1 s.d. ke-5 | Rp800.000 | Pada closing ke-5 menjadi **Qualified (Q)** |
| Ke-6 dan seterusnya, tanpa batas | Rp1.000.000 | Tetap Q |

- Penghitungan **lifetime tanpa reset** dan tanpa batas maksimal jumlah closing.
- Closing ke-5 tetap Rp800.000; tarif Rp1.000.000 mulai closing ke-6; tidak dihitung ulang secara retroaktif.
- **First 5 Journey:** progres 0/5 → 5/5 → badge Qualified; pencapaian, bukan kewajiban atau tenggat.
- Superadmin mengatur nominal bonus, nominal per Paket Registrasi, serta ambang Qualified (default 5); **tidak** ada pengaturan batas maksimal closing.
- Contoh nominal default: 5 closing = Rp4.000.000; 6 closing = Rp5.000.000; 10 closing = Rp9.000.000.
- **HS RO [FIX]:** bonus flat dari setiap transaksi RO valid kepada sponsor langsung pembeli pada sponsor tree yang sama. Gunakan satu nominal Rupiah dari Paket RO terkait, dapat diedit Superadmin; nilai awal Rp0 berarti tidak diberikan. Tidak memakai tier closing First Order/Registrasi ke-1–5 atau ke-6+ dan tidak menambah hitungan closing Qualified.

## 3. Hepi Generation (HG)

**Relasi:** Jika A mensponsori B dan B mensponsori C, maka B = Gen 1 A, C = Gen 2 A, dst.

- **Maksimal Gen 1–10** untuk HG; jaringan aslinya tetap unlimited kedalaman dan jumlah member per generasi.
- Setiap Gen 1–10 bisa punya **nominal berbeda**, dan bisa berbeda pula menurut **varian paket**.
- **HG Registrasi:** saat pembelian Paket Registrasi oleh member baru menjadi pembelian paket produk yang valid menurut definisi closing §1.
- **HG RO [FIX]:** setiap transaksi RO valid mengikuti struktur sponsor Gen 1–10 seperti First Order; nominal masing-masing Gen dan Paket RO **terpisah** dari HG Registrasi. Nilai positif dihitung hanya jika syarat kelayakan yang berlaku terpenuhi.
- Semua nominal pada matriks `jenis paket × Gen 1..10` dapat diedit Superadmin. **Contoh audit Registrasi saat ini: Rp25.000 per Gen, maksimal 10 pembayaran = Rp250.000; tarif final per paket tetap configurable/TBD.**
- RO tidak membuat closing Sponsor Registrasi baru.

| Parameter | HG Registrasi | HG RO |
|---|---|---|
| Produk pemicu | Paket Registrasi A/B/C/dst | Paket RO A/B/C/dst |
| Cakupan | Gen 1–10 | Gen 1–10 |
| Nominal setiap Gen dan paket | Independen, configurable | Independen, configurable |

## 4. Hepi Step Up (HSU) — Matrix 5, kedalaman unlimited

**Penerima:** hanya member berstatus **Qualified (Q)**.

- Mulai dari **sponsor langsung urutan ke-6, ke-7, ke-8, dst.** milik member Q, **masing-masing menjadi akar matrix tersendiri** untuk Q.
- Dari **setiap akun** dalam suatu matrix, **hanya lima sponsor langsung pertamanya** yang dihitung sebagai posisi/cabang lanjutan pada matrix tersebut.
- Ke-5 anak itu dapat masing-masing memiliki lima anak pertama, dan berlanjut seterusnya: **lebar maksimum 5 per node, kedalaman unlimited**.
- Sponsor langsung ke-6 dan seterusnya dari **suatu node di dalam matrix**, beserta seluruh turunannya lewat cabang ke-6+, **tidak masuk matrix penerima di atasnya**. Cabang tersebut dapat menjadi **akar matrix milik node tersebut** apabila node sudah Q.
- HSU contoh/default sementara **Rp200.000 per closing yang masuk matrix (TBD)**, dapat diedit Superadmin.
- Bonus dihitung tiap closing yang memenuhi posisi matrix, **tanpa menunggu 5 posisi penuh**. Setiap registrasi maksimal memicu **satu HSU untuk satu penerima**, sekalipun kedalaman jaringan unlimited.
- **Aturan eksklusif penting:** bila member baru adalah closing langsung **ke-6 atau lebih** untuk sponsornya, pendaftaran itu **bukan posisi HSU milik upline mana pun**; cabang tersebut keluar dari matrix lama dan menjadi **akar matrix baru** bagi sponsor langsung yang Qualified. Pendaftaran yang menjadi akar **tidak** sekaligus membayar HSU, tetapi lima closing pertamanya kelak dapat memicu HSU bagi pemilik matrix barunya.
- **HSU RO [FIX mekanisme dasar]:** memakai Matrix 5 berkedalaman unlimited yang sudah terbentuk dari closing First Order/Registrasi. Transaksi RO tidak membuat matrix, akar, cabang, atau posisi baru; hanya pemilik matrix yang Qualified dapat menjadi penerima sesuai struktur Matrix 5 yang sudah ada. Satu nominal Rupiah per Paket RO dapat diedit Superadmin; nilai awal Rp0 berarti tidak diberikan. Detail atribusi transaksi RO ke penerima matrix dalam kasus yang belum dijelaskan tetap [TBD].

### Contoh jalur

```text
A (Q)
├── B1–B5     : bukan akar Matrix A
├── B6        : akar Matrix A (B6 sendiri bukan posisi bonus HSU A)
│   ├── C1–C5: masuk Matrix A → Rp200.000 per closing untuk A
│   │   └── masing-masing D1–D5: masuk Matrix A → bonus untuk A
│   └── C6+  : tidak masuk Matrix A, termasuk turunannya
│       └── C6: akar Matrix B6 (jika B6 sudah Q)
│           └── lima anak pertama C6: masuk Matrix B6 → bonus untuk B6
└── B7, B8, dst: akar Matrix A lain, masing-masing independen
```

**Simulasi kapasitas maksimal per satu akar matrix** bila setiap posisi terisi (bukan pendapatan pasti):

| Tier (dari akar) | Maksimal posisi tier | Nilai dengan Rp200.000/posisi |
|---|---:|---:|
| 1 | 5 | Rp1.000.000 |
| 2 | 25 | Rp5.000.000 |
| 3 | 125 | Rp25.000.000 |
| 4 | 625 | Rp125.000.000 |
| n | 5^n | Rp200.000 × 5^n |

## 5. Kunci Audit — Total Maksimal Bonus per 1 Pendaftaran [DIKUNCI UNTUK NOMINAL CONTOH]

### 5.1 Batas jumlah penerima per closing Registrasi valid

| Jenis bonus | Pembayaran maksimal per registrasi | Penerima |
|---|---:|---|
| Hepi Sponsor (HS) | 1× | Sponsor langsung |
| Hepi Generation (HG) | 10× | Maksimal satu pada masing-masing Gen 1 sampai Gen 10 |
| Hepi Step Up (HSU) | 1× | Satu pemilik Matrix 5 yang Qualified jika posisi registrasi masuk matrix |
| **Total** | **12 pembayaran** | **3 jenis bonus** |

HG 10× **bukan** berarti satu generasi dibayar 10 kali: masing-masing generasi mendapat paling banyak satu alokasi dari satu pendaftaran. Jika hubungan ke atas kurang dari 10 generasi, jumlah HG yang dibayar lebih sedikit.

### 5.2 Saling eksklusif: HS Rp1 juta vs HSU Rp200 ribu

- Jika member baru adalah **closing langsung ke-1 sampai ke-5**, HS = Rp800.000. Pendaftaran tersebut **mungkin** masuk Matrix 5 seorang upline Qualified dan menghasilkan **maksimal satu HSU** Rp200.000.
- Jika member baru adalah **closing langsung ke-6 dan seterusnya**, HS = Rp1.000.000. Member baru menjadi akar matrix baru untuk sponsornya, bukan posisi pada matrix lama, sehingga **HSU untuk pendaftaran itu = Rp0**.
- Karena itu, **HS Rp1.000.000 dan HSU Rp200.000 tidak pernah dibayar sekaligus dari satu pendaftaran** pada aturan Matrix 5 ini.
- Kedalaman matrix unlimited **tidak** berarti satu pendaftaran membayar HSU kepada seluruh ancestor. Hanya satu pemilik matrix yang valid; setiap cabang ke-6+ menghentikan propagasi ke matrix upline sebelumnya.

### 5.3 Simulasi maksimum (nominal contoh untuk Paket Registrasi)

Asumsi contoh: HS pertama–kelima Rp800.000; HS keenam+ Rp1.000.000; HG Gen 1–10 @Rp25.000; HSU Rp200.000 bila berhak.

| Posisi closing di sponsor langsung | HS | HG maksimal 10× | HSU | Total maksimal |
|---|---:|---:|---:|---:|
| Ke-1–5, tidak masuk matrix | Rp800.000 | Rp250.000 | Rp0 | Rp1.050.000 |
| Ke-1–5, masuk matrix Qualified | Rp800.000 | Rp250.000 | Rp200.000 | **Rp1.250.000** |
| Ke-6+ (akar matrix baru) | Rp1.000.000 | Rp250.000 | Rp0 | **Rp1.250.000** |

**Batas maksimal contoh yang benar = Rp1.250.000 per pendaftaran.** Menjumlahkan Rp1.000.000 + Rp250.000 + Rp200.000 menjadi Rp1.450.000 adalah **kombinasi tak valid** menurut aturan Matrix 5 karena HS tier ke-6+ dan HSU saling eksklusif.

### 5.4 Formula audit per paket registrasi

Untuk setiap paket `p`, definisikan:

- `S_first5[p]`: HS closing langsung urutan 1–5.
- `S_6plus[p]`: HS closing langsung urutan 6+.
- `G[p,g]`: HG Registrasi generasi `g` (g = 1..10).
- `P[p]`: HSU registrasi jika penerima memenuhi syarat.
- `Gmax[p] = Σ G[p,g]` untuk g=1..10 (jika semua eligible).

Maka batas teoritis per registrasi untuk paket `p` adalah:

`MAX_BONUS[p] = max(S_first5[p] + P[p], S_6plus[p]) + Gmax[p]`

Rumus ini menghormati eksklusivitas HS tier 6+ dengan HSU. Jika tarif HG berbeda per generasi/paket, gunakan tabel tarif aktual paket, bukan `10 × 25.000`.

**Konfigurasi Superadmin:** nominal semua komponen bisa berubah. Jadi batas Rp1.250.000 **hanya berlaku untuk konfigurasi contoh ini**, tidak otomatis berlaku bagi semua paket/konfigurasi. Jika bisnis ingin menjadikan Rp1.250.000 sebagai hard cap, validasi konfigurasi terhadap formula ini harus disetujui secara terpisah (**TBD: cap permanen atau hanya target contoh**).

### 5.5 Validasi satu event

1. Tentukan sponsor langsung dan **nomor closing lifetime** member baru secara konsisten (tidak ganda).
2. Alokasikan **maksimal satu HS** menurut tier 1–5 atau 6+.
3. Alokasikan **maksimal satu HG pada setiap Gen 1–10**; jangan membayar Gen 11+.
4. Jika nomor closing langsung **1–5**, tentukan apakah registrasi masuk tepat satu Matrix 5 milik Qualified upline; jika ya, alokasikan maksimal satu HSU; jika tidak, nol.
5. Jika nomor closing langsung **6+**, alokasikan HSU **nol untuk registrasi itu**; akun dapat menjadi akar matrix baru sponsor langsungnya.
6. Hitung total bonus dari **satu closing Registrasi valid** dan cocokkan dengan maksimum per paket yang berlaku.

---

## 6. Kebutuhan konfigurasi Superadmin

1. **Katalog paket:** tipe Registrasi/RO, kode, nama, harga, aktif/nonaktif.
2. **HS Registrasi:** tarif 1–5 dan 6+ secara default, override per Paket Registrasi (bila diatur), ambang Q default 5.
3. **HG:** nominal 10 generasi **per paket Registrasi** dan **per paket RO**, independen.
4. **HSU Registrasi:** nominal contoh/default sementara Rp200.000 (TBD), pengaturan aktif/nonaktif; **matrix maksimal 5 per node** dan kedalaman unlimited.
5. Semua perubahan konfigurasi menyimpan versi dan berlaku untuk perhitungan berikutnya, tanpa mengubah histori secara otomatis.

### 6.1 Nominal tiga komisi pada setiap Paket RO [FIX konfigurasi; kelayakan TBD]

| Komisi | Field nominal Rupiah per Paket RO |
|---|---|
| HS | 1 field `HS` |
| HG | 10 field terpisah: `HG Gen 1`, `HG Gen 2`, `HG Gen 3`, `HG Gen 4`, `HG Gen 5`, `HG Gen 6`, `HG Gen 7`, `HG Gen 8`, `HG Gen 9`, `HG Gen 10` |
| HSU | 1 field `HSU` |

- Total **12 field nominal per Paket RO**, dapat diedit Superadmin; konfigurasi Paket RO dan Paket Registrasi disimpan terpisah, sehingga perubahan satu jenis tidak mengubah nominal jenis lainnya.
- Semua field RO bernilai awal **Rp0**. Nominal final RO tetap [TBD]; tidak ada nominal positif default.
- **Rp0** berarti komisi terkait nonaktif/tidak diberikan. Nilai **lebih dari Rp0** hanya memungkinkan perhitungan sesuai aturan kelayakan yang berlaku; tidak otomatis mengesahkan penerima, mekanisme, atau pembayaran.
- RO tidak menambah closing langsung lifetime untuk status Qualified. Perubahan nominal/versi hanya berlaku ke transaksi berikutnya dan tidak mengubah histori komisi.
- RO dapat dilakukan berulang kali tanpa mengubah status Qualified atau posisi Matrix 5. HS RO flat kepada sponsor langsung tanpa tier First Order; HG RO memakai Gen 1–10; HSU RO memakai Matrix 5 First Order yang sudah terbentuk dan hanya penerima Qualified. Detail atribusi HSU RO yang belum ditetapkan tetap [TBD].

## 7. Acceptance criteria (untuk validasi desain; belum dites)

| ID | Skenario | Hasil yang diharapkan |
|---|---|---|
| HS-01 | Closing ke-5 dari A | HS Rp800.000, A menjadi Q |
| HS-02 | Closing ke-6, ke-100 dari A | Masing-masing HS Rp1.000.000, tanpa cap/reset |
| HS-03 | A melakukan repeat order | Tidak menambah closing sponsor A |
| HS-04 | Member melakukan transaksi RO valid dengan nominal HS RO >Rp0 | Sponsor langsung menerima nominal flat Paket RO; tier HS Registrasi tidak dipakai |
| HG-01 | Penjualan Registrasi oleh downline Gen 10 A | Gunakan HG Gen 10 dari Paket Registrasi terkait |
| HG-02 | Penjualan RO oleh downline Gen 10 A | Jika syarat kelayakan terpenuhi dan nominal HG RO Gen 10 >Rp0, gunakan field Gen 10 dari Paket RO terkait; jika Rp0, tidak diberikan |
| HG-03 | Penjualan oleh downline Gen 11 A | Tidak ada HG untuk A dari Gen 11 |
| HSU-01 | A Q; B6 mendapat C1–C5 | A memperoleh lima event HSU sesuai nominal |
| HSU-02 | C1–C5 memperoleh masing-masing 5 anak pertama | Hingga 25 event HSU tier 2 untuk A |
| HSU-03 | B6 mendapat C6 | C6 dan semua turunannya tidak masuk Matrix A |
| HSU-04 | B6 Q; C6 mendapat 5 anak pertama | HSU dihitung dalam Matrix B6, bukan Matrix A |
| HSU-05 | Kedalaman matrix bertambah | Tetap maksimal 5 anak per node; tidak ada batas tier |
| HSU-06 | Member melakukan RO di jaringan Matrix 5 yang sudah terbentuk | Tidak ada matrix/akar/cabang/posisi baru; hanya pemilik matrix Qualified dapat menerima HSU RO jika atribusi dan kelayakan terpenuhi |
| CFG-01 | Superadmin mengubah nominal | Transaksi berikutnya memakai nilai baru; histori tetap |
| CFG-02 | Semua field HS/HG Gen 1–10/HSU pada Paket RO bernilai Rp0 | Tidak ada komisi RO yang diberikan |
| CFG-03 | Superadmin mengubah nominal Paket RO | Nominal Paket Registrasi dan histori komisi tetap; nilai >Rp0 masih mengikuti kelayakan |
| CFG-04 | Member melakukan RO berulang kali | Setiap transaksi valid dievaluasi tersendiri; closing lifetime, status Qualified, dan posisi Matrix 5 tetap |
| AUD-01 | Closing ke-1–5 masuk Matrix 5 Q, memiliki 10 HG @25K | HS 800K + HG 250K + HSU 200K = **1.250K** |
| AUD-02 | Closing ke-6+ dengan 10 HG @25K | HS 1.000K + HG 250K + HSU 0 = **1.250K** |
| AUD-03 | Closing ke-1–5 di luar Matrix 5, memiliki 10 HG @25K | HS 800K + HG 250K + HSU 0 = **1.050K** |
| AUD-04 | HG Gen 1–10 terpenuhi | Paling banyak 10 penerima berbeda, satu alokasi per Gen |
| AUD-05 | Closing ke-6 membuat akar matrix baru | Pendaftaran akar tidak menerima HSU; anak pertama–kelimanya dapat memicu HSU di masa depan |
| AUD-06 | Dua upline mencoba menerima HSU atas satu registrasi | Hanya satu pemilik matrix yang valid, tidak terjadi HSU ganda |
| AUD-07 | Tarif salah satu paket diubah Superadmin | Maksimum bonus dihitung ulang dari konfigurasi paket terkait |
| AUD-08 | Registrasi yang sama diproses ulang | HS maksimal 1, HG maksimal 10, HSU maksimal 1 tanpa duplikasi |
| SIM-01 | A mempunyai tepat 10 closing langsung | HS A = Rp9.000.000; A berstatus Q |
| SIM-02 | Gen 1–10 masing-masing tumbuh 10× | Total downline A sampai Gen 10 = 11.111.111.110 |
| SIM-03 | HG A pada seluruh Gen 1–10 @Rp25.000 | HG A = Rp277.777.777.750.000 |
| SIM-04 | HSU A pada Matrix 5 Gen 2–10 @Rp200.000 | HSU A = Rp2.441.405.000.000 |
| SIM-05 | Akumulasi HS, HG dan HSU A | Total = Rp280.219.191.750.000 |
| SIM-06 | Gen 11 menghasilkan transaksi | HG A = Rp0 untuk Gen 11; kelanjutan HSU A tidak otomatis berhenti |

## 8. Simulasi duplikasi sempurna — member teratas A (Gen 1–10)

**Tujuan:** menghitung **total bonus yang diterima satu orang di posisi paling atas (A)** apabila semua member secara teoritis menghasilkan **10 closing registrasi langsung** dan simulasi dibatasi sampai generasi ke-10 dari A. Ini **bukan total seluruh payout perusahaan** dan **bukan maksimum lifetime A**.

### 8.1 Asumsi ilustrasi (bukan konfigurasi final semua paket)

- A menjadi sponsor bagi 10 member langsung: Gen 1 = 10 orang; setiap member Gen 1 mensponsori 10 → Gen 2 = 100 orang; berkembang 10 kali lipat hingga Gen 10 = 10.000.000.000 orang.
- Hepi Sponsor A: 5 closing pertama @Rp800.000, closing ke-6 s.d. ke-10 @Rp1.000.000. A Qualified setelah closing ke-5.
- HG A: Rp25.000 per registrasi untuk setiap posisi Gen 1–10 di bawah A (A menerima satu HG atas setiap pendaftar dalam 10 tingkat tersebut).
- HSU A: dari **lima akar** sponsor langsung A urutan ke-6 sampai ke-10. Setiap node dalam matrix hanya memasukkan lima closing langsung pertamanya untuk A. Nominal ilustrasi Rp200.000 per posisi yang masuk. **Akar B6–B10 sendiri tidak membayar HSU A**, sehingga HSU baru ada pada Gen 2.
- Untuk menjaga horizon simulasi, **hanya pendaftaran sampai Gen 10** yang dihitung. Aktivitas di Gen 11+ tidak termasuk angka berikut, walaupun dalam aturan nyata kedalaman HSU tetap unlimited.
- Hanya menghitung **bonus A**, bukan seluruh komisi yang juga diterima sponsor/generasi/pemilik matrix lain.

### 8.2 Tabel generasi dan perolehan A

| Generasi dari A | Member baru | HG diterima A | HSU diterima A |
|---|---:|---:|---:|
| Gen 1 | 10 | Rp250.000 | Rp0 |
| Gen 2 | 100 | Rp2.500.000 | Rp5.000.000 |
| Gen 3 | 1.000 | Rp25.000.000 | Rp25.000.000 |
| Gen 4 | 10.000 | Rp250.000.000 | Rp125.000.000 |
| Gen 5 | 100.000 | Rp2.500.000.000 | Rp625.000.000 |
| Gen 6 | 1.000.000 | Rp25.000.000.000 | Rp3.125.000.000 |
| Gen 7 | 10.000.000 | Rp250.000.000.000 | Rp15.625.000.000 |
| Gen 8 | 100.000.000 | Rp2.500.000.000.000 | Rp78.125.000.000 |
| Gen 9 | 1.000.000.000 | Rp25.000.000.000.000 | Rp390.625.000.000 |
| Gen 10 | 10.000.000.000 | Rp250.000.000.000.000 | Rp1.953.125.000.000 |

### 8.3 Rumus dan total bonus A

- **Member di Gen g:** `10^g`.
- **HG A pada Gen g:** `10^g × Rp25.000` untuk `g = 1..10`.
- **Posisi HSU A di Gen g:** `5^g` untuk `g = 2..10`, karena lima akar A masing-masing memiliki maksimal lima cabang per node; di Gen 1 hanya ada akar, bukan event HSU.
- **HSU A pada Gen g:** `5^g × Rp200.000` untuk `g = 2..10`.
- **Sponsor A:** `(5 × Rp800.000) + (5 × Rp1.000.000) = Rp9.000.000`.
- **Jumlah downline sampai Gen 10:** `Σ(10^g, g=1..10) = 11.111.111.110 orang`.

| Komponen | Total diterima A |
|---|---:|
| Hepi Sponsor A | **Rp9.000.000** |
| HG A, Σ Gen 1–10 | **Rp277.777.777.750.000** |
| HSU A, Σ Gen 2–10 | **Rp2.441.405.000.000** |
| **Grand total bonus A (sampai Gen 10)** | **Rp280.219.191.750.000** |

### 8.4 Catatan interpretasi audit

1. **Maksimum payout per registrasi untuk semua penerima** (berdasarkan nominal contoh) tetap **Rp1.250.000** sesuai §5. Sebaliknya, tabel §8 adalah **akumulasi yang diterima A dari miliaran registrasi berbeda**; kedua angka tidak boleh dicampur.
2. HG A berhenti pada Gen 10. HSU A **tidak berhenti** pada Gen 10 bila matrix yang memenuhi aturan terus berkembang; hasil simulasi di atas dipotong pada Gen 10 hanya untuk ilustrasi.
3. Struktur yang mempunyai 11.111.111.110 downline adalah **ilustrasi matematika, bukan proyeksi pertumbuhan atau penghasilan yang dijanjikan**.
4. Jika tarif paket/Gen/HSU berubah melalui Superadmin, **semua hasil finansial contoh harus dihitung ulang** berdasarkan nilai yang berlaku; tidak mengubah histori secara retroaktif.

---

## 9. TBD yang belum diputuskan

- Nominal HG untuk masing-masing paket × Gen 1–10, untuk Registrasi dan RO; seluruh nominal final RO (HS, HG, HSU) masih [TBD], nilai awalnya Rp0.
- Nilai HSU Registrasi final serta detail atribusi transaksi RO ke pemilik Matrix 5 yang Qualified dalam kasus yang belum dijelaskan; konfigurasi nominal HSU RO tidak otomatis mengesahkan pembayaran.
- Dampak pembatalan closing terhadap urutan, status Qualified, serta matrix.
- Jika ambang Qualified diubah dari 5 lewat Superadmin, hubungan perubahan itu dengan posisi akar HSU ke-6 dan histori Q.
- Apakah batas Rp1.250.000 akan ditetapkan sebagai **hard cap** untuk setiap paket, atau hanya simulasi nominal saat ini.
- Apakah syarat kelayakan HG di luar posisi Gen 1–10 akan ditambahkan; tidak diasumsikan dalam simulasi maksimal.

**Catatan scope:** Dokumen ini tidak mengatur mekanisme pencairan, perpajakan, legal, implementasi, maupun keputusan komisi lain. Ringkasan aturan dan batasannya dicatat di `PROJECT_BLUEPRINT.md` §24; keputusan [TBD] dan gate lama tetap berlaku.

---

## 10. Riwayat revisi

- **v0.4:** Standardisasi nama resmi komisi menjadi **Hepi Sponsor (HS)**, **Hepi Generation (HG)**, dan **Hepi Step Up (HSU)**; kode acceptance test terkait diselaraskan. Tidak ada perubahan logika bisnis, nominal, atau simulasi dibandingkan v0.3.
- **Sinkronisasi v0.4 (6 Nov 2026):** Tegaskan bahwa closing Registrasi memicu bonus dari pembelian paket produk valid, bukan pendaftaran atau pembelian voucher saja; tautkan ringkasan ke blueprint §24 tanpa mengubah formula dan nominal.
- **Konfigurasi RO v0.4 (6 Nov 2026):** Tetapkan 12 field nominal Rupiah per Paket RO (HS 1, HG Gen 1–10, HSU 1), dapat diedit Superadmin, nilai awal Rp0/nonaktif, terpisah dari Registrasi dan tidak mengubah histori; mekanisme HS/HSU RO tetap [TBD].
- **Mekanisme RO v0.4 (6 Nov 2026):** HS flat ke sponsor langsung setiap RO valid tanpa tier Registrasi; HG mengikuti Gen 1–10; HSU memakai Matrix 5 First Order yang sudah terbentuk tanpa menambah posisi, hanya untuk pemilik matrix Qualified. Detail atribusi HSU RO dan nominal final tetap [TBD].
