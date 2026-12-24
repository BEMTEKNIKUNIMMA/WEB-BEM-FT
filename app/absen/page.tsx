"use client";

import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import Link from "next/link";
import { KanbanSquare, LogOut, Menu, User as UserIcon, X } from "lucide-react";
import {
  onAuthStateChanged,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  type User,
} from "firebase/auth";
import {
  collection,
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  type Timestamp,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { auth } from "@/lib/firebase-auth";
import { ABS_AUTO_TUTUP_MIN, ABS_GRACE_MIN } from "@/lib/konfig";
import {
  batasGraceTelat,
  batasTutupOtomatis,
  fmtJam,
  fmtJamMenit,
  isSesiTutup,
  kompresFotoIzin,
  spDariAlpha,
  statusKehadiran,
  sudahJamMulai,
  waktuTransisiBerikutnya,
  type Sesi,
  type AbsenRecord,
} from "@/lib/absen";
import { FotoBuktiModal, type FotoBuktiPreview } from "@/app/components/FotoBuktiModal";
import {
  ConfirmHapusModal,
  type ConfirmHapusTarget,
} from "@/app/components/ConfirmHapusModal";

const MAX_ALASAN = 300;

const STATUS_INFO: Record<
  AbsenRecord["status"],
  { badge: string; icon: string; cardClass: string; doneText: string }
> = {
  hadir: {
    badge: "Hadir",
    icon: "✓",
    cardClass: "is-hadir",
    doneText: "Sudah absen, kehadiran tercatat",
  },
  telat: {
    badge: "Telat",
    icon: "⏰",
    cardClass: "is-telat",
    doneText: "Sudah absen, tercatat telat",
  },
  ijin: {
    badge: "Izin",
    icon: "📝",
    cardClass: "is-ijin",
    doneText: "Izin tercatat untuk sesi ini",
  },
  alpha: {
    badge: "Alpha",
    icon: "!",
    cardClass: "is-alpha",
    doneText: "Tercatat alpha oleh admin",
  },
};

export default function AbsenPage() {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [namaSaya, setNamaSaya] = useState("");
  const [anggotaSejak, setAnggotaSejak] = useState<Timestamp | null>(null);
  const [anggotaStatus, setAnggotaStatus] = useState<
    "loading" | "aktif" | "nonaktif" | "bukan" | "error"
  >("loading");
  const [isAdmin, setIsAdmin] = useState(false);
  const [semuaSesi, setSemuaSesi] = useState<Sesi[]>([]);
  const [sesiLoaded, setSesiLoaded] = useState(false);
  const [loadErr, setLoadErr] = useState("");
  const [rekaman, setRekaman] = useState<Record<string, AbsenRecord | null>>({});
  const [riwayatSemua, setRiwayatSemua] = useState(false);
  const [err, setErr] = useState("");
  const [info, setInfo] = useState("");
  const [mode, setMode] = useState<"login" | "daftar">("login");
  const [email, setEmail] = useState("");
  const [sand, setSand] = useState("");
  const [busy, setBusy] = useState(false);
  const [busySesiId, setBusySesiId] = useState<string | null>(null);
  const [izinSesiId, setIzinSesiId] = useState<string | null>(null);
  const [alasan, setAlasan] = useState("");
  const [fotoBukti, setFotoBukti] = useState("");
  const [fotoNama, setFotoNama] = useState("");
  const [fotoBusy, setFotoBusy] = useState(false);
  const [izinErr, setIzinErr] = useState("");
  const [fotoModal, setFotoModal] = useState<FotoBuktiPreview | null>(null);
  const [confirmTarget, setConfirmTarget] = useState<ConfirmHapusTarget | null>(null);
  const [sekarang, setSekarang] = useState(() => new Date());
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
    if (!auth) return;
    return onAuthStateChanged(auth, (u) => {
      setUser(u);
      setAnggotaStatus("loading");
      setIsAdmin(false);
      if (!u) {
        setNamaSaya("");
        setAnggotaSejak(null);
        setRekaman({});
        setRiwayatSemua(false);
        setIzinSesiId(null);
        setAlasan("");
        setFotoBukti("");
        setFotoNama("");
        setFotoBusy(false);
        setIzinErr("");
        setFotoModal(null);
      }
    });
  }, []);

  // sinkronkan jam sekarang secara berkala & saat tab aktif kembali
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

  // jadwalkan pembaruan tepat pada transisi jam mulai, batas telat (30 mnt), dan tutup otomatis (60 mnt)
  useEffect(() => {
    const nowMs = Date.now();
    const berikutnya = waktuTransisiBerikutnya(semuaSesi, nowMs);
    if (!berikutnya) return;
    const delay = Math.min(berikutnya - nowMs, 2_147_483_647);
    const timeout = setTimeout(() => setSekarang(new Date()), delay);
    return () => clearTimeout(timeout);
  }, [semuaSesi, sekarang]);

  // profil anggota (nama + tanggal bergabung + status aktif) & cek status admin
  useEffect(() => {
    const em = user?.email?.trim().toLowerCase();
    if (!db || !em) return;
    let cancelled = false;

    Promise.all([
      getDoc(doc(db, "anggota", em)),
      getDoc(doc(db, "admins", em)).catch(() => null),
    ])
      .then(([dAnggota, dAdmin]) => {
        if (cancelled) return;
        setIsAdmin(!!dAdmin?.exists());
        if (dAnggota.exists()) {
          const data = dAnggota.data();
          setNamaSaya((data.nama as string) ?? "");
          setAnggotaSejak((data.createdAt as Timestamp | undefined) ?? null);
          setAnggotaStatus(data.aktif === true ? "aktif" : "nonaktif");
        } else {
          setNamaSaya("");
          setAnggotaSejak(null);
          setAnggotaStatus("bukan");
        }
      })
      .catch(() => {
        if (cancelled) return;
        setAnggotaStatus("error");
      });

    return () => {
      cancelled = true;
    };
  }, [user]);

  // daftar semua sesi dari Firestore; pemisahan buka/tutup mengikuti jam sekarang
  useEffect(() => {
    if (!db) return;
    return onSnapshot(
      collection(db, "sesi"),
      (s) => {
        const semua = s.docs.map((x) => ({
          id: x.id,
          judul: (x.data().judul as string) ?? "(tanpa judul)",
          mulai: (x.data().mulai as Sesi["mulai"]) ?? null,
          status: (x.data().status as Sesi["status"]) ?? "tutup",
          bukaManual: x.data().bukaManual === true,
        }));
        setSemuaSesi(semua);
        setSesiLoaded(true);
        setLoadErr("");
        // ambil record saya utk tiap sesi hanya jika anggota aktif
        if (user?.email && anggotaStatus === "aktif") {
          const id = user.email.trim().toLowerCase();
          semua.forEach((sx) => {
            getDoc(doc(db!, "absensi", `${sx.id}_${id}`))
              .then((d) =>
                setRekaman((p) => ({
                  ...p,
                  [sx.id]: d.exists()
                    ? ({ id: d.id, ...(d.data() as object) } as AbsenRecord)
                    : null,
                })),
              )
              .catch(() => undefined);
          });
        }
      },
      () => {
        setSesiLoaded(true);
        setLoadErr("Gagal memuat daftar sesi. Muat ulang halaman atau coba lagi.");
      },
    );
  }, [user, anggotaStatus]);

  const sesi = useMemo(
    () =>
      semuaSesi
        .filter((x) => !isSesiTutup(x, sekarang))
        .sort((a, b) => (a.mulai?.seconds ?? 0) - (b.mulai?.seconds ?? 0)),
    [semuaSesi, sekarang],
  );

  const sesiTutup = useMemo(
    () =>
      semuaSesi
        .filter((x) => isSesiTutup(x, sekarang))
        .sort((a, b) => (b.mulai?.seconds ?? 0) - (a.mulai?.seconds ?? 0)),
    [semuaSesi, sekarang],
  );

  const rekapSaya = useMemo(() => {
    let hadir = 0;
    let telat = 0;
    let ijin = 0;
    let alpha = 0;

    for (const sx of sesi) {
      const r = rekaman[sx.id];
      if (!r || r.autoAlpha) continue;
      if (r.status === "hadir") hadir++;
      else if (r.status === "telat") telat++;
      else if (r.status === "ijin") ijin++;
      else if (r.status === "alpha") alpha++;
    }

    const sejakSec = anggotaSejak?.seconds ?? 0;
    for (const sx of sesiTutup) {
      const r = rekaman[sx.id];
      if (r) {
        if (r.status === "hadir") hadir++;
        else if (r.status === "telat") telat++;
        else if (r.status === "ijin") ijin++;
        else if (r.status === "alpha") alpha++;
      } else if (r === null) {
        const mulaiSec = sx.mulai?.seconds ?? 0;
        if (!sejakSec || !mulaiSec || mulaiSec >= sejakSec) alpha++;
      }
    }

    return { hadir, telat, ijin, alpha, sp: spDariAlpha(alpha) };
  }, [sesi, sesiTutup, rekaman, anggotaSejak]);

  async function lupaPassword() {
    setErr("");
    setInfo("");
    if (!auth) return setErr("Firebase belum dikonfigurasi.");
    const em = email.trim().toLowerCase();
    if (!em || !em.includes("@")) {
      return setErr("Masukkan email kamu dulu untuk reset password.");
    }
    setBusy(true);
    try {
      await sendPasswordResetEmail(auth, em);
      setInfo("Link reset password sudah dikirim ke email kamu. Cek folder inbox atau spam.");
    } catch {
      setErr("Gagal mengirim email reset. Pastikan email sudah terdaftar.");
    } finally {
      setBusy(false);
    }
  }

  async function authSubmit(e: FormEvent) {
    e.preventDefault();
    setErr("");
    setInfo("");
    if (!db) return setErr("Firebase belum dikonfigurasi.");
    setBusy(true);
    const em = email.trim().toLowerCase();
    try {
      if (mode === "daftar") {
        const cek = await getDoc(doc(db, "anggota", em));
        if (!cek.exists() || cek.data().aktif !== true)
          throw new Error("EMAIL-TIDAK-TERDAFTAR");
        await createUserWithEmailAndPassword(auth!, em, sand);
        setInfo("Berhasil daftar! Silakan check-in di bawah.");
      } else {
        await signInWithEmailAndPassword(auth!, em, sand);
      }
      setSand("");
    } catch (e2) {
      const m = (e2 as { code?: string; message?: string }).code ?? "";
      setErr(
        m === "EMAIL-TIDAK-TERDAFTAR"
          ? "Email kamu belum terdaftar sebagai anggota. Hubungi admin."
          : m.includes("already")
            ? "Akun sudah ada. Silakan Masuk."
            : m.includes("password") || m.includes("user-not-found")
              ? "Email/password salah."
              : "Gagal. Coba lagi atau hubungi admin.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function simpanAbsen(
    s: Sesi,
    status: "hadir" | "telat" | "ijin",
    alasanText?: string,
    fotoData?: string,
  ): Promise<boolean> {
    if (!db || !user?.email) return false;
    setErr("");
    setIzinErr("");
    setBusySesiId(s.id);
    const em = user.email.trim().toLowerCase();
    const docRef = doc(db, "absensi", `${s.id}_${em}`);
    try {
      const data: {
        sesiId: string;
        email: string;
        nama: string;
        status: "hadir" | "telat" | "ijin";
        masukJam: ReturnType<typeof serverTimestamp>;
        alasan?: string;
        fotoBukti?: string;
      } = {
        sesiId: s.id,
        email: em,
        nama: namaSaya,
        status,
        masukJam: serverTimestamp(),
      };
      if (alasanText) data.alasan = alasanText;
      if (fotoData) data.fotoBukti = fotoData;

      await setDoc(docRef, data);
      const snap = await getDoc(docRef).catch(() => null);
      setRekaman((p) => ({
        ...p,
        [s.id]: snap?.exists()
          ? ({ id: snap.id, ...(snap.data() as object) } as AbsenRecord)
          : {
              id: `${s.id}_${em}`,
              sesiId: s.id,
              email: em,
              nama: namaSaya,
              status,
              masukJam: null,
              keluarJam: null,
              ...(alasanText ? { alasan: alasanText } : {}),
              ...(fotoData ? { fotoBukti: fotoData } : {}),
            },
      }));
      return true;
    } catch {
      getDoc(docRef)
        .then((d) => {
          if (d.exists()) {
            setRekaman((p) => ({
              ...p,
              [s.id]: { id: d.id, ...(d.data() as object) } as AbsenRecord,
            }));
          }
        })
        .catch(() => undefined);
      return false;
    } finally {
      setBusySesiId(null);
    }
  }

  async function checkIn(s: Sesi) {
    const sekarangCheck = new Date();
    if (isSesiTutup(s, sekarangCheck)) {
      setSekarang(sekarangCheck);
      setErr(
        `Sesi rapat sudah ditutup otomatis karena melewati batas ${ABS_AUTO_TUTUP_MIN} menit.`,
      );
      return;
    }
    if (!sudahJamMulai(s.mulai, sekarangCheck)) {
      setSekarang(sekarangCheck);
      setErr(`Check-in baru dibuka mulai ${fmtJam(s.mulai)}.`);
      return;
    }
    const ok = await simpanAbsen(s, statusKehadiran(s.mulai, sekarangCheck));
    if (!ok) {
      setErr(
        "Check-in gagal. Sesi mungkin belum dimulai, sudah ditutup, atau kamu sudah absen.",
      );
    }
  }

  function bukaFormIzin(sesiId: string) {
    setIzinSesiId(sesiId);
    setAlasan("");
    setFotoBukti("");
    setFotoNama("");
    setFotoBusy(false);
    setIzinErr("");
    setErr("");
  }

  function tutupFormIzin() {
    setIzinSesiId(null);
    setAlasan("");
    setFotoBukti("");
    setFotoNama("");
    setFotoBusy(false);
    setIzinErr("");
  }

  async function pilihFoto(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setFotoBusy(true);
    setIzinErr("");
    try {
      const compressed = await kompresFotoIzin(file);
      setFotoBukti(compressed);
      setFotoNama(file.name);
    } catch (e2) {
      setFotoBukti("");
      setFotoNama("");
      setIzinErr(e2 instanceof Error ? e2.message : "Gagal memproses foto.");
    } finally {
      setFotoBusy(false);
    }
  }

  async function kirimIzin(e: FormEvent, s: Sesi) {
    e.preventDefault();
    if (fotoBusy) return;
    const sekarangCheck = new Date();
    if (isSesiTutup(s, sekarangCheck)) {
      setSekarang(sekarangCheck);
      setIzinErr(
        `Sesi rapat sudah ditutup otomatis (${ABS_AUTO_TUTUP_MIN} menit).`,
      );
      return;
    }
    const teks = alasan.trim();
    if (teks.length < 3) {
      setIzinErr("Tuliskan alasan izin minimal 3 karakter.");
      return;
    }
    if (teks.length > MAX_ALASAN) {
      setIzinErr(`Alasan izin maksimal ${MAX_ALASAN} karakter.`);
      return;
    }
    if (!fotoBukti) {
      setIzinErr("Foto bukti izin wajib dilampirkan.");
      return;
    }
    const ok = await simpanAbsen(s, "ijin", teks, fotoBukti);
    if (ok) {
      tutupFormIzin();
    } else {
      setIzinErr("Pengajuan izin gagal. Kamu mungkin sudah absen atau sesi sudah ditutup.");
    }
  }

  if (!auth || !db)
    return (
      <div className="abs-page">
        <p className="adm-note">Firebase belum dikonfigurasi.</p>
      </div>
    );
  if (user === undefined) return null;

  if (!user) {
    return (
      <div className="abs-page">
        <div className="abs-hero">
          <Link href="/" className="abs-hero-logo">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/logo-mark.png" alt="BEM FT" width={36} height={36} />
            <span>BEM FT UNIMMA</span>
          </Link>
          <h1>Absensi Anggota</h1>
          <p>Khusus anggota BEM FT. Masuk untuk absen sesi yang sedang buka. Belum punya akun? Daftar sekali, terverifikasi anggota.</p>
        </div>
        <div className="abs-kartu abs-kartu--login">
          <form onSubmit={authSubmit} className="adm-col">
            <label>
              Email
              <input
                className="adm-in"
                type="email"
                required
                autoComplete="username"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </label>
            <label>
              Password
              <input
                className="adm-in"
                type="password"
                required
                autoComplete={mode === "login" ? "current-password" : "new-password"}
                value={sand}
                onChange={(e) => setSand(e.target.value)}
              />
            </label>
            {err && <p className="adm-err">{err}</p>}
            {info && <p className="adm-note">{info}</p>}
            <button className="adm-btn full" disabled={busy}>
              {busy ? "Memproses…" : mode === "login" ? "Masuk" : "Daftar (sekali saja)"}
            </button>
            {mode === "login" && (
              <div style={{ textAlign: "center" }}>
                <button
                  type="button"
                  className="abs-link"
                  style={{ fontSize: 13 }}
                  disabled={busy}
                  onClick={lupaPassword}
                >
                  Lupa password?
                </button>
              </div>
            )}
            <p className="adm-note" style={{ textAlign: "center", margin: 0 }}>
              {mode === "login" ? (
                <>
                  Pertama kali?{" "}
                  <button
                    type="button"
                    className="abs-link"
                    onClick={() => { setMode("daftar"); setErr(""); }}
                  >
                    Daftar akun
                  </button>
                </>
              ) : (
                <>
                  Sudah punya akun?{" "}
                  <button
                    type="button"
                    className="abs-link"
                    onClick={() => { setMode("login"); setErr(""); }}
                  >
                    Masuk
                  </button>
                </>
              )}
            </p>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="abs-page">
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

            <nav className="kb-nav-links kb-desktop-only" aria-label="Navigasi Absensi">
              <Link className="kb-nav-link" href="/kanban">
                <KanbanSquare size={14} aria-hidden /> Kanban
              </Link>
            </nav>
          </div>

          <div className="kb-top-actions">
            <button
              className="kb-logout-btn kb-desktop-only"
              type="button"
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
          <div className="kb-mobile-drawer" role="region" aria-label="Menu Absensi">
            <div className="kb-mobile-user">
              <UserIcon size={14} aria-hidden />
              <span>{namaSaya || user.email}</span>
            </div>
            <nav className="kb-mobile-nav" aria-label="Navigasi seluler">
              <Link
                className="kb-mobile-item"
                href="/kanban"
                onClick={() => setNavMenuOpen(false)}
              >
                <KanbanSquare size={16} aria-hidden />
                <span>Kanban</span>
              </Link>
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

      <section className="kb-board-head" aria-label="Info halaman absensi">
        <div className="kb-board-heading">
          <h1>Absensi</h1>
          <p>{namaSaya ? `${namaSaya} · ${user.email}` : user.email}</p>
        </div>
      </section>

      {err && <p className="adm-err">{err}</p>}
      {loadErr && <p className="adm-err">{loadErr}</p>}

      {anggotaStatus === "loading" ? (
        <div className="abs-kartu abs-kartu--empty" aria-live="polite">
          <p>Memeriksa status keanggotaan…</p>
        </div>
      ) : anggotaStatus === "error" ? (
        <div className="abs-kartu abs-kartu--empty">
          <p className="adm-err">Gagal memeriksa status keanggotaan. Muat ulang halaman atau coba lagi.</p>
        </div>
      ) : anggotaStatus !== "aktif" ? (
        <div className="abs-kartu abs-kartu--empty">
          <div className="abs-empty-icon" aria-hidden="true">
            {isAdmin ? "🛡️" : "ℹ️"}
          </div>
          <h3>
            {isAdmin
              ? "Akun Admin (Tidak Wajib Absen)"
              : anggotaStatus === "nonaktif"
                ? "Status Anggota Non-Aktif"
                : "Belum Terdaftar sebagai Anggota"}
          </h3>
          <p>
            {isAdmin
              ? `Akun ${user.email} merupakan akun admin dan tidak terdaftar sebagai anggota aktif, sehingga tidak wajib absen dan tidak dikenakan Alpha/SP.`
              : anggotaStatus === "nonaktif"
                ? `Akun ${user.email} sedang berstatus non-aktif, sehingga tidak diwajibkan absen dan tidak dikenakan Alpha/SP.`
                : `Email ${user.email} belum terdaftar sebagai anggota aktif, sehingga tidak diwajibkan absen dan tidak dikenakan Alpha/SP.`}
          </p>
          <div className="abs-actions" style={{ justifyContent: "center", marginTop: 12 }}>
            {isAdmin && (
              <Link href="/admin" className="adm-btn">
                Buka Panel Admin
              </Link>
            )}
            <button
              type="button"
              className="adm-btn ghost"
              onClick={() => signOut(auth!)}
            >
              Keluar &amp; ganti akun
            </button>
          </div>
        </div>
      ) : !sesiLoaded ? (
        <div className="abs-kartu abs-kartu--empty" aria-live="polite">
          <p>Memuat sesi absensi…</p>
        </div>
      ) : sesi.length === 0 ? (
        <div className="abs-kartu abs-kartu--empty">
          <div className="abs-empty-icon" aria-hidden="true">🗓️</div>
          <h3>Tidak ada sesi buka</h3>
          <p>Nantikan pengumuman rapat / proker berikutnya. Sesi yang dibuka admin akan muncul di sini.</p>
        </div>
      ) : (
        sesi.map((s) => {
          const rawR = rekaman[s.id];
          const r = rawR && !rawR.autoAlpha ? rawR : null;
          const sudahAda = !!r;
          const belumMulai = !sudahJamMulai(s.mulai, sekarang);
          const faseSekarang = !belumMulai && !sudahAda ? statusKehadiran(s.mulai, sekarang) : null;
          const batasGraceMs = batasGraceTelat(s.mulai);
          const batasTutupMs = batasTutupOtomatis(s.mulai);
          const lewatAutoTutup =
            !!s.bukaManual && batasTutupMs !== null && sekarang.getTime() > batasTutupMs;
          const stInfo = r ? STATUS_INFO[r.status] : null;
          const sedangIzin = izinSesiId === s.id;
          const sedangProses = busySesiId === s.id;
          const inputId = `alasan-${s.id}`;
          return (
            <div key={s.id} className={`abs-kartu abs-sesi-card ${stInfo ? stInfo.cardClass : ""}`}>
              <div className="abs-sesi-head">
                <div className="abs-sesi-title">
                  <span className="abs-sesi-icon" aria-hidden="true">{stInfo ? stInfo.icon : "📋"}</span>
                  <h2>{s.judul}</h2>
                </div>
                <span className="abs-badge" data-st={r?.status ?? ""}>
                  {stInfo ? stInfo.badge : belumMulai ? "Belum mulai" : "Belum absen"}
                </span>
              </div>
              <p className="abs-meta">
                Mulai {fmtJam(s.mulai)}
                {s.bukaManual
                  ? " · dibuka manual admin"
                  : batasGraceMs !== null && batasTutupMs !== null
                    ? ` · hadir s/d ${fmtJamMenit(batasGraceMs)} · telat s/d ${fmtJamMenit(batasTutupMs)} (tutup otomatis)`
                    : ` · toleransi telat ${ABS_GRACE_MIN} menit`}
                {r?.masukJam ? "" : r ? " · baru tersimpan" : ""}
              </p>
              <div className="abs-jam">
                <span>
                  {r?.status === "ijin" ? "Diajukan: " : "Masuk: "}
                  <strong>{fmtJam(r?.masukJam ?? undefined)}</strong>
                </span>
              </div>
              {r?.status === "ijin" && (r.alasan || r.fotoBukti) && (
                <div className="abs-alasan">
                  {r.alasan && (
                    <>
                      <span className="abs-alasan-label">Alasan izin</span>
                      <p>{r.alasan}</p>
                    </>
                  )}
                  {r.fotoBukti && (
                    <button
                      type="button"
                      className="abs-foto-card"
                      onClick={() =>
                        setFotoModal({
                          src: r.fotoBukti!,
                          judul: s.judul,
                          alasan: r.alasan,
                        })
                      }
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={r.fotoBukti} alt="Foto bukti izin" width={64} height={48} />
                      <span>Lihat foto bukti izin</span>
                    </button>
                  )}
                </div>
              )}
              {!sudahAda ? (
                sedangIzin ? (
                  <form
                    className="abs-izin-form"
                    onSubmit={(e) => kirimIzin(e, s)}
                    onKeyDown={(e) => {
                      if (e.key === "Escape") tutupFormIzin();
                    }}
                  >
                    <label htmlFor={inputId}>
                      Alasan izin
                      <textarea
                        id={inputId}
                        className="adm-in"
                        rows={3}
                        maxLength={MAX_ALASAN}
                        required
                        placeholder="Contoh: Sakit, ada kelas pengganti, atau keperluan keluarga"
                        value={alasan}
                        onChange={(e) => {
                          setAlasan(e.target.value);
                          if (izinErr) setIzinErr("");
                        }}
                        disabled={sedangProses}
                      />
                    </label>
                    <div className="abs-izin-meta">
                      <span>Pengajuan izin bersifat final untuk sesi ini.</span>
                      <span className="abs-char">{alasan.trim().length}/{MAX_ALASAN}</span>
                    </div>
                    <div className="abs-foto-field">
                      <label htmlFor={`foto-${s.id}`}>
                        Foto bukti izin (wajib)
                        <input
                          id={`foto-${s.id}`}
                          className="abs-foto-input"
                          type="file"
                          accept="image/*"
                          onChange={pilihFoto}
                          disabled={sedangProses || fotoBusy}
                        />
                      </label>
                      {fotoBusy && (
                        <p className="adm-note" aria-live="polite">
                          Memproses dan mengompres foto…
                        </p>
                      )}
                      {fotoBukti && !fotoBusy && (
                        <div className="abs-foto-preview">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={fotoBukti}
                            alt="Preview foto bukti izin"
                            width={72}
                            height={54}
                          />
                          <div className="abs-foto-meta">
                            <strong>{fotoNama || "Foto siap dikirim"}</strong>
                            <span>
                              Terkompres ~{Math.max(1, Math.round((fotoBukti.length * 3) / 4 / 1024))} KB
                            </span>
                          </div>
                          <button
                            type="button"
                            className="adm-btn small ghost"
                            onClick={() =>
                              setConfirmTarget({
                                title: "Hapus foto bukti?",
                                description: `Foto bukti izin "${fotoNama || "lampiran ini"}" akan dihapus.`,
                                confirmLabel: "Hapus",
                                onConfirm: () => {
                                  setFotoBukti("");
                                  setFotoNama("");
                                },
                              })
                            }
                            disabled={sedangProses || !!confirmTarget}
                          >
                            Hapus
                          </button>
                        </div>
                      )}
                    </div>
                    {izinErr && <p className="adm-err">{izinErr}</p>}
                    <div className="abs-izin-actions">
                      <button
                        type="button"
                        className="adm-btn ghost"
                        onClick={tutupFormIzin}
                        disabled={sedangProses}
                      >
                        Batal
                      </button>
                      <button
                        type="submit"
                        className="adm-btn"
                        disabled={sedangProses || fotoBusy}
                      >
                        {sedangProses ? "Mengirim…" : "Kirim izin"}
                      </button>
                    </div>
                  </form>
                ) : (
                  <>
                    {belumMulai && (
                      <p className="abs-wait" role="status">
                        Check-in baru dibuka pada <strong>{fmtJam(s.mulai)}</strong>. Jika berhalangan, kamu sudah bisa mengajukan izin sekarang.
                      </p>
                    )}
                    {!belumMulai && lewatAutoTutup && (
                      <p className="abs-wait" role="status">
                        Sesi dibuka manual oleh admin setelah batas {ABS_AUTO_TUTUP_MIN} menit. Check-in saat ini akan tercatat <strong>Telat</strong>.
                      </p>
                    )}
                    {!belumMulai && !lewatAutoTutup && faseSekarang === "telat" && (
                      <p className="abs-wait" role="status">
                        Sudah lewat {ABS_GRACE_MIN} menit dari jam mulai, check-in sekarang akan tercatat <strong>Telat</strong>. Sesi tutup otomatis pukul <strong>{fmtJamMenit(batasTutupMs)}</strong>.
                      </p>
                    )}
                    <div className="abs-actions">
                      <button
                        type="button"
                        className="adm-btn abs-cta"
                        onClick={() => checkIn(s)}
                        disabled={sedangProses || belumMulai}
                      >
                        <span>
                          {sedangProses
                            ? "Memproses…"
                            : belumMulai
                              ? "Check-in belum dibuka"
                              : faseSekarang === "telat"
                                ? "Check-in sekarang (Telat)"
                                : "Check-in sekarang"}
                        </span>
                        {!belumMulai && <span aria-hidden="true">→</span>}
                      </button>
                      <button
                        type="button"
                        className="adm-btn ghost abs-izin-btn"
                        onClick={() => bukaFormIzin(s.id)}
                        disabled={sedangProses}
                        aria-expanded={sedangIzin}
                      >
                        Ajukan izin
                      </button>
                    </div>
                  </>
                )
              ) : (
                <div className="abs-done">
                  <span className="abs-done-icon" aria-hidden="true">{stInfo?.icon}</span>
                  <span>{stInfo?.doneText}</span>
                </div>
              )}
            </div>
          );
        })
      )}
      <FotoBuktiModal preview={fotoModal} onClose={() => setFotoModal(null)} />
      <ConfirmHapusModal
        target={confirmTarget}
        onClose={() => setConfirmTarget(null)}
      />

      {anggotaStatus === "aktif" && sesiLoaded && (sesiTutup.length > 0 || rekapSaya.hadir + rekapSaya.telat + rekapSaya.ijin + rekapSaya.alpha > 0) && (
        <section className="abs-kartu abs-riwayat" aria-label="Riwayat kehadiran">
          <div className="abs-sesi-head">
            <h2>Riwayat &amp; Rekap Saya</h2>
            {rekapSaya.sp !== "-" && (
              <span className="abs-badge" data-st="alpha">
                {rekapSaya.sp}
              </span>
            )}
          </div>
          <div className="abs-stats">
            <div className="abs-stat">
              <span>Hadir</span>
              <strong>{rekapSaya.hadir}</strong>
            </div>
            <div className="abs-stat">
              <span>Telat</span>
              <strong>{rekapSaya.telat}</strong>
            </div>
            <div className="abs-stat">
              <span>Izin</span>
              <strong>{rekapSaya.ijin}</strong>
            </div>
            <div className="abs-stat">
              <span>Alpha</span>
              <strong>{rekapSaya.alpha}</strong>
            </div>
          </div>
          {sesiTutup.length > 0 && (
            <>
              <div className="abs-riwayat-list">
                {(riwayatSemua ? sesiTutup : sesiTutup.slice(0, 5)).map((sx) => {
                  const r = rekaman[sx.id];
                  const sejakSec = anggotaSejak?.seconds ?? 0;
                  const mulaiSec = sx.mulai?.seconds ?? 0;
                  const sebelumGabung = !r && !!sejakSec && !!mulaiSec && mulaiSec < sejakSec;
                  const st = r
                    ? STATUS_INFO[r.status]
                    : r === null && !sebelumGabung
                      ? STATUS_INFO.alpha
                      : null;
                  return (
                    <div key={sx.id} className="abs-riwayat-row">
                      <div className="abs-riwayat-info">
                        <strong>{sx.judul}</strong>
                        <small>{fmtJam(sx.mulai)}</small>
                        {r?.status === "ijin" && r.alasan && (
                          <small className="abs-riwayat-alasan">Izin: {r.alasan}</small>
                        )}
                      </div>
                      <div className="abs-riwayat-right">
                        <span
                          className="abs-badge"
                          data-st={
                            r
                              ? r.status
                              : r === null && !sebelumGabung
                                ? "alpha"
                                : ""
                          }
                        >
                          {r === undefined
                            ? "Memuat"
                            : sebelumGabung
                              ? "Belum gabung"
                              : st?.badge}
                        </span>
                        {r?.fotoBukti && (
                          <button
                            type="button"
                            className="adm-foto-btn"
                            onClick={() =>
                              setFotoModal({
                                src: r.fotoBukti!,
                                judul: sx.judul,
                                alasan: r.alasan,
                              })
                            }
                          >
                            Foto
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
              {sesiTutup.length > 5 && (
                <button
                  type="button"
                  className="abs-link"
                  style={{ alignSelf: "flex-start", fontSize: 13 }}
                  onClick={() => setRiwayatSemua((v) => !v)}
                >
                  {riwayatSemua
                    ? "Tampilkan 5 terbaru"
                    : `Lihat semua (${sesiTutup.length} sesi)`}
                </button>
              )}
            </>
          )}
        </section>
      )}
    </div>
  );
}
