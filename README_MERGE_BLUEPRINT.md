# PAKET UPDATE BLUEPRINT HEPIPRO — CRM/FUNNEL v0.1

**Hasil:** addendum siap tempel dan salinan blueprint gabungan dari versi **v0.9** yang berhasil diakses. File **v0.10** disebut di percakapan proyek lain, tetapi tidak tersedia di sesi ini, sehingga tidak diklaim telah diperbarui.

## Pilih file yang sesuai

1. Jika repository/laptop Anda memiliki `HepiPro_PROJECT_BLUEPRINT_v0.10.md` (atau lebih baru), **jangan menggantinya** dengan v0.9 gabungan. Gunakan `HEPIPRO_CRM_FUNNEL_SPEC_v0.1.md` sebagai addendum untuk ditambahkan setelah bagian terakhir blueprint terkini; sesuaikan nomor seksi bila perlu.
2. `HepiPro_PROJECT_BLUEPRINT_v0.9_plus_CRM_DRAFT.md` adalah **preview master lengkap** berdasarkan sumber v0.9 yang berhasil dibuka, dengan bab 22 dan satu baris riwayat perubahan. Ini bukan master resmi v0.10/v0.11.
3. Jangan mengubah status 21 FIX, sponsor/aktivasi voucher, aturan komisi TBD, A05 Redis+BullMQ usulan, atau persyaratan compliance yang sudah ada.

## Prompt Codex (hanya edit dokumen setelah blueprint terbaru benar-benar ada di repo)

```text
Baca PROJECT_BLUEPRINT.md di root repository HepiPro dan HEPIPRO_CRM_FUNNEL_SPEC_v0.1.md.
TUGAS: gabungkan addendum CRM/Funnel ke PROJECT_BLUEPRINT.md sebagai bab baru pada nomor bab berikutnya yang belum dipakai.
BATASAN:
- Jangan coding, install, menjalankan aplikasi, deploy, atau mengubah konfigurasi VPS.
- Pertahankan setiap keputusan [FIX], [TBD], [BLOCKER], [GATE] lama; jangan ubah formula komisi/voucher/sponsor.
- Seluruh rincian baru di addendum tetap [USULAN].
- Jangan impor source code, rahasia, lisensi, kredensial, atau nama vendor sebagai dependensi wajib.
- Bila ada konflik, laporkan dan jangan ubah bagian konflik diam-diam.
- Perbarui riwayat perubahan dengan catatan tanggal dan sumber addendum.
CEK: diff hanya menambah bab CRM/Funnel/riwayat; markdown tidak rusak; link internal valid. 
LAPORKAN: Changed | Checks (Lulus/Gagal/Belum dijalankan) | Conflicts | Next.
```

## Yang tidak dilakukan

Tidak ada perubahan pada repo asli, VPS, database, source ChatLoop, konfigurasi WA, maupun status keputusan bisnis. Dokumen ini **belum** merupakan persetujuan implementasi/go-live.
