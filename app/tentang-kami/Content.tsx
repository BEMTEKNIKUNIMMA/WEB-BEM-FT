"use client";

import { useEffect, useState, type ReactNode } from "react";
import Image from "next/image";
import { collection, doc, getDoc, getDocs } from "firebase/firestore";
import { db } from "@/lib/firebase";
import {
  DEFAULT_AVATAR_URL,
  imageUrlTampil,
  isOptimizableImageUrl,
} from "@/lib/imageUrl";
import { PERIODE_AKTIF, PERIODE_DOC_ID } from "@/lib/konfig";
import {
  bphRankDariJabatan,
  isBphDepartemen,
  normalisasiDepartemen,
} from "@/lib/pengurus";
import Header from "@/app/components/Header";
import Footer from "@/app/components/Footer";

type Pengurus = {
  id: string;
  nama: string;
  jabatan: string;
  departemen: string;
  foto_url: string;
  urutan: number;
};

const squiggle = (
  <svg className="underline-squiggle stroke-blue-3" xmlns="http://www.w3.org/2000/svg" width="158" height="18" fill="none" viewBox="0 0 158 18" preserveAspectRatio="none">
    <path stroke="#353241" strokeWidth="25" d="M1 15c4.603-1.68 15.483-6.046 22.178-10.077C31.548-.115 34.895 15 41.172 15S53.307.389 63.35 3.412c9.743 2.933 8.632 17.127 26.208 6.547C107.133-.621 115.352 25.164 156 3.412" />
  </svg>
);

function PersonFoto({ nama, url }: { nama: string; url: string }) {
  const [gagal, setGagal] = useState(false);
  const src = !url || gagal ? DEFAULT_AVATAR_URL : imageUrlTampil(url);
  return (
    <Image
      src={src}
      alt={nama}
      width={104}
      height={104}
      sizes="104px"
      loading="eager"
      unoptimized={!isOptimizableImageUrl(src)}
      referrerPolicy="no-referrer"
      onError={() => {
        if (!gagal && url) setGagal(true);
      }}
    />
  );
}

function PersonCard({ p }: { p: Pengurus }) {
  return (
    <div className="tt-person">
      <div className="tt-foto">
        <PersonFoto key={p.foto_url || "default"} nama={p.nama} url={p.foto_url} />
      </div>
      <strong className="tt-nama">{p.nama}</strong>
      <span className="tt-jabatan">{p.jabatan}</span>
    </div>
  );
}

// tier 0 (paling tinggi): ketua, kadep/kadiv (kepala departemen/divisi), koordinator
// tier 1: wakil/wakadiv/wakadep
// tier 2 (paling bawah): staff/anggota — default, nggak perlu disebut
// cek "wakil" dulu: "Wakil Kepala" mengandung "kepala" tapi harus tetap tier 1
function tierOf(jabatan: string): 0 | 1 | 2 {
  if (/wakil|wakadiv|wakadep/i.test(jabatan)) return 1;
  if (/ketua|kadep|kadiv|kepala|koordinator/i.test(jabatan)) return 0;
  return 2;
}

function BphTree({ list }: { list: Pengurus[] }) {
  const gubernur = list.filter((p) => bphRankDariJabatan(p.jabatan) === 1);
  const wakil = list.filter((p) => bphRankDariJabatan(p.jabatan) === 2);
  const cabang = list
    .filter((p) => bphRankDariJabatan(p.jabatan) >= 3)
    .sort(
      (a, b) =>
        bphRankDariJabatan(a.jabatan) - bphRankDariJabatan(b.jabatan) ||
        a.urutan - b.urutan ||
        a.nama.localeCompare(b.nama, "id"),
    );

  const levels = [gubernur, wakil, cabang].filter((lvl) => lvl.length > 0);
  if (!levels.length) return null;

  const renderLevel = (idx: number): ReactNode => {
    const level = levels[idx];
    const hasNext = idx + 1 < levels.length;
    const childUl = hasNext ? <ul>{renderLevel(idx + 1)}</ul> : null;
    if (level.length === 1) {
      return (
        <li>
          <PersonCard p={level[0]} />
          {childUl}
        </li>
      );
    }
    return level.map((p, i) => (
      <li key={p.id}>
        <PersonCard p={p} />
        {i === 0 ? childUl : null}
      </li>
    ));
  };

  return <ul className="tt-tree">{renderLevel(0)}</ul>;
}

function DeptTree({ list }: { list: Pengurus[] }) {
  const tiers: Pengurus[][] = [[], [], []];
  for (const p of list) tiers[tierOf(p.jabatan)].push(p);
  tiers.forEach((t) =>
    t.sort((a, b) => a.urutan - b.urutan || a.nama.localeCompare(b.nama, "id")),
  );

  const renderTier = (i: number): ReactNode => {
    const tier = tiers[i];
    if (!tier.length) return i < 2 ? renderTier(i + 1) : null;

    if (tier.length === 1) {
      const rest = i < 2 ? renderTier(i + 1) : null;
      return (
        <>
          <PersonCard p={tier[0]} />
          {rest && (
            <ul>
              <li>{rest}</li>
            </ul>
          )}
        </>
      );
    }
    // lebih dari satu orang di tier ini -> jadi anak sejajar, tidak ada lanjutan di bawahnya
    return (
      <ul>
        {tier.map((p) => (
          <li key={p.id}>
            <PersonCard p={p} />
          </li>
        ))}
      </ul>
    );
  };

  return <>{renderTier(0)}</>;
}

export default function TentangKamiContent() {
  const [visi, setVisi] = useState("");
  const [misi, setMisi] = useState<string[]>([]);
  const [vmStatus, setVmStatus] = useState<"loading" | "ready" | "error">(
    db ? "loading" : "ready",
  );
  const [pengurus, setPengurus] = useState<Pengurus[] | null>(null);

  useEffect(() => {
    if (!db) return;
    (async () => {
      try {
        const vDoc = await getDoc(doc(db!, "visi_misi", PERIODE_DOC_ID));
        if (vDoc.exists()) {
          const rawVisi = (vDoc.data().visi as string) ?? "";
          const rawMisi = Array.isArray(vDoc.data().misi)
            ? (vDoc.data().misi as unknown[]).filter(
                (item): item is string =>
                  typeof item === "string" && !!item.trim(),
              )
            : [];
          setVisi(rawVisi.trim());
          setMisi(rawMisi);
        }
        setVmStatus("ready");
      } catch (e) {
        console.warn("gagal ambil visi misi:", e);
        setVmStatus("error");
      }
      try {
        const pSnap = await getDocs(collection(db!, "pengurus"));
        setPengurus(
          pSnap.docs
            .filter((x) => (x.data().periode as string) === PERIODE_AKTIF)
            .map((x) => ({
              id: x.id,
              nama: (x.data().nama as string) ?? "",
              jabatan: (x.data().jabatan as string) ?? "",
              departemen: (x.data().departemen as string) ?? "",
              foto_url: (x.data().foto_url as string) ?? "",
              urutan: Number(x.data().urutan ?? 99),
            })),
        );
      } catch (e) {
        console.warn("gagal ambil pengurus:", e);
        setPengurus([]);
      }
    })();
  }, []);

  const grouped: Record<string, Pengurus[]> = {};
  for (const p of pengurus ?? []) {
    const dep = normalisasiDepartemen(p.departemen) || "UMUM";
    (grouped[dep] ||= []).push(p);
  }
  for (const k of Object.keys(grouped)) {
    const bphGroup = isBphDepartemen(k);
    grouped[k].sort((a, b) =>
      bphGroup
        ? bphRankDariJabatan(a.jabatan) - bphRankDariJabatan(b.jabatan) ||
          a.urutan - b.urutan ||
          a.nama.localeCompare(b.nama, "id")
        : a.urutan - b.urutan || a.nama.localeCompare(b.nama, "id"),
    );
  }

  // urutkan departemen: BPH/pimpinan dulu, PSDM di posisi paling kiri, sisanya alfabetik
  const isPsdm = (d: string) => /\bpsdm\b/i.test(d);
  const deptEntries = Object.entries(grouped).sort((a, b) => {
    const ar = isBphDepartemen(a[0]), br = isBphDepartemen(b[0]);
    if (ar !== br) return ar ? -1 : 1;
    const apr = isPsdm(a[0]), bpr = isPsdm(b[0]);
    if (apr !== bpr) return apr ? -1 : 1;
    return a[0].localeCompare(b[0], "id");
  });

  const rootEntries = deptEntries.filter(([d]) => isBphDepartemen(d));
  const rootLabel = rootEntries[0]?.[0] ?? "BPH";
  const rootList = rootEntries
    .flatMap(([, list]) => list)
    .sort(
      (a, b) =>
        bphRankDariJabatan(a.jabatan) - bphRankDariJabatan(b.jabatan) ||
        a.urutan - b.urutan ||
        a.nama.localeCompare(b.nama, "id"),
    );
  const deptColumns = deptEntries.filter(([d]) => !isBphDepartemen(d));

  return (
    <>
      <Header />
      <div id="app">
        <main className="main">
          <div className="page tt-page">
            <section className="heading-module-scss-module__ZBj6zq__wrapper tt-hero" data-display="inline">
              <div className="container">
                <div className="tagline-module-scss-module__R8CpfG__wrapper color-blue-3">
                  <div className="tagline-module-scss-module__R8CpfG__inner">
                    <span>TENTANG KAMI</span>
                  </div>
                </div>
                <div className="heading-module-scss-module__ZBj6zq__inner">
                  <div className="heading-module-scss-module__ZBj6zq__heading">
                    <h1 className="tt-h1">
                      Mengenal{" "}
                      <strong>
                        BEM FT<span className="underline">{squiggle}</span>
                      </strong>{" "}
                      lebih dekat
                    </h1>
                  </div>
                </div>
              </div>
            </section>

            {/* ---------- VISI & MISI ---------- */}
            <section id="visi-misi" className="tt-section" aria-labelledby="tt-visi-heading">
              <div className="container">
                <div className="tt-vm-grid">
                  <div className="tt-visi-panel">
                    <div className="tt-vm-top">
                      <h2 id="tt-visi-heading" className="tt-vm-label">
                        Visi
                      </h2>
                      <span className="tt-periode">Periode {PERIODE_AKTIF}</span>
                    </div>
                    {vmStatus === "loading" ? (
                      <p className="tt-visi-empty" aria-busy="true">
                        Memuat visi periode {PERIODE_AKTIF}...
                      </p>
                    ) : vmStatus === "error" ? (
                      <p className="tt-visi-empty">
                        Gagal memuat visi. Silakan muat ulang halaman.
                      </p>
                    ) : visi ? (
                      <p className="tt-visi-text">{visi}</p>
                    ) : (
                      <p className="tt-visi-empty">
                        Visi periode ini sedang disusun. Nantikan pembaruan dari
                        kami ya.
                      </p>
                    )}
                  </div>

                  <div className="tt-misi-panel">
                    <div className="tt-misi-head">
                      <h2 className="tt-title">Misi</h2>
                      {vmStatus === "ready" && misi.length > 0 && (
                        <span className="tt-misi-count">{misi.length} poin</span>
                      )}
                    </div>
                    {vmStatus === "loading" ? (
                      <div className="tt-misi-skeleton" aria-busy="true" aria-label="Memuat misi">
                        <span />
                        <span />
                        <span />
                      </div>
                    ) : vmStatus === "error" ? (
                      <p className="tt-vm-err">
                        Gagal memuat daftar misi. Silakan muat ulang halaman.
                      </p>
                    ) : misi.length ? (
                      <ol className="tt-list">
                        {misi.map((m, i) => (
                          <li key={i}>
                            <span className="tt-list-copy">{m}</span>
                          </li>
                        ))}
                      </ol>
                    ) : (
                      <p className="tt-empty">
                        Misi periode ini sedang disusun. Nantikan pembaruan dari
                        kami ya.
                      </p>
                    )}
                  </div>
                </div>
              </div>
            </section>

            {/* ---------- STRUKTUR KEPENGURUSAN ---------- */}
            <section id="struktur" className="tt-section tt-last">
              <div className="container">
                <div className="tagline-module-scss-module__R8CpfG__wrapper color-sea-2">
                  <div className="tagline-module-scss-module__R8CpfG__inner">
                    <span>STRUKTUR KEPENGURUSAN</span>
                  </div>
                </div>
                <div className="heading-module-scss-module__ZBj6zq__inner">
                  <div className="heading-module-scss-module__ZBj6zq__heading">
                    <h2 className="color-blue-1">
                      Pengurus{" "}
                      <strong>
                        BEM FT<span className="underline">{squiggle}</span>
                      </strong>
                    </h2>
                  </div>
                </div>
                <p className="tt-periode-label">Periode {PERIODE_AKTIF}</p>

                {pengurus === null ? null : pengurus.length === 0 ? (
                  <p className="tt-empty" style={{ textAlign: "center" }}>
                    Data kepengurusan sedang disusun. Pantau terus media sosial
                    kami untuk pembaruan.
                  </p>
                ) : (
                  <>
                  <div className="tt-org-wrapper">
                    {/* ---- Blok BPH: Gubernur -> Wakil Gubernur -> cabang (Sekretaris & Bendahara) ---- */}
                    {rootList.length > 0 && <BphTree list={rootList} />}

                    {/* ---- Blok departemen: baris terpisah di bawah BPH ---- */}
                    {deptColumns.length > 0 && (
                      <>
                        {rootList.length > 0 && (
                          <div className="tt-org-connector" aria-hidden="true" />
                        )}
                        <div className="tt-dept-row">
                          {deptColumns.map(([dep, list]) => (
                            <div key={dep} className="tt-dept-block">
                              <div className="tt-dept-col-title">{dep}</div>
                              <ul className="tt-tree tt-tree--dept" style={{ paddingTop: 0 }}>
                                <li style={{ paddingTop: 0 }}>
                                  <DeptTree list={list} />
                                </li>
                              </ul>
                            </div>
                          ))}
                        </div>
                      </>
                    )}
                  </div>

                  {/* ---- Mobile: grid per departemen (tree desktop disembunyikan via CSS) ---- */}
                  <div className="tt-org-grid">
                    {rootList.length > 0 && (
                      <section className="tt-ogroup">
                        <h3 className="tt-ogroup-title">{rootLabel}</h3>
                        <div className="tt-ocards">
                          {rootList.map((p) => (
                            <PersonCard key={p.id} p={p} />
                          ))}
                        </div>
                      </section>
                    )}
                    {deptColumns.map(([dep, list]) => (
                      <section className="tt-ogroup" key={dep}>
                        <h3 className="tt-ogroup-title">{dep}</h3>
                        <div className="tt-ocards">
                          {list.map((p) => (
                            <PersonCard key={p.id} p={p} />
                          ))}
                        </div>
                      </section>
                    ))}
                  </div>
                  </>
                )}
              </div>
            </section>
          </div>
        </main>
      </div>
      <Footer />
    </>
  );
}
