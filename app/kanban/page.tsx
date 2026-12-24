"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from "react";
import Link from "next/link";
import Image from "next/image";
import { useRouter } from "next/navigation";
import {
  Bell,
  CalendarCheck,
  ListChecks,
  LogOut,
  Menu,
  User as UserIcon,
  X,
} from "lucide-react";
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  updateDoc,
  type Timestamp,
} from "firebase/firestore";
import {
  onAuthStateChanged,
  signOut,
  type User,
} from "firebase/auth";
import { db } from "@/lib/firebase";
import { auth } from "@/lib/firebase-auth";
import { imageUrlTampil } from "@/lib/imageUrl";
import {
  ConfirmHapusModal,
  type ConfirmHapusTarget,
} from "@/app/components/ConfirmHapusModal";
import { PERIODE_AKTIF } from "@/lib/konfig";
import {
  DEFAULT_KANBAN_SIE,
  KANBAN_COLUMNS,
  gabungNamaPic,
  idBoardTertua,
  localDateIso,
  normalisasiSieKoor,
  normalisasiSieMembers,
  sieColor,
  statusDeadlineTask,
  tugasMilikBoard,
  urutkanBoardTerbaru,
  type DeadlineStatus,
  type KanbanBoard,
  type KanbanStatus,
  type KanbanTask,
} from "@/lib/kanban";

const FALLBACK_BOARD: KanbanBoard = {
  id: "_default",
  judul: "Papan Tugas Kepanitiaan",
  sieList: [...DEFAULT_KANBAN_SIE],
  sieMembers: {},
  sieKoor: {},
  aktif: true,
  createdAt: null,
};

type FormState = {
  judul: string;
  sie: string;
  catatan: string;
  foto: string;
  dokumen: string;
  dokumenNama: string;
  pic: string;
  deadline: string;
  status: KanbanStatus;
};

const COL_LABEL: Record<KanbanStatus, string> = {
  todo: "To Do",
  done: "Selesai",
};

const BROWSER_NOTIF_KEY = "kb-browser-notif-enabled";
const SENT_NOTIF_PREFIX = "kb-notif-sent-";

type UrgentItem = {
  task: KanbanTask;
  status: DeadlineStatus;
};

function readSentNotifSet(today: string): Set<string> {
  if (typeof window === "undefined") return new Set();
  try {
    const raw = localStorage.getItem(`${SENT_NOTIF_PREFIX}${today}`);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? new Set(arr.filter((x): x is string => typeof x === "string")) : new Set();
  } catch {
    return new Set();
  }
}

function saveSentNotifSet(today: string, sent: Set<string>) {
  if (typeof window === "undefined") return;
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (k && k.startsWith(SENT_NOTIF_PREFIX) && k !== `${SENT_NOTIF_PREFIX}${today}`) {
        localStorage.removeItem(k);
      }
    }
    localStorage.setItem(`${SENT_NOTIF_PREFIX}${today}`, JSON.stringify([...sent]));
  } catch {}
}

function formatDeadline(iso: string): string {
  if (!iso) return "";
  const [y, m, d] = iso.split("-").map(Number);
  if (!y || !m || !d) return iso;
  return new Date(y, m - 1, d).toLocaleDateString("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function sortTasks(a: KanbanTask, b: KanbanTask): number {
  if (a.deadline && b.deadline && a.deadline !== b.deadline) {
    return a.deadline.localeCompare(b.deadline);
  }
  if (a.deadline && !b.deadline) return -1;
  if (!a.deadline && b.deadline) return 1;
  return (b.createdAt?.seconds ?? 0) - (a.createdAt?.seconds ?? 0);
}

// Turunkan resolusi foto kamera HP supaya lolos batas 5 MB di endpoint upload.
async function kompresGambar(file: File): Promise<File> {
  if (!file.type.startsWith("image/") || file.type === "image/gif") return file;
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) return file;
  const skala = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  if (skala === 1 && file.size <= 4_000_000) {
    bitmap.close();
    return file;
  }
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * skala);
  canvas.height = Math.round(bitmap.height * skala);
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    bitmap.close();
    return file;
  }
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((r) =>
    canvas.toBlob(r, "image/jpeg", 0.85),
  );
  if (!blob) return file;
  return new File([blob], file.name.replace(/\.\w+$/, "") + ".jpg", {
    type: "image/jpeg",
  });
}

function namaBerkasDariUrl(url: string, fallback: string): string {
  try {
    const nama = decodeURIComponent(new URL(url).pathname.split("/").pop() ?? "");
    return nama || fallback;
  } catch {
    return fallback;
  }
}

async function unduhBerkas(url: string, nama: string) {
  try {
    const r = await fetch(url);
    if (!r.ok) throw new Error("Gagal mengunduh berkas.");
    const blob = await r.blob();
    const objectUrl = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = objectUrl;
    a.download = nama;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(objectUrl), 5000);
  } catch {
    window.open(url, "_blank", "noopener,noreferrer");
  }
}

function urlPreviewDokumen(url: string): string {
  return `https://docs.google.com/gview?embedded=true&url=${encodeURIComponent(url)}`;
}

export default function KanbanPage() {
  const router = useRouter();
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [member, setMember] = useState<{ nama: string; admin: boolean } | null | undefined>(undefined);

  const [boards, setBoards] = useState<KanbanBoard[]>([]);
  const [boardsLoaded, setBoardsLoaded] = useState(false);
  const [selectedBoardId, setSelectedBoardId] = useState<string>(() => {
    if (typeof window === "undefined") return "";
    try {
      return new URLSearchParams(window.location.search).get("board") ?? "";
    } catch {
      return "";
    }
  });

  const [tasks, setTasks] = useState<KanbanTask[]>([]);
  const [tasksLoaded, setTasksLoaded] = useState(false);
  const [err, setErr] = useState("");
  const [metaPicNames, setMetaPicNames] = useState<string[]>([]);
  const [boardPicNames, setBoardPicNames] = useState<string[]>([]);
  const [pengurusNames, setPengurusNames] = useState<string[]>([]);

  const [cari, setCari] = useState("");
  const [filterSie, setFilterSie] = useState("");
  const [filterMendesak, setFilterMendesak] = useState(false);

  const [sekarang, setSekarang] = useState(() => new Date());
  const [notifPanelOpen, setNotifPanelOpen] = useState(false);
  const [notifDismissed, setNotifDismissed] = useState(false);
  const [notifShowAll, setNotifShowAll] = useState(false);
  const [notifInfo, setNotifInfo] = useState("");
  const [notifPermission, setNotifPermission] = useState<
    NotificationPermission | "unsupported"
  >(() => {
    if (typeof window === "undefined" || !("Notification" in window)) return "unsupported";
    return Notification.permission;
  });
  const [notifEnabled, setNotifEnabled] = useState<boolean>(() => {
    if (typeof window === "undefined" || !("Notification" in window)) return false;
    try {
      const saved = localStorage.getItem(BROWSER_NOTIF_KEY);
      if (saved === "0") return false;
      if (saved === "1") return Notification.permission === "granted";
      return Notification.permission === "granted";
    } catch {
      return false;
    }
  });

  const [formOpen, setFormOpen] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const kameraRef = useRef<HTMLInputElement>(null);
  const galeriRef = useRef<HTMLInputElement>(null);
  const dokumenRef = useRef<HTMLInputElement>(null);
  const [uploadBusy, setUploadBusy] = useState(false);
  const [dokBusy, setDokBusy] = useState(false);
  const lightboxBodyRef = useRef<HTMLDivElement>(null);
  const [fotoLihat, setFotoLihat] = useState<{
    url: string;
    downloadUrl: string;
    judul: string;
  } | null>(null);
  const [fotoZoom, setFotoZoom] = useState(1);
  const [fotoBase, setFotoBase] = useState<{ w: number; h: number } | null>(null);
  const [dokLihat, setDokLihat] = useState<{ url: string; nama: string } | null>(null);
  const [form, setForm] = useState<FormState>({
    judul: "",
    sie: DEFAULT_KANBAN_SIE[0],
    catatan: "",
    foto: "",
    dokumen: "",
    dokumenNama: "",
    pic: "",
    deadline: "",
    status: "todo",
  });
  const [busy, setBusy] = useState(false);
  const [formErr, setFormErr] = useState("");
  const [confirmTarget, setConfirmTarget] = useState<ConfirmHapusTarget | null>(null);
  const [deletingTaskId, setDeletingTaskId] = useState<string | null>(null);

  const [dragId, setDragId] = useState<string | null>(null);
  const [dragOverCol, setDragOverCol] = useState<KanbanStatus | null>(null);
  const [membersOpenMobile, setMembersOpenMobile] = useState(false);
  const [navMenuOpen, setNavMenuOpen] = useState(false);
  const navWrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!navMenuOpen) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setNavMenuOpen(false);
    }
    function onPointerDown(e: MouseEvent) {
      if (navWrapRef.current && !navWrapRef.current.contains(e.target as Node)) {
        setNavMenuOpen(false);
      }
    }
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onPointerDown);
    };
  }, [navMenuOpen]);

  useEffect(() => {
    if (!db) return;
    return onSnapshot(
      collection(db, "kanban_boards"),
      (snap) => {
        const boardPics: string[] = [];
        const list: KanbanBoard[] = urutkanBoardTerbaru(
          snap.docs.map((d) => {
            const data = d.data();
            const rawSie = Array.isArray(data.sieList)
              ? (data.sieList as unknown[]).filter(
                  (s): s is string => typeof s === "string" && !!s.trim(),
                )
              : [];
            const boardSieList = rawSie.length ? rawSie : [...DEFAULT_KANBAN_SIE];
            if (Array.isArray(data.picNames)) {
              for (const n of data.picNames) {
                if (typeof n === "string" && n.trim()) boardPics.push(n.trim());
              }
            }
            return {
              id: d.id,
              judul: (data.judul as string) ?? "(tanpa judul)",
              sieList: boardSieList,
              sieMembers: normalisasiSieMembers(data.sieMembers, boardSieList),
              sieKoor: normalisasiSieKoor(data.sieKoor, boardSieList),
              aktif: data.aktif !== false,
              createdAt: (data.createdAt as Timestamp | undefined) ?? null,
            };
          }),
        );
        setBoards(list);
        setSelectedBoardId((prev) => {
          if (prev && list.some((b) => b.id === prev)) return prev;
          const firstActive = list.find((b) => b.aktif) ?? list[0];
          return firstActive?.id ?? "";
        });
        setBoardPicNames(boardPics);
        setBoardsLoaded(true);
      },
      () => {
        setBoardsLoaded(true);
      },
    );
  }, []);

  useEffect(() => {
    if (!db) return;
    return onSnapshot(
      collection(db, "kanban"),
      (snap) => {
        const list: KanbanTask[] = snap.docs.map((d) => {
          const data = d.data();
          const st = data.status;
          return {
            id: d.id,
            boardId: (data.boardId as string) ?? "",
            judul: (data.judul as string) ?? "(tanpa judul)",
            sie: (data.sie as string) ?? "",
            catatan: (data.catatan as string) ?? "",
            foto: (data.foto as string) ?? "",
            dokumen: (data.dokumen as string) ?? "",
            dokumenNama: (data.dokumenNama as string) ?? "",
            pic: (data.pic as string) ?? "",
            deadline: (data.deadline as string) ?? "",
            status: st === "done" ? "done" : "todo",
            createdBy: (data.createdBy as string) ?? "",
            updatedBy: (data.updatedBy as string) ?? "",
            createdAt: (data.createdAt as Timestamp | undefined) ?? null,
            updatedAt: (data.updatedAt as Timestamp | undefined) ?? null,
          };
        });
        setTasks(list);
        setTasksLoaded(true);
        setErr("");
      },
      () => {
        setTasksLoaded(true);
        setErr(
          "Gagal memuat papan Kanban. Pastikan Firestore Rules untuk koleksi kanban sudah dipublish.",
        );
      },
    );
  }, []);

  useEffect(() => {
    if (!db) return;
    return onSnapshot(
      doc(db, "kanban_meta", "pic"),
      (snap) => {
        if (!snap.exists()) {
          setMetaPicNames([]);
          return;
        }
        const raw = snap.data().names;
        if (!Array.isArray(raw)) {
          setMetaPicNames([]);
          return;
        }
        const names = raw
          .filter((n): n is string => typeof n === "string" && !!n.trim())
          .map((n) => n.trim());
        setMetaPicNames(names);
      },
      () => setMetaPicNames([]),
    );
  }, []);

  useEffect(() => {
    if (!db) return;
    return onSnapshot(
      collection(db, "pengurus"),
      (snap) => {
        const names: string[] = [];
        for (const d of snap.docs) {
          const data = d.data();
          const periode = (data.periode as string) ?? "";
          const nama = ((data.nama as string) ?? "").trim();
          if (nama && (!periode || periode === PERIODE_AKTIF)) {
            names.push(nama);
          }
        }
        setPengurusNames(names);
      },
      () => undefined,
    );
  }, []);

  const anggotaNames = useMemo(() => {
    const fromAnggota = gabungNamaPic(metaPicNames, boardPicNames);
    return fromAnggota.length > 0 ? fromAnggota : gabungNamaPic(pengurusNames);
  }, [metaPicNames, boardPicNames, pengurusNames]);

  useEffect(() => {
    if (!formOpen || fotoLihat || dokLihat || confirmTarget) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setFormOpen(false);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [formOpen, fotoLihat, dokLihat, confirmTarget]);

  useEffect(() => {
    if (!fotoLihat && !dokLihat) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setFotoLihat(null);
        setDokLihat(null);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [fotoLihat, dokLihat]);

  // perbarui tanggal saat pergantian hari & ketika tab aktif kembali
  useEffect(() => {
    const segarkan = () => setSekarang(new Date());
    const onVis = () => {
      if (document.visibilityState === "visible") segarkan();
    };
    const interval = setInterval(segarkan, 60_000);
    document.addEventListener("visibilitychange", onVis);
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, []);

  useEffect(() => {
    if (!auth) return;
    return onAuthStateChanged(auth, (u) => setUser(u));
  }, []);

  // Kanban is member-only; reuse the Absensi login instead of a second form.
  useEffect(() => {
    if (user === null) router.replace("/absen");
  }, [user, router]);

  useEffect(() => {
    if (!db || user === undefined) return;
    const d = db;
    let hidup = true;
    const jalankan = async () => {
      await Promise.resolve();
      if (!user) {
        setMember(null);
        return;
      }
      const em = (user.email ?? "").toLowerCase();
      try {
        const [anggotaSnap, adminSnap] = await Promise.all([
          getDoc(doc(d, "anggota", em)),
          getDoc(doc(d, "admins", em)),
        ]);
        if (!hidup) return;
        if (adminSnap.exists()) {
          setMember({ nama: (anggotaSnap.data()?.nama as string) || em, admin: true });
        } else if (anggotaSnap.exists() && anggotaSnap.data().aktif === true) {
          setMember({ nama: (anggotaSnap.data().nama as string) || em, admin: false });
        } else {
          setMember(null);
        }
      } catch {
        if (hidup) setMember(null);
      }
    };
    void jalankan();
    return () => {
      hidup = false;
    };
  }, [user]);

  const visibleBoards = useMemo(() => {
    const active = boards.filter((b) => b.aktif);
    if (selectedBoardId) {
      const explicit = boards.find((b) => b.id === selectedBoardId);
      if (explicit && !explicit.aktif) return [explicit, ...active];
    }
    return active.length ? active : boards;
  }, [boards, selectedBoardId]);

  const activeBoard = useMemo(() => {
    if (!visibleBoards.length) return FALLBACK_BOARD;
    if (selectedBoardId) {
      const found = visibleBoards.find((b) => b.id === selectedBoardId);
      if (found) return found;
    }
    return visibleBoards[0];
  }, [visibleBoards, selectedBoardId]);

  useEffect(() => {
    if (typeof window === "undefined" || !boardsLoaded || activeBoard.id === "_default") return;
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.get("board") !== activeBoard.id) {
        url.searchParams.set("board", activeBoard.id);
        window.history.replaceState(null, "", url.toString());
      }
    } catch {}
  }, [boardsLoaded, activeBoard.id]);

  const oldestBoardId = useMemo(() => idBoardTertua(boards), [boards]);

  const boardTasks = useMemo(() => {
    return tasks.filter((t) =>
      tugasMilikBoard(t.boardId, activeBoard.id, oldestBoardId),
    );
  }, [tasks, activeBoard.id, oldestBoardId]);

  const sieList = useMemo(() => {
    const set = new Set<string>(activeBoard.sieList);
    for (const t of boardTasks) {
      if (t.sie.trim()) set.add(t.sie.trim());
    }
    return [...set];
  }, [activeBoard.sieList, boardTasks]);

  const mySies = useMemo(() => {
    if (!member) return [];
    if (member.admin) return sieList;
    const aku = member.nama.toLowerCase();
    return Object.entries(activeBoard.sieMembers ?? {})
      .filter(([, names]) => names.some((n) => n.toLowerCase() === aku))
      .map(([sie]) => sie);
  }, [member, activeBoard.sieMembers, sieList]);

  const canEditSie = (sie: string) => member?.admin === true || mySies.includes(sie);

  const sieCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const t of boardTasks) {
      if (!t.sie.trim()) continue;
      counts[t.sie.trim()] = (counts[t.sie.trim()] ?? 0) + 1;
    }
    return counts;
  }, [boardTasks]);

  const urgentTasks = useMemo<UrgentItem[]>(() => {
    const out: UrgentItem[] = [];
    for (const task of boardTasks) {
      const status = statusDeadlineTask(task, sekarang);
      if (status && status.level !== "normal") {
        out.push({ task, status });
      }
    }
    return out.sort(
      (a, b) =>
        a.status.diffDays - b.status.diffDays ||
        (a.task.createdAt?.seconds ?? 0) - (b.task.createdAt?.seconds ?? 0),
    );
  }, [boardTasks, sekarang]);

  const urgentCounts = useMemo(() => {
    let overdue = 0;
    let todayCount = 0;
    let soon = 0;
    for (const item of urgentTasks) {
      if (item.status.level === "overdue") overdue++;
      else if (item.status.level === "today") todayCount++;
      else if (item.status.level === "soon") soon++;
    }
    return { overdue, today: todayCount, soon };
  }, [urgentTasks]);

  const urgentIdSet = useMemo(
    () => new Set(urgentTasks.map((u) => u.task.id)),
    [urgentTasks],
  );

  const today = localDateIso(sekarang);
  const loaded = boardsLoaded && tasksLoaded;

  // kirim notifikasi browser saat tab terbuka jika ada tugas baru yang masuk H-1 / Hari Ini / Terlambat
  useEffect(() => {
    if (!loaded || !notifEnabled || notifPermission !== "granted" || !urgentTasks.length) {
      return;
    }
    if (typeof window === "undefined" || !("Notification" in window)) return;

    const sent = readSentNotifSet(today);
    const belumDikirim = urgentTasks.filter(
      (item) => !sent.has(`${item.task.id}:${today}:${item.status.level}`),
    );
    if (!belumDikirim.length) return;

    try {
      const judulNotif =
        belumDikirim.length === 1
          ? `Deadline ${belumDikirim[0].status.shortLabel}: ${belumDikirim[0].task.judul}`
          : `${belumDikirim.length} tugas mendekati/lewat deadline`;

      const isiNotif =
        belumDikirim.length === 1
          ? `${belumDikirim[0].task.sie ? `[${belumDikirim[0].task.sie}] ` : ""}${
              belumDikirim[0].task.pic ? `PIC: ${belumDikirim[0].task.pic} · ` : ""
            }Deadline ${formatDeadline(belumDikirim[0].task.deadline)}`
          : belumDikirim
              .slice(0, 3)
              .map((x) => `- ${x.task.judul} (${x.status.shortLabel})`)
              .join("\n") +
            (belumDikirim.length > 3 ? `\n+ ${belumDikirim.length - 3} tugas lainnya` : "");

      const notif = new Notification(judulNotif, {
        body: isiNotif,
        icon: "/logo-mark.png",
        tag: `kanban-deadline-${activeBoard.id}-${today}`,
      });
      notif.onclick = () => {
        window.focus();
        setNotifPanelOpen(true);
        setNotifDismissed(false);
        notif.close();
      };

      for (const item of belumDikirim) {
        sent.add(`${item.task.id}:${today}:${item.status.level}`);
      }
      saveSentNotifSet(today, sent);
    } catch {
      // Abaikan jika browser memblokir konstruktor Notification langsung
    }
  }, [loaded, notifEnabled, notifPermission, urgentTasks, today, activeBoard.id]);

  const filteredTasks = useMemo(() => {
    const q = cari.trim().toLowerCase();
    return boardTasks.filter((t) => {
      if (filterSie && t.sie.trim() !== filterSie) return false;
      if (filterMendesak && !urgentIdSet.has(t.id)) return false;
      if (!q) return true;
      return (
        t.judul.toLowerCase().includes(q) ||
        t.sie.toLowerCase().includes(q) ||
        t.pic.toLowerCase().includes(q) ||
        t.catatan.toLowerCase().includes(q)
      );
    });
  }, [boardTasks, cari, filterSie, filterMendesak, urgentIdSet]);

  const grouped = useMemo(() => {
    const map: Record<KanbanStatus, KanbanTask[]> = {
      todo: [],
      done: [],
    };
    for (const t of filteredTasks) {
      map[t.status].push(t);
    }
    map.todo.sort(sortTasks);
    map.done.sort(sortTasks);
    return map;
  }, [filteredTasks]);

  const displayedSieList = useMemo(
    () => (filterSie ? sieList.filter((s) => s === filterSie) : sieList),
    [filterSie, sieList],
  );

  const displayedSieMembersCount = useMemo(
    () =>
      displayedSieList.reduce((acc, sie) => {
        const koor = activeBoard.sieKoor[sie] ?? "";
        const members = activeBoard.sieMembers[sie] ?? [];
        const hasKoorInMembers =
          !!koor && members.some((m) => m.toLowerCase() === koor.toLowerCase());
        return acc + members.length + (koor && !hasKoorInMembers ? 1 : 0);
      }, 0),
    [displayedSieList, activeBoard.sieMembers, activeBoard.sieKoor],
  );

  const totalSieMembersCount = useMemo(
    () =>
      sieList.reduce((acc, sie) => {
        const koor = activeBoard.sieKoor[sie] ?? "";
        const members = activeBoard.sieMembers[sie] ?? [];
        const hasKoorInMembers =
          !!koor && members.some((m) => m.toLowerCase() === koor.toLowerCase());
        return acc + members.length + (koor && !hasKoorInMembers ? 1 : 0);
      }, 0),
    [sieList, activeBoard.sieMembers, activeBoard.sieKoor],
  );

  const selectedSieKoor = useMemo(
    () => (form.sie ? activeBoard.sieKoor[form.sie] ?? "" : ""),
    [form.sie, activeBoard.sieKoor],
  );

  const selectedSieMembers = useMemo(() => {
    if (!form.sie) return [];
    const list = activeBoard.sieMembers[form.sie] ?? [];
    if (!selectedSieKoor) return list;
    const rest = list.filter((m) => m.toLowerCase() !== selectedSieKoor.toLowerCase());
    return [selectedSieKoor, ...rest];
  }, [form.sie, activeBoard.sieMembers, selectedSieKoor]);

  const remainingAnggotaNames = useMemo(() => {
    if (!selectedSieMembers.length) return anggotaNames;
    const inSie = new Set(selectedSieMembers.map((m) => m.toLowerCase()));
    return anggotaNames.filter((n) => !inSie.has(n.toLowerCase()));
  }, [anggotaNames, selectedSieMembers]);

  function selectBoard(id: string) {
    setSelectedBoardId(id);
    setFilterSie("");
    setFilterMendesak(false);
    setNotifDismissed(false);
  }

  async function toggleBrowserNotif() {
    setNotifInfo("");
    if (typeof window === "undefined" || !("Notification" in window)) {
      setNotifPermission("unsupported");
      setNotifInfo("Browser ini belum mendukung notifikasi desktop.");
      return;
    }

    if (notifPermission === "granted") {
      const next = !notifEnabled;
      setNotifEnabled(next);
      try {
        localStorage.setItem(BROWSER_NOTIF_KEY, next ? "1" : "0");
      } catch {}
      setNotifInfo(
        next
          ? "Notifikasi browser diaktifkan untuk pengingat H-1, hari ini, dan terlambat."
          : "Notifikasi browser dijeda. Pengingat di halaman tetap aktif.",
      );
      return;
    }

    try {
      const res = await Notification.requestPermission();
      setNotifPermission(res);
      if (res === "granted") {
        setNotifEnabled(true);
        try {
          localStorage.setItem(BROWSER_NOTIF_KEY, "1");
        } catch {}
        setNotifInfo("Notifikasi browser berhasil diaktifkan.");
      } else if (res === "denied") {
        setNotifEnabled(false);
        setNotifInfo(
          "Izin notifikasi ditolak browser. Aktifkan izin notifikasi di pengaturan situs (ikon gembok address bar).",
        );
      }
    } catch {
      setNotifInfo("Gagal meminta izin notifikasi browser.");
    }
  }

  function openNewForm(defaultStatus: KanbanStatus = "todo") {
    const awal =
      filterSie && canEditSie(filterSie)
        ? filterSie
        : mySies[0] ?? sieList[0] ?? DEFAULT_KANBAN_SIE[0];
    setEditId(null);
    setForm({
      judul: "",
      sie: awal,
      catatan: "",
      foto: "",
      dokumen: "",
      dokumenNama: "",
      pic: "",
      deadline: "",
      status: defaultStatus,
    });
    setFormErr("");
    setFormOpen(true);
  }

  function openEditForm(task: KanbanTask) {
    if (!canEditSie(task.sie)) {
      setErr(`Tugas ${task.sie || "ini"} hanya bisa dibaca. Kamu bukan anggota sie tersebut.`);
      return;
    }
    setEditId(task.id);
    setForm({
      judul: task.judul,
      sie: task.sie || sieList[0] || DEFAULT_KANBAN_SIE[0],
      catatan: task.catatan,
      foto: task.foto,
      dokumen: task.dokumen,
      dokumenNama: task.dokumenNama,
      pic: task.pic,
      deadline: task.deadline,
      status: task.status,
    });
    setFormErr("");
    setFormOpen(true);
  }

  function closeForm() {
    setFormOpen(false);
    setEditId(null);
    setFormErr("");
  }

  async function submitForm(e: FormEvent) {
    e.preventDefault();
    if (!db) return;
    const judul = form.judul.trim();
    const sie = form.sie.trim();
    const catatan = form.catatan.trim();
    const foto = form.foto.trim();
    const dokumen = form.dokumen.trim();
    const dokumenNama = form.dokumenNama.trim();
    const pic = form.pic.trim();
    const deadline = form.deadline.trim();

    if (!judul) return setFormErr("Judul tugas wajib diisi.");
    if (judul.length > 140) return setFormErr("Judul maksimal 140 karakter.");
    if (sie.length > 60) return setFormErr("Nama sie maksimal 60 karakter.");
    if (catatan.length > 2000) return setFormErr("Catatan maksimal 2000 karakter.");
    if (foto.length > 500) return setFormErr("URL foto maksimal 500 karakter.");
    if (dokumen.length > 500) return setFormErr("URL dokumen maksimal 500 karakter.");
    if (dokumenNama.length > 120)
      return setFormErr("Nama dokumen maksimal 120 karakter.");
    if (pic.length > 80) return setFormErr("Nama PIC maksimal 80 karakter.");
    if (!member) return setFormErr("Masuk sebagai anggota dulu untuk menyimpan tugas.");
    if (!canEditSie(sie))
      return setFormErr(
        `Kamu bukan anggota ${sie || "sie ini"}, jadi hanya bisa membaca tugasnya.`,
      );

    setBusy(true);
    setFormErr("");
    try {
      const payload = {
        judul,
        sie,
        catatan,
        foto,
        dokumen,
        dokumenNama,
        pic,
        deadline,
        status: form.status,
        updatedAt: serverTimestamp(),
        updatedBy: member.nama,
      };
      if (editId) {
        await updateDoc(doc(db, "kanban", editId), payload);
      } else {
        await addDoc(collection(db, "kanban"), {
          ...payload,
          boardId: activeBoard.id === "_default" ? "" : activeBoard.id,
          createdAt: serverTimestamp(),
          createdBy: member.nama,
        });
      }
      closeForm();
    } catch {
      setFormErr("Gagal menyimpan tugas. Periksa koneksi atau Firestore Rules.");
    } finally {
      setBusy(false);
    }
  }

  async function moveTask(task: KanbanTask, nextStatus: KanbanStatus) {
    if (!db || task.status === nextStatus) return;
    if (!member || !canEditSie(task.sie)) {
      setErr(`Kamu bukan anggota ${task.sie || "sie ini"}, tugas ini hanya bisa dibaca.`);
      return;
    }
    setErr("");
    try {
      await updateDoc(doc(db, "kanban", task.id), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
        updatedBy: member.nama,
      });
    } catch {
      setErr("Gagal memindahkan kartu tugas.");
    }
  }

  function removeTask(task: KanbanTask) {
    if (!db || deletingTaskId) return;
    if (!member || !canEditSie(task.sie)) {
      setErr(`Kamu bukan anggota ${task.sie || "sie ini"}, tugas ini hanya bisa dibaca.`);
      return;
    }
    const database = db;
    setConfirmTarget({
      title: "Hapus tugas?",
      description: `Tugas "${task.judul}" akan dihapus permanen.`,
      confirmLabel: "Hapus",
      onConfirm: async () => {
        setDeletingTaskId(task.id);
        setErr("");
        try {
          await deleteDoc(doc(database, "kanban", task.id));
          if (editId === task.id) closeForm();
        } catch {
          setErr("Gagal menghapus tugas.");
        } finally {
          setDeletingTaskId(null);
        }
      },
    });
  }

  async function unggahBerkas(file: File): Promise<string> {
    const u = auth?.currentUser;
    if (!u) throw new Error("Sesi habis. Muat ulang halaman lalu masuk lagi.");
    const fd = new FormData();
    fd.append("file", file);
    fd.append("folder", "kanban");
    const r = await fetch("/api/upload-foto-pengurus", {
      method: "POST",
      headers: { Authorization: `Bearer ${await u.getIdToken()}` },
      body: fd,
    });
    const j = (await r.json().catch(() => ({}))) as { url?: string; error?: string };
    if (!r.ok || !j.url) throw new Error(j.error ?? "Gagal mengunggah berkas.");
    return j.url;
  }

  async function pilihFoto(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setUploadBusy(true);
    setFormErr("");
    try {
      const url = await unggahBerkas(await kompresGambar(file));
      setForm((p) => ({ ...p, foto: url }));
    } catch (err) {
      setFormErr(err instanceof Error ? err.message : "Gagal mengunggah foto.");
    } finally {
      setUploadBusy(false);
    }
  }

  async function pilihDokumen(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > 4_000_000) {
      setFormErr("Dokumen maksimal 4 MB.");
      return;
    }
    setDokBusy(true);
    setFormErr("");
    try {
      const url = await unggahBerkas(file);
      setForm((p) => ({ ...p, dokumen: url, dokumenNama: file.name.slice(0, 120) }));
    } catch (err) {
      setFormErr(err instanceof Error ? err.message : "Gagal mengunggah dokumen.");
    } finally {
      setDokBusy(false);
    }
  }

  function bukaFoto(url: string, judul: string) {
    setFotoBase(null);
    setFotoZoom(1);
    setFotoLihat({
      url: imageUrlTampil(url),
      downloadUrl: url,
      judul: judul.trim() || "Foto tugas",
    });
  }

  function bukaDokumen(url: string, nama: string) {
    setDokLihat({ url, nama: nama.trim() || "Dokumen" });
  }

  const showNotifBox =
    loaded && (notifPanelOpen || (urgentTasks.length > 0 && !notifDismissed));

  if (!db) {
    return (
      <div className="kb-page">
        <div className="abs-kartu">
          <p className="adm-err">Firebase belum dikonfigurasi.</p>
        </div>
      </div>
    );
  }

  if (user === undefined) {
    return (
      <div className="kb-page">
        <div className="abs-kartu abs-kartu--empty" aria-live="polite">
          <p>Memeriksa akses anggota…</p>
        </div>
      </div>
    );
  }

  if (!user) return null;

  if (member === undefined) {
    return (
      <div className="kb-page">
        <div className="abs-kartu abs-kartu--empty" aria-live="polite">
          <p>Memeriksa keanggotaan…</p>
        </div>
      </div>
    );
  }

  if (member === null) {
    return (
      <div className="kb-page">
        <header className="abs-hero abs-hero--compact">
          <div className="abs-hero-row">
            <Link className="abs-link" href="/">
              ← Web utama
            </Link>
            <button className="abs-link" type="button" onClick={() => signOut(auth!)}>
              Keluar
            </button>
          </div>
        </header>
        <div className="abs-kartu abs-kartu--empty">
          <p className="adm-err">
            Akun ini belum terdaftar sebagai anggota aktif BEM FT. Hubungi admin
            untuk didaftarkan.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="kb-page">
      <div className="kb-nav-wrap" ref={navWrapRef}>
        <header className="kb-navbar-bar">
          <div className="kb-navbar-left">
            <Link
              href="/"
              className="kb-brand-link"
              title="Kembali ke beranda BEM FT UNIMMA"
            >
              <span className="adm-logo-wrap kb-logo-wrap">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  className="adm-logo"
                  src="/logo-mark.png"
                  alt=""
                  width={28}
                  height={28}
                />
              </span>
              <span className="kb-brand-name">BEM FT UNIMMA</span>
            </Link>

            <span className="kb-nav-divider" aria-hidden="true" />

            <nav className="kb-nav-links kb-desktop-only" aria-label="Navigasi Kanban">
              {member.admin ? (
                <Link className="kb-nav-link" href="/admin?tab=kanban">
                  <ListChecks size={14} aria-hidden /> Kelola Judul
                  <span className="kb-admin-tag">Admin</span>
                </Link>
              ) : (
                <Link className="kb-nav-link" href="/absen">
                  <CalendarCheck size={14} aria-hidden /> Absensi
                </Link>
              )}
            </nav>
          </div>

          <div className="kb-top-actions">
            <button
              type="button"
              className={`kb-bell-btn ${urgentTasks.length > 0 ? "has-alert" : ""} ${
                showNotifBox ? "is-open" : ""
              }`}
              aria-label={`Pengingat deadline${urgentTasks.length > 0 ? ` (${urgentTasks.length})` : ""}`}
              aria-expanded={showNotifBox}
              onClick={() => {
                setNotifInfo("");
                setNavMenuOpen(false);
                if (showNotifBox) {
                  setNotifPanelOpen(false);
                  setNotifDismissed(true);
                } else {
                  setNotifPanelOpen(true);
                  setNotifDismissed(false);
                }
              }}
            >
              <Bell size={16} strokeWidth={2.2} aria-hidden />
              <span className="kb-bell-label">Pengingat</span>
              {urgentTasks.length > 0 && (
                <span className="kb-bell-count">{urgentTasks.length}</span>
              )}
            </button>

            <span className="kb-user-chip" title={member.nama}>
              <UserIcon size={13} aria-hidden />
              <span className="kb-user-name">{member.nama}</span>
            </span>

            <button
              type="button"
              className="kb-logout-btn kb-desktop-only"
              aria-label={`Keluar (${member.nama})`}
              title="Keluar"
              onClick={() => signOut(auth!)}
            >
              <LogOut size={14} aria-hidden />
              <span>Keluar</span>
            </button>

            <button
              type="button"
              className={`kb-menu-btn ${navMenuOpen ? "is-open" : ""}`}
              aria-label={navMenuOpen ? "Tutup menu" : "Buka menu navigasi"}
              aria-expanded={navMenuOpen}
              onClick={() => setNavMenuOpen((v) => !v)}
            >
              {navMenuOpen ? <X size={18} aria-hidden /> : <Menu size={18} aria-hidden />}
            </button>
          </div>
        </header>

        {navMenuOpen && (
          <div className="kb-mobile-drawer" role="region" aria-label="Menu Kanban">
            <div className="kb-mobile-user">
              <UserIcon size={14} aria-hidden />
              <span>{member.nama}</span>
            </div>
            <nav className="kb-mobile-nav" aria-label="Navigasi seluler">
              {member.admin ? (
                <Link
                  className="kb-mobile-item"
                  href="/admin?tab=kanban"
                  onClick={() => setNavMenuOpen(false)}
                >
                  <ListChecks size={16} aria-hidden />
                  <span>Kelola Judul</span>
                  <span className="kb-admin-tag">Admin</span>
                </Link>
              ) : (
                <Link
                  className="kb-mobile-item"
                  href="/absen"
                  onClick={() => setNavMenuOpen(false)}
                >
                  <CalendarCheck size={16} aria-hidden />
                  <span>Absensi</span>
                </Link>
              )}
              <button
                type="button"
                className="kb-mobile-item is-danger"
                onClick={() => {
                  setNavMenuOpen(false);
                  void signOut(auth!);
                }}
              >
                <LogOut size={16} aria-hidden />
                <span>Keluar</span>
              </button>
            </nav>
          </div>
        )}
      </div>

      <section className="kb-board-head" aria-label="Info papan tugas">
        <div className="kb-board-heading">
          <div className="kb-board-title-line">
            <h1>{activeBoard.judul}</h1>
            {visibleBoards.length > 1 && (
              <select
                className="adm-in kb-board-select"
                value={activeBoard.id}
                onChange={(e) => selectBoard(e.target.value)}
                aria-label="Pilih papan kegiatan"
              >
                {visibleBoards.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.judul}
                    {b.aktif ? "" : " (arsip)"}
                  </option>
                ))}
              </select>
            )}
          </div>
          <p title={mySies.length ? `Bisa edit: ${mySies.join(", ")}` : undefined}>
            Papan tugas per sie ·{" "}
            {mySies.length === 0
              ? "Hanya bisa membaca"
              : mySies.length === sieList.length
                ? "Bisa edit semua sie"
                : `Bisa edit: ${mySies.join(", ")}`}
          </p>
        </div>
      </section>

      {showNotifBox && (
        <section className="kb-notif-box" aria-label="Pengingat deadline tugas">
          <div className="kb-notif-head">
            <div className="kb-notif-title">
              <strong>Pengingat Deadline (H-1)</strong>
              {urgentTasks.length > 0 ? (
                <div className="kb-notif-badges">
                  {urgentCounts.overdue > 0 && (
                    <span className="kb-pill kb-pill--overdue">
                      {urgentCounts.overdue} Terlambat
                    </span>
                  )}
                  {urgentCounts.today > 0 && (
                    <span className="kb-pill kb-pill--today">
                      {urgentCounts.today} Hari ini
                    </span>
                  )}
                  {urgentCounts.soon > 0 && (
                    <span className="kb-pill kb-pill--soon">
                      {urgentCounts.soon} Besok (H-1)
                    </span>
                  )}
                </div>
              ) : (
                <span className="kb-notif-safe">
                  Tidak ada tugas terlambat, jatuh tempo hari ini, atau besok (H-1).
                </span>
              )}
            </div>
            <div className="kb-notif-actions">
              {urgentTasks.length > 0 && (
                <button
                  type="button"
                  className={`adm-btn small ${filterMendesak ? "" : "ghost"}`}
                  onClick={() => setFilterMendesak((v) => !v)}
                >
                  {filterMendesak ? "Tampilkan semua" : "Fokus mendesak"}
                </button>
              )}
              {notifPermission !== "unsupported" && (
                <button
                  type="button"
                  className="adm-btn small ghost"
                  onClick={() => void toggleBrowserNotif()}
                >
                  {notifPermission === "granted" && notifEnabled
                    ? "Notif browser: Aktif"
                    : notifPermission === "denied"
                      ? "Notif diblokir"
                      : "Aktifkan notif browser"}
                </button>
              )}
              <button
                type="button"
                className="adm-btn small ghost"
                onClick={() => {
                  setNotifPanelOpen(false);
                  setNotifDismissed(true);
                }}
              >
                Sembunyikan
              </button>
            </div>
          </div>

          {notifInfo && (
            <p className="kb-notif-info" role="status">
              {notifInfo}
            </p>
          )}

          {urgentTasks.length > 0 && (
            <>
              <div className="kb-notif-list">
                {(notifShowAll ? urgentTasks : urgentTasks.slice(0, 5)).map(
                  ({ task, status }) => (
                    <button
                      key={task.id}
                      type="button"
                      className="kb-notif-item"
                      onClick={() => openEditForm(task)}
                    >
                      <span
                        className={`kb-pill ${
                          status.level === "overdue"
                            ? "kb-pill--overdue"
                            : status.level === "today"
                              ? "kb-pill--today"
                              : "kb-pill--soon"
                        }`}
                      >
                        {status.detailLabel}
                      </span>
                      <span className="kb-notif-item-title">{task.judul}</span>
                      <span className="kb-notif-item-meta">
                        {task.sie ? `${task.sie} · ` : ""}
                        {task.pic ? `PIC: ${task.pic} · ` : ""}
                        {COL_LABEL[task.status]} ({formatDeadline(task.deadline)})
                      </span>
                    </button>
                  ),
                )}
              </div>
              {urgentTasks.length > 5 && (
                <button
                  type="button"
                  className="abs-link kb-notif-more"
                  onClick={() => setNotifShowAll((v) => !v)}
                >
                  {notifShowAll
                    ? "Tampilkan 5 teratas"
                    : `Lihat semua (${urgentTasks.length} tugas)`}
                </button>
              )}
            </>
          )}
        </section>
      )}

      {/* Filter Sie / Divisi — horizontal scroll di mobile, wrap rapi di desktop */}
      <nav className="kb-sie-bar" aria-label="Filter divisi / sie">
        <button
          type="button"
          className={`kb-sie-pill ${filterSie === "" ? "is-active" : ""}`}
          onClick={() => setFilterSie("")}
        >
          <span>Semua Sie</span>
          <span className="kb-sie-num">{boardTasks.length}</span>
        </button>
        {sieList.map((sie) => {
          const count = sieCounts[sie] ?? 0;
          const active = filterSie === sie;
          return (
            <button
              key={sie}
              type="button"
              className={`kb-sie-pill ${active ? "is-active" : ""}`}
              onClick={() => setFilterSie(active ? "" : sie)}
            >
              <span>{sie}</span>
              <span className="kb-sie-num">{count}</span>
            </button>
          );
        })}
      </nav>

      <div className="kb-toolbar">
        <input
          type="search"
          className="adm-in kb-search"
          placeholder="Cari tugas, sie, PIC, atau catatan…"
          value={cari}
          onChange={(e) => setCari(e.target.value)}
          aria-label="Cari tugas kanban"
        />
        {(cari || filterSie || filterMendesak) && (
          <button
            type="button"
            className="adm-btn small ghost"
            onClick={() => {
              setCari("");
              setFilterSie("");
              setFilterMendesak(false);
            }}
          >
            Reset filter
          </button>
        )}
      </div>

      {err && <p className="adm-err">{err}</p>}

      {!loaded ? (
        <div className="abs-kartu abs-kartu--empty" aria-live="polite">
          <p>Memuat papan Kanban…</p>
        </div>
      ) : (
        <div className="kb-workspace">
          <aside className="kb-members-panel" aria-label="Anggota tiap sie">
            <div className="kb-members-head">
              <h2>{filterSie ? `Anggota ${filterSie}` : "Anggota Tiap Sie"}</h2>
              <p>
                {filterSie
                  ? "Klik sie untuk kembali tampilkan semua"
                  : "Klik anggota atau sie untuk filter tugas"}
              </p>
            </div>

            <button
              type="button"
              className="kb-members-toggle"
              aria-expanded={membersOpenMobile}
              onClick={() => setMembersOpenMobile((v) => !v)}
            >
              <span>
                {filterSie
                  ? `Anggota ${filterSie} (${displayedSieMembersCount} orang)`
                  : `Anggota Tiap Sie (${totalSieMembersCount > 0 ? `${totalSieMembersCount} orang` : `${sieList.length} sie`})`}
              </span>
              <span>{membersOpenMobile ? "Tutup" : "Lihat"}</span>
            </button>

            <div className={`kb-members-body ${membersOpenMobile ? "is-open" : ""}`}>
              {displayedSieList.map((sie) => {
                const koor = activeBoard.sieKoor[sie] ?? "";
                const rawMembers = activeBoard.sieMembers[sie] ?? [];
                const otherMembers = koor
                  ? rawMembers.filter((m) => m.toLowerCase() !== koor.toLowerCase())
                  : rawMembers;
                const memberTotal = otherMembers.length + (koor ? 1 : 0);
                const badgeStyle = sieColor(sie, sieList);
                const isSelected = filterSie === sie;
                return (
                  <div
                    key={sie}
                    className={`kb-sie-member-box ${isSelected ? "is-selected" : ""}`}
                  >
                    <button
                      type="button"
                      className="kb-sie-member-head"
                      onClick={() => setFilterSie(isSelected ? "" : sie)}
                    >
                      <span
                        className="kb-sie-badge"
                        style={{
                          backgroundColor: badgeStyle.bg,
                          borderColor: badgeStyle.border,
                          color: badgeStyle.text,
                        }}
                      >
                        {sie}
                      </span>
                      <span className="kb-sie-member-count">{memberTotal}</span>
                    </button>

                    {memberTotal > 0 ? (
                      <div className="kb-member-chips">
                        {koor && (() => {
                          const activeKoor =
                            cari.trim().toLowerCase() === koor.toLowerCase();
                          return (
                            <button
                              key={`koor-${koor}`}
                              type="button"
                              className={`kb-member-chip is-koor ${activeKoor ? "is-active" : ""}`}
                              onClick={() => setCari(activeKoor ? "" : koor)}
                            >
                              <span className="kb-koor-badge">Koor</span>
                              <span>{koor}</span>
                            </button>
                          );
                        })()}
                        {otherMembers.map((nama) => {
                          const activeMember =
                            cari.trim().toLowerCase() === nama.toLowerCase();
                          return (
                            <button
                              key={nama}
                              type="button"
                              className={`kb-member-chip ${activeMember ? "is-active" : ""}`}
                              onClick={() => setCari(activeMember ? "" : nama)}
                            >
                              {nama}
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <p className="kb-sie-member-empty">Belum ada anggota</p>
                    )}
                  </div>
                );
              })}

              {member.admin && (
                <Link
                  className="kb-members-admin-btn"
                  href={
                    activeBoard.id === "_default"
                      ? "/admin?tab=kanban"
                      : `/admin?tab=kanban&board=${encodeURIComponent(activeBoard.id)}`
                  }
                >
                  Atur anggota &amp; koor di Admin →
                </Link>
              )}
            </div>
          </aside>

          <div className="kb-board">
            {KANBAN_COLUMNS.map((col, colIdx) => {
            const list = grouped[col.id];
            const prevCol = colIdx > 0 ? KANBAN_COLUMNS[colIdx - 1] : null;
            const nextCol =
              colIdx < KANBAN_COLUMNS.length - 1 ? KANBAN_COLUMNS[colIdx + 1] : null;
            const isOver = dragOverCol === col.id;
            const addDisabled = Boolean(filterSie) && !canEditSie(filterSie);

            return (
              <section
                key={col.id}
                className={`kb-col ${col.badgeClass} ${isOver ? "is-drag-over" : ""}`}
                aria-label={`Kolom ${col.label}`}
                onDragOver={(e) => {
                  e.preventDefault();
                  if (dragOverCol !== col.id) setDragOverCol(col.id);
                }}
                onDragLeave={() => {
                  if (dragOverCol === col.id) setDragOverCol(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  const id = e.dataTransfer.getData("text/plain") || dragId;
                  setDragOverCol(null);
                  setDragId(null);
                  if (!id) return;
                  const target = boardTasks.find((t) => t.id === id);
                  if (target) void moveTask(target, col.id);
                }}
              >
                <div className="kb-col-head">
                  <div className="kb-col-title">
                    <span className={`kb-dot ${col.badgeClass}`} aria-hidden="true" />
                    <h2>{col.label}</h2>
                    <span className="kb-count">{list.length}</span>
                  </div>
                  {mySies.length > 0 && (
                    <button
                      type="button"
                      className="kb-add-mini"
                      onClick={() => openNewForm(col.id)}
                      disabled={addDisabled}
                      title={
                        addDisabled
                          ? `Kamu bukan anggota ${filterSie}, tidak bisa menambah tugas di sie ini`
                          : `Tambah ke ${col.label}`
                      }
                      aria-label={
                        addDisabled
                          ? `Tidak bisa menambah tugas ke ${filterSie}`
                          : `Tambah tugas ke ${col.label}`
                      }
                    >
                      +
                    </button>
                  )}
                </div>

                <div className="kb-col-list">
                  {list.length === 0 ? (
                    <p className="kb-empty">{col.emptyText}</p>
                  ) : (
                    list.map((task) => {
                      const dlStatus = statusDeadlineTask(task, sekarang);
                      const isOverdue = dlStatus?.level === "overdue";
                      const isDueToday = dlStatus?.level === "today";
                      const isDueSoon = dlStatus?.level === "soon";
                      const badgeStyle = task.sie ? sieColor(task.sie, sieList) : null;
                      const bisaEdit = canEditSie(task.sie);
                      const readonlyReason = task.sie
                        ? `Hanya anggota ${task.sie} yang bisa mengubah`
                        : "Tugas ini hanya bisa dibaca";

                      return (
                        <article
                          key={task.id}
                          className={`kb-card ${dragId === task.id ? "is-dragging" : ""} ${
                            isOverdue
                              ? "is-overdue"
                              : isDueToday
                                ? "is-today"
                                : isDueSoon
                                  ? "is-soon"
                                  : ""
                          }`}
                          draggable={bisaEdit}
                          onDragStart={(e) => {
                            if (!bisaEdit) {
                              e.preventDefault();
                              return;
                            }
                            setDragId(task.id);
                            e.dataTransfer.setData("text/plain", task.id);
                            e.dataTransfer.effectAllowed = "move";
                          }}
                          onDragEnd={() => {
                            setDragId(null);
                            setDragOverCol(null);
                          }}
                        >
                          {task.sie && badgeStyle && (
                            <div className="kb-card-sie-row">
                              <span
                                className="kb-sie-badge"
                                style={{
                                  backgroundColor: badgeStyle.bg,
                                  borderColor: badgeStyle.border,
                                  color: badgeStyle.text,
                                }}
                              >
                                {task.sie}
                              </span>
                            </div>
                          )}

                          <div className="kb-card-top">
                            <h3>{task.judul}</h3>
                          </div>

                          {task.catatan && (
                            <p className="kb-card-note">{task.catatan}</p>
                          )}

                          {task.foto && (
                            <button
                              type="button"
                              className="kb-photo-btn"
                              onClick={() => bukaFoto(task.foto, task.judul)}
                              aria-label={`Perbesar foto ${task.judul}`}
                              title="Klik untuk memperbesar foto"
                            >
                              <Image
                                src={imageUrlTampil(task.foto)}
                                alt={`Foto ${task.judul}`}
                                width={600}
                                height={400}
                                unoptimized
                                loading="lazy"
                                referrerPolicy="no-referrer"
                                className="kb-card-photo"
                              />
                            </button>
                          )}

                          {task.dokumen && (
                            <button
                              type="button"
                              className="kb-card-doc"
                              onClick={() =>
                                bukaDokumen(task.dokumen, task.dokumenNama || "Dokumen")
                              }
                              title="Lihat dokumen"
                            >
                              <span className="kb-card-doc-ico" aria-hidden="true">
                                📄
                              </span>
                              <span className="kb-card-doc-nama">
                                {task.dokumenNama || "Dokumen"}
                              </span>
                            </button>
                          )}

                          {(task.pic || task.deadline) && (
                            <div className="kb-card-meta">
                              {task.pic && (
                                <span className="kb-pill kb-pill--pic">👤 {task.pic}</span>
                              )}
                              {task.deadline && (
                                <span
                                  className={`kb-pill ${
                                    isOverdue
                                      ? "kb-pill--overdue"
                                      : isDueToday
                                        ? "kb-pill--today"
                                        : isDueSoon
                                          ? "kb-pill--soon"
                                          : "kb-pill--date"
                                  }`}
                                >
                                  📅 {formatDeadline(task.deadline)}
                                  {dlStatus?.shortLabel ? ` · ${dlStatus.shortLabel}` : ""}
                                </span>
                              )}
                            </div>
                          )}

                          {(task.createdBy || task.updatedBy) && (
                            <p className="kb-card-actor">
                              {task.createdBy && <>Dibuat: {task.createdBy}</>}
                              {task.createdBy &&
                                task.updatedBy &&
                                task.updatedBy !== task.createdBy && <> · </>}
                              {task.updatedBy && task.updatedBy !== task.createdBy && (
                                <>Diubah: {task.updatedBy}</>
                              )}
                            </p>
                          )}

                          <div className="kb-card-actions">
                            {/* Tombol geser cepat (desktop) + select status 1-tap (nyaman di mobile) */}
                            <div className="kb-move-btns">
                              {prevCol && (
                                <button
                                  type="button"
                                  className="kb-icon-btn"
                                  disabled={!bisaEdit}
                                  onClick={() => void moveTask(task, prevCol.id)}
                                  title={
                                    bisaEdit
                                      ? `Pindah ke ${prevCol.label}`
                                      : readonlyReason
                                  }
                                >
                                  ← {prevCol.label}
                                </button>
                              )}
                              {nextCol && (
                                <button
                                  type="button"
                                  className="kb-icon-btn"
                                  disabled={!bisaEdit}
                                  onClick={() => void moveTask(task, nextCol.id)}
                                  title={
                                    bisaEdit
                                      ? `Pindah ke ${nextCol.label}`
                                      : readonlyReason
                                  }
                                >
                                  {nextCol.label} →
                                </button>
                              )}
                            </div>

                            <div className="kb-card-right-actions">
                              <select
                                className="kb-status-select"
                                value={task.status}
                                disabled={!bisaEdit}
                                title={bisaEdit ? undefined : readonlyReason}
                                aria-label={`Ubah status ${task.judul}`}
                                onChange={(e) =>
                                  void moveTask(task, e.target.value as KanbanStatus)
                                }
                              >
                                {KANBAN_COLUMNS.map((c) => (
                                  <option key={c.id} value={c.id}>
                                    {c.label}
                                  </option>
                                ))}
                              </select>
                              <div className="kb-edit-group">
                                <button
                                  type="button"
                                  className="kb-text-btn"
                                  disabled={!bisaEdit}
                                  title={bisaEdit ? undefined : readonlyReason}
                                  onClick={() => openEditForm(task)}
                                >
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  className="kb-text-btn is-danger"
                                  disabled={!bisaEdit || !!confirmTarget || deletingTaskId === task.id}
                                  title={bisaEdit ? undefined : readonlyReason}
                                  onClick={() => removeTask(task)}
                                >
                                  Hapus
                                </button>
                              </div>
                            </div>
                          </div>
                        </article>
                      );
                    })
                  )}
                </div>
              </section>
            );
          })}
          </div>
        </div>
      )}

      {formOpen && (
        <div
          className="kb-modal-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) closeForm();
          }}
        >
          <form
            className="adm-card kb-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="kb-modal-title"
            onSubmit={submitForm}
          >
            <div className="adm-row adm-between">
              <h2 id="kb-modal-title" className="adm-cardtitle">
                {editId ? "Edit Tugas" : "Tambah Tugas Baru"}
              </h2>
              <button
                type="button"
                className="adm-btn small ghost"
                onClick={closeForm}
              >
                Tutup
              </button>
            </div>

            <div className="adm-grid">
              <label>
                Judul Tugas
                <input
                  className="adm-in"
                  required
                  autoFocus
                  maxLength={140}
                  placeholder="Mis. Rundown acara & briefing korlap"
                  value={form.judul}
                  onChange={(e) => setForm((p) => ({ ...p, judul: e.target.value }))}
                />
              </label>

              <label>
                Sie / Divisi
                <select
                  className="adm-in"
                  value={form.sie}
                  onChange={(e) => setForm((p) => ({ ...p, sie: e.target.value }))}
                >
                  {mySies.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                  {member.admin && <option value="">(Tanpa Sie)</option>}
                </select>
              </label>

              <label>
                PIC (Penanggung Jawab)
                <select
                  className="adm-in"
                  value={form.pic}
                  onChange={(e) => setForm((p) => ({ ...p, pic: e.target.value }))}
                >
                  <option value="">(Tanpa PIC)</option>
                  {form.pic && !anggotaNames.includes(form.pic) && (
                    <option value={form.pic}>{form.pic}</option>
                  )}
                  {selectedSieMembers.length > 0 ? (
                    <>
                      <optgroup label={`Anggota ${form.sie}`}>
                        {selectedSieMembers.map((nama) => {
                          const isKoor =
                            !!selectedSieKoor &&
                            nama.toLowerCase() === selectedSieKoor.toLowerCase();
                          return (
                            <option key={`sie-${nama}`} value={nama}>
                              {isKoor ? `${nama} (Koor)` : nama}
                            </option>
                          );
                        })}
                      </optgroup>
                      {remainingAnggotaNames.length > 0 && (
                        <optgroup label="Anggota lainnya">
                          {remainingAnggotaNames.map((nama) => (
                            <option key={nama} value={nama}>
                              {nama}
                            </option>
                          ))}
                        </optgroup>
                      )}
                    </>
                  ) : (
                    anggotaNames.map((nama) => (
                      <option key={nama} value={nama}>
                        {nama}
                      </option>
                    ))
                  )}
                </select>
              </label>

              <label>
                Deadline
                <input
                  type="date"
                  className="adm-in"
                  value={form.deadline}
                  onChange={(e) => setForm((p) => ({ ...p, deadline: e.target.value }))}
                />
              </label>

              <label>
                Kolom Status
                <select
                  className="adm-in"
                  value={form.status}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, status: e.target.value as KanbanStatus }))
                  }
                >
                  {KANBAN_COLUMNS.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <label>
              Catatan (opsional)
              <textarea
                className="adm-in"
                rows={3}
                maxLength={2000}
                placeholder="Detail kebutuhan, checklist singkat, atau link dokumen…"
                value={form.catatan}
                onChange={(e) => setForm((p) => ({ ...p, catatan: e.target.value }))}
              />
            </label>

            <div className="adm-col" style={{ gap: 8 }}>
              <span className="kb-upload-label">Foto (opsional)</span>
              <div className="kb-upload-row">
                <button
                  type="button"
                  className="adm-btn small ghost"
                  disabled={uploadBusy}
                  onClick={() => kameraRef.current?.click()}
                >
                  Kamera
                </button>
                <button
                  type="button"
                  className="adm-btn small ghost"
                  disabled={uploadBusy}
                  onClick={() => galeriRef.current?.click()}
                >
                  Galeri
                </button>
                {form.foto && !uploadBusy && (
                  <button
                    type="button"
                    className="adm-btn small ghost"
                    disabled={!!confirmTarget}
                    onClick={() =>
                      setConfirmTarget({
                        title: "Hapus foto lampiran?",
                        description: `Foto lampiran pada tugas "${form.judul.trim() || "ini"}" akan dihapus.`,
                        confirmLabel: "Hapus",
                        onConfirm: () => setForm((p) => ({ ...p, foto: "" })),
                      })
                    }
                  >
                    Hapus foto
                  </button>
                )}
              </div>
              <input
                ref={kameraRef}
                type="file"
                accept="image/*"
                capture="environment"
                hidden
                onChange={pilihFoto}
              />
              <input
                ref={galeriRef}
                type="file"
                accept="image/*"
                hidden
                onChange={pilihFoto}
              />
              {uploadBusy && <span className="adm-note">Mengunggah foto…</span>}
              {form.foto && !uploadBusy && (
                <button
                  type="button"
                  className="kb-photo-btn"
                  onClick={() => bukaFoto(form.foto, form.judul || "Foto tugas")}
                  aria-label="Perbesar pratinjau foto"
                >
                  <Image
                    src={imageUrlTampil(form.foto)}
                    alt="Pratinjau foto tugas"
                    width={600}
                    height={400}
                    unoptimized
                    className="adm-prev"
                  />
                </button>
              )}
            </div>

            <div className="adm-col" style={{ gap: 8 }}>
              <span className="kb-upload-label">Dokumen (opsional)</span>
              <div className="kb-upload-row">
                <button
                  type="button"
                  className="adm-btn small ghost"
                  disabled={dokBusy}
                  onClick={() => dokumenRef.current?.click()}
                >
                  Upload dokumen
                </button>
                {form.dokumen && !dokBusy && (
                  <>
                    <button
                      type="button"
                      className="kb-doc-link"
                      onClick={() =>
                        bukaDokumen(form.dokumen, form.dokumenNama || "Dokumen")
                      }
                    >
                      {form.dokumenNama || "Dokumen"}
                    </button>
                    <button
                      type="button"
                      className="adm-btn small ghost"
                      disabled={!!confirmTarget}
                      onClick={() =>
                        setConfirmTarget({
                          title: "Hapus dokumen lampiran?",
                          description: `Dokumen "${form.dokumenNama || "Dokumen"}" akan dihapus dari tugas ini.`,
                          confirmLabel: "Hapus",
                          onConfirm: () =>
                            setForm((p) => ({ ...p, dokumen: "", dokumenNama: "" })),
                        })
                      }
                    >
                      Hapus
                    </button>
                  </>
                )}
              </div>
              <input
                ref={dokumenRef}
                type="file"
                hidden
                accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv"
                onChange={pilihDokumen}
              />
              {dokBusy && <span className="adm-note">Mengunggah dokumen…</span>}
              <span className="adm-note">
                PDF, Word, Excel, PowerPoint, atau teks. Maksimal 4 MB.
              </span>
            </div>

            {formErr && <p className="adm-err">{formErr}</p>}

            <div className="adm-row kb-modal-footer">
              <button
                type="submit"
                className="adm-btn"
                disabled={busy || uploadBusy || dokBusy}
              >
                {busy ? "Menyimpan…" : editId ? "Simpan Perubahan" : "Tambah ke Board"}
              </button>
              <button
                type="button"
                className="adm-btn ghost"
                disabled={busy}
                onClick={closeForm}
              >
                Batal
              </button>
            </div>
          </form>
        </div>
      )}

      {dokLihat && (
        <div
          className="kb-modal-backdrop kb-doc-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setDokLihat(null);
          }}
        >
          <div
            className="adm-card kb-doc-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="kb-doc-title"
          >
            <div className="adm-row kb-doc-head">
              <h2 id="kb-doc-title" className="adm-cardtitle kb-doc-title">
                {dokLihat.nama}
              </h2>
              <div className="kb-doc-actions">
                <button
                  type="button"
                  className="adm-btn small"
                  onClick={() =>
                    void unduhBerkas(
                      dokLihat.url,
                      /\.[a-z0-9]+$/i.test(dokLihat.nama)
                        ? dokLihat.nama
                        : namaBerkasDariUrl(dokLihat.url, "dokumen"),
                    )
                  }
                >
                  Download
                </button>
                <button
                  type="button"
                  className="adm-btn small ghost"
                  onClick={() =>
                    window.open(
                      urlPreviewDokumen(dokLihat.url),
                      "_blank",
                      "noopener,noreferrer",
                    )
                  }
                >
                  Tab baru
                </button>
                <button
                  type="button"
                  className="adm-btn small ghost"
                  autoFocus
                  onClick={() => setDokLihat(null)}
                >
                  Tutup
                </button>
              </div>
            </div>
            <iframe
              className="kb-doc-frame"
              src={urlPreviewDokumen(dokLihat.url)}
              title={`Dokumen ${dokLihat.nama}`}
            />
          </div>
        </div>
      )}

      {fotoLihat && (
        <div
          className="kb-lightbox"
          role="dialog"
          aria-modal="true"
          aria-label={`Foto ${fotoLihat.judul}`}
        >
          <div className="kb-lightbox-bar">
            <span className="kb-lightbox-title">{fotoLihat.judul}</span>
            <div className="kb-lightbox-actions">
              <div
                className="kb-lightbox-zoomset"
                role="group"
                aria-label="Zoom foto"
              >
                <button
                  type="button"
                  className="kb-lightbox-btn"
                  aria-label="Perkecil"
                  disabled={fotoZoom <= 1}
                  onClick={() => setFotoZoom((z) => Math.max(1, z - 0.5))}
                >
                  −
                </button>
                <span className="kb-lightbox-zoom" aria-live="polite">
                  {Math.round(fotoZoom * 100)}%
                </span>
                <button
                  type="button"
                  className="kb-lightbox-btn"
                  aria-label="Perbesar"
                  disabled={fotoZoom >= 4}
                  onClick={() => setFotoZoom((z) => Math.min(4, z + 0.5))}
                >
                  +
                </button>
              </div>
              <button
                type="button"
                className="kb-lightbox-btn"
                onClick={() =>
                  void unduhBerkas(
                    fotoLihat.downloadUrl,
                    namaBerkasDariUrl(fotoLihat.downloadUrl, "foto.jpg"),
                  )
                }
              >
                Download
              </button>
              <button
                type="button"
                className="kb-lightbox-btn"
                autoFocus
                onClick={() => setFotoLihat(null)}
              >
                Tutup
              </button>
            </div>
          </div>
          <div
            ref={lightboxBodyRef}
            className="kb-lightbox-body"
            onClick={(e) => {
              if (e.target === e.currentTarget) setFotoLihat(null);
            }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={fotoLihat.url}
              alt={`Foto ${fotoLihat.judul}`}
              className="kb-lightbox-img"
              referrerPolicy="no-referrer"
              onDoubleClick={() => setFotoZoom((z) => (z === 1 ? 2 : 1))}
              onLoad={(e) => {
                const img = e.currentTarget;
                const body = lightboxBodyRef.current;
                if (!body || !img.naturalWidth || !img.naturalHeight) return;
                const rect = body.getBoundingClientRect();
                const skala = Math.min(
                  (rect.width - 28) / img.naturalWidth,
                  (rect.height - 28) / img.naturalHeight,
                  1,
                );
                setFotoBase({
                  w: Math.max(1, Math.round(img.naturalWidth * skala)),
                  h: Math.max(1, Math.round(img.naturalHeight * skala)),
                });
              }}
              style={
                fotoBase
                  ? {
                      width: fotoBase.w * fotoZoom,
                      height: fotoBase.h * fotoZoom,
                      maxWidth: "none",
                      maxHeight: "none",
                    }
                  : undefined
              }
            />
          </div>
        </div>
      )}

      <ConfirmHapusModal
        target={confirmTarget}
        onClose={() => setConfirmTarget(null)}
      />
    </div>
  );
}
