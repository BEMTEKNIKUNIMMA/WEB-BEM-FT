"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { ChevronDown } from "lucide-react";
import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  serverTimestamp,
  setDoc,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { ekstrakNamaAnggotaAktif, syncPicAnggotaNames } from "@/lib/kanban";
import {
  ConfirmHapusModal,
  type ConfirmHapusTarget,
} from "@/app/components/ConfirmHapusModal";

type Anggota = {
  email: string;
  nama: string;
  jabatan: string;
  departemen: string;
  aktif: boolean;
};

const empty = { email: "", nama: "", jabatan: "", departemen: "", aktif: true };

export function AnggotaPanel() {
  const [rows, setRows] = useState<Anggota[]>([]);
  const [f, setF] = useState({ ...empty });
  const [editId, setEditId] = useState("");
  const [err, setErr] = useState("");
  const [info, setInfo] = useState("");
  const [imporOpen, setImporOpen] = useState(false);
  const [imporText, setImporText] = useState("");
  const [imporBusy, setImporBusy] = useState(false);
  const [imporErr, setImporErr] = useState("");
  const [imporInfo, setImporInfo] = useState("");
  const imporBusyRef = useRef(false);
  const [confirmTarget, setConfirmTarget] = useState<ConfirmHapusTarget | null>(null);
  const [deletingEmail, setDeletingEmail] = useState<string | null>(null);

  useEffect(
    () =>
      onSnapshot(
        collection(db!, "anggota"),
        (s) => {
          const list = s.docs
            .map((x) => ({
              email: x.id,
              nama: (x.data().nama as string) ?? "",
              jabatan: (x.data().jabatan as string) ?? "",
              departemen: (x.data().departemen as string) ?? "",
              aktif: x.data().aktif !== false,
            }))
            .sort((a, b) => a.nama.localeCompare(b.nama));
          setRows(list);
          void syncPicAnggotaNames(db!, ekstrakNamaAnggotaAktif(list));
        },
        () => setErr("Gagal memuat daftar anggota."),
      ),
    [],
  );

  async function simpan(e: FormEvent) {
    e.preventDefault();
    setErr("");
    setInfo("");
    const em = (editId || f.email).trim().toLowerCase();
    if (!em || !f.nama.trim()) return setErr("Email & nama wajib diisi.");
    const sudahAda = !!editId || rows.some((r) => r.email === em);
    try {
      await setDoc(
        doc(db!, "anggota", em),
        {
          email: em,
          nama: f.nama.trim(),
          jabatan: f.jabatan.trim(),
          departemen: f.departemen.trim(),
          aktif: f.aktif,
          ...(sudahAda ? {} : { createdAt: serverTimestamp() }),
        },
        { merge: true },
      );
      setF({ ...empty });
      setEditId("");
      setInfo("Tersimpan ✓");
    } catch {
      setErr("Gagal simpan: cek rules Firestore.");
    }
  }

  function hapus(r: Anggota) {
    if (deletingEmail) return;
    const labelItem = r.nama ? `${r.nama} (${r.email})` : r.email;
    setConfirmTarget({
      title: "Hapus anggota?",
      description: `Anggota "${labelItem}" akan dihapus dari daftar.`,
      confirmLabel: "Hapus",
      onConfirm: async () => {
        setDeletingEmail(r.email);
        setErr("");
        try {
          await deleteDoc(doc(db!, "anggota", r.email));
          if (editId === r.email) {
            setEditId("");
            setF({ ...empty });
          }
        } catch {
          setErr("Gagal hapus: cek rules.");
        } finally {
          setDeletingEmail(null);
        }
      },
    });
  }

  /** Impor massal: 1 baris = email,nama,jabatan,departemen (2 kolom terakhir opsional) */
  async function impor() {
    if (imporBusyRef.current) return;
    setImporErr("");
    setImporInfo("");
    const baris = imporText
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
    if (!baris.length) {
      setImporErr("Tempel minimal 1 baris data anggota terlebih dahulu.");
      return;
    }

    imporBusyRef.current = true;
    setImporBusy(true);
    try {
      const existing = new Set(rows.map((r) => r.email));
      let ok = 0;
      let dilewati = 0;
      for (const l of baris) {
        const [em = "", nama = "", jabatan = "", departemen = ""] = l
          .split(/[,;\t]/)
          .map((c) => c.trim());
        const email = em.toLowerCase();
        if (!email.includes("@") || !nama) {
          dilewati++;
          continue;
        }
        try {
          await setDoc(
            doc(db!, "anggota", email),
            {
              email,
              nama,
              jabatan,
              departemen,
              aktif: true,
              ...(existing.has(email) ? {} : { createdAt: serverTimestamp() }),
            },
            { merge: true },
          );
          existing.add(email);
          ok++;
        } catch {
          dilewati++;
        }
      }
      if (ok > 0) {
        setImporText("");
        setImporInfo(
          `${ok} anggota tersimpan dari impor ✓${dilewati > 0 ? ` (${dilewati} baris dilewati)` : ""}`,
        );
      } else {
        setImporErr("Tidak ada baris valid yang berhasil diimpor. Periksa format email,nama.");
      }
    } finally {
      imporBusyRef.current = false;
      setImporBusy(false);
    }
  }

  return (
    <>
      <div className="adm-card">
        <div>
          <h2 className="adm-cardtitle">{editId ? "Edit anggota" : "Tambah anggota"}</h2>
          <p className="adm-cardsubtitle">
            Anggota adalah 50 orang internal yang boleh absen &amp; lihat sesi.
          </p>
        </div>
        <form onSubmit={simpan} className="adm-col">
          <div className="adm-grid">
            <label>
              Email
              <input
                className="adm-in"
                required
                disabled={!!editId}
                placeholder="nama@student.unimma.ac.id"
                value={editId || f.email}
                onChange={(e) => setF((p) => ({ ...p, email: e.target.value }))}
              />
            </label>
            <label>
              Nama
              <input
                className="adm-in"
                required
                value={f.nama}
                onChange={(e) => setF((p) => ({ ...p, nama: e.target.value }))}
              />
            </label>
            <label>
              Jabatan
              <input
                className="adm-in"
                value={f.jabatan}
                onChange={(e) => setF((p) => ({ ...p, jabatan: e.target.value }))}
              />
            </label>
            <label>
              Departemen
              <input
                className="adm-in"
                value={f.departemen}
                onChange={(e) =>
                  setF((p) => ({ ...p, departemen: e.target.value }))
                }
              />
            </label>
          </div>
          <label className="adm-cek">
            <input
              type="checkbox"
              checked={f.aktif}
              onChange={(e) => setF((p) => ({ ...p, aktif: e.target.checked }))}
            />{" "}
            Aktif (boleh check-in)
          </label>
          {err && <p className="adm-err">{err}</p>}
          {info && <p className="adm-note">{info}</p>}
          <div className="adm-row">
            <button className="adm-btn">
              {editId ? "Update" : "Simpan anggota"}
            </button>
            {editId && (
              <button
                type="button"
                className="adm-btn ghost"
                onClick={() => {
                  setEditId("");
                  setF({ ...empty });
                }}
              >
                Batal
              </button>
            )}
          </div>
        </form>
      </div>

      <div className="adm-card adm-import-card">
        <button
          type="button"
          className="adm-import-toggle"
          aria-expanded={imporOpen}
          onClick={() => setImporOpen((v) => !v)}
        >
          <span className="adm-cardtitle">Impor massal (50 anggota)</span>
          <ChevronDown
            size={18}
            className={`adm-import-chev ${imporOpen ? "is-open" : ""}`}
            aria-hidden="true"
          />
        </button>
        {imporOpen && (
          <div className="adm-import-body">
            <p className="adm-cardsubtitle">
              Satu baris = <code>email,nama,jabatan,departemen</code> (2 terakhir
              boleh kosong). Tempel dari Excel lalu simpan.
            </p>
            <textarea
              id="impor-anggota"
              className="adm-in"
              rows={8}
              disabled={imporBusy}
              placeholder="aldo@student.unimma.ac.id,Aldo Pratama,Staff Humas,Humas"
              value={imporText}
              onChange={(e) => {
                setImporText(e.target.value);
                if (imporErr) setImporErr("");
              }}
            />
            {imporErr && <p className="adm-err">{imporErr}</p>}
            {imporInfo && <p className="adm-note">{imporInfo}</p>}
            <div className="adm-row">
              <button
                type="button"
                className="adm-btn ghost"
                disabled={imporBusy}
                onClick={() => void impor()}
              >
                {imporBusy ? "Mengimpor…" : "Proses impor"}
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="adm-list">
        {rows.map((r) => (
          <div key={r.email} className="adm-item">
              <div>
                <strong>{r.nama || r.email}</strong>{" "}
                <span className={`adm-badge ${r.aktif ? "aktif" : "draft"}`}>{r.aktif ? "aktif" : "nonaktif"}</span>
                <small>
                  {[r.jabatan, r.departemen].filter(Boolean).join(" · ")}
                  {r.jabatan || r.departemen ? " · " : ""}
                  {r.email}
                </small>
              </div>
            <div className="adm-row">
              <button
                className="adm-btn small ghost"
                onClick={() => {
                  setEditId(r.email);
                  setF({ ...r });
                }}
              >
                Edit
              </button>
              <button
                type="button"
                className="adm-btn small danger"
                disabled={!!confirmTarget || deletingEmail === r.email}
                onClick={() => hapus(r)}
              >
                Hapus
              </button>
            </div>
          </div>
        ))}
        {!rows.length && (
          <p className="adm-note">Belum ada anggota: tambah manual atau impor massal.</p>
        )}
      </div>
      <ConfirmHapusModal
        target={confirmTarget}
        onClose={() => setConfirmTarget(null)}
      />
    </>
  );
}
