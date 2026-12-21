"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  serverTimestamp,
  updateDoc,
  type Timestamp,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import {
  DEFAULT_KANBAN_SIE,
  ekstrakNamaAnggotaAktif,
  normalisasiSieKoor,
  normalisasiSieMembers,
  statusDeadlineTask,
  syncPicAnggotaFromDb,
  type KanbanBoard,
  type KanbanStatus,
} from "@/lib/kanban";

const DEFAULT_SIE_TEXT = DEFAULT_KANBAN_SIE.join("\n");

function parseSieText(text: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of text.split(/\n|,/)) {
    const clean = raw.trim();
    if (!clean || seen.has(clean.toLowerCase())) continue;
    seen.add(clean.toLowerCase());
    out.push(clean);
  }
  return out;
}

export function KanbanPanel() {
  const [boards, setBoards] = useState<KanbanBoard[]>([]);
  const [anggotaNames, setAnggotaNames] = useState<string[]>([]);
  const [taskStats, setTaskStats] = useState<
    Record<string, { todo: number; done: number; urgent: number }>
  >({});

  const [editId, setEditId] = useState("");
  const [judul, setJudul] = useState("");
  const [sieText, setSieText] = useState(DEFAULT_SIE_TEXT);
  const [sieMembers, setSieMembers] = useState<Record<string, string[]>>({});
  const [sieKoor, setSieKoor] = useState<Record<string, string>>({});
  const [aktif, setAktif] = useState(true);

  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [info, setInfo] = useState("");
  const [copiedId, setCopiedId] = useState("");
  const autoEditedBoardRef = useRef(false);

  function loadBoardToForm(b: KanbanBoard) {
    setEditId(b.id);
    setJudul(b.judul);
    setSieText(b.sieList.join("\n"));
    setSieMembers(b.sieMembers);
    setSieKoor(b.sieKoor);
    setAktif(b.aktif);
    setErr("");
    setInfo("");
  }

  useEffect(() => {
    if (!db) return;
    return onSnapshot(
      collection(db, "kanban_boards"),
      (snap) => {
        const list: KanbanBoard[] = snap.docs
          .map((d) => {
            const data = d.data();
            const rawSie = Array.isArray(data.sieList)
              ? (data.sieList as unknown[]).filter((s): s is string => typeof s === "string" && !!s.trim())
              : [];
            const sieList = rawSie.length ? rawSie : [...DEFAULT_KANBAN_SIE];
            return {
              id: d.id,
              judul: (data.judul as string) ?? "(tanpa judul)",
              sieList,
              sieMembers: normalisasiSieMembers(data.sieMembers, sieList),
              sieKoor: normalisasiSieKoor(data.sieKoor, sieList),
              aktif: data.aktif !== false,
              createdAt: (data.createdAt as Timestamp | undefined) ?? null,
            };
          })
          .sort((a, b) => (b.createdAt?.seconds ?? 0) - (a.createdAt?.seconds ?? 0));
        setBoards(list);
        if (!autoEditedBoardRef.current && typeof window !== "undefined") {
          const targetBoardId = new URLSearchParams(window.location.search).get("board");
          const target = targetBoardId ? list.find((b) => b.id === targetBoardId) : undefined;
          if (target) {
            autoEditedBoardRef.current = true;
            loadBoardToForm(target);
          }
        }
      },
      () => setErr("Gagal memuat daftar papan Kanban."),
    );
  }, []);

  useEffect(() => {
    if (!db) return;
    return onSnapshot(
      collection(db, "anggota"),
      (snap) => {
        setAnggotaNames(ekstrakNamaAnggotaAktif(snap.docs.map((d) => d.data())));
      },
      () => undefined,
    );
  }, []);

  useEffect(() => {
    if (!db) return;
    return onSnapshot(
      collection(db, "kanban"),
      (snap) => {
        const now = new Date();
        const counts: Record<string, { todo: number; done: number; urgent: number }> = {};
        for (const d of snap.docs) {
          const data = d.data();
          const bId = (data.boardId as string) || "_default";
          const st: KanbanStatus = data.status === "done" ? "done" : "todo";
          const deadline = (data.deadline as string) ?? "";
          if (!counts[bId]) counts[bId] = { todo: 0, done: 0, urgent: 0 };
          if (st === "done") counts[bId].done++;
          else counts[bId].todo++;

          const dl = statusDeadlineTask({ deadline, status: st }, now);
          if (dl && dl.level !== "normal") counts[bId].urgent++;
        }
        setTaskStats(counts);
      },
      () => undefined,
    );
  }, []);

  const totalByBoard = useMemo(() => taskStats, [taskStats]);
  const parsedSieList = useMemo(() => parseSieText(sieText), [sieText]);

  function addSieMember(sie: string, nama: string) {
    const clean = nama.trim();
    if (!clean) return;
    setSieMembers((prev) => {
      const current = prev[sie] ?? [];
      if (current.some((m) => m.toLowerCase() === clean.toLowerCase())) return prev;
      return {
        ...prev,
        [sie]: [...current, clean].sort((a, b) => a.localeCompare(b, "id")),
      };
    });
  }

  function setKoorForSie(sie: string, nama: string) {
    const clean = nama.trim();
    setSieKoor((prev) => {
      if (!clean) {
        const copy = { ...prev };
        delete copy[sie];
        return copy;
      }
      return { ...prev, [sie]: clean };
    });
    if (clean) addSieMember(sie, clean);
  }

  function removeSieMember(sie: string, nama: string) {
    setSieMembers((prev) => {
      const next = (prev[sie] ?? []).filter((m) => m !== nama);
      if (!next.length) {
        const copy = { ...prev };
        delete copy[sie];
        return copy;
      }
      return { ...prev, [sie]: next };
    });
    setSieKoor((prev) => {
      if (prev[sie]?.toLowerCase() !== nama.toLowerCase()) return prev;
      const copy = { ...prev };
      delete copy[sie];
      return copy;
    });
  }

  function resetForm() {
    setEditId("");
    setJudul("");
    setSieText(DEFAULT_SIE_TEXT);
    setSieMembers({});
    setSieKoor({});
    setAktif(true);
    setErr("");
  }

  async function simpan(e: FormEvent) {
    e.preventDefault();
    if (!db) return;
    setErr("");
    setInfo("");

    const j = judul.trim();
    const sieList = parseSieText(sieText);
    const cleanMembers = normalisasiSieMembers(sieMembers, sieList);
    const cleanKoor = normalisasiSieKoor(sieKoor, sieList);
    if (!j) return setErr("Judul kegiatan / Kanban wajib diisi.");
    if (j.length > 120) return setErr("Judul maksimal 120 karakter.");
    if (!sieList.length) return setErr("Minimal harus ada 1 sie / divisi.");

    setBusy(true);
    try {
      if (editId) {
        await updateDoc(doc(db, "kanban_boards", editId), {
          judul: j,
          sieList,
          sieMembers: cleanMembers,
          sieKoor: cleanKoor,
          aktif,
        });
        setInfo("Papan Kanban diperbarui ✓");
      } else {
        await addDoc(collection(db, "kanban_boards"), {
          judul: j,
          sieList,
          sieMembers: cleanMembers,
          sieKoor: cleanKoor,
          aktif,
          createdAt: serverTimestamp(),
        });
        void syncPicAnggotaFromDb(db);
        setInfo("Papan Kanban baru dibuat ✓");
      }
      resetForm();
    } catch {
      setErr("Gagal menyimpan. Pastikan Firestore Rules untuk kanban_boards sudah dipublish.");
    } finally {
      setBusy(false);
    }
  }

  async function toggleAktif(b: KanbanBoard) {
    if (!db) return;
    setErr("");
    try {
      await updateDoc(doc(db, "kanban_boards", b.id), { aktif: !b.aktif });
    } catch {
      setErr("Gagal mengubah status papan Kanban.");
    }
  }

  async function hapus(b: KanbanBoard) {
    if (!db) return;
    if (!confirm(`Hapus papan Kanban "${b.judul}"? Tugas di dalamnya tidak ikut terhapus otomatis.`)) {
      return;
    }
    setErr("");
    try {
      await deleteDoc(doc(db, "kanban_boards", b.id));
      if (editId === b.id) resetForm();
    } catch {
      setErr("Gagal menghapus papan Kanban.");
    }
  }

  async function salinLink(id: string) {
    try {
      const url = `${window.location.origin}/kanban?board=${encodeURIComponent(id)}`;
      await navigator.clipboard.writeText(url);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? "" : prev)), 2000);
    } catch {
      setErr("Gagal menyalin link otomatis. Kamu bisa buka board lalu copy URL-nya.");
    }
  }

  return (
    <>
      <div className="adm-card">
        <div className="adm-row adm-between">
          <div>
            <h2 className="adm-cardtitle">
              {editId ? "Edit Papan Kanban" : "Buat Papan Kanban Kegiatan"}
            </h2>
            <p className="adm-cardsubtitle">
              Admin memberi judul kegiatan &amp; daftar sie; panitia bisa langsung buka dan isi di{" "}
              <Link href="/kanban" style={{ color: "var(--color-blue-3)", fontWeight: 600 }}>
                /kanban
              </Link>{" "}
              tanpa perlu login.
            </p>
          </div>
          <Link href="/kanban" className="adm-btn small ghost">
            Buka /kanban →
          </Link>
        </div>

        <form onSubmit={simpan} className="adm-col">
          <label>
            Judul Kegiatan / Board
            <input
              className="adm-in"
              required
              maxLength={120}
              placeholder="Mis. Makrab FT 2026 / LKMM TD / Raker BEM"
              value={judul}
              onChange={(e) => setJudul(e.target.value)}
            />
          </label>

          <label>
            Daftar Sie / Divisi (1 baris per sie, otomatis sudah terisi 8 sie standar)
            <textarea
              className="adm-in"
              rows={8}
              value={sieText}
              onChange={(e) => setSieText(e.target.value)}
            />
          </label>

          {parsedSieList.length > 0 && (
            <div className="kb-admin-sie-members">
              <div className="kb-admin-sie-head">
                <strong>Anggota &amp; Koor per Sie (opsional)</strong>
                <small>Tentukan koordinator dan anggota tiap sie agar tampil di papan /kanban.</small>
              </div>
              <div className="kb-admin-sie-grid">
                {parsedSieList.map((sie) => {
                  const members = sieMembers[sie] ?? [];
                  const koor = sieKoor[sie] ?? "";
                  const available = anggotaNames.filter(
                    (n) => !members.some((m) => m.toLowerCase() === n.toLowerCase()),
                  );
                  return (
                    <div key={sie} className="kb-admin-sie-card">
                      <div className="kb-admin-sie-card-top">
                        <strong>{sie}</strong>
                        <span>{members.length} anggota</span>
                      </div>
                      <label className="kb-admin-koor-field">
                        <span>Koor Sie</span>
                        <select
                          className="adm-in"
                          aria-label={`Pilih koor untuk ${sie}`}
                          value={koor}
                          onChange={(e) => setKoorForSie(sie, e.target.value)}
                        >
                          <option value="">(Belum ada koor)</option>
                          {koor && !anggotaNames.includes(koor) && (
                            <option value={koor}>{koor}</option>
                          )}
                          {members.length > 0 ? (
                            <>
                              <optgroup label={`Anggota ${sie}`}>
                                {members.map((nama) => (
                                  <option key={`koor-sie-${nama}`} value={nama}>
                                    {nama}
                                  </option>
                                ))}
                              </optgroup>
                              {available.length > 0 && (
                                <optgroup label="Anggota lainnya">
                                  {available.map((nama) => (
                                    <option key={`koor-other-${nama}`} value={nama}>
                                      {nama}
                                    </option>
                                  ))}
                                </optgroup>
                              )}
                            </>
                          ) : (
                            anggotaNames.map((nama) => (
                              <option key={`koor-${nama}`} value={nama}>
                                {nama}
                              </option>
                            ))
                          )}
                        </select>
                      </label>
                      <select
                        className="adm-in"
                        aria-label={`Tambah anggota untuk ${sie}`}
                        value=""
                        onChange={(e) => addSieMember(sie, e.target.value)}
                      >
                        <option value="">
                          {available.length
                            ? "+ Tambah anggota ke sie…"
                            : anggotaNames.length
                              ? "Semua anggota sudah dipilih"
                              : "Belum ada data anggota"}
                        </option>
                        {available.map((nama) => (
                          <option key={nama} value={nama}>
                            {nama}
                          </option>
                        ))}
                      </select>
                      {members.length > 0 ? (
                        <div className="kb-admin-member-pills">
                          {members.map((nama) => {
                            const isKoor = koor.toLowerCase() === nama.toLowerCase();
                            return (
                              <span
                                key={nama}
                                className={`kb-admin-member-pill ${isKoor ? "is-koor" : ""}`}
                              >
                                {isKoor && <span className="kb-koor-badge">Koor</span>}
                                <span>{nama}</span>
                                <button
                                  type="button"
                                  className="kb-admin-member-x"
                                  aria-label={`Hapus ${nama} dari ${sie}`}
                                  onClick={() => removeSieMember(sie, nama)}
                                >
                                  ×
                                </button>
                              </span>
                            );
                          })}
                        </div>
                      ) : (
                        <small className="kb-admin-sie-empty">Belum ada anggota dipilih.</small>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="adm-row" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
            <label className="adm-cek">
              <input
                type="checkbox"
                checked={aktif}
                onChange={(e) => setAktif(e.target.checked)}
              />{" "}
              Aktif (tampil di pilihan board /kanban)
            </label>
            <button
              type="button"
              className="adm-btn small ghost"
              onClick={() => setSieText(DEFAULT_SIE_TEXT)}
            >
              Reset ke 8 Sie Standar
            </button>
          </div>

          {err && <p className="adm-err">{err}</p>}
          {info && <p className="adm-note">{info}</p>}

          <div className="adm-row">
            <button type="submit" className="adm-btn" disabled={busy}>
              {busy ? "Menyimpan…" : editId ? "Simpan Perubahan" : "Buat Papan Kanban"}
            </button>
            {editId && (
              <button
                type="button"
                className="adm-btn ghost"
                disabled={busy}
                onClick={resetForm}
              >
                Batal
              </button>
            )}
          </div>
        </form>
      </div>

      <div className="adm-card">
        <h2 className="adm-cardtitle">Daftar Papan Kanban</h2>
        <div className="adm-list">
          {boards.map((b) => {
            const stat = totalByBoard[b.id] ?? { todo: 0, done: 0, urgent: 0 };
            const totalAnggotaSie = Object.values(b.sieMembers).reduce(
              (acc, arr) => acc + arr.length,
              0,
            );
            return (
              <div key={b.id} className="adm-item">
                <div style={{ minWidth: 0 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <strong>{b.judul}</strong>
                    <span className={`adm-badge ${b.aktif ? "aktif" : "draft"}`}>
                      {b.aktif ? "aktif" : "arsip"}
                    </span>
                    {stat.urgent > 0 && (
                      <span className="adm-badge telat">
                        {stat.urgent} deadline dekat/telat
                      </span>
                    )}
                  </div>
                  <small>
                    {b.sieList.length} sie
                    {totalAnggotaSie > 0 ? ` · ${totalAnggotaSie} penugasan anggota` : ""} · To Do{" "}
                    {stat.todo} · Selesai {stat.done}
                  </small>
                </div>
                <div className="adm-row" style={{ flexWrap: "wrap" }}>
                  <Link
                    href={`/kanban?board=${encodeURIComponent(b.id)}`}
                    className="adm-btn small ghost"
                  >
                    Buka
                  </Link>
                  <button
                    type="button"
                    className="adm-btn small ghost"
                    onClick={() => void salinLink(b.id)}
                  >
                    {copiedId === b.id ? "Link tersalin ✓" : "Salin Link"}
                  </button>
                  <button
                    type="button"
                    className="adm-btn small ghost"
                    onClick={() => {
                      loadBoardToForm(b);
                      window.scrollTo({ top: 0, behavior: "smooth" });
                    }}
                  >
                    Edit &amp; Anggota Sie
                  </button>
                  <button
                    type="button"
                    className="adm-btn small ghost"
                    onClick={() => void toggleAktif(b)}
                  >
                    {b.aktif ? "Arsipkan" : "Aktifkan"}
                  </button>
                  <button
                    type="button"
                    className="adm-btn small danger"
                    onClick={() => void hapus(b)}
                  >
                    Hapus
                  </button>
                </div>
              </div>
            );
          })}
          {!boards.length && (
            <p className="adm-note">
              Belum ada papan Kanban. Buat judul kegiatan di atas untuk mulai membagi tugas per sie.
            </p>
          )}
        </div>
      </div>
    </>
  );
}
