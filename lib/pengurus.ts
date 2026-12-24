export const BPH_JABATAN_OPTIONS = [
  { label: "Gubernur", urutan: 1 },
  { label: "Wakil Gubernur", urutan: 2 },
  { label: "Sekretaris Umum", urutan: 3 },
  { label: "Sekretaris 1", urutan: 4 },
  { label: "Bendahara Umum", urutan: 5 },
  { label: "Bendahara 1", urutan: 6 },
] as const;

export const DEPT_JABATAN_OPTIONS = [
  { label: "Kadep", urutan: 1 },
  { label: "Staff", urutan: 2 },
] as const;

/** Normalisasi nama departemen ke huruf besar untuk penyimpanan & tampilan. */
export function normalisasiDepartemen(departemen: string): string {
  return departemen.trim().toUpperCase();
}

/**
 * Deteksi BPH berdasarkan kata utuh (\b...\b) agar kata seperti "PERINTIS"
 * tidak terbaca sebagai BPH, sambil tetap mengenali data lama ("PIMPINAN", "INTI", "KETUA", "BPH").
 */
export function isBphDepartemen(departemen: string): boolean {
  return /\b(bph|pimpinan|inti|ketua)\b/i.test(departemen.trim());
}

/** Peringkat hierarki BPH (1..6) dari nama jabatan (mendukung format baru & lama). */
export function bphRankDariJabatan(jabatan: string): number {
  const j = jabatan.trim();
  const exact = BPH_JABATAN_OPTIONS.find(
    (o) => o.label.toLowerCase() === j.toLowerCase(),
  );
  if (exact) return exact.urutan;

  if (/\bwakil\b/i.test(j)) return 2;
  if (/\b(gubernur|ketua)\b/i.test(j)) return 1;
  if (/\bsekretaris\s+umum\b/i.test(j)) return 3;
  if (/\bsekretaris\b/i.test(j)) return 4;
  if (/\bbendahara\s+umum\b/i.test(j)) return 5;
  if (/\bbendahara\b/i.test(j)) return 6;
  return 99;
}

/** Hitung nilai urutan otomatis dari jabatan; pertahankan urutan lama jika jabatan legacy tidak ada di daftar. */
export function urutanDariJabatan(
  jabatan: string,
  departemen: string,
  fallbackUrutan = 99,
): number {
  const j = jabatan.trim().toLowerCase();
  const opts = isBphDepartemen(departemen)
    ? BPH_JABATAN_OPTIONS
    : DEPT_JABATAN_OPTIONS;
  const matched = opts.find((o) => o.label.toLowerCase() === j);
  if (matched) return matched.urutan;
  return Number.isFinite(fallbackUrutan) && fallbackUrutan > 0
    ? fallbackUrutan
    : 99;
}
