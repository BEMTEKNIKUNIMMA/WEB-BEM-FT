"use client";

import { Fragment, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  addDoc,
  collection,
  deleteDoc,
  deleteField,
  doc,
  onSnapshot,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { ABS_AUTO_TUTUP_MIN, ABS_GRACE_MIN } from "@/lib/konfig";
import {
  batasTutupOtomatis,
  csvUnduh,
  fmtJam,
  fmtJamMenit,
  isSesiAutoTutup,
  isSesiTutup,
  spDariAlpha,
  waktuTransisiBerikutnya,
  type Sesi,
  type AbsenRecord,
} from "@/lib/absen";
import { FotoBuktiModal, type FotoBuktiPreview } from "@/app/components/FotoBuktiModal";
import {
  ConfirmHapusModal,
  type ConfirmHapusTarget,
} from "@/app/components/ConfirmHapusModal";
import { DateTimeIndo } from "./DateTimeIndo";

type Anggota = { email: string; nama: string; createdAt?: Timestamp | null };

const STATUS_LABEL: Record<string, string> = {
  hadir: "Hadir",
  telat: "Telat",
  ijin: "Ijin",
  alpha: "Alpha",
};

function sebelumAnggotaGabung(a: Anggota, s: Sesi): boolean {
  const sejakSec = a.createdAt?.seconds ?? 0;
  const mulaiSec = s.mulai?.seconds ?? 0;
  return !!(sejakSec && mulaiSec && mulaiSec < sejakSec);
}

export function AbsensiPanel() {
  const [sesi, setSesi] = useState<Sesi[]>([]);
  const [anggota, setAnggota] = useState<Anggota[]>([]);
  const [absAll, setAbsAll] = useState<AbsenRecord[]>([]);
  const [sesiLoaded, setSesiLoaded] = useState(false);
  const [anggotaLoaded, setAnggotaLoaded] = useState(false);
  const [absLoaded, setAbsLoaded] = useState(false);
  const [pilih, setPilih] = useState("");
  const [errs, setErrs] = useState("");
  const [fotoModal, setFotoModal] = useState<FotoBuktiPreview | null>(null);
  const [confirmTarget, setConfirmTarget] = useState<ConfirmHapusTarget | null>(null);
  const [deletingSesiId, setDeletingSesiId] = useState<string | null>(null);

  const [sJudul, setSJudul] = useState("");
  const [sWaktu, setSWaktu] = useState("");
  const [formErr, setFormErr] = useState("");
  const [sekarang, setSekarang] = useState(() => new Date());
  const syncingAlphaRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const segarkan = () => setSekarang(new Date());
    const onVis = () => {
      if (document.visibilityState === "visible") segarkan();
    };
    const interval = setInterval(segarkan, 30_000);
    document.addEventListener("visibilitychange", onVis);
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, []);

  useEffect(() => {
    const nowMs = Date.now();
    const berikutnya = waktuTransisiBerikutnya(sesi, nowMs);
    if (!berikutnya) return;
    const delay = Math.min(berikutnya - nowMs, 2_147_483_647);
    const timeout = setTimeout(() => setSekarang(new Date()), delay);
    return () => clearTimeout(timeout);
  }, [sesi, sekarang]);

  useEffect(
    () =>
      onSnapshot(
        collection(db!, "sesi"),
        (s) => {
          setSesi(
            s.docs
              .map((x) => ({
                id: x.id,
                judul: (x.data().judul as string) ?? "(tanpa judul)",
                mulai: (x.data().mulai as Sesi["mulai"]) ?? null,
                status: (x.data().status as Sesi["status"]) ?? "buka",
                bukaManual: x.data().bukaManual === true,
              }))
              .sort((a, b) => (b.mulai?.seconds ?? 0) - (a.mulai?.seconds ?? 0)),
          );
          setSesiLoaded(true);
        },
        () => setErrs("Gagal memuat data sesi absensi."),
      ),
    [],
  );
  useEffect(
    () =>
      onSnapshot(
        collection(db!, "anggota"),
        (s) => {
          setAnggota(
            s.docs
              .filter((x) => x.data().aktif !== false)
              .map((x) => ({
                email: x.id.trim().toLowerCase(),
                nama: (x.data().nama as string) ?? x.id,
                createdAt: (x.data().createdAt as Timestamp | undefined) ?? null,
              }))
              .sort((a, b) => a.nama.localeCompare(b.nama)),
          );
          setAnggotaLoaded(true);
        },
        () => setErrs("Gagal memuat daftar anggota."),
      ),
    [],
  );
  useEffect(
    () =>
      onSnapshot(
        collection(db!, "absensi"),
        (s) => {
          const seen = new Set<string>();
          const list: AbsenRecord[] = [];
          for (const x of s.docs) {
            const r = { id: x.id, ...(x.data() as object) } as AbsenRecord;
            const em = (r.email ?? "").trim().toLowerCase();
            const key = `${r.sesiId}_${em}`;
            if (seen.has(key)) continue;
            seen.add(key);
            list.push({ ...r, email: em });
          }
          setAbsAll(list);
          setAbsLoaded(true);
        },
        () => setErrs("Gagal memuat data absensi."),
      ),
    [],
  );
  // sinkronkan record alpha otomatis ke Firestore saat sesi sudah tutup (>60 mnt / manual)
  useEffect(() => {
    if (!db || !sesiLoaded || !anggotaLoaded || !absLoaded || !anggota.length) {
      return;
    }

    const existingKeys = new Set(absAll.map((r) => `${r.sesiId}_${r.email}`));
    const pending: { key: string; s: Sesi; a: Anggota }[] = [];

    for (const s of sesi) {
      if (!isSesiTutup(s, sekarang)) continue;
      for (const a of anggota) {
        if (sebelumAnggotaGabung(a, s)) continue;
        const key = `${s.id}_${a.email}`;
        if (existingKeys.has(key) || syncingAlphaRef.current.has(key)) continue;
        syncingAlphaRef.current.add(key);
        pending.push({ key, s, a });
      }
    }

    if (!pending.length) return;

    let cancelled = false;
    (async () => {
      try {
        for (let i = 0; i < pending.length; i += 400) {
          if (cancelled) return;
          const chunk = pending.slice(i, i + 400);
          const batch = writeBatch(db!);
          for (const { key, s, a } of chunk) {
            batch.set(doc(db!, "absensi", key), {
              sesiId: s.id,
              email: a.email,
              nama: a.nama,
              status: "alpha",
              masukJam: null,
              autoAlpha: true,
            });
          }
          await batch.commit();
        }
      } catch {
        for (const { key } of pending) {
          syncingAlphaRef.current.delete(key);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [sesi, anggota, absAll, sesiLoaded, anggotaLoaded, absLoaded, sekarang]);

  const absSesi = useMemo(
    () => absAll.filter((r) => r.sesiId === pilih),
    [absAll, pilih],
  );

  // begitu rekap dibuka, langsung scroll ke panelnya
  useEffect(() => {
    if (!pilih) return;
    const t = setTimeout(() => {
      document
        .getElementById(`rekap-${pilih}`)
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 60);
    return () => clearTimeout(t);
  }, [pilih]);

  const sesiById = useMemo(
    () => Object.fromEntries(sesi.map((s) => [s.id, s])),
    [sesi],
  );

  const perAnggota = useMemo(() => {
    const map = new Map<
      string,
      { nama: string; hadir: number; telat: number; ijin: number; alpha: number; sp: string }
    >();
    const anggotaSejak = new Map<string, number>();
    for (const a of anggota) {
      map.set(a.email, { nama: a.nama, hadir: 0, telat: 0, ijin: 0, alpha: 0, sp: "-" });
      if (a.createdAt?.seconds) anggotaSejak.set(a.email, a.createdAt.seconds);
    }

    // hitung dari record eksplisit milik anggota aktif saja (abaikan record yatim / sesi terhapus)
    const hadirPerEmail = new Map<string, Set<string>>();
    for (const r of absAll) {
      if (!sesiById[r.sesiId]) continue;
      const baris = map.get(r.email);
      if (!baris) continue;
      if (r.status === "hadir") baris.hadir++;
      else if (r.status === "telat") baris.telat++;
      else if (r.status === "ijin") baris.ijin++;
      else if (r.status === "alpha") baris.alpha++;
      map.set(r.email, baris);
      if (!hadirPerEmail.has(r.email)) hadirPerEmail.set(r.email, new Set());
      hadirPerEmail.get(r.email)!.add(r.sesiId);
    }

    // auto-alpha: sesi tutup (manual maupun otomatis 60 menit) tanpa record = alpha
    const tutupSesi = sesi.filter((s) => isSesiTutup(s, sekarang));
    for (const [email, baris] of map) {
      const punya = hadirPerEmail.get(email) ?? new Set<string>();
      const sejakSec = anggotaSejak.get(email) ?? 0;
      let auto = 0;
      for (const s of tutupSesi) {
        if (punya.has(s.id)) continue;
        const mulaiSec = s.mulai?.seconds ?? 0;
        if (sejakSec && mulaiSec && mulaiSec < sejakSec) continue;
        auto++;
      }
      baris.alpha += auto;
      baris.sp = spDariAlpha(baris.alpha);
    }

    return [...map.entries()].sort(
      (a, b) =>
        b[1].alpha - a[1].alpha || // SP paling tinggi di atas biar kepantau
        b[1].hadir + b[1].telat - (a[1].hadir + a[1].telat) ||
        a[1].nama.localeCompare(b[1].nama),
    );
  }, [anggota, absAll, sesi, sesiById, sekarang]);

  async function tambahSesiManual(e: FormEvent) {
    e.preventDefault();
    setFormErr("");
    if (!sJudul.trim()) {
      setFormErr("Isi judul sesi absen terlebih dahulu.");
      return;
    }
    if (!sWaktu) {
      setFormErr("Pilih tanggal & jam mulai sesi terlebih dahulu.");
      return;
    }
    try {
      await addDoc(collection(db!, "sesi"), {
        judul: sJudul.trim(),
        mulai: Timestamp.fromDate(new Date(sWaktu)),
        status: "buka",
      });
      setSJudul("");
      setSWaktu("");
    } catch {
      setFormErr("Gagal tambah sesi.");
    }
  }

  async function toggleSesi(s: Sesi) {
    const sekarangKlik = new Date();
    const sedangTutup = isSesiTutup(s, sekarangKlik);
    const batas = batasTutupOtomatis(s.mulai);
    const lewatBatas = batas !== null && sekarangKlik.getTime() > batas;

    try {
      if (sedangTutup) {
        const autoDocs = absAll.filter(
          (r) => r.sesiId === s.id && r.autoAlpha === true,
        );
        for (let i = 0; i < autoDocs.length; i += 400) {
          const batch = writeBatch(db!);
          for (const r of autoDocs.slice(i, i + 400)) {
            syncingAlphaRef.current.delete(`${s.id}_${r.email}`);
            batch.delete(doc(db!, "absensi", r.id));
          }
          await batch.commit();
        }
        await updateDoc(doc(db!, "sesi", s.id), {
          status: "buka",
          bukaManual: lewatBatas ? true : deleteField(),
        });
      } else {
        await updateDoc(doc(db!, "sesi", s.id), {
          status: "tutup",
          bukaManual: deleteField(),
        });
      }
    } catch {
      setErrs("Gagal ubah status sesi.");
    }
  }

  function hapusSesi(s: Sesi) {
    if (deletingSesiId) return;
    setConfirmTarget({
      title: "Hapus sesi absen?",
      description: `Sesi "${s.judul}" akan dihapus. Data absennya tetap tersimpan di arsip.`,
      confirmLabel: "Hapus",
      onConfirm: async () => {
        setDeletingSesiId(s.id);
        setErrs("");
        try {
          await deleteDoc(doc(db!, "sesi", s.id));
          if (pilih === s.id) setPilih("");
        } catch {
          setErrs("Gagal menghapus sesi.");
        } finally {
          setDeletingSesiId(null);
        }
      },
    });
  }

  async function setAbsen(
    sesiId: string,
    a: Anggota,
    status: AbsenRecord["status"],
  ) {
    const id = `${sesiId}_${a.email}`;
    const sudah = absSesi.find((r) => r.id === id);
    try {
      await setDoc(
        doc(db!, "absensi", id),
        {
          sesiId,
          email: a.email,
          nama: a.nama,
          status,
          masukJam: sudah?.masukJam ?? null,
          autoAlpha: deleteField(),
          ...(status !== "ijin"
            ? { alasan: deleteField(), fotoBukti: deleteField() }
            : {}),
        },
        { merge: true },
      );
    } catch {
      setErrs("Gagal mengubah status absen.");
    }
  }

  function exportSesi() {
    if (!pilih) return setErrs("Pilih dulu sesinya.");
    const s = sesiById[pilih];
    const sesiSudahTutup = s ? isSesiTutup(s, sekarang) : false;
    const rows: (string | number)[][] = [["nama", "email", "status", "masuk", "alasan", "foto_bukti"]];
    for (const a of anggota) {
      const r = absSesi.find((x) => x.email === a.email);
      const belumGabung = !r && !!s && sebelumAnggotaGabung(a, s);
      const statusText = r
        ? STATUS_LABEL[r.status] ?? r.status
        : belumGabung
          ? "Belum gabung"
          : sesiSudahTutup
            ? "Alpha"
            : "BELUM ABSEN";
      rows.push([
        a.nama,
        a.email,
        statusText,
        r?.masukJam ? fmtJam(r.masukJam) : "-",
        r?.alasan ?? "",
        r?.fotoBukti ? "Ada" : "-",
      ]);
    }
    csvUnduh(`absen-${(s?.judul ?? "sesi").replace(/\s+/g, "-")}.csv`, rows);
  }

  function exportRekap() {
    const rows: (string | number)[][] = [["nama", "email", "hadir", "telat", "ijin", "alpha", "sp"]];
    for (const [email, x] of perAnggota) {
      rows.push([x.nama, email, x.hadir, x.telat, x.ijin, x.alpha, x.sp]);
    }
    csvUnduh("rekap-kehadiran.csv", rows);
  }

  const absSesiMap = useMemo(
    () => Object.fromEntries(absSesi.map((r) => [r.email, r])),
    [absSesi],
  );

  const sesiBuka = useMemo(
    () => sesi.filter((s) => !isSesiTutup(s, sekarang)),
    [sesi, sekarang],
  );
  const sesiTutup = useMemo(
    () => sesi.filter((s) => isSesiTutup(s, sekarang)),
    [sesi, sekarang],
  );

  // panel rekap satu sesi: tampil tepat di bawah sesi yang diklik
  function renderRekap(s: Sesi) {
    const sesiSudahTutup = isSesiTutup(s, sekarang);
    const jml = { hadir: 0, telat: 0, ijin: 0, alpha: 0 };
    let belum = 0;
    for (const a of anggota) {
      const r = absSesiMap[a.email];
      if (r) {
        if (r.status in jml) jml[r.status as keyof typeof jml]++;
      } else if (!sebelumAnggotaGabung(a, s)) {
        if (sesiSudahTutup) jml.alpha++;
        else belum++;
      }
    }

    return (
      <div
        id={`rekap-${s.id}`}
        style={{
          border: "1px solid var(--color-light)",
          borderLeft: "4px solid var(--color-blue-3)",
          borderRadius: 16,
          padding: 16,
          margin: "4px 0 12px",
          background: "#fff",
          scrollMarginTop: 80,
        }}
      >
        <div className="adm-row adm-between">
          <div style={{ minWidth: 0 }}>
            <h3 className="adm-cardtitle" style={{ margin: 0 }}>
              Rekap: {s.judul}
            </h3>
            <small style={{ color: "var(--color-grey-3)" }}>
              Hadir {jml.hadir} · Telat {jml.telat} · Ijin {jml.ijin} · Alpha{" "}
              {jml.alpha}
              {!sesiSudahTutup ? ` · Belum ${belum}` : ""}
            </small>
          </div>
          <div className="adm-row">
            <button className="adm-btn small" onClick={exportSesi}>
              Export CSV
            </button>
            <button className="adm-btn small ghost" onClick={() => setPilih("")}>
              Sembunyikan
            </button>
          </div>
        </div>
        <div className="adm-rekap" style={{ overflowX: "auto", marginTop: 12 }}>
          <table>
            <thead>
              <tr>
                <th>Nama</th>
                <th>Status</th>
                <th>Masuk</th>
                <th>Ubah</th>
              </tr>
            </thead>
            <tbody>
              {anggota.map((a) => {
                const r = absSesiMap[a.email];
                const belumGabung = !r && sebelumAnggotaGabung(a, s);
                const autoAlpha = !r && sesiSudahTutup && !belumGabung;
                const statusTampil = r ? r.status : autoAlpha ? "alpha" : null;
                return (
                  <tr key={a.email} className={statusTampil ? "" : "belum"}>
                    <td>
                      {a.nama}
                      {r?.autoAlpha || autoAlpha ? (
                        <em className="adm-note"> (otomatis)</em>
                      ) : r && !r.masukJam ? (
                        <em className="adm-note"> (manual)</em>
                      ) : null}
                      {r?.alasan ? (
                        <div className="adm-alasan">Izin: {r.alasan}</div>
                      ) : null}
                      {r?.fotoBukti ? (
                        <button
                          type="button"
                          className="adm-foto-btn"
                          onClick={() =>
                            setFotoModal({
                              src: r.fotoBukti!,
                              judul: `${a.nama} · ${s.judul}`,
                              alasan: r.alasan,
                            })
                          }
                        >
                          Lihat foto bukti
                        </button>
                      ) : null}
                    </td>
                    <td>
                      <span
                        className={`adm-badge ${
                          statusTampil === "hadir"
                            ? "aktif"
                            : statusTampil === "telat"
                              ? "telat"
                              : statusTampil === "alpha"
                                ? "alpha"
                                : statusTampil
                                  ? "draft"
                                  : ""
                        }`}
                      >
                        {statusTampil
                          ? STATUS_LABEL[statusTampil] ?? statusTampil
                          : belumGabung
                            ? "belum gabung"
                            : "belum"}
                      </span>
                    </td>
                    <td>{r?.masukJam ? fmtJam(r.masukJam) : "-"}</td>
                    <td>
                      <select
                        className={`adm-in adm-in-sm adm-select--${statusTampil ?? "empty"}`}
                        value={statusTampil ?? ""}
                        onChange={(e) => {
                          const v = e.target.value as AbsenRecord["status"];
                          if (v) setAbsen(s.id, a, v);
                        }}
                      >
                        <option value="" disabled>
                          Ubah…
                        </option>
                        {Object.entries(STATUS_LABEL).map(([k, label]) => (
                          <option key={k} value={k}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {!anggota.length && (
            <p className="adm-note">Tambahkan anggota dulu di tab Anggota.</p>
          )}
        </div>
      </div>
    );
  }

  return (
    <>
      {/* ---------- DAFTAR SESI AKTIF ---------- */}
      <form onSubmit={tambahSesiManual} className="adm-card">
        <h2 className="adm-cardtitle">Sesi Absen</h2>
        <p className="adm-cardsubtitle">
          Sesi berstatus <b>buka</b> muncul di /absen: izin bisa diajukan
          sebelum maupun saat sesi, check-in terbuka mulai jam <b>Mulai</b>{" "}
          (0-{ABS_GRACE_MIN} mnt Hadir, {ABS_GRACE_MIN}-{ABS_AUTO_TUTUP_MIN} mnt
          Telat), dan otomatis tutup setelah {ABS_AUTO_TUTUP_MIN} menit (tetap
          bisa dibuka manual oleh admin).
        </p>
        <div className="adm-grid">
          <div className="adm-field">
            <label htmlFor="absen-judul">Judul sesi sekali jalan</label>
            <input
              id="absen-judul"
              className="adm-in"
              value={sJudul}
              placeholder="Kerja Bakti"
              onChange={(e) => {
                setSJudul(e.target.value);
                if (formErr) setFormErr("");
              }}
            />
          </div>
          <div className="adm-field">
            <label htmlFor="absen-mulai">Mulai (WIB · 24 jam)</label>
            <DateTimeIndo
              id="absen-mulai"
              value={sWaktu}
              onChange={(v) => {
                setSWaktu(v);
                if (formErr) setFormErr("");
              }}
              placeholder="Pilih tanggal & jam mulai"
            />
          </div>
        </div>
        {formErr && <p className="adm-err" style={{ margin: 0 }}>{formErr}</p>}
        <div className="adm-row">
          <button className="adm-btn" type="submit">
            + Sesi manual
          </button>
        </div>
      </form>

      <div className="adm-list" style={{ marginBottom: 28 }}>
        {sesiBuka.slice(0, 30).map((s) => {
          const aktif = pilih === s.id;
          const batasTutupMs = batasTutupOtomatis(s.mulai);
          return (
            <Fragment key={s.id}>
            <div className={`adm-item${aktif ? " on" : ""}`}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <strong>{s.judul}</strong>
                  <span className="adm-badge aktif">buka</span>
                  {s.bukaManual && <span className="adm-badge rampung">buka manual</span>}
                  {aktif && <span className="adm-badge" style={{ background: "var(--color-blue-3)", color: "#fff" }}>rekap</span>}
                </div>
                <small>
                  {fmtJam(s.mulai)}
                  {s.bukaManual
                    ? ` · dibuka manual (lewat batas ${ABS_AUTO_TUTUP_MIN} mnt)`
                    : batasTutupMs !== null
                      ? ` · tutup otomatis ${fmtJamMenit(batasTutupMs)}`
                      : ""}
                </small>
              </div>
              <div className="adm-row adm-item-actions">
                <button className="adm-btn small ghost" onClick={() => toggleSesi(s)}>
                  Tutup
                </button>
                <button
                  className={`adm-btn small ${aktif ? "" : "ghost"}`}
                  onClick={() => setPilih(aktif ? "" : s.id)}
                >
                  {aktif ? "Sembunyikan" : "Lihat rekap"}
                </button>
                <button
                  className="adm-btn small danger"
                  disabled={!!confirmTarget || deletingSesiId === s.id}
                  onClick={() => hapusSesi(s)}
                  aria-label="Hapus sesi"
                >
                  ✕
                </button>
              </div>
            </div>
            {aktif && renderRekap(s)}
            </Fragment>
          );
        })}
        {!sesiBuka.length && (
          <div
            style={{
              background: "var(--color-grey-5)",
              border: "1px dashed var(--color-light)",
              borderRadius: 16,
              padding: "20px 16px",
              textAlign: "center",
            }}
          >
            <div style={{ fontWeight: 700, color: "var(--color-blue-1)", fontSize: 14 }}>Belum ada sesi aktif</div>
            <div style={{ fontSize: 12, color: "var(--color-grey-3)", marginTop: 4 }}>Buat sesi baru di atas. Riwayat sesi tutup ada di bawah.</div>
          </div>
        )}
      </div>

      {/* ---------- REKAP PER ANGGOTA ---------- */}
      <div className="adm-card">
        <div className="adm-row adm-between">
          <h2 className="adm-cardtitle">Rekap Kehadiran (semua sesi)</h2>
          <button className="adm-btn small" onClick={exportRekap}>
            Export CSV
          </button>
        </div>
        <p className="adm-cardsubtitle">
          Alpha dihitung otomatis untuk sesi <b>tutup</b> tanpa absen · SP 1 di 3× alpha, SP 2 di 6×, SP 3 di ≥9×
        </p>
        <div className="adm-rekap">
          <table>
            <thead>
              <tr>
                <th>Anggota</th>
                <th>Hadir</th>
                <th>Telat</th>
                <th>Ijin</th>
                <th>Alpha</th>
                <th>SP</th>
              </tr>
            </thead>
            <tbody>
              {perAnggota.map(([email, x]) => (
                <tr key={email} className={x.sp !== "-" ? "row-sp" : ""}>
                  <td>
                    <div>{x.nama}</div>
                    <small
                      style={{
                        color: "var(--color-grey-3)",
                        fontWeight: 400,
                        fontSize: 11,
                      }}
                    >
                      {email}
                    </small>
                  </td>
                  <td>{x.hadir}</td>
                  <td>{x.telat}</td>
                  <td>{x.ijin}</td>
                  <td>
                    <span className={`adm-badge ${x.alpha >= 3 ? "draft" : ""}`} style={x.alpha >= 3 ? { background: "#fee2e2", color: "#991b1b", border: "1px solid #fecaca" } : undefined}>
                      {x.alpha}
                    </span>
                  </td>
                  <td>
                    <span
                      className={`adm-badge ${x.sp === "-" ? "draft" : x.sp === "SP 1" ? "aktif" : x.sp === "SP 2" ? "telat" : "draft"}`}
                      style={
                        x.sp === "SP 3"
                          ? { background: "#991b1b", color: "#fff" }
                          : x.sp === "SP 2"
                            ? { background: "#fee2e2", color: "#991b1b", border: "1px solid #fecaca" }
                            : x.sp === "SP 1"
                              ? { background: "#fef3c7", color: "#92400e", border: "1px solid #fde68a" }
                              : undefined
                      }
                    >
                      {x.sp}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!perAnggota.length && (
            <p className="adm-note">Belum ada anggota.</p>
          )}
        </div>
        {errs && <p className="adm-err">{errs}</p>}
      </div>

      {/* ---------- RIWAYAT RAPAT: SESI DITUTUP ---------- */}
      <div className="adm-card">
        <h2 className="adm-cardtitle">Riwayat Rapat: Sesi Ditutup</h2>
        <p className="adm-cardsubtitle">
          Arsip sesi yang sudah ditutup (manual maupun otomatis setelah{" "}
          {ABS_AUTO_TUTUP_MIN} menit). Tetap bisa lihat rekap atau buka manual
          jika perlu.
        </p>
        <div className="adm-list" style={{ marginTop: 16 }}>
          {sesiTutup.slice(0, 50).map((s) => {
            const aktif = pilih === s.id;
            const autoTutup = isSesiAutoTutup(s, sekarang);
            return (
              <Fragment key={s.id}>
              <div className={`adm-item${aktif ? " on" : ""}`} style={{ opacity: aktif ? 1 : 0.92 }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <strong>{s.judul}</strong>
                    <span className="adm-badge draft">
                      {autoTutup ? "tutup otomatis" : "tutup"}
                    </span>
                    {aktif && <span className="adm-badge" style={{ background: "var(--color-blue-3)", color: "#fff" }}>rekap</span>}
                  </div>
                  <small>{fmtJam(s.mulai)}</small>
                </div>
                <div className="adm-row adm-item-actions">
                  <button className="adm-btn small ghost" onClick={() => toggleSesi(s)}>
                    {autoTutup ? "Buka manual" : "Buka lagi"}
                  </button>
                  <button
                    className={`adm-btn small ${aktif ? "" : "ghost"}`}
                    onClick={() => setPilih(aktif ? "" : s.id)}
                  >
                    {aktif ? "Sembunyikan" : "Lihat rekap"}
                  </button>
                  <button
                    className="adm-btn small danger"
                    disabled={!!confirmTarget || deletingSesiId === s.id}
                    onClick={() => hapusSesi(s)}
                    aria-label="Hapus sesi"
                  >
                    ✕
                  </button>
                </div>
              </div>
              {aktif && renderRekap(s)}
              </Fragment>
            );
          })}
          {!sesiTutup.length && <p className="adm-note">Belum ada riwayat. Sesi yang ditutup akan muncul di sini.</p>}
        </div>
      </div>
      <FotoBuktiModal preview={fotoModal} onClose={() => setFotoModal(null)} />
      <ConfirmHapusModal
        target={confirmTarget}
        onClose={() => setConfirmTarget(null)}
      />
    </>
  );
}