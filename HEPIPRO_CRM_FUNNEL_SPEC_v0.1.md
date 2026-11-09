# HEPIPRO — ADDENDUM SMART CRM, FUNNEL & AUTOMATION v0.1

**Tanggal:** 6 November 2026 (Asia/Jakarta)  
**Status:** DRAFT / [USULAN] — arah desain disepakati, detail teknis dan legal belum diputuskan  
**Sifat:** additive, aman untuk digabung ke blueprint terkini tanpa mengganti ketentuan FIX/TBD  
**Sumber inspirasi:** analisis alur ChatLoop v1.11.0, **tidak** menggunakan source code/lisensi/WA engine-nya.  
**Perhatian versi:** blueprint v0.10 pernah disebut dalam percakapan proyek, tetapi file tersebut **tidak tersedia untuk penggabungan langsung pada sesi ini**. Baseline penuh yang berhasil diakses adalah v0.9. Jika v0.10 sudah berisi bab 22, nomor seksi addendum ini harus disesuaikan ketika digabung.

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
