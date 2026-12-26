"use client";

import { useEffect, useState, type FormEvent } from "react";
import Image from "next/image";
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  updateDoc,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import {
  DEFAULT_AVATAR_URL,
  imageUrlTampil,
  isOptimizableImageUrl,
} from "@/lib/imageUrl";
import { PERIODE_AKTIF } from "@/lib/konfig";
import { ekstrakNamaAnggotaAktif } from "@/lib/kanban";
import {
  BPH_JABATAN_OPTIONS,
  bphRankDariJabatan,
  deptJabatanOptions,
  deptRoleDariJabatan,
  formatJabatanDepartemen,
  isBphDepartemen,
  normalisasiDepartemen,
  urutanDariJabatan,
} from "@/lib/pengurus";
import { uploadFotoAdmin } from "@/lib/uploadFoto";
import {
  ConfirmHapusModal,
  type ConfirmHapusTarget,
} from "@/app/components/ConfirmHapusModal";

type Pengurus = {
  id: string;
  nama: string;
  jabatan: string;
  departemen: string;
  foto_url: string;
  urutan: number;
  periode: string;
};

const emptyForm: Pengurus = {
  id: "",
  nama: "",
  jabatan: "",
  departemen: "",
  foto_url: "",
  urutan: 1,
  periode: PERIODE_AKTIF,
};

function AdminAvatar({ nama, url }: { nama: string; url: string }) {
  const [gagal, setGagal] = useState(false);
  const src = !url || gagal ? DEFAULT_AVATAR_URL : imageUrlTampil(url);
  return (
    <Image
      className="adm-avatar"
      src={src}
      alt={nama}
      width={56}
      height={56}
      sizes="56px"
      unoptimized={!isOptimizableImageUrl(src)}
      referrerPolicy="no-referrer"
      onError={() => {
        if (!gagal && url) setGagal(true);
      }}
    />
  );
}

export function PengurusPanel() {
  const [rows, setRows] = useState<Pengurus[]>([]);
  const [anggotaAktifNames, setAnggotaAktifNames] = useState<string[]>([]);
  const [periodeFilter, setPeriodeFilter] = useState(PERIODE_AKTIF);
  const [f, setF] = useState<Pengurus>(emptyForm);
  const [file, setFile] = useState<File | null>(null);
  const [filePrev, setFilePrev] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmTarget, setConfirmTarget] = useState<ConfirmHapusTarget | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  function pilihFile(fl: File | null) {
    if (filePrev) URL.revokeObjectURL(filePrev);
    setFile(fl);
    setFilePrev(fl ? URL.createObjectURL(fl) : "");
  }

  useEffect(
    () =>
      onSnapshot(
        collection(db!, "pengurus"),
        (s) =>
          setRows(
            s.docs.map((x) => ({
              id: x.id,
              nama: (x.data().nama as string) ?? "",
              jabatan: (x.data().jabatan as string) ?? "",
              departemen: (x.data().departemen as string) ?? "",
              foto_url: (x.data().foto_url as string) ?? "",
              urutan: Number(x.data().urutan ?? 99),
              periode: (x.data().periode as string) ?? PERIODE_AKTIF,
            })),
          ),
        () => setErr("Gagal memuat data pengurus."),
      ),
    [],
  );

  useEffect(
    () =>
      onSnapshot(
        collection(db!, "anggota"),
        (s) =>
          setAnggotaAktifNames(
            ekstrakNamaAnggotaAktif(s.docs.map((d) => d.data())),
          ),
        () => undefined,
      ),
    [],
  );

  const set = (k: keyof Pengurus, v: string | number) =>
    setF((p) => ({ ...p, [k]: v }));

  function handleDepartemenChange(nextDept: string) {
    setF((p) => {
      const prevIsBph = isBphDepartemen(p.departemen);
      const nextIsBph = isBphDepartemen(nextDept);
      let nextJabatan = p.jabatan;

      if (nextIsBph) {
        if (!prevIsBph) {
          const sesuaiBph = BPH_JABATAN_OPTIONS.some(
            (o) => o.label.toLowerCase() === p.jabatan.trim().toLowerCase(),
          );
          if (!sesuaiBph) nextJabatan = "";
        }
      } else if (!nextDept.trim()) {
        if (deptRoleDariJabatan(p.jabatan)) nextJabatan = "";
      } else {
        const role = deptRoleDariJabatan(p.jabatan);
        if (role) {
          nextJabatan = formatJabatanDepartemen(role, nextDept);
        } else if (prevIsBph) {
          nextJabatan = "";
        }
      }

      return { ...p, departemen: nextDept, jabatan: nextJabatan };
    });
  }

  // periode yang pernah dipakai (buat filter)
  const semuaPeriode = Array.from(new Set(rows.map((r) => r.periode))).sort().reverse();
  const opsiPeriode = semuaPeriode.includes(periodeFilter)
    ? semuaPeriode
    : [periodeFilter, ...semuaPeriode];

  const periodeForm = f.periode.trim() || PERIODE_AKTIF;
  const sudahTerdaftarDiPeriode = new Map<string, string>();
  for (const r of rows) {
    if (r.id === f.id || r.periode !== periodeForm) continue;
    const key = r.nama.trim().toLowerCase();
    if (key && !sudahTerdaftarDiPeriode.has(key)) {
      sudahTerdaftarDiPeriode.set(key, normalisasiDepartemen(r.departemen) || "Pengurus");
    }
  }
  const anggotaTersedia = anggotaAktifNames.filter(
    (n) => !sudahTerdaftarDiPeriode.has(n.toLowerCase()),
  );
  const namaFormTerdaftar =
    !!f.nama.trim() && sudahTerdaftarDiPeriode.has(f.nama.trim().toLowerCase());
  const anggotaSudahMasuk = anggotaAktifNames.filter(
    (n) =>
      sudahTerdaftarDiPeriode.has(n.toLowerCase()) &&
      n.toLowerCase() !== f.nama.trim().toLowerCase(),
  );

  const daftarDepartemen = Array.from(
    new Set([
      "BPH",
      ...rows
        .map((r) => normalisasiDepartemen(r.departemen))
        .filter(Boolean),
    ]),
  ).sort((a, b) => a.localeCompare(b, "id"));

  const tampil = rows.filter((r) => r.periode === periodeFilter);
  const grouped = tampil.reduce<Record<string, Pengurus[]>>((acc, r) => {
    const dep = normalisasiDepartemen(r.departemen) || "UMUM";
    (acc[dep] ||= []).push(r);
    return acc;
  }, {});
  const groupedEntries = Object.entries(grouped).sort((a, b) => {
    const aBph = isBphDepartemen(a[0]);
    const bBph = isBphDepartemen(b[0]);
    if (aBph !== bBph) return aBph ? -1 : 1;
    return a[0].localeCompare(b[0], "id");
  });

  const isBph = isBphDepartemen(f.departemen);
  const jabatanOptions = isBph
    ? BPH_JABATAN_OPTIONS
    : deptJabatanOptions(f.departemen);
  const namaLamaTidakDiDaftar =
    !!f.nama &&
    !anggotaAktifNames.some((n) => n.toLowerCase() === f.nama.trim().toLowerCase());
  const jabatanLamaTidakDiDaftar =
    !!f.jabatan &&
    !jabatanOptions.some(
      (o) => o.label.toLowerCase() === f.jabatan.trim().toLowerCase(),
    );

  function edit(r: Pengurus) {
    pilihFile(null);
    setErr("");
    setF({
      ...r,
      departemen: normalisasiDepartemen(r.departemen),
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setErr("");
    const namaClean = f.nama.trim();
    const departemenClean = normalisasiDepartemen(f.departemen);
    const jabatanClean = f.jabatan.trim();
    const periodeClean = f.periode.trim() || PERIODE_AKTIF;
    if (!namaClean || !departemenClean || !jabatanClean) {
      return setErr("Nama, departemen, dan jabatan wajib diisi.");
    }
    const duplikat = rows.find(
      (r) =>
        r.id !== f.id &&
        r.periode === periodeClean &&
        r.nama.trim().toLowerCase() === namaClean.toLowerCase(),
    );
    if (duplikat) {
      const deptExist = normalisasiDepartemen(duplikat.departemen);
      return setErr(
        `${namaClean} sudah terdaftar sebagai pengurus${deptExist ? ` (${deptExist})` : ""} pada periode ${periodeClean}.`,
      );
    }
    setBusy(true);
    try {
      let foto_url = f.foto_url;
      if (file) foto_url = await uploadFotoAdmin(file, "pengurus");
      const payload = {
        nama: namaClean,
        jabatan: jabatanClean,
        departemen: departemenClean,
        foto_url,
        urutan: urutanDariJabatan(jabatanClean, departemenClean, f.urutan),
        periode: f.periode.trim() || PERIODE_AKTIF,
      };
      if (f.id) await updateDoc(doc(db!, "pengurus", f.id), payload);
      else await addDoc(collection(db!, "pengurus"), payload);
      setF(emptyForm);
      pilihFile(null);
    } catch (e2) {
      setErr(
        e2 instanceof Error
          ? `Gagal simpan: ${e2.message}`
          : "Gagal simpan: periksa rules Firestore.",
      );
      console.warn(e2);
    } finally {
      setBusy(false);
    }
  }

  function hapus(r: Pengurus) {
    if (deletingId) return;
    setConfirmTarget({
      title: "Hapus pengurus?",
      description: `Pengurus "${r.nama}"${r.jabatan ? ` (${r.jabatan})` : ""} akan dihapus dari daftar.`,
      confirmLabel: "Hapus",
      onConfirm: async () => {
        setDeletingId(r.id);
        setErr("");
        try {
          await deleteDoc(doc(db!, "pengurus", r.id));
          if (f.id === r.id) {
            setF(emptyForm);
            pilihFile(null);
          }
        } catch {
          setErr("Gagal hapus: kemungkinan rules belum di-Publish ulang.");
        } finally {
          setDeletingId(null);
        }
      },
    });
  }

  return (
    <>
      <form className="adm-card" onSubmit={submit}>
        <div>
          <h2 className="adm-cardtitle">
            {f.id ? "Edit pengurus" : "Tambah pengurus baru"}
          </h2>
          <p className="adm-cardsubtitle">
            Periode aktif: <strong>{PERIODE_AKTIF}</strong>. Data periode lama
            tetap tersimpan sebagai arsip.
          </p>
        </div>
        <div className="adm-grid">
          <label>
            Nama
            <select
              className="adm-in"
              required
              value={f.nama}
              onChange={(e) => {
                setErr("");
                set("nama", e.target.value);
              }}
            >
              <option value="">
                {anggotaTersedia.length
                  ? "Pilih nama anggota…"
                  : anggotaAktifNames.length
                    ? "Semua anggota aktif sudah masuk pengurus"
                    : "Belum ada anggota aktif"}
              </option>
              {(namaLamaTidakDiDaftar || namaFormTerdaftar) && (
                <option value={f.nama}>
                  {f.nama}
                  {namaFormTerdaftar
                    ? ` (sudah terdaftar: ${sudahTerdaftarDiPeriode.get(f.nama.trim().toLowerCase())})`
                    : ""}
                </option>
              )}
              {anggotaTersedia.map((nama) => (
                <option key={nama} value={nama}>
                  {nama}
                </option>
              ))}
              {anggotaSudahMasuk.length > 0 && (
                <optgroup label="Sudah terdaftar di periode ini">
                  {anggotaSudahMasuk.map((nama) => {
                    const dept = sudahTerdaftarDiPeriode.get(nama.toLowerCase());
                    return (
                      <option key={`used-${nama}`} value={nama} disabled>
                        {nama} ({dept})
                      </option>
                    );
                  })}
                </optgroup>
              )}
            </select>
          </label>
          <label>
            Departemen
            <input
              className="adm-in"
              list="daftar-departemen"
              required
              placeholder="Contoh: BPH, MIKAT, HUMAS, PSDM"
              value={f.departemen}
              onChange={(e) => handleDepartemenChange(e.target.value)}
            />
            <datalist id="daftar-departemen">
              {daftarDepartemen.map((d) => (
                <option key={d} value={d} />
              ))}
            </datalist>
            <small className="adm-note">Ketik BPH untuk pengurus inti</small>
          </label>
          <label>
            Jabatan
            <select
              className="adm-in"
              required
              disabled={!f.departemen.trim() && !f.jabatan}
              value={f.jabatan}
              onChange={(e) => set("jabatan", e.target.value)}
            >
              <option value="">
                {f.departemen.trim()
                  ? "Pilih jabatan…"
                  : "Isi departemen terlebih dahulu…"}
              </option>
              {jabatanLamaTidakDiDaftar && (
                <option value={f.jabatan}>{f.jabatan}</option>
              )}
              {jabatanOptions.map((o) => (
                <option key={o.label} value={o.label}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Periode
            <input
              className="adm-in"
              required
              value={f.periode}
              onChange={(e) => set("periode", e.target.value)}
            />
          </label>
        </div>
        <div className="adm-grid">
          <label>
            Foto (upload)
            <input
              type="file"
              accept="image/*"
              onChange={(e) => pilihFile(e.target.files?.[0] ?? null)}
            />
          </label>
          <label>
            atau URL foto
            <input
              className="adm-in"
              placeholder="https://… (bisa link Google Drive)"
              value={f.foto_url}
              onChange={(e) => set("foto_url", e.target.value)}
            />
          </label>
        </div>
        {file && <p className="adm-note">Akan upload: {file.name}</p>}
        {!file && !f.foto_url && (
          <p className="adm-note">
            Jika foto dikosongkan, otomatis memakai foto profil default.
          </p>
        )}
        {(file || f.foto_url) && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            className="adm-prev adm-prev-sm"
            src={file ? filePrev : imageUrlTampil(f.foto_url)}
            alt="preview foto"
            referrerPolicy="no-referrer"
          />
        )}
        {err && <p className="adm-err">{err}</p>}
        <div className="adm-row">
          <button className="adm-btn" disabled={busy}>
            {busy ? "Menyimpan…" : f.id ? "Update" : "Simpan pengurus"}
          </button>
          {f.id && (
            <button
              type="button"
              className="adm-btn ghost"
              onClick={() => {
                setF(emptyForm);
                pilihFile(null);
              }}
            >
              Batal edit
            </button>
          )}
        </div>
      </form>

      <div className="adm-row adm-filter">
        <span className="adm-note">Tampilkan periode:</span>
        <select
          className="adm-in"
          style={{ width: "auto" }}
          value={periodeFilter}
          onChange={(e) => setPeriodeFilter(e.target.value)}
        >
          {opsiPeriode.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>
      </div>

      {!tampil.length ? (
        <p className="adm-note">
          Belum ada pengurus periode ini. Data sedang disusun.
        </p>
      ) : (
        groupedEntries.map(([dep, list]) => {
          const bphGroup = isBphDepartemen(dep);
          return (
            <div key={dep} className="adm-dept">
              <h3 className="adm-dept-title">{dep}</h3>
              {list
                .slice()
                .sort((a, b) =>
                  bphGroup
                    ? a.urutan - b.urutan ||
                      bphRankDariJabatan(a.jabatan) - bphRankDariJabatan(b.jabatan) ||
                      a.nama.localeCompare(b.nama, "id")
                    : a.urutan - b.urutan || a.nama.localeCompare(b.nama, "id"),
                )
                .map((r) => (
                <div key={r.id} className="adm-item adm-item-person">
                  <AdminAvatar key={r.foto_url || "default"} nama={r.nama} url={r.foto_url} />
                  <div>
                    <strong>{r.nama}</strong>
                    <small>{r.jabatan}</small>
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
              ))}
            </div>
          );
        })
      )}
      <ConfirmHapusModal
        target={confirmTarget}
        onClose={() => setConfirmTarget(null)}
      />
    </>
  );
}
