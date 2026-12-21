import { auth } from "@/lib/firebase-auth";

export type FolderFoto = "pengurus" | "proker" | "info";

/** Upload foto admin via route handler Vercel Blob */
export async function uploadFotoAdmin(file: File, folder: FolderFoto): Promise<string> {
  if (!auth?.currentUser) throw new Error("Sesi login admin tidak ditemukan.");
  const token = await auth.currentUser.getIdToken();
  const fd = new FormData();
  fd.append("file", file);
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
