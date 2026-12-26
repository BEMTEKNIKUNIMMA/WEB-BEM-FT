"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  Timestamp,
  updateDoc,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { imageUrlTampil } from "@/lib/imageUrl";
import { formatRentangTanggal } from "@/lib/tanggal";
import { uploadFotoAdmin } from "@/lib/uploadFoto";
import { DateTimeIndo } from "./DateTimeIndo";
import {
  ConfirmHapusModal,
  type ConfirmHapusTarget,
} from "@/app/components/ConfirmHapusModal";

const toLocal = (d: Date) => {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};

type Koleksi = "proker" | "info";
type Row = { id: string; d: Record<string, unknown> };

const LABEL_STATUS: Record<string, string> = {
  rampung: "Selesai",
  selesai: "Selesai",
  aktif: "Aktif",
  draft: "Draft",
  arsip: "Arsip",
};

const emptyForm = {
  id: "",
  judul: "",
  kategori: "",
  status: "aktif",
  tanggal: "",
  tanggalSelesai: "",
  gambar: "",
  deskripsi: "",
};

const EMPTY_SLOTS = ["", "", "", ""];
const EMPTY_FILES: (File | null)[] = [null, null, null, null];

function ekstrakGambarList(d: Record<string, unknown>): string[] {
  const fromList = Array.isArray(d.gambarList)
    ? d.gambarList.filter((x): x is string => typeof x === "string" && !!x.trim())
    : [];
  if (fromList.length > 0) return fromList.slice(0, 4);
  const single = typeof d.gambar === "string" ? d.gambar.trim() : "";
  return single ? [single] : [];
}

export function KoleksiPanel({ koleksi }: { koleksi: Koleksi }) {
  const label = koleksi === "proker" ? "proker" : "info";
  const [rows, setRows] = useState<Row[]>([]);
  const [f, setF] = useState(emptyForm);
  const [file, setFile] = useState<File | null>(null);
  const [gambarSlots, setGambarSlots] = useState<string[]>([...EMPTY_SLOTS]);
  const [fileSlots, setFileSlots] = useState<(File | null)[]>([...EMPTY_FILES]);
  const [filePreviewUrls, setFilePreviewUrls] = useState<string[]>([...EMPTY_SLOTS]);
  const previewUrlsRef = useRef<string[]>([...EMPTY_SLOTS]);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmTarget, setConfirmTarget] = useState<ConfirmHapusTarget | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  useEffect(() => {
    const urlsRef = previewUrlsRef;
    return () => {
      for (const u of urlsRef.current) {
        if (u) URL.revokeObjectURL(u);
      }
    };
  }, []);

  useEffect(
    () =>
      onSnapshot(
        collection(db!, koleksi),
        (s) =>
          setRows(
            s.docs
              .map((x) => ({ id: x.id, d: x.data() as Record<string, unknown> }))
              .sort(
                (a, b) =>
                  ((b.d.tanggal as { seconds?: number })?.seconds ?? -1) -
                  ((a.d.tanggal as { seconds?: number })?.seconds ?? -1),
              ),
          ),
        () => setErr(`Gagal memuat daftar ${label}.`),
      ),
    [koleksi, label],
  );

  const set = (k: keyof typeof emptyForm, v: string) => {
    if (err) setErr("");
    setF((p) => ({ ...p, [k]: v }));
  };

  function resetAllPreviews() {
    for (const u of previewUrlsRef.current) {
      if (u) URL.revokeObjectURL(u);
    }
    previewUrlsRef.current = [...EMPTY_SLOTS];
    setFilePreviewUrls([...EMPTY_SLOTS]);
  }

  function setSlotUrl(idx: number, val: string) {
    setGambarSlots((prev) => prev.map((item, i) => (i === idx ? val : item)));
  }

  function setSlotFile(idx: number, fl: File | null) {
    setFileSlots((prev) => prev.map((item, i) => (i === idx ? fl : item)));
    const prevUrl = previewUrlsRef.current[idx];
    if (prevUrl) URL.revokeObjectURL(prevUrl);
    const nextUrl = fl ? URL.createObjectURL(fl) : "";
    const nextUrls = previewUrlsRef.current.map((u, i) => (i === idx ? nextUrl : u));
    previewUrlsRef.current = nextUrls;
    setFilePreviewUrls(nextUrls);
  }

  function clearSlot(idx: number) {
    setConfirmTarget({
      title: `Hapus Foto ${idx + 1}?`,
      description: `Foto ${idx + 1}${idx === 0 ? " (Utama)" : ""} akan dihapus dari galeri ${label} ini.`,
      confirmLabel: "Hapus",
      onConfirm: () => {
        setGambarSlots((prev) => prev.map((item, i) => (i === idx ? "" : item)));
        setSlotFile(idx, null);
      },
    });
  }

  function edit(r: Row) {
    const t = (r.d.tanggal as { toDate?: () => Date } | null)?.toDate?.();
    const tSelesai = (
      r.d.tanggalSelesai as { toDate?: () => Date } | null
    )?.toDate?.();
    const list = ekstrakGambarList(r.d);
    setF({
      id: r.id,
      judul: (r.d.judul as string) ?? "",
      kategori: (r.d.kategori as string) ?? "",
      status: (r.d.status as string) ?? "aktif",
      tanggal: t ? toLocal(t) : "",
      tanggalSelesai: tSelesai ? toLocal(tSelesai) : "",
      gambar: list[0] ?? "",
      deskripsi: (r.d.deskripsi as string) ?? "",
    });
    setGambarSlots([list[0] ?? "", list[1] ?? "", list[2] ?? "", list[3] ?? ""]);
    setFileSlots([...EMPTY_FILES]);
    resetAllPreviews();
    setFile(null);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setErr("");

    const mulaiDate = f.tanggal ? new Date(f.tanggal) : null;
    const selesaiDate =
      koleksi === "proker" && f.tanggalSelesai
        ? new Date(f.tanggalSelesai)
        : null;

    if (koleksi === "proker" && selesaiDate) {
      if (!mulaiDate) {
        setErr("Isi tanggal mulai terlebih dahulu sebelum mengisi tanggal berakhir.");
        return;
      }
      if (selesaiDate.getTime() < mulaiDate.getTime()) {
        setErr("Tanggal berakhir tidak boleh lebih awal dari tanggal mulai.");
        return;
      }
    }

    setBusy(true);
    try {
      let gambar = f.gambar;
      let gambarList: string[] | undefined;

      if (koleksi === "proker") {
        const uploaded = await Promise.all(
          gambarSlots.map(async (url, idx) => {
            const fl = fileSlots[idx];
            if (fl) return await uploadFotoAdmin(fl, "proker");
            return url.trim();
          }),
        );
        const cleanList = uploaded.filter(Boolean).slice(0, 4);
        gambar = cleanList[0] ?? "";
        gambarList = cleanList;
      } else if (file) {
        gambar = await uploadFotoAdmin(file, koleksi);
      }

      const payload: Record<string, unknown> = {
        judul: f.judul,
        deskripsi: f.deskripsi,
        kategori: f.kategori,
        status: f.status,
        gambar,
        tanggal: mulaiDate ? Timestamp.fromDate(mulaiDate) : null,
      };
      if (koleksi === "proker") {
        payload.tanggalSelesai = selesaiDate
          ? Timestamp.fromDate(selesaiDate)
          : null;
        payload.gambarList = gambarList ?? [];
      }

      if (f.id) await updateDoc(doc(db!, koleksi, f.id), payload);
      else await addDoc(collection(db!, koleksi), payload);
      setF(emptyForm);
      setFile(null);
      setGambarSlots([...EMPTY_SLOTS]);
      setFileSlots([...EMPTY_FILES]);
      resetAllPreviews();
    } catch (e2) {
      const fe = e2 as { code?: string; message?: string };
      const reason =
        fe.code === "permission-denied"
          ? "Ditolak aturan Firestore: publish ulang firestore.rules DAN pastikan ada dokumen admins/<ID persis email login Anda>."
          : fe.code === "unavailable"
            ? "Koneksi ke Firestore terputus."
            : `${fe.code ?? "error"}: ${fe.message ?? "gagal menyimpan"}`;
      setErr(`Gagal simpan: ${reason}`);
      console.warn(e2);
    } finally {
      setBusy(false);
    }
  }

  function hapus(r: Row) {
    if (deletingId) return;
    const judulItem = ((r.d.judul as string) ?? "").trim() || r.id;
    setConfirmTarget({
      title: `Hapus ${label}?`,
      description: `${label === "proker" ? "Proker" : "Info"} "${judulItem}" akan dihapus permanen.`,
      confirmLabel: "Hapus",
      onConfirm: async () => {
        setDeletingId(r.id);
        setErr("");
        try {
          await deleteDoc(doc(db!, koleksi, r.id));
          if (f.id === r.id) {
            setF(emptyForm);
            setFile(null);
            setGambarSlots([...EMPTY_SLOTS]);
            setFileSlots([...EMPTY_FILES]);
            resetAllPreviews();
          }
        } catch {
          setErr("Gagal hapus: kemungkinan rules Firestore belum di-Publish ulang.");
        } finally {
          setDeletingId(null);
        }
      },
    });
  }

  const ts = (f.tanggal ? new Date(f.tanggal) : null) as Date | null;
  const tsSelesai = (
    koleksi === "proker" && f.tanggalSelesai ? new Date(f.tanggalSelesai) : null
  ) as Date | null;

  return (
    <>
      <form onSubmit={submit} className="adm-card">
        <div>
          <h2 className="adm-cardtitle">
            {f.id ? `Edit ${label}` : `Tambah ${label} baru`}
          </h2>
          <p className="adm-cardsubtitle">
            {f.id
              ? "Perbarui lalu klik Update."
              : "Isi judul & deskripsi, pilih status draft utk simpan tanpa tayang."}
          </p>
        </div>
        <div className="adm-grid">
          <label
            style={
              koleksi === "proker" ? { gridColumn: "1 / -1" } : undefined
            }
          >
            Judul
            <input
              className="adm-in"
              required
              value={f.judul}
              onChange={(e) => set("judul", e.target.value)}
            />
          </label>
          <label>
            Kategori
            <input
              className="adm-in"
              value={f.kategori}
              placeholder="bph / bidang …"
              onChange={(e) => set("kategori", e.target.value)}
            />
          </label>
          <label>
            Status
            <select
              className="adm-in"
              value={f.status}
              onChange={(e) => set("status", e.target.value)}
            >
              <option>draft</option>
              <option>aktif</option>
              <option>{koleksi === "proker" ? "selesai" : "arsip"}</option>
            </select>
          </label>
          <div className="adm-field">
            <label htmlFor="koleksi-tanggal">
              {koleksi === "proker"
                ? "Tanggal mulai (WIB · 24 jam)"
                : "Tanggal (WIB · 24 jam)"}
            </label>
            <DateTimeIndo
              id="koleksi-tanggal"
              value={f.tanggal}
              onChange={(v) => set("tanggal", v)}
              placeholder={
                koleksi === "proker"
                  ? "Pilih tanggal & jam mulai"
                  : "Pilih tanggal & jam"
              }
            />
          </div>
          {koleksi === "proker" && (
            <div className="adm-field">
              <label htmlFor="koleksi-tanggal-berakhir">
                Tanggal berakhir (opsional · WIB)
              </label>
              <DateTimeIndo
                id="koleksi-tanggal-berakhir"
                value={f.tanggalSelesai}
                defaultViewValue={f.tanggal}
                onChange={(v) => set("tanggalSelesai", v)}
                placeholder="Pilih tanggal & jam berakhir"
              />
            </div>
          )}
        </div>
        <label>
          Deskripsi
          <textarea
            className="adm-in"
            rows={3}
            value={f.deskripsi}
            onChange={(e) => set("deskripsi", e.target.value)}
          />
        </label>
        {koleksi === "proker" ? (
          <div className="adm-proker-fotos">
            <div className="adm-proker-fotos-head">
              <strong>Galeri Foto Proker (maksimal 4 foto, geser otomatis di beranda)</strong>
              <small>Isi URL atau upload file maksimal 5 MB per foto.</small>
            </div>
            <div className="adm-proker-fotos-grid">
              {gambarSlots.map((slotUrl, idx) => {
                const fl = fileSlots[idx];
                const preview = filePreviewUrls[idx] || (slotUrl.trim() ? imageUrlTampil(slotUrl) : "");
                return (
                  <div key={idx} className="adm-proker-foto-slot">
                    <div className="adm-proker-foto-top">
                      <strong>Foto {idx + 1}{idx === 0 ? " (Utama)" : ""}</strong>
                      {(slotUrl || fl) && (
                        <button
                          type="button"
                          className="adm-btn small ghost"
                          onClick={() => clearSlot(idx)}
                        >
                          Hapus
                        </button>
                      )}
                    </div>
                    <input
                      className="adm-in"
                      placeholder="https://… atau /images/proker/x.jpg"
                      aria-label={`URL foto ${idx + 1}`}
                      value={fl ? "" : slotUrl}
                      disabled={!!fl}
                      onChange={(e) => setSlotUrl(idx, e.target.value)}
                    />
                    <input
                      type="file"
                      accept="image/*"
                      aria-label={`Upload foto ${idx + 1}`}
                      onChange={(e) => setSlotFile(idx, e.target.files?.[0] ?? null)}
                    />
                    {fl && <p className="adm-note">Akan upload: {fl.name}</p>}
                    {preview && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        className="adm-prev adm-proker-slot-prev"
                        src={preview}
                        alt={`preview foto ${idx + 1}`}
                        referrerPolicy="no-referrer"
                      />
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <>
            <div className="adm-grid">
              <label>
                URL gambar
                <input
                  className="adm-in"
                  placeholder="https://… atau /images/proker/x.jpg"
                  value={file ? "" : f.gambar}
                  disabled={!!file}
                  onChange={(e) => set("gambar", e.target.value)}
                />
              </label>
              <label>
                atau upload (maks 5 MB)
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                />
              </label>
            </div>
            {file && <p className="adm-note">Akan upload: {file.name}</p>}
            {!file && f.gambar && (
              // eslint-disable-next-line @next/next/no-img-element
              <img className="adm-prev" src={imageUrlTampil(f.gambar)} alt="preview gambar" referrerPolicy="no-referrer" />
            )}
          </>
        )}
        {err && <p className="adm-err">{err}</p>}
        <div className="adm-row">
          <button className="adm-btn" disabled={busy}>
            {busy ? "Menyimpan…" : f.id ? "Update" : `Simpan ${label} baru`}
          </button>
          {f.id && (
            <button
              type="button"
              className="adm-btn ghost"
              onClick={() => {
                setF(emptyForm);
                setFile(null);
                setGambarSlots([...EMPTY_SLOTS]);
                setFileSlots([...EMPTY_FILES]);
                resetAllPreviews();
              }}
            >
              Batal edit
            </button>
          )}
          {(ts || tsSelesai) && (
            <span className="adm-note">tersimpan sbg timestamp</span>
          )}
        </div>
      </form>

      <div className="adm-list">
        {rows.map((r) => {
          const rt = (r.d.tanggal as { toDate?: () => Date } | null)?.toDate?.();
          const rtSelesai =
            koleksi === "proker"
              ? (r.d.tanggalSelesai as { toDate?: () => Date } | null)?.toDate?.()
              : undefined;
          const rentangTanggal = formatRentangTanggal(rt, rtSelesai);
          return (
            <div key={r.id} className="adm-item">
              <div>
                <strong>{(r.d.judul as string) || "(tanpa judul)"}</strong>
                <span
                  className={`adm-badge ${String(r.d.status ?? "draft").toLowerCase()}`}
                >
                  {LABEL_STATUS[String(r.d.status ?? "").toLowerCase()] ??
                    (r.d.status as string) ??
                    "-"}
                </span>
                <small>
                  {((r.d.kategori as string) || "") +
                    (rentangTanggal ? " · " + rentangTanggal : "") +
                    (koleksi === "proker"
                      ? ` · ${ekstrakGambarList(r.d).length} foto`
                      : "")}
                </small>
              </div>
              <div className="adm-row">
                <button className="adm-btn small ghost" onClick={() => edit(r)}>
                  Edit
                </button>
                <button
                  type="button"
                  className="adm-btn small danger"
                  disabled={!!confirmTarget || deletingId === r.id}
                  onClick={() => hapus(r)}
                >
                  Hapus
                </button>
              </div>
            </div>
          );
        })}
        {!rows.length && <p className="adm-note">Belum ada {label}.</p>}
      </div>
      <ConfirmHapusModal
        target={confirmTarget}
        onClose={() => setConfirmTarget(null)}
      />
    </>
  );
}
