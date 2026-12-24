import {
  collection,
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  setDoc,
  updateDoc,
  type Firestore,
  type Timestamp,
} from "firebase/firestore";

export type KanbanStatus = "todo" | "done";

export const DEFAULT_KANBAN_SIE = [
  "Sie Acara & Korlap",
  "Sie Konsum",
  "Sie PDD",
  "Sie Humas",
  "Sie Perkap",
  "Sie KSK",
  "Sekretaris",
  "Bendahara",
] as const;

export type KanbanBoard = {
  id: string;
  judul: string;
  sieList: string[];
  sieMembers: Record<string, string[]>;
  sieKoor: Record<string, string>;
  aktif: boolean;
  createdAt: Timestamp | null;
};

export type KanbanTask = {
  id: string;
  boardId: string;
  judul: string;
  sie: string;
  catatan: string;
  foto: string;
  dokumen: string;
  dokumenNama: string;
  pic: string;
  deadline: string;
  status: KanbanStatus;
  createdBy: string;
  updatedBy: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
};

export const KANBAN_COLUMNS: {
  id: KanbanStatus;
  label: string;
  badgeClass: string;
  emptyText: string;
}[] = [
  {
    id: "todo",
    label: "To Do",
    badgeClass: "is-todo",
    emptyText: "Belum ada tugas di To Do.",
  },
  {
    id: "done",
    label: "Selesai",
    badgeClass: "is-done",
    emptyText: "Belum ada tugas yang selesai.",
  },
];

const SIE_COLOR_PALETTE = [
  { bg: "#ede9fe", border: "#ddd6fe", text: "#5b21b6" }, // ungu - acara/korlap
  { bg: "#fef3c7", border: "#fde68a", text: "#92400e" }, // amber - konsum
  { bg: "#fce7f3", border: "#fbcfe8", text: "#9d174d" }, // pink - pdd
  { bg: "#e0f2fe", border: "#bae6fd", text: "#075985" }, // biru - humas
  { bg: "#dcfce7", border: "#bbf7d0", text: "#166534" }, // hijau - perkap
  { bg: "#ffedd5", border: "#fed7aa", text: "#9a3412" }, // oranye - ksk
  { bg: "#f1f5f9", border: "#cbd5e1", text: "#334155" }, // slate - sekretaris
  { bg: "#ecfeff", border: "#a5f3fc", text: "#155e75" }, // cyan - bendahara
];

export function sieColor(sie: string, list: string[]): { bg: string; border: string; text: string } {
  const idx = list.indexOf(sie);
  if (idx >= 0) return SIE_COLOR_PALETTE[idx % SIE_COLOR_PALETTE.length];
  let hash = 0;
  for (let i = 0; i < sie.length; i++) {
    hash = (hash * 31 + sie.charCodeAt(i)) | 0;
  }
  return SIE_COLOR_PALETTE[Math.abs(hash) % SIE_COLOR_PALETTE.length];
}

/** Tugas dianggap mendekati deadline mulai H-1 (1 hari sebelum jatuh tempo) */
export const KANBAN_DEADLINE_SOON_DAYS = 1;

export type DeadlineLevel = "overdue" | "today" | "soon" | "normal";

export type DeadlineStatus = {
  level: DeadlineLevel;
  diffDays: number;
  shortLabel: string;
  detailLabel: string;
};

/** Format tanggal lokal YYYY-MM-DD */
export function localDateIso(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** Selisih hari (deadline - hari ini) berbasis tanggal lokal; null jika format tidak valid */
export function diffHariDeadline(
  deadlineIso: string,
  now: Date = new Date(),
): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(deadlineIso.trim());
  if (!match) return null;
  const [, y, m, d] = match.map(Number);
  const target = new Date(y, m - 1, d);
  if (
    target.getFullYear() !== y ||
    target.getMonth() !== m - 1 ||
    target.getDate() !== d
  ) {
    return null;
  }
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((target.getTime() - today.getTime()) / 86_400_000);
}

/** Klasifikasi urgensi deadline untuk tugas yang belum selesai */
export function statusDeadlineTask(
  task: Pick<KanbanTask, "deadline" | "status">,
  now: Date = new Date(),
): DeadlineStatus | null {
  if (task.status === "done" || !task.deadline) return null;
  const diffDays = diffHariDeadline(task.deadline, now);
  if (diffDays === null) return null;

  if (diffDays < 0) {
    const telat = Math.abs(diffDays);
    return {
      level: "overdue",
      diffDays,
      shortLabel: "Terlambat",
      detailLabel: `Terlambat ${telat} hari`,
    };
  }
  if (diffDays === 0) {
    return {
      level: "today",
      diffDays,
      shortLabel: "Hari ini",
      detailLabel: "Jatuh tempo hari ini",
    };
  }
  if (diffDays <= KANBAN_DEADLINE_SOON_DAYS) {
    return {
      level: "soon",
      diffDays,
      shortLabel: "Besok (H-1)",
      detailLabel: "Besok (H-1)",
    };
  }
  return {
    level: "normal",
    diffDays,
    shortLabel: "",
    detailLabel: "",
  };
}

/** Gabungkan beberapa daftar nama PIC secara unik (case-insensitive) dan urut abjad */
export function gabungNamaPic(...lists: string[][]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const list of lists) {
    for (const raw of list) {
      const nama = typeof raw === "string" ? raw.trim() : "";
      if (!nama) continue;
      const key = nama.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(nama);
    }
  }
  return out.sort((a, b) => a.localeCompare(b, "id"));
}

function sameStringArray(a: string[] | null, b: string[]): boolean {
  return !!a && a.length === b.length && a.every((val, idx) => val === b[idx]);
}

/** Ekstrak daftar nama anggota aktif unik dan urut abjad untuk pilihan PIC Kanban */
export function ekstrakNamaAnggotaAktif(
  items: { nama?: unknown; aktif?: unknown }[],
): string[] {
  const rawNames: string[] = [];
  for (const item of items) {
    if (item.aktif === false) continue;
    if (typeof item.nama === "string" && item.nama.trim()) {
      rawNames.push(item.nama);
    }
  }
  return gabungNamaPic(rawNames);
}

/** Sinkronkan daftar nama PIC anggota ke dokumen publik kanban_meta/pic (tanpa email) dan mirror ke kanban_boards */
export async function syncPicAnggotaNames(
  db: Firestore,
  names: string[],
): Promise<void> {
  const cleanNames = gabungNamaPic(names);
  try {
    const ref = doc(db, "kanban_meta", "pic");
    const existing = await getDoc(ref);
    const prev = existing.exists() && Array.isArray(existing.data().names)
      ? (existing.data().names as unknown[]).filter((x): x is string => typeof x === "string")
      : null;
    if (!sameStringArray(prev, cleanNames)) {
      await setDoc(ref, { names: cleanNames, updatedAt: serverTimestamp() });
    }
  } catch {
    // Abaikan jika rules kanban_meta belum dipublish atau offline
  }

  // Fallback mirror ke kanban_boards (sudah public-read & admin-write di Firestore Rules aktif)
  try {
    const boardsSnap = await getDocs(collection(db, "kanban_boards"));
    await Promise.all(
      boardsSnap.docs.map(async (d) => {
        const raw = d.data().picNames;
        const prev = Array.isArray(raw)
          ? raw.filter((x): x is string => typeof x === "string")
          : null;
        if (sameStringArray(prev, cleanNames)) return;
        await updateDoc(d.ref, { picNames: cleanNames });
      }),
    );
  } catch {
    // Abaikan jika gagal update mirror board
  }
}

/** Normalisasi peta anggota per sie dari Firestore atau state form */
export function normalisasiSieMembers(
  raw: unknown,
  allowedSie?: string[],
): Record<string, string[]> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const allowed = allowedSie ? new Set(allowedSie) : null;
  const out: Record<string, string[]> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const sie = k.trim();
    if (!sie) continue;
    if (allowed && !allowed.has(sie)) continue;
    if (!Array.isArray(v)) continue;
    const clean = gabungNamaPic(
      v.filter((x): x is string => typeof x === "string"),
    );
    if (clean.length) out[sie] = clean;
  }
  return out;
}

/** Normalisasi peta koordinator per sie dari Firestore atau state form */
export function normalisasiSieKoor(
  raw: unknown,
  allowedSie?: string[],
): Record<string, string> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const allowed = allowedSie ? new Set(allowedSie) : null;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const sie = k.trim();
    if (!sie) continue;
    if (allowed && !allowed.has(sie)) continue;
    const nama = typeof v === "string" ? v.trim() : "";
    if (nama) out[sie] = nama;
  }
  return out;
}

/** Baca koleksi anggota dan sinkronkan daftar nama PIC ke kanban_meta/pic */
export async function syncPicAnggotaFromDb(db: Firestore): Promise<void> {
  try {
    const snap = await getDocs(collection(db, "anggota"));
    const names = ekstrakNamaAnggotaAktif(snap.docs.map((d) => d.data()));
    await syncPicAnggotaNames(db, names);
  } catch {
    // Abaikan jika gagal membaca anggota
  }
}

function waktuBoardMs(board: Pick<KanbanBoard, "createdAt">): number {
  return board.createdAt ? board.createdAt.toMillis() : Number.MAX_SAFE_INTEGER;
}

/** Urutkan daftar papan Kanban dari terbaru ke terlama secara deterministik */
export function urutkanBoardTerbaru<T extends Pick<KanbanBoard, "id" | "createdAt">>(
  boards: T[],
): T[] {
  return [...boards].sort(
    (a, b) => waktuBoardMs(b) - waktuBoardMs(a) || a.id.localeCompare(b.id),
  );
}

/** ID board tertua dari seluruh daftar board (termasuk yang nonaktif) untuk fallback tugas lama tanpa boardId */
export function idBoardTertua(
  boards: Pick<KanbanBoard, "id" | "createdAt">[],
): string {
  if (!boards.length) return "";
  const sorted = [...boards].sort(
    (a, b) => waktuBoardMs(a) - waktuBoardMs(b) || a.id.localeCompare(b.id),
  );
  return sorted[0].id;
}

/** Cek apakah sebuah tugas milik board tertentu (tugas lama tanpa boardId hanya tampil di board tertua) */
export function tugasMilikBoard(
  taskBoardId: string,
  targetBoardId: string,
  oldestBoardId: string,
): boolean {
  if (targetBoardId === "_default") return true;
  if (taskBoardId === targetBoardId) return true;
  const tanpaBoardId = !taskBoardId || taskBoardId === "_default";
  return tanpaBoardId && !!oldestBoardId && targetBoardId === oldestBoardId;
}
