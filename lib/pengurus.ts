export const BPH_JABATAN_OPTIONS = [
  { label: "Gubernur", urutan: 1 },
  { label: "Wakil Gubernur", urutan: 2 },
  { label: "Sekretaris Umum", urutan: 3 },
  { label: "Sekretaris 1", urutan: 4 },
  { label: "Bendahara Umum", urutan: 5 },
  { label: "Bendahara 1", urutan: 6 },
] as const;

export type DeptJabatanRole = "kadep" | "staff";

/** Normalisasi nama departemen ke huruf besar untuk penyimpanan & tampilan. */
export function normalisasiDepartemen(departemen: string): string {
  return departemen.trim().toUpperCase();
}

/**
 * Format nama departemen untuk digabung ke label jabatan (mis. "MIKAT" -> "Mikat",
 * "PSDM" -> "PSDM", "Departemen Humas" -> "Humas").
 */
export function formatNamaDepartemenUntukJabatan(departemen: string): string {
  const cleaned = departemen
    .trim()
    .replace(/^(?:departemen|dept\.?)\s+/i, "")
    .replace(/\s+/g, " ");
  if (!cleaned) return "";

  return cleaned
    .split(" ")
    .map((word, idx) => {
      if (idx > 0 && /^(dan|&)$/i.test(word)) return word.toLowerCase();
      if (!/[aiueo]/i.test(word)) return word.toUpperCase();
      return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
    })
    .join(" ");
}

/** Bentuk label jabatan departemen, mis. "Kadep Mikat" atau "Staff Mikat". */
export function formatJabatanDepartemen(
  role: DeptJabatanRole,
  departemen: string,
): string {
  const base = role === "kadep" ? "Kadep" : "Staff";
  const namaDept = formatNamaDepartemenUntukJabatan(departemen);
  return namaDept ? `${base} ${namaDept}` : base;
}

/** Deteksi peran departemen ("kadep" | "staff") dari string jabatan. */
export function deptRoleDariJabatan(jabatan: string): DeptJabatanRole | null {
  const j = jabatan.trim().toLowerCase();
  if (/^kadep(?:\s|$)/.test(j)) return "kadep";
  if (/^staff(?:\s|$)/.test(j)) return "staff";
  return null;
}

/** Daftar opsi jabatan untuk departemen non-BPH sesuai nama departemennya. */
export function deptJabatanOptions(
  departemen: string,
): { label: string; urutan: number }[] {
  const namaDept = formatNamaDepartemenUntukJabatan(departemen);
  if (!namaDept) return [];
  return [
    { label: `Kadep ${namaDept}`, urutan: 1 },
    { label: `Staff ${namaDept}`, urutan: 2 },
  ];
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
  if (isBphDepartemen(departemen)) {
    const matched = BPH_JABATAN_OPTIONS.find(
      (o) => o.label.toLowerCase() === j,
    );
    if (matched) return matched.urutan;
    const rank = bphRankDariJabatan(jabatan);
    if (rank < 99) return rank;
  } else {
    const role = deptRoleDariJabatan(jabatan);
    if (role === "kadep") return 1;
    if (role === "staff") return 2;
  }
  return Number.isFinite(fallbackUrutan) && fallbackUrutan > 0
    ? fallbackUrutan
    : 99;
}
