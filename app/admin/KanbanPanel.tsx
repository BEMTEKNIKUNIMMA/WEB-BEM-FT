"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { ChevronDown, Plus, RotateCcw, X } from "lucide-react";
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
  ConfirmHapusModal,
  type ConfirmHapusTarget,
} from "@/app/components/ConfirmHapusModal";
import {
  DEFAULT_KANBAN_SIE,
  ekstrakNamaAnggotaAktif,
  idBoardTertua,
  normalisasiSieKoor,
  normalisasiSieMembers,
  sieColor,
  statusDeadlineTask,
  syncPicAnggotaFromDb,
  tugasMilikBoard,
  urutkanBoardTerbaru,
  type KanbanBoard,
  type KanbanTask,
} from "@/lib/kanban";
import { exportKanbanExcel } from "@/lib/kanbanExport";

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
  const [allTasks, setAllTasks] = useState<KanbanTask[]>([]);

  const [editId, setEditId] = useState("");
  const [judul, setJudul] = useState("");
  const [sieList, setSieList] = useState<string[]>([...DEFAULT_KANBAN_SIE]);
  const [newSieInput, setNewSieInput] = useState("");
  const [sieBulkOpen, setSieBulkOpen] = useState(false);
  const [sieBulkDraft, setSieBulkDraft] = useState("");
  const [sieAssignOpen, setSieAssignOpen] = useState(false);
  const [sieMembers, setSieMembers] = useState<Record<string, string[]>>({});
  const [sieKoor, setSieKoor] = useState<Record<string, string>>({});
  const [aktif, setAktif] = useState(true);

  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [info, setInfo] = useState("");
  const [copiedId, setCopiedId] = useState("");
  const [exportBusy, setExportBusy] = useState(false);
  const [exportErr, setExportErr] = useState("");
  const [exportInfo, setExportInfo] = useState("");
  const exportBusyRef = useRef(false);
  const [confirmTarget, setConfirmTarget] = useState<ConfirmHapusTarget | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const autoEditedBoardRef = useRef(false);

  function loadBoardToForm(b: KanbanBoard) {
    setEditId(b.id);
    setJudul(b.judul);
    setSieList(b.sieList.length ? [...b.sieList] : [...DEFAULT_KANBAN_SIE]);
    setNewSieInput("");
    setSieBulkOpen(false);
    setSieBulkDraft("");
    setSieAssignOpen(true);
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
        const list: KanbanBoard[] = urutkanBoardTerbaru(
          snap.docs.map((d) => {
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
          }),
        );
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
        setAllTasks(
          snap.docs.map((d) => {
            const data = d.data();
            return {
              id: d.id,
              boardId: typeof data.boardId === "string" ? data.boardId : "",
              judul: (data.judul as string) ?? "(tanpa judul)",
              sie: (data.sie as string) ?? "",
              catatan: (data.catatan as string) ?? "",
              foto: (data.foto as string) ?? "",
              dokumen: (data.dokumen as string) ?? "",
              dokumenNama: (data.dokumenNama as string) ?? "",
              pic: (data.pic as string) ?? "",
              deadline: (data.deadline as string) ?? "",
              status: data.status === "done" ? "done" : "todo",
              createdBy: (data.createdBy as string) ?? "",
              updatedBy: (data.updatedBy as string) ?? "",
              createdAt: (data.createdAt as Timestamp | undefined) ?? null,
              updatedAt: (data.updatedAt as Timestamp | undefined) ?? null,
            };
          }),
        );
      },
      () => undefined,
    );
  }, []);

  const totalByBoard = useMemo(() => {
    const now = new Date();
    const oldestBoardId = idBoardTertua(boards);
    const counts: Record<string, { todo: number; done: number; urgent: number }> = {};
    for (const b of boards) {
      counts[b.id] = { todo: 0, done: 0, urgent: 0 };
    }
    for (const t of allTasks) {
      const targetId =
        t.boardId && counts[t.boardId]
          ? t.boardId
          : oldestBoardId && tugasMilikBoard(t.boardId, oldestBoardId, oldestBoardId)
            ? oldestBoardId
            : "";
      if (!targetId) continue;
      if (t.status === "done") counts[targetId].done++;
      else counts[targetId].todo++;

      const dl = statusDeadlineTask({ deadline: t.deadline, status: t.status }, now);
      if (dl && dl.level !== "normal") counts[targetId].urgent++;
    }
    return counts;
  }, [boards, allTasks]);
  const activeBoards = useMemo(() => boards.filter((b) => b.aktif), [boards]);
  const totalAssignedMembers = useMemo(
    () =>
      sieList.reduce((acc, sie) => acc + (sieMembers[sie]?.length ?? 0), 0),
    [sieList, sieMembers],
  );
  const totalAssignedKoor = useMemo(
    () => sieList.filter((sie) => Boolean(sieKoor[sie])).length,
    [sieList, sieKoor],
  );

  function addSieFromInput() {
    const candidates = parseSieText(newSieInput);
    if (!candidates.length) return;
    setErr("");
    setSieList((prev) => {
      const existingLower = new Set(prev.map((s) => s.toLowerCase()));
      const additions = candidates.filter((c) => !existingLower.has(c.toLowerCase()));
      return additions.length ? [...prev, ...additions] : prev;
    });
    setNewSieInput("");
  }

  function removeSie(sie: string) {
    setSieList((prev) => prev.filter((s) => s !== sie));
    setSieMembers((prev) => {
      if (!(sie in prev)) return prev;
      const copy = { ...prev };
      delete copy[sie];
      return copy;
    });
    setSieKoor((prev) => {
      if (!(sie in prev)) return prev;
      const copy = { ...prev };
      delete copy[sie];
      return copy;
    });
  }

  function resetSieStandar() {
    const standar = [...DEFAULT_KANBAN_SIE];
    setSieList(standar);
    setSieBulkDraft(standar.join("\n"));
    setNewSieInput("");
    setSieMembers((prev) => normalisasiSieMembers(prev, standar));
    setSieKoor((prev) => normalisasiSieKoor(prev, standar));
  }

  function toggleSieBulk() {
    if (!sieBulkOpen) {
      setSieBulkDraft(sieList.join("\n"));
      setSieBulkOpen(true);
      return;
    }
    setSieMembers((m) => normalisasiSieMembers(m, sieList));
    setSieKoor((k) => normalisasiSieKoor(k, sieList));
    setSieBulkOpen(false);
  }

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
    setSieList([...DEFAULT_KANBAN_SIE]);
    setNewSieInput("");
    setSieBulkOpen(false);
    setSieBulkDraft("");
    setSieAssignOpen(false);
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
    const pendingSie = !sieBulkOpen ? parseSieText(newSieInput) : [];
    const cleanSieList = parseSieText([...sieList, ...pendingSie].join("\n"));
    const cleanMembers = normalisasiSieMembers(sieMembers, cleanSieList);
    const cleanKoor = normalisasiSieKoor(sieKoor, cleanSieList);
    if (!j) return setErr("Judul kegiatan / Kanban wajib diisi.");
    if (j.length > 120) return setErr("Judul maksimal 120 karakter.");
    if (!cleanSieList.length) return setErr("Minimal harus ada 1 sie / divisi.");

    setBusy(true);
    try {
      if (editId) {
        await updateDoc(doc(db, "kanban_boards", editId), {
          judul: j,
          sieList: cleanSieList,
          sieMembers: cleanMembers,
          sieKoor: cleanKoor,
          aktif,
        });
        setInfo("Papan Kanban diperbarui ✓");
      } else {
        await addDoc(collection(db, "kanban_boards"), {
          judul: j,
          sieList: cleanSieList,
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

  function hapus(b: KanbanBoard) {
    if (!db || deletingId) return;
    const database = db;
    setConfirmTarget({
      title: "Hapus papan Kanban?",
      description: `Papan Kanban "${b.judul}" akan dihapus. Tugas di dalamnya tidak ikut terhapus otomatis.`,
      confirmLabel: "Hapus",
      onConfirm: async () => {
        setDeletingId(b.id);
        setErr("");
        try {
          await deleteDoc(doc(database, "kanban_boards", b.id));
          if (editId === b.id) resetForm();
        } catch {
          setErr("Gagal menghapus papan Kanban.");
        } finally {
          setDeletingId(null);
        }
      },
    });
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

  async function handleExport(targetBoards: KanbanBoard[]) {
    if (exportBusyRef.current) return;
    setExportErr("");
    setExportInfo("");
    if (!targetBoards.length) {
      setExportErr("Tidak ada papan Kanban aktif untuk diekspor.");
      return;
    }
    exportBusyRef.current = true;
    setExportBusy(true);
    try {
      const namaFile = await exportKanbanExcel(targetBoards, boards, allTasks);
      setExportInfo(`File "${namaFile}" berhasil diunduh ✓`);
    } catch (e2) {
      setExportErr(
        e2 instanceof Error
          ? `Gagal export Excel: ${e2.message}`
          : "Gagal membuat file Excel.",
      );
    } finally {
      exportBusyRef.current = false;
      setExportBusy(false);
    }
  }

  return (
    <>
      <div className="adm-card">
        <div className="kb-admin-head">
          <div className="kb-admin-head-text">
            <h2 className="adm-cardtitle">
              {editId ? "Edit Papan Kanban" : "Buat Papan Kanban Kegiatan"}
            </h2>
            <p className="adm-cardsubtitle">
              Atur judul kegiatan, daftar sie, dan penugasan anggota. Anggota yang login dapat langsung mengisi tugas di{" "}
              <Link href="/kanban" style={{ color: "var(--color-blue-3)", fontWeight: 600 }}>
                /kanban
              </Link>
              .
            </p>
          </div>
          <Link href="/kanban" className="adm-btn small ghost kb-admin-open-btn">
            Buka /kanban
          </Link>
        </div>

        <form onSubmit={simpan} className="adm-col">
          <label>
            <span className="kb-admin-label-row">
              <span>Judul Kegiatan / Board</span>
              <span className="kb-admin-char-count">{judul.length}/120</span>
            </span>
            <input
              className="adm-in"
              required
              maxLength={120}
              placeholder="Mis. Makrab FT 2026 / LKMM TD / Raker BEM"
              value={judul}
              onChange={(e) => setJudul(e.target.value)}
            />
          </label>

          <div className="kb-admin-sie-box">
            <div className="kb-admin-sie-box-head">
              <div className="kb-admin-sie-box-title">
                <strong>Daftar Sie / Divisi</strong>
                <span className="adm-badge">{sieList.length} sie</span>
              </div>
              <div className="adm-row" style={{ gap: 6 }}>
                <button
                  type="button"
                  className="adm-btn small ghost"
                  onClick={toggleSieBulk}
                >
                  {sieBulkOpen ? "Tampilan chip" : "Edit teks"}
                </button>
                <button
                  type="button"
                  className="adm-btn small ghost"
                  onClick={resetSieStandar}
                  title="Kembalikan ke 8 sie standar"
                >
                  <RotateCcw size={13} aria-hidden="true" />
                  <span>Reset 8 Sie</span>
                </button>
              </div>
            </div>

            {sieBulkOpen ? (
              <label>
                <span className="adm-note">
                  Satu baris per sie (dipisahkan baris baru atau koma)
                </span>
                <textarea
                  className="adm-in"
                  rows={6}
                  value={sieBulkDraft}
                  onChange={(e) => {
                    const next = e.target.value;
                    setSieBulkDraft(next);
                    setSieList(parseSieText(next));
                  }}
                />
              </label>
            ) : (
              <>
                {sieList.length > 0 ? (
                  <div className="kb-admin-sie-chips" role="list" aria-label="Daftar sie">
                    {sieList.map((sie) => {
                      const c = sieColor(sie, sieList);
                      return (
                        <span
                          key={sie}
                          role="listitem"
                          className="kb-admin-sie-chip"
                          style={{
                            backgroundColor: c.bg,
                            borderColor: c.border,
                            color: c.text,
                          }}
                        >
                          <span>{sie}</span>
                          <button
                            type="button"
                            className="kb-admin-sie-chip-x"
                            aria-label={`Hapus ${sie}`}
                            onClick={() => removeSie(sie)}
                          >
                            <X size={12} aria-hidden="true" />
                          </button>
                        </span>
                      );
                    })}
                  </div>
                ) : (
                  <p className="adm-err">Minimal harus ada 1 sie / divisi.</p>
                )}

                <div className="kb-admin-sie-add">
                  <input
                    className="adm-in"
                    placeholder="Tambah sie baru (mis. Sie Publikasi)…"
                    aria-label="Tambah sie baru"
                    value={newSieInput}
                    onChange={(e) => setNewSieInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        addSieFromInput();
                      }
                    }}
                  />
                  <button
                    type="button"
                    className="adm-btn small ghost kb-admin-sie-add-btn"
                    disabled={!newSieInput.trim()}
                    onClick={addSieFromInput}
                  >
                    <Plus size={15} aria-hidden="true" />
                    <span>Tambah</span>
                  </button>
                </div>
              </>
            )}
          </div>

          {sieList.length > 0 && (
            <div className="kb-admin-sie-members">
              <button
                type="button"
                className="adm-import-toggle"
                aria-expanded={sieAssignOpen}
                onClick={() => setSieAssignOpen((v) => !v)}
              >
                <span className="kb-admin-sie-head">
                  <strong>Anggota &amp; Koor per Sie (opsional)</strong>
                  <small>
                    {totalAssignedMembers > 0 || totalAssignedKoor > 0
                      ? `${totalAssignedMembers} anggota · ${totalAssignedKoor} koor ditugaskan`
                      : "Klik untuk mengatur koordinator & anggota tiap sie"}
                  </small>
                </span>
                <ChevronDown
                  size={18}
                  className={`adm-import-chev ${sieAssignOpen ? "is-open" : ""}`}
                  aria-hidden="true"
                />
              </button>
              {sieAssignOpen && (
                <div className="kb-admin-sie-grid">
                  {sieList.map((sie) => {
                    const members = sieMembers[sie] ?? [];
                    const koor = sieKoor[sie] ?? "";
                    const available = anggotaNames.filter(
                      (n) => !members.some((m) => m.toLowerCase() === n.toLowerCase()),
                    );
                    const c = sieColor(sie, sieList);
                    return (
                      <div key={sie} className="kb-admin-sie-card">
                        <div className="kb-admin-sie-card-top">
                          <span className="kb-admin-sie-card-name">
                            <span
                              className="kb-admin-sie-dot"
                              style={{ backgroundColor: c.text }}
                              aria-hidden="true"
                            />
                            <strong>{sie}</strong>
                          </span>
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
                            {koor &&
                              !anggotaNames.includes(koor) &&
                              !members.some(
                                (m) => m.toLowerCase() === koor.toLowerCase(),
                              ) && <option value={koor}>{koor}</option>}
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
              )}
            </div>
          )}

          {err && <p className="adm-err">{err}</p>}
          {info && <p className="adm-note">{info}</p>}

          <div className="kb-admin-form-foot">
            <label className="adm-cek">
              <input
                type="checkbox"
                checked={aktif}
                onChange={(e) => setAktif(e.target.checked)}
              />{" "}
              Aktif (tampil di pilihan board /kanban)
            </label>
            <div className="adm-row">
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
              <button type="submit" className="adm-btn" disabled={busy}>
                {busy ? "Menyimpan…" : editId ? "Simpan Perubahan" : "Buat Papan Kanban"}
              </button>
            </div>
          </div>
        </form>
      </div>

      <div className="adm-card">
        <div className="adm-row adm-between">
          <div>
            <h2 className="adm-cardtitle">Daftar Papan Kanban</h2>
            <p className="adm-cardsubtitle">
              Ekspor ringkasan per sie &amp; daftar tugas ke Excel (.xlsx) untuk rapat atau arsip LPJ.
            </p>
          </div>
          <button
            type="button"
            className="adm-btn small"
            disabled={exportBusy || !activeBoards.length}
            onClick={() => void handleExport(activeBoards)}
          >
            {exportBusy ? "Menyiapkan…" : "Export Semua Papan Aktif (.xlsx)"}
          </button>
        </div>
        {exportErr && <p className="adm-err">{exportErr}</p>}
        {exportInfo && <p className="adm-note">{exportInfo}</p>}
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
                    disabled={exportBusy}
                    onClick={() => void handleExport([b])}
                  >
                    Export .xlsx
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
                    disabled={!!confirmTarget || deletingId === b.id}
                    onClick={() => hapus(b)}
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
      <ConfirmHapusModal
        target={confirmTarget}
        onClose={() => setConfirmTarget(null)}
      />
    </>
  );
}
