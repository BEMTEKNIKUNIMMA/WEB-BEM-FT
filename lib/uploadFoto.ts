import { auth } from "@/lib/firebase-auth";

export type FolderFoto = "pengurus" | "proker" | "info";

/** Kecilkan dimensi dan kompres gambar ke WebP/JPEG agar upload dan muat halaman jauh lebih ringan. */
async function kompresFotoUpload(file: File, folder: FolderFoto): Promise<File> {
  if (
    typeof document === "undefined" ||
    typeof createImageBitmap === "undefined" ||
    !file.type.startsWith("image/") ||
    file.type === "image/gif" ||
    file.type === "image/svg+xml"
  ) {
    return file;
  }

  const maxSisi = folder === "pengurus" ? 600 : 1600;
  const ambangBytes = folder === "pengurus" ? 150_000 : 500_000;
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) return file;

  try {
    const skala = Math.min(1, maxSisi / Math.max(bitmap.width, bitmap.height));
    if (skala === 1 && file.size <= ambangBytes) {
      return file;
    }

    const w = Math.max(1, Math.round(bitmap.width * skala));
    const h = Math.max(1, Math.round(bitmap.height * skala));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.drawImage(bitmap, 0, 0, w, h);

    const webp = await new Promise<Blob | null>((r) =>
      canvas.toBlob(r, "image/webp", 0.85),
    );
    const blob =
      webp && webp.type === "image/webp"
        ? webp
        : await new Promise<Blob | null>((r) =>
            canvas.toBlob(r, "image/jpeg", 0.85),
          );
    if (!blob || blob.size >= file.size) return file;

    const ext = blob.type === "image/webp" ? ".webp" : ".jpg";
    const baseName = file.name.replace(/\.[^.]+$/, "") || "foto";
    return new File([blob], `${baseName}${ext}`, { type: blob.type });
  } finally {
    bitmap.close();
  }
}

/** Upload foto admin via route handler Vercel Blob */
export async function uploadFotoAdmin(file: File, folder: FolderFoto): Promise<string> {
  if (!auth?.currentUser) throw new Error("Sesi login admin tidak ditemukan.");
  const token = await auth.currentUser.getIdToken();
  const fileSiap = await kompresFotoUpload(file, folder);
  const fd = new FormData();
  fd.append("file", fileSiap);
  fd.append("folder", folder);
  const r = await fetch("/api/upload-foto-pengurus", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: fd,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((j.error as string) ?? `Upload gagal (${r.status})`);
  return j.url as string;
}
