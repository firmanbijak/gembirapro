# P03-G1 — Desain OTP WhatsApp dan Email

Status: **implementasi internal tersedia; belum aktif publik**, diperbarui 7 November 2026. Acuan: [PROJECT_BLUEPRINT.md](PROJECT_BLUEPRINT.md) DRAFT v0.23, khususnya §2A.10 dan §11.8–§11.9. Kebijakan kanal/manual tetap **[FIX]**; parameter, provider, bukti dan login/session yang belum disetujui tetap **TBD**. Bagian 1–9 mempertahankan konteks rancangan; status OTP/manual di §10, Trusted Device di §11 dan integrasi login P03-H1 di §12. Endpoint registrasi tetap **503**.

## 1. Audit awal P03-G1 (historis sebelum implementasi)

| Komponen | Yang tersedia | Batas saat ini |
|---|---|---|
| [Verifier JWT P03-A](apps/web/lib/member-api/auth.ts) | Verifikasi signature HS256, issuer, audience, sub dan expiry | Tidak menerbitkan token, mengirim OTP, menyediakan login/session, atau memeriksa pencabutan sesi di database. Sub adalah ID member existing, bukan identitas calon member. |
| [Otorisasi VC P03-E1B](apps/web/lib/registration/voucher-authorization.ts) | Otorisasi internal dari token member terverifikasi; dicocokkan dengan pemilik VC saat transaksi | Membuktikan hak member menggunakan VC; tidak membuktikan kontak/identitas calon member. |
| [Consent P03-D1](apps/web/lib/registration/consent.ts) | Hash referensi subjek, versi, waktu server, dan pemeriksaan consent dalam transaksi | Memerlukan subjek tepercaya; persetujuan tidak dibuat otomatis dari hasil OTP. Versi/konten resmi masih TBD. |
| [Core P03-B/F2](apps/web/lib/registration/registration.ts) | Transaksi atomik, idempotency, validasi sponsor/VC, aktivasi dan detail pengiriman | Belum ada sumber verifikasi kontak calon member. Bukti pembayaran tepercaya juga belum tersedia. |
| PostgreSQL dan Node.js | Transaksi/row lock, driver pg, crypto bawaan Node tersedia | Belum ada schema challenge OTP, konteks verifikasi, penghitung limit, pemetaan kontak login, atau sesi. Tidak perlu dependensi baru pada tahap desain. |

Guard pada [route registrasi](apps/web/app/v1/membership/register-with-voucher/route.ts) masih selalu menolak prasyarat dengan **503**. Tidak ada adapter WhatsApp/Email atau layanan OTP produksi yang ditemukan dalam modul/schema yang diaudit. Helper token/data sintetis pada test bukan penyedia identitas produksi.

## 2. Arsitektur minimal yang disarankan

`Konteks registrasi calon member → OTP Service dalam aplikasi existing → adapter WhatsApp / adapter Email → provider yang kelak dipilih`.

- Gunakan modular monolith Next.js dan PostgreSQL existing. Penyimpanan challenge, bukti verifikasi dan rate limit berada di PostgreSQL agar konsisten antarproses. Redis, microservice, bot WhatsApp, dan queue baru tidak diperlukan untuk rancangan awal ini.
- **Kebijakan kanal [FIX]:** OTP tetap jalur utama. Kedua kanal didukung oleh desain; WhatsApp disiapkan sebagai kanal utama sesuai keputusan sebelumnya. **Selama WA API belum tersedia, gunakan Email (Email-first, WhatsApp-ready)**. **Cukup satu kanal terverifikasi untuk registrasi**; kanal kedua dapat diverifikasi kemudian. Kesiapan rancangan tidak berarti provider sudah tersedia; provider yang belum tersedia tidak boleh menghasilkan status terkirim/verified. Alternatif manual saat OTP tidak dapat digunakan mengikuti §9.
- OTP membuktikan penguasaan nomor/kontak pada saat challenge, **bukan bukti identitas legal, KYC, umur, atau keunikan seseorang**. Dua kontak terverifikasi juga tidak membuktikan bahwa keduanya milik identitas legal yang sama. O-019 dan kebijakan deduplikasi identitas tetap berlaku.

## 3. Ikatan challenge dan proses registrasi

1. Server membuat konteks registrasi dan referensi calon member yang acak serta stabil untuk proses itu. Akses konteks memerlukan kredensial proses yang rahasia dan diverifikasi server; mengetahui ID proses/referensi calon member saja tidak cukup. Detail ini adalah usulan desain, bukan session/login yang sudah tersedia.
2. Challenge terikat ke **calon member, konteks/proses registrasi, tujuan `registration`, kanal, dan snapshot kontak tujuan**. Referensi calon member dapat menjadi sumber `verifiedSubjectRef` hanya setelah bukti kontak dan prasyarat lainnya diperiksa; browser tidak boleh menetapkan referensi subjek atau flag verified yang dipercaya core.
3. Server menghasilkan OTP dengan crypto acak yang aman. Simpan verifier berupa **HMAC dengan secret server**, mencakup kode dan ikatan challenge; hash biasa tanpa secret tidak cukup untuk melindungi kode berentropi rendah dari tebakan offline. Bandingkan verifier secara konstan. Kode mentah hanya berada sementara dalam memori untuk pengiriman; jangan simpan dalam log, error, telemetry, atau database.
4. Masa berlaku dihitung dari waktu server. Percobaan verifikasi dan penghitung kegagalan diperbarui dengan transaksi/row lock. Challenge kedaluwarsa, sudah berhasil, dibatalkan, atau mencapai batas percobaan tidak dapat dipakai lagi.
5. Cooldown dan rate limit pengiriman/verifikasi diberlakukan server per konteks, kontak tujuan, kanal, dan IP, dengan batas gabungan agar pergantian kanal atau proses baru tidak mereset seluruh anggaran percobaan. IP bukan bukti identitas. Nilai, jendela waktu dan aturan reset tetap TBD.
6. Resend membuat challenge baru dan membatalkan challenge lama untuk konteks/kanal tersebut secara atomik; anggaran percobaan dan limit gabungan tidak otomatis direset. Perubahan kontak membatalkan bukti/challenge untuk kontak lama. Respons tidak mengungkap apakah suatu kontak sudah terdaftar, dan OTP tidak pernah dikembalikan ke browser.
7. Pengiriman awal cukup melalui adapter dengan timeout terbatas, setelah challenge dan anggaran limit tersimpan. Jika kirim gagal atau hasilnya tidak pasti, challenge tidak boleh dianggap berhasil; batalkan challenge itu dan arahkan resend melalui cooldown/limit yang berlaku. Bila OTP tidak dapat digunakan, alternatifnya permohonan manual §9, tanpa persetujuan otomatis. Jangan mengembalikan kode lokal sebagai fallback. Tidak dibutuhkan penyimpanan kode mentah untuk queue/retry tersembunyi.
8. Verifikasi kode hanya dilakukan server terhadap challenge yang tepat. Respons provider "terkirim"/"diterima" atau callback delivery bukan bukti bahwa calon member berhasil memasukkan OTP. Hasil sukses hanya mengisi bukti penguasaan kontak untuk konteks/kanal terkait.
9. Pemeriksaan akhir memakai kebijakan cukup satu kanal terverifikasi yang ditetapkan server, atau persetujuan manual yang sah menurut §9, dengan snapshot kontak yang masih berlaku serta consent terpisah dengan subjek/versi yang tepat. Perubahan data yang memengaruhi ikatan bukti harus ditolak atau diverifikasi ulang; jangan memakai bukti proses lain. Bukti manual tidak dicatat sebagai hasil sukses OTP.
10. Integrasi berikutnya mengunci dan mengonsumsi bukti untuk **satu hasil registrasi** dalam transaksi yang sama dengan redeem/aktivasi/order pengiriman. Gagal registrasi membatalkan konsumsi bukti; retry identik mengembalikan hasil semula. Proses/subjek lain tidak dapat menggunakannya. Rancangan ini telah diintegrasikan ke core internal pada §10; endpoint publik tetap ditutup.

Pada pendaftaran oleh upline, OTP ditujukan ke kontak **calon member**, bukan otomatis ke pemilik VC atau sponsor. Token member pemilik VC tetap diperlukan secara terpisah untuk penggunaan VC. Nomor penerima pengiriman juga tidak otomatis menjadi kontak login atau kontak calon member terverifikasi.

## 4. Penyimpanan konseptual [USULAN; bukan migrasi]

| Record | Isi minimum dan integritas |
|---|---|
| Konteks verifikasi registrasi | Referensi calon member/proses, hash kredensial akses proses, versi kebijakan kanal, bukti kontak per kanal, expiry bukti, dan relasi ke registrasi yang mengonsumsinya. Tidak menentukan keunikan identitas legal. |
| Challenge OTP | ID acak, konteks/kanal, snapshot tujuan terlindung dan fingerprint kontak, verifier HMAC, expiry, penghitung percobaan, waktu kirim/verifikasi/pembatalan. Maksimal satu challenge aktif per konteks/kanal. |
| Penghitung limit | Kunci scope terlindung, jendela hitung, jumlah kirim/percobaan dan cooldown. Update atomik; tidak bergantung pada memori satu proses atau limit provider saja. |
| Permohonan verifikasi manual | Calon member/konteks/kontak, alasan, referensi bukti terlindung, status Pending/Approved/Rejected, keputusan beserta alasan, identitas Superadmin dari autentikasi server, timestamp server dan audit terkait. Record konseptual, belum ada schema. |
| Sesi autentikasi setelah aktivasi | Relasi ke member/identitas login, waktu dibuat/kedaluwarsa/dicabut, dan verifier kredensial sesi sesuai pola login yang dipilih. Belum ada implementasinya. |

Fingerprint kontak/IP memakai HMAC terpisah dari verifier OTP; nilai tujuan yang diperlukan adapter harus terlindung, dengan kunci di luar repository. Normalisasi kontak, retensi/pembersihan, rotasi secret dan kebijakan akses tetap TBD. Normalisasi tidak boleh diam-diam menyatukan identitas yang berbeda. Pemetaan kontak terverifikasi ke member untuk login perlu dirancang; jangan memakai snapshot pengiriman sebagai identity store.

## 5. Kontrak adapter provider [USULAN]

- OTP Service memiliki aturan challenge, expiry, percobaan, cooldown dan limit. Adapter hanya menangani pengiriman dan format/API provider, sehingga penggantian provider tidak mengubah core registrasi.
- Input adapter: kanal, tujuan, kode sementara, ID challenge dan referensi pengiriman. Output: hasil pengiriman terklasifikasi dan referensi provider; tidak mengembalikan identitas legal atau mengesahkan registrasi.
- Siapkan adapter terpisah untuk WhatsApp dan Email. Gunakan referensi pengiriman stabil untuk deduplikasi bila kemampuan provider mendukungnya; jangan mengklaim pengiriman eksternal pasti sekali. Duplikasi pesan tidak boleh menghasilkan bukti/registrasi tambahan.
- Jika provider kelak mengelola verifikasi OTP, perubahan batas kepercayaan dan adapter verifikasinya harus ditinjau terlebih dahulu. Desain awal ini menempatkan verifier pada server HepiPro.
- **Provider, biaya, kredensial, template, domain/pengirim Email dan akun pengirim WhatsApp belum dipilih.** Kebutuhan eksternal nyata adalah kanal pengiriman WhatsApp dan layanan pengiriman Email; pemilihan/integrasinya merupakan tahap berikutnya. Tidak ada provider berbayar yang dipilih atau diaktifkan di sini.
- Scope WhatsApp ini adalah rancangan OTP verifikasi kontak. Batas promosi/penawaran/rekrutmen WhatsApp pada blueprint §23.4 tetap berlaku; tidak ada blast, source code ChatLoop/WA Blast, atau aktivasi integrasi komunikasi.

## 6. Login/session setelah aktivasi

- OTP registrasi dan kredensial login adalah dua tujuan berbeda. P03-H1 kini menetapkan login email/password dan sesi cookie server (§12); metode recovery/refresh/penyerahan akses baru tetap TBD; OTP registrasi tidak otomatis menjadi token akses member.
- Rekomendasi awal: gunakan satu issuer server tepercaya, manfaatkan verifier JWT existing bila pola JWT dipertahankan, dan tambahkan sesi PostgreSQL yang dapat dicabut. Verifier existing perlu integrasi pemeriksaan sesi untuk logout/revoke; signature dan expiry saja belum menyediakan fungsi itu. Transport web melalui cookie HttpOnly/Secure/SameSite dan perlindungan CSRF adalah usulan untuk dibahas saat kontrak session ditetapkan.
- Sesi member baru hanya diterbitkan setelah aktivasi/transaksi berhasil, untuk pemegang konteks calon member yang sah. Bila penerbitan sesi gagal setelah commit, pulihkan akses melalui alur login tepercaya; jangan mengulang redeem atau membuat member baru.
- Pada pendaftaran oleh upline, pertahankan sesi upline. Jangan menerbitkan sesi calon member ke browser upline hanya karena upline memiliki VC; mekanisme penyerahan akses akun kepada calon member masih TBD.
- Harus tersedia expiry, logout/revoke, rotasi yang sesuai pola session, dan recovery yang disetujui. Durasi sesi, refresh, login lintas perangkat, keunikan kontak login dan pemulihan akun tetap TBD. OTP registrasi bukan MFA login; kebijakan role dan Trusted Device terbaru mengikuti blueprint §11.8.

## 7. Keputusan FIX dan TBD

| Keputusan | Status |
|---|---|
| Kebijakan kanal OTP | FIX — OTP utama; Email-first selama WA API belum tersedia, WhatsApp-ready; cukup satu kanal, kanal kedua dapat diverifikasi kemudian. |
| Alternatif verifikasi manual ketika OTP tidak dapat digunakan | FIX — keputusan hanya Superadmin terautentikasi dengan alasan, bukti, identitas admin, timestamp dan audit; rincian bukti/masa berlaku masih TBD (§9). |
| Panjang/format OTP, expiry challenge/bukti/konteks, batas percobaan, cooldown dan kuota per scope/jendela | TBD — kontrol wajib dirancang, angka tidak ditetapkan di dokumen ini. |
| Normalisasi dan keunikan kontak, penggantian kontak, retensi serta verifikasi legal/umur | TBD sesuai O-019; OTP tidak menutup keputusan tersebut. |
| Provider dan konfigurasi kanal | TBD — belum ada pilihan atau komitmen biaya. |
| Versi/konten consent resmi; sumber bukti pembayaran dan prasyarat registrasi lainnya | Tetap TBD/BLOCKER existing; tidak digantikan oleh OTP. |
| Login email/password dan sesi cookie, MFA serta Trusted Device | Diimplementasikan P03-H1 (§12); konfigurasi, provisioning nyata, recovery/refresh dan penyerahan akses akun baru tetap TBD. |

## 8. Acceptance acuan (cakupan pengujian aktual di §10)

- Kode salah/kedaluwarsa, batas percobaan dan resend paralel; kode lama setelah resend/pergantian kontak tetap ditolak. Pindah kanal/proses tidak melewati limit gabungan.
- Challenge subjek/konteks/kanal lain, flag browser palsu dan replay bukti ditolak; cukup satu kanal sesuai kebijakan server, tanpa menerima klaim verified dari browser. Provider gagal/timeout tidak memberi status verified.
- Dua registrasi memakai bukti sama: hanya satu hasil; retry identik tetap idempotent. Kegagalan setelah konsumsi bukti tidak meninggalkan member parsial atau menghanguskan bukti di luar transaksi.
- Consent, pembayaran dan otorisasi VC tetap diperiksa terpisah; session calon member tidak bocor ke upline; logout/revoke/expiry diterapkan saat fitur session dibuat. OTP dan kontak rahasia tidak muncul di log/respons.
- Permohonan manual Pending/Rejected, approval palsu dari frontend dan akses non-Superadmin ditolak. Approved tanpa alasan/bukti/admin/timestamp/audit juga ditolak; gagal menyimpan audit membatalkan keputusan. Approved hanya berlaku untuk kontak/subjek/proses yang ditinjau dan tidak melewati pembayaran, voucher, sponsor atau consent.

## 9. Alternatif verifikasi manual Superadmin [FIX]

Ketika OTP tidak dapat digunakan, permohonan verifikasi manual dapat ditinjau dan diterima/ditolak **hanya oleh Superadmin yang terautentikasi**, mengikuti blueprint §2A.10. OTP tetap jalur utama; kegagalan provider tidak otomatis memberi persetujuan manual.

| Status | Arti |
|---|---|
| Pending | Menunggu keputusan; belum menjadi bukti verifikasi. |
| Approved | Superadmin menerima bukti verifikasi kontak untuk calon member/proses terkait. |
| Rejected | Superadmin menolak; tidak menjadi bukti verifikasi. |

Permohonan wajib memiliki alasan, bukti pendukung, dan ikatan calon member/kontak/proses registrasi. Keputusan dari Pending ke Approved/Rejected wajib menyimpan alasan keputusan, referensi bukti yang ditinjau, identitas Superadmin dari sesi tepercaya, waktu server, serta audit perubahan. Penyimpanan keputusan dan audit harus atomik. Bukti dibatasi aksesnya; audit menyimpan referensi, bukan isi sensitif mentah.

Pemeriksaan autentikasi/role, akses bukti, dan keputusan dilakukan server pada setiap tindakan. Frontend tidak dapat menetapkan approval melalui flag/status/admin ID. Hasil manual dicatat dengan metode manual; tidak membuat challenge OTP seolah terkirim/verified dan tidak otomatis menerbitkan sesi calon member.

Persetujuan manual **hanya menggantikan verifikasi kanal/identitas kontak**. Pembayaran, voucher Available dengan kepemilikan/otorisasi sah, sponsor Aktif, consent, dan seluruh prasyarat registrasi tetap diperiksa. Hasil ini bukan pengesahan identitas legal/KYC/umur, tidak langsung mengaktifkan member, serta tidak mengubah aturan komisi atau pengiriman.

**TBD:** kriteria rinci OTP tidak dapat digunakan, jenis/kecukupan bukti, pihak/alur pengajuan, expiry persetujuan, pengajuan ulang atau koreksi keputusan, retensi bukti dan implementasi session/RBAC Superadmin. Tidak ditetapkan default angka atau dokumen identitas wajib tertentu.

## 10. Implementasi internal dan konfigurasi v0.21

- [Migrasi 0008](db/migrations/0008_candidate_verification.up.sql) menambah konteks immutable, challenge OTP, rate limit, grant Superadmin, permohonan manual, bukti kontak, konsumsi bukti dan audit. [Rollback](db/migrations/0008_candidate_verification.down.sql) menolak penghapusan saat terdapat data. Migrasi P02/P03 lama tidak diubah.
- [Service](apps/web/lib/verification/service.ts): `createProcess` menghasilkan subjek/kredensial server; referensi issuer existing hanya boleh disuplai pemanggil server tepercaya. `sendOtp` menerima tujuan sementara yang harus sama dengan fingerprint konteks, tanpa menyimpan tujuan mentah. `verifyOtp` mencocokkan HMAC; hanya status sent dapat diverifikasi, attempts/limit yang gagal tetap di-commit. Resend membatalkan challenge aktif lama tanpa menghapus budget. Perubahan kontak harus membuat proses baru. Satu kanal cukup; kode OTP bukan identitas legal atau sesi login.
- [Adapter SMTP](apps/web/lib/verification/smtp.ts) memakai modul TLS/crypto Node existing tanpa dependensi baru: SMTP AUTH PLAIN hanya di dalam TLS, TLS langsung atau STARTTLS wajib, validasi sertifikat dan timeout, tanpa fallback plaintext. SMTP acceptance berarti provider menerima pesan, bukan bukti delivery inbox atau verifikasi. Template tidak mengandung data pribadi selain tujuan dan kode sementara. WhatsApp menyediakan kontrak adapter, namun provider belum tersedia dan kirim selalu gagal aman.
- [Factory environment](apps/web/lib/verification/environment.ts) menyediakan integrasi produksi saat dikonfigurasi. Isi seluruh parameter/secret pada [`.env.example`](apps/web/.env.example) **di luar repository**; jangan memakai prefix `NEXT_PUBLIC_`. SMTP kosong menolak pengiriman, tetapi review manual tetap tersedia jika policy/auth/grant sudah valid. Tidak ada kredensial atau angka kebijakan produksi bawaan. Panjang OTP menerima 6–10 digit, attempts maksimal 20 dan timeout maksimal 30 detik sebagai validasi teknis; nilai efektif tetap harus ditentukan konfigurasi, bukan keputusan bisnis baru.
- `requestManual` hanya menghasilkan Pending dan memerlukan kredensial proses, alasan dan referensi bukti. `reviewManual`/`decideManual` memverifikasi signature/issuer/audience/expiry JWT khusus, `amr` MFA yang dinyatakan issuer, grant database aktif dan status member Aktif pada setiap tindakan. Identitas admin selalu berasal dari JWT. Tidak ada seed admin, penerbit JWT, upload bukti atau endpoint approval publik. Referensi bukti menunjuk penyimpanan terlindung; jangan menaruh NIK/konten bukti/token dalam audit atau log. Implementasi issuer/session nyata dan kebijakan kecukupan/retensi bukti masih TBD.
- Core `registerWithVoucher` mewajibkan `verification: {processId, token}` dari proses calon member, terpisah dari token member pemilik VC. Database memeriksa bukti yang sah sebelum aktivasi dan mencatat satu konsumsi bersama seluruh transaksi. Retry hasil yang sudah commit tetap membutuhkan kredensial valid dan relasi proses/registrasi yang sama; tidak membuat bukti baru atau sesi login. Jalur manual tidak mengisi challenge OTP dan tidak menggantikan consent, pembayaran, sponsor atau otorisasi VC.
- Service belum diekspos ke UI/API verifikasi publik. Pemanggil server harus memperoleh IP dari koneksi/proxy tepercaya, menjaga rahasia konteks, menetapkan policy/subject dari server, dan membatasi bukti manual hanya kepada admin berhak. Header IP arbitrer atau body dengan flag verified bukan sumber tepercaya. Scope ini tidak membuat integrasi proxy atau mengubah VPS.
- Pengujian penting berada pada [unit verifikasi](apps/web/tests/verification.unit.test.ts), [protokol SMTP TLS/STARTTLS lokal](apps/web/tests/smtp.unit.test.ts) dan [integrasi PostgreSQL](apps/web/tests/verification.integration.test.ts), termasuk kegagalan provider, token/approval palsu, expiry, concurrency, konsumsi bukti dan rollback. Semua fixture pengiriman/token hanya di tests; tidak tersedia dalam factory produksi. Pengiriman ke provider Email eksternal belum diuji karena SMTP nyata belum dikonfigurasi.

**Hasil verifikasi implementasi:** unit/protokol SMTP lokal **25/25 PASS**; integrasi PostgreSQL **55 tes PASS** (39 regresi existing dan 16 verifikasi, termasuk uji ulang setelah pengetatan MFA/expiry); lint, typecheck dan build **PASS**. Migrasi/rollback kosong dan penolakan rollback berisi data lulus di schema disposable `hepipro_p02a_test`. Pengiriman provider eksternal **NOT RUN**.

**Gate tetap:** parameter keamanan eksplisit, SMTP/pengirim nyata untuk Email, issuer/MFA dan provisioning Superadmin tepercaya untuk manual, consent resmi serta pembayaran/prasyarat registrasi lain. Endpoint registrasi **503** tetap dipertahankan; tidak ada deployment atau pengujian pada database produksi.


## 11. Fondasi Trusted Device v0.22

Keputusan FIX lengkap ada di [blueprint §11.8](PROJECT_BLUEPRINT.md#118-mfa-per-role-dan-trusted-device-fix--keputusan-pemilik-v022): MFA opsional default Member/Stokis/Master Stokis/Admin, wajib Superadmin; pilihan “Percayai perangkat ini” hanya setelah MFA login, default 30 hari dan pilihan Superadmin 7/30/90. Perangkat baru/expired/revoked wajib MFA jika aktif; tindakan sensitif dapat mewajibkan MFA baru. Kontrol Finance existing tetap berlaku.

- [Modul internal](apps/web/lib/mfa/trusted-devices.ts) dan [migrasi 0009](db/migrations/0009_trusted_devices.up.sql) menggunakan JWT verifier, transaksi PostgreSQL dan grant Superadmin existing. OTP, adapter Email/WhatsApp dan verifikasi manual tidak dibuat ulang atau diubah. Hash token acak terikat akun; cookie `__Host-`, Secure/HttpOnly/SameSite Strict, tanpa Domain, expiry database; IP/user-agent tidak menjadi bukti perangkat. Persetujuan kontak/manual bukan MFA login.
- Semua operasi memerlukan adapter **session store nyata** `ActiveSessionVerifier`: cek sesi aktif, akun/peran dan preferensi MFA server terkini, `auth_time` serta waktu MFA yang cocok dengan JWT bertanda tangan. Adapter memakai client transaksi yang diberikan dan mengunci sesi/sumber kebijakan sampai commit. Durasi kesegaran MFA wajib disuplai server, tanpa default baru. Signature JWT saja tidak menggantikan validasi sesi/revoke.
- `rememberDevice`: hanya sesudah MFA segar dan opt-in eksplisit. `evaluateLogin`: keputusan MFA sesudah login utama, bukan penerbit sesi/token. `requireFreshMfa`: tetap menolak cookie sebagai pengganti MFA baru. Login karena Trusted Device tidak boleh diberi claim `amr=mfa`/timestamp MFA baru; issuer harus membedakan metode tersebut. Grant Superadmin database memaksa MFA walaupun flag akun/role claim dimanipulasi.
- Superadmin dengan sesi dan MFA segar dapat memperbarui kebijakan atau mencabut perangkat; audit dan perubahan atomik, timestamp dari database, histori/token/expiry tidak dapat diubah. Update policy menaikkan versi dan menginvalidasi token versi lama, bukan memperpanjangnya. Perangkat tidak diperbarui otomatis setiap login.
- P03-H1 kini menyediakan issuer internal dan adapter session PostgreSQL nyata (§12). Layanan Trusted Device standalone tanpa adapter tetap menolak `SESSION_UNAVAILABLE`. Tidak ada provider palsu; endpoint auth memakai cookie server dan perlindungan Origin/CSRF. SMTP memakai adapter existing; secret/token tidak muncul di body/log. UI belum dibuat dan integrasi belum di-deploy.
- [Unit test](apps/web/tests/trusted-devices.unit.test.ts) dan [integration test](apps/web/tests/trusted-devices.integration.test.ts) baru menguji fondasi di schema disposable `hepipro_p02a_test`; issuer/sesi sintetis hanya berada di tests. Endpoint registrasi tetap **503**, tanpa deployment atau akses database produksi.

**Hasil verifikasi Trusted Device:** unit **5/5 PASS**, integrasi PostgreSQL terisolasi **14/14 PASS** (termasuk migrasi, rollback, expiry/revoke dan MFA bypass); lint, typecheck, build **PASS**. Hasil OTP/manual sebelumnya tidak dijalankan ulang. Tidak ada pengujian login/MFA produksi karena issuer/session nyata belum tersedia.

**TBD:** integrasi issuer/sesi/role nyata, jendela MFA segar, dan retensi perangkat/audit. Tidak ada perubahan aturan bisnis atau gate registrasi.


## 12. P03-H1 — Login nyata dan integrasi MFA/session

Implementasi serta kontrak endpoint ada di [blueprint §11.9](PROJECT_BLUEPRINT.md#119-login-emailpassword-dan-sesi-server--p03-h1-implementasi-v023), [service login](apps/web/lib/auth/service.ts), [password](apps/web/lib/auth/passwords.ts), [HTTP](apps/web/lib/auth/http.ts) dan [migrasi 0010](db/migrations/0010_login_sessions.up.sql).

- Login membuktikan email/password melalui salted scrypt; kredensial member existing hanya diprovisikan melalui fungsi internal tepercaya dengan referensi kontak sah. Tidak ada akun/grant Superadmin otomatis, provisioning publik atau endpoint menaikkan role. Grant Superadmin, role dan preferensi MFA dibaca database; izin selain self-profile dan administrasi MFA/Trusted Device yang sudah FIX tidak dibuka.
- Cookie random `__Host-hepipro-session` Secure/HttpOnly/SameSite Strict membawa token opaque yang hanya disimpan hash. Session Pending membuktikan password saja; Active baru tersedia setelah MFA atau Trusted Device sah jika diwajibkan. Login biasa tidak mengubah status member bisnis. Logout mencabut satu keluarga rotasi session dengan lock transaksi; race logout/MFA dan cookie sebelum rotasi tidak dapat memulihkan akses. Expiry dan perubahan versi kredensial/pengaturan menolak sesi lama. API profil/sponsor tidak menerima bearer JWT standalone sebagai pengganti pemeriksaan sesi.
- OTP service existing menerima scope server `login_mfa`, terpisah dari `registration`. Login tidak menerima verifikasi kontak/approval manual sebagai faktor kedua. Challenge server terikat session; kode dan verifier tetap dibuat/divalidasi oleh service yang sama, tanpa OTP engine baru. Callback internal memfinalisasi bukti OTP, konsumsi proof tunggal, sesi yang dirotasi dan cookie Trusted Device di satu transaksi; gagal audit/DB membatalkan semuanya. Konteks OTP tersimpan terenkripsi dan terikat ID sesi.
- Adapter `ActiveSessionVerifier` sekarang membaca serta mengunci session/kredensial/role/policy nyata dalam transaksi; JWT existing hanya menjadi jembatan internal ke modul Trusted Device, tidak dikirim sebagai token login browser. Sesi lewat device ditandai `trusted_device`, bukan `mfa`, dan tidak memiliki timestamp MFA baru. Tindakan sensitif tetap memerlukan OTP segar; endpoint send/verify juga mendukung step-up dari sesi Active. Server tidak menganggap IP/user-agent atau flag pengguna sebagai faktor.
- Keamanan HTTP: POST JSON + Origin HTTPS konfigurasi, batas body/whitelist, cookie aman, rate limit persisten per email fingerprint dan global sebelum password KDF, serta pesan gagal generik. OTP memakai bucket bersama untuk request login ketika IP tepercaya tidak tersedia; header IP browser tidak dipercaya. KDF concurrency dibatasi untuk VPS 2 GB. Tidak ada kredensial default atau nomor kebijakan operasional yang dikarang.
- Pengujian [unit](apps/web/tests/auth.unit.test.ts) dan [integrasi](apps/web/tests/auth.integration.test.ts) mencakup password salah/akun tak dikenal/disabled, Pending MFA, Trusted Device valid/expired/revoked, role/permission, CSRF, session expiry/logout, concurrency, dan rollback audit. Regresi OTP/manual dan Trusted Device dijalankan karena extension purpose/callback/transaksi, bukan audit ulang modul bisnis. Timestamp enrollment device memakai satu waktu database agar tidak melewati batas expiry akibat selisih mikrodetik.

**Blocker operasional:** environment dan kebijakan keamanan eksplisit, SMTP/pengirim Email nyata serta provisioning kredensial/grant yang sah belum tersedia. Implementasi tetap selesai tanpa kredensial palsu; Email eksternal belum diuji. Tidak ada deployment atau migrasi produksi. Endpoint registrasi tetap **503**.

**Hasil P03-H1:** 15 unit PASS; 46 integrasi/regresi PASS (16 login/session, 16 OTP/manual dan 14 Trusted Device); lint/typecheck/build PASS. Tes baru dijalankan dengan pool dua koneksi, termasuk aktivasi MFA bersamaan, logout setelah/during rotasi, expiry/revoke dan rollback atomik. Email eksternal NOT RUN; tidak ada perubahan database produksi atau deployment.
