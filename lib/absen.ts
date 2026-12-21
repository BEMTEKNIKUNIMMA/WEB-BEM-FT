import { Timestamp } from "firebase/firestore";
import { ABS_AUTO_TUTUP_MIN, ABS_GRACE_MIN } from "./konfig";

export type Sesi = {
  id: string;
  judul: string;
  mulai: Timestamp | null;
  status: "buka" | "tutup";
  bukaManual?: boolean;
};

export type AbsenRecord = {
  id: string;
  sesiId: string;
  email: string;
  nama: string;
  status: "hadir" | "telat" | "ijin" | "alpha";
  masukJam: Timestamp | null;
  keluarJam: Timestamp | null;
  alasan?: string;
  fotoBukti?: string;
  autoAlpha?: boolean;
};

const MAX_INPUT_BYTES = 10 * 1024 * 1024;
const MAX_DATA_URL_LEN = 350_000;

function muatGambar(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("GAGAL-MUAT-GAMBAR"));
    img.src = src;
  });
}

/** Kompres dan perkecil foto bukti izin agar muat di dokumen Firestore */
export async function kompresFotoIzin(file: File): Promise<string> {
  if (!file.type.startsWith("image/")) {
    throw new Error("File harus berupa gambar (JPG, PNG, atau WebP).");
  }
  if (file.size > MAX_INPUT_BYTES) {
    throw new Error("Ukuran file terlalu besar (maksimal 10 MB).");
  }

  const objUrl = URL.createObjectURL(file);
  try {
    const img = await muatGambar(objUrl);
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Browser tidak mendukung pemrosesan gambar.");

    const sisiMaksList = [960, 720, 560];
    const kualitasList = [0.78, 0.65, 0.52, 0.4];

    for (const sisiMaks of sisiMaksList) {
      const skala = Math.min(1, sisiMaks / Math.max(img.naturalWidth, img.naturalHeight));
      const w = Math.max(1, Math.round(img.naturalWidth * skala));
      const h = Math.max(1, Math.round(img.naturalHeight * skala));
      canvas.width = w;
      canvas.height = h;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);

      for (const q of kualitasList) {
        const dataUrl = canvas.toDataURL("image/jpeg", q);
        if (dataUrl.length <= MAX_DATA_URL_LEN) {
          return dataUrl;
        }
      }
    }

    throw new Error("Foto terlalu detail untuk dikompres. Coba pakai foto lain.");
  } catch (e) {
    if (e instanceof Error && e.message === "GAGAL-MUAT-GAMBAR") {
      throw new Error("Format gambar tidak bisa dibaca. Gunakan JPG atau PNG.");
    }
    throw e;
  } finally {
    URL.revokeObjectURL(objUrl);
  }
}

/** Cek apakah waktu sekarang sudah memasuki jam mulai sesi */
export function sudahJamMulai(
  mulai: Timestamp | null | undefined,
  sekarang: Date,
): boolean {
  if (!mulai) return true;
  return sekarang.getTime() >= mulai.toDate().getTime();
}

/** Timestamp (ms) batas akhir toleransi hadir (setelah ini tercatat telat) */
export function batasGraceTelat(
  mulai: Timestamp | null | undefined,
): number | null {
  if (!mulai) return null;
  return mulai.toDate().getTime() + ABS_GRACE_MIN * 60_000;
}

/** Timestamp (ms) saat sesi otomatis ditutup, atau null jika tanpa jam mulai */
export function batasTutupOtomatis(
  mulai: Timestamp | null | undefined,
): number | null {
  if (!mulai) return null;
  return mulai.toDate().getTime() + ABS_AUTO_TUTUP_MIN * 60_000;
}

/** Sesi tertutup jika status="tutup" atau lewat batas tutup otomatis (kecuali dibuka manual) */
export function isSesiTutup(
  s: Pick<Sesi, "status" | "mulai" | "bukaManual">,
  sekarang: Date,
): boolean {
  if (s.status === "tutup") return true;
  if (s.bukaManual) return false;
  const batas = batasTutupOtomatis(s.mulai);
  return batas !== null && sekarang.getTime() > batas;
}

/** True jika sesi tutup karena melewati batas waktu (belum ditutup manual di Firestore) */
export function isSesiAutoTutup(
  s: Pick<Sesi, "status" | "mulai" | "bukaManual">,
  sekarang: Date,
): boolean {
  if (s.status === "tutup" || s.bukaManual) return false;
  const batas = batasTutupOtomatis(s.mulai);
  return batas !== null && sekarang.getTime() > batas;
}

/** Cari timestamp transisi berikutnya (jam mulai, batas telat, atau batas tutup otomatis) */
export function waktuTransisiBerikutnya(
  sesiList: Pick<Sesi, "status" | "mulai" | "bukaManual">[],
  nowMs: number,
): number | null {
  let terdekat: number | null = null;
  for (const s of sesiList) {
    if (s.status !== "buka" || !s.mulai) continue;
    const mulaiMs = s.mulai.toDate().getTime();
    const kandidat = [
      mulaiMs + 250,
      mulaiMs + ABS_GRACE_MIN * 60_000 + 250,
      ...(s.bukaManual ? [] : [mulaiMs + ABS_AUTO_TUTUP_MIN * 60_000 + 250]),
    ];
    for (const t of kandidat) {
      if (t > nowMs && (terdekat === null || t < terdekat)) {
        terdekat = t;
      }
    }
  }
  return terdekat;
}

/** Format jam:menit singkat dari Timestamp atau epoch ms */
export function fmtJamMenit(t: Timestamp | number | null | undefined): string {
  if (t === null || t === undefined) return "-";
  const d = typeof t === "number" ? new Date(t) : t.toDate();
  return `${String(d.getHours()).padStart(2, "0")}:${String(
    d.getMinutes(),
  ).padStart(2, "0")}`;
}

/** hadir kalau check-in <= jam mulai + grace; selain itu telat */
export function statusKehadiran(
  mulai: Timestamp | null,
  sekarang: Date,
): "hadir" | "telat" {
  if (!mulai) return "hadir";
  const batas = batasGraceTelat(mulai)!;
  return sekarang.getTime() > batas ? "telat" : "hadir";
}

export function spDariAlpha(n: number): string {
  if (n >= 9) return "SP 3";
  if (n >= 6) return "SP 2";
  if (n >= 3) return "SP 1";
  return "-";
}

export function fmtJam(t: Timestamp | null | undefined): string {
  if (!t) return "-";
  const d = t.toDate();
  return `${String(d.getHours()).padStart(2, "0")}:${String(
    d.getMinutes(),
  ).padStart(2, "0")} · ${d.toLocaleDateString("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
  })}`;
}

/** unduh CSV (Excel-friendly: separator koma + BOM UTF-8) */
export function csvUnduh(namaFile: string, baris: (string | number)[][]) {
  const isi = baris
    .map((r) => r.map((c) => `"${String(c).replaceAll('"', '""')}"`).join(","))
    .join("\r\n");
  const blob = new Blob(["\uFEFF" + isi], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = namaFile;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 500);
}
