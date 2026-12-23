"use client";

import { Suspense, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  type User,
} from "firebase/auth";
import { doc, getDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { auth } from "@/lib/firebase-auth";
import { syncPicAnggotaFromDb } from "@/lib/kanban";
import {
  KanbanSquare,
  LogOut,
  Mail,
} from "lucide-react";
import { KoleksiPanel } from "./KoleksiPanel";
import { AnggotaPanel } from "./AnggotaPanel";
import { PengurusPanel } from "./PengurusPanel";
import { VisiMisiPanel } from "./VisiMisiPanel";
import { AbsensiPanel } from "./AbsensiPanel";
import { AspirasiPanel } from "./AspirasiPanel";
import { KanbanPanel } from "./KanbanPanel";

type MenuTab = "proker" | "info" | "pengurus" | "visimisi" | "anggota" | "absensi" | "kanban" | "aspirasi";

const TAB_VALID: MenuTab[] = ["proker", "info", "pengurus", "visimisi", "anggota", "absensi", "kanban", "aspirasi"];

function AdminPanel() {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const searchParams = useSearchParams();
  const [tab, setTab] = useState<MenuTab>(() => {
    const q = searchParams.get("tab") as MenuTab | null;
    if (q && TAB_VALID.includes(q)) return q;
    try {
      const ls = localStorage.getItem("admin-tab") as MenuTab | null;
      if (ls && TAB_VALID.includes(ls)) return ls;
    } catch {}
    return "proker";
  });

  const [role, setRole] = useState<"admin" | "staff" | null>(null);

  // tulis balik tab ke URL + localStorage setiap ganti
  useEffect(() => {
    try {
      localStorage.setItem("admin-tab", tab);
      const url = new URL(window.location.href);
      url.searchParams.set("tab", tab);
      window.history.replaceState(null, "", url.toString());
    } catch {}
  }, [tab]);

  useEffect(() => {
    if (!auth) return;
    return onAuthStateChanged(auth, (u) => {
      setUser(u);
      if (!u) setRole(null); // reset role on sign-out (async callback, not in effect body)
    });
  }, []);

  // hanya yang doc admins/<email>-nya ada yang boleh lihat panel admin
  useEffect(() => {
    if (!db || !user) return;
    let hidup = true;
    getDoc(doc(db, "admins", user.email!.trim().toLowerCase()))
      .then((d) => hidup && setRole(d.exists() ? "admin" : "staff"))
      .catch(() => hidup && setRole("staff"));
    return () => {
      hidup = false;
    };
  }, [user]);

  // sinkronkan daftar nama anggota aktif ke kanban_meta/pic untuk pilihan PIC di /kanban
  useEffect(() => {
    if (!db || role !== "admin") return;
    void syncPicAnggotaFromDb(db);
  }, [role]);

  if (!auth || !db)
    return (
      <div className="adm-wrap">
        <p className="adm-note">
          Firebase belum dikonfigurasi. Isi <code>.env.local</code> lalu
          restart dev server.
        </p>
      </div>
    );
  if (user === undefined) return null;
  if (!user) return <Login />;
  if (role === null) return null; // masih cek izin
  if (role === "staff") return <TendangKeAbsen />;

  return (
    <div className="adm-wrap">
      <div className="adm-top">
        <Link
          href="/"
          className="adm-brand"
          title="Kembali ke beranda BEM FT UNIMMA"
        >
          <span className="adm-logo-wrap">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              className="adm-logo"
              src="/logo-mark.png"
              alt=""
              width={36}
              height={36}
            />
          </span>
          <span className="adm-brand-text">
            <span className="adm-eyebrow">BEM FT UNIMMA</span>
            <h1 className="adm-h1">Admin BEM FT</h1>
          </span>
        </Link>
        <div className="adm-bar-actions">
          <Link className="adm-link" href="/kanban">
            <KanbanSquare size={15} aria-hidden /> Kanban
          </Link>
          <span className="adm-mail" title={user.email ?? ""}>
            <Mail size={13} aria-hidden />
            <span className="adm-mail-text">{user.email}</span>
          </span>
          <button
            className="adm-btn small ghost adm-logout"
            onClick={() => signOut(auth!)}
          >
            <LogOut size={14} aria-hidden /> Keluar
          </button>
        </div>
      </div>

      <div className="adm-tabs">
        <button
          type="button"
          className={"adm-tab" + (tab === "proker" ? " on" : "")}
          onClick={() => setTab("proker")}
        >
          Program Kerja
        </button>
        <button
          type="button"
          className={"adm-tab" + (tab === "info" ? " on" : "")}
          onClick={() => setTab("info")}
        >
          Info Terbaru
        </button>
        <button
          type="button"
          className={"adm-tab" + (tab === "pengurus" ? " on" : "")}
          onClick={() => setTab("pengurus")}
        >
          Pengurus
        </button>
        <button
          type="button"
          className={"adm-tab" + (tab === "visimisi" ? " on" : "")}
          onClick={() => setTab("visimisi")}
        >
          Visi &amp; Misi
        </button>
        <button
          type="button"
          className={"adm-tab" + (tab === "anggota" ? " on" : "")}
          onClick={() => setTab("anggota")}
        >
          Anggota
        </button>
        <button
          type="button"
          className={"adm-tab" + (tab === "absensi" ? " on" : "")}
          onClick={() => setTab("absensi")}
        >
          Absensi
        </button>
        <button
          type="button"
          className={"adm-tab" + (tab === "kanban" ? " on" : "")}
          onClick={() => setTab("kanban")}
        >
          Kanban
        </button>
        <button
          type="button"
          className={"adm-tab" + (tab === "aspirasi" ? " on" : "")}
          onClick={() => setTab("aspirasi")}
        >
          Aspirasi
        </button>
      </div>

      {tab === "proker" || tab === "info" ? (
        <KoleksiPanel key={tab} koleksi={tab} />
      ) : tab === "pengurus" ? (
        <PengurusPanel />
      ) : tab === "visimisi" ? (
        <VisiMisiPanel />
      ) : tab === "anggota" ? (
        <AnggotaPanel />
      ) : tab === "absensi" ? (
        <AbsensiPanel />
      ) : tab === "kanban" ? (
        <KanbanPanel />
      ) : tab === "aspirasi" ? (
        <AspirasiPanel />
      ) : null}
    </div>
  );
}

/* ---------------- login ---------------- */

function Login() {
  const [email, setEmail] = useState("");
  const [pw, setPw] = useState("");
  const [err, setErr] = useState("");
  const [info, setInfo] = useState("");

  async function submit(e: FormEvent) {
    e.preventDefault();
    setErr("");
    setInfo("");
    try {
      await signInWithEmailAndPassword(
        auth!,
        email.trim().toLowerCase(),
        pw,
      );
    } catch {
      setErr(
        "Gagal login: pastikan email/password benar dan akun sudah dibuat di menu Authentication.",
      );
    }
  }

  async function lupaPw() {
    setErr("");
    setInfo("");
    const em = email.trim().toLowerCase();
    if (!em || !em.includes("@")) {
      return setErr("Masukkan email admin dulu untuk reset password.");
    }
    try {
      await sendPasswordResetEmail(auth!, em);
      setInfo("Link reset password sudah dikirim ke email tersebut.");
    } catch {
      setErr("Gagal mengirim email reset.");
    }
  }

  return (
    <div className="abs-page">
      <div className="abs-hero">
        <Link href="/" className="abs-hero-logo">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo-mark.png" alt="BEM FT" width={36} height={36} />
          <span>BEM FT UNIMMA</span>
        </Link>
        <h1>Admin BEM FT</h1>
        <p>Masuk khusus email admin: kelola proker, info, pengurus & rekap absensi. Anggota? Absen di <a href="/absen" style={{ color: "var(--color-blue-3)", fontWeight: 600 }}> /absen</a>.</p>
      </div>
      <form onSubmit={submit} className="abs-kartu abs-kartu--login" style={{ gap: 16 }}>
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
            autoComplete="current-password"
            value={pw}
            onChange={(e) => setPw(e.target.value)}
          />
        </label>
        {err && <p className="adm-err" style={{ margin: 0 }}>{err}</p>}
        {info && <p className="adm-note" style={{ margin: 0 }}>{info}</p>}
        <button className="adm-btn full abs-cta" type="submit" style={{ justifyContent: "center" }}>
          <span>Masuk</span>
          <span aria-hidden>→</span>
        </button>
        <div style={{ textAlign: "center" }}>
          <button
            type="button"
            className="abs-link"
            style={{ fontSize: 13 }}
            onClick={lupaPw}
          >
            Lupa password?
          </button>
        </div>
      </form>
    </div>
  );
}

/* staff login tapi bukan admin -> logout paksa seketika, lempar ke /absen */
function TendangKeAbsen() {
  useEffect(() => {
    let hidup = true;
    auth
      ?.signOut()
      .then(() => hidup && window.location.replace("/absen"))
      .catch(() => hidup && window.location.replace("/absen"));
    // fallback kalau signOut menggantung
    const t = setTimeout(() => hidup && window.location.replace("/absen"), 2500);
    return () => {
      hidup = false;
      clearTimeout(t);
    };
  }, []);
  return null;
}

export default function AdminPage() {
  return (
    <Suspense fallback={null}>
      <AdminPanel />
    </Suspense>
  );
}