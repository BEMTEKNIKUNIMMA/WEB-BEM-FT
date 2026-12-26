"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import Image from "next/image";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { collection, getDocs } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { imageUrlTampil } from "@/lib/imageUrl";
import { formatRentangTanggal } from "@/lib/tanggal";

type Post = {
  id: string;
  title: string;
  description: string;
  images: string[];
  date: string;
  categoryTitle: string;
};

function ekstrakGambarProker(x: Record<string, unknown>): string[] {
  const fromList = Array.isArray(x.gambarList)
    ? x.gambarList
        .filter((u): u is string => typeof u === "string" && !!u.trim())
        .map((u) => imageUrlTampil(u))
        .filter(Boolean)
    : [];
  if (fromList.length > 0) return fromList.slice(0, 4);
  const single = typeof x.gambar === "string" ? imageUrlTampil(x.gambar) : "";
  return single ? [single] : [];
}

function ProkerMediaSlider({
  images,
  title,
  staggerMs = 0,
}: {
  images: string[];
  title: string;
  staggerMs?: number;
}) {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [hovered, setHovered] = useState(false);
  const touchStartX = useRef<number | null>(null);

  useEffect(() => {
    if (images.length <= 1 || paused || hovered) return;
    if (
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      return;
    }

    let timer: ReturnType<typeof setInterval> | null = null;
    const startDelay = setTimeout(() => {
      timer = setInterval(() => {
        if (typeof document !== "undefined" && document.visibilityState !== "visible") {
          return;
        }
        setIndex((prev) => (prev + 1) % images.length);
      }, 2000);
    }, staggerMs);

    return () => {
      clearTimeout(startDelay);
      if (timer) clearInterval(timer);
    };
  }, [images.length, paused, hovered, staggerMs]);

  if (images.length === 0) {
    return (
      <div className="relative w-full">
        <div className="aspect-video w-full rounded-2xl bg-gray-100 sm:aspect-2/1 lg:aspect-3/2" />
        <div className="pointer-events-none absolute inset-0 rounded-2xl inset-ring inset-ring-gray-900/10" />
      </div>
    );
  }

  if (images.length === 1) {
    return (
      <div className="relative w-full">
        {/* ponytail: unoptimized — URL gambar bebas (Drive/lh3/domain
            external dari admin), remotePatterns Next gak bisa nutup itu. */}
        <Image
          alt={title || "Foto program kerja"}
          unoptimized
          loading="eager"
          src={images[0]}
          width={1200}
          height={675}
          referrerPolicy="no-referrer"
          className="aspect-video w-full rounded-2xl bg-gray-100 object-cover sm:aspect-2/1 lg:aspect-3/2 h-auto"
        />
        <div className="pointer-events-none absolute inset-0 rounded-2xl inset-ring inset-ring-gray-900/10" />
      </div>
    );
  }

  const activeIdx = index % images.length;

  function prevSlide() {
    setIndex((prev) => (prev - 1 + images.length) % images.length);
  }

  function nextSlide() {
    setIndex((prev) => (prev + 1) % images.length);
  }

  return (
    <div
      className="proker-slider relative w-full overflow-hidden rounded-2xl bg-gray-100 aspect-video sm:aspect-2/1 lg:aspect-3/2"
      role="region"
      aria-roledescription="carousel"
      aria-label={`Galeri foto ${title}`}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setHovered(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setHovered(false);
      }}
      onTouchStart={(e) => {
        touchStartX.current = e.touches[0]?.clientX ?? null;
      }}
      onTouchEnd={(e) => {
        const start = touchStartX.current;
        const end = e.changedTouches[0]?.clientX ?? null;
        touchStartX.current = null;
        if (start === null || end === null) return;
        const diff = start - end;
        if (Math.abs(diff) < 36) return;
        if (diff > 0) nextSlide();
        else prevSlide();
      }}
    >
      <div
        className="proker-slider-track"
        style={{ transform: `translate3d(-${activeIdx * 100}%, 0, 0)` }}
      >
        {images.map((src, i) => (
          <div
            key={`${src}-${i}`}
            className="proker-slider-slide"
            aria-hidden={i !== activeIdx}
          >
            <Image
              alt={`${title || "Program kerja"} - foto ${i + 1} dari ${images.length}`}
              unoptimized
              loading={i === 0 ? "eager" : "lazy"}
              src={src}
              width={1200}
              height={675}
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover"
            />
          </div>
        ))}
      </div>

      <div className="pointer-events-none absolute inset-0 rounded-2xl inset-ring inset-ring-gray-900/10" />

      <div className="proker-slider-bar">
        <button
          type="button"
          className="proker-slider-btn"
          aria-label="Foto sebelumnya"
          onClick={prevSlide}
        >
          ‹
        </button>

        <button
          type="button"
          className="proker-slider-btn"
          aria-label={paused ? "Lanjutkan slide otomatis" : "Jeda slide otomatis"}
          onClick={() => setPaused((p) => !p)}
        >
          {paused ? "▶" : "❚❚"}
        </button>

        <button
          type="button"
          className="proker-slider-btn"
          aria-label="Foto berikutnya"
          onClick={nextSlide}
        >
          ›
        </button>
      </div>
    </div>
  );
}


// Drop the fixed placeholder height only once Firestore has answered
// (list, empty or error). Called from a layout effect so the attribute lands
// in the SAME paint as the content — no intermediate collapse to 0.
function markReady() {
  document
    .querySelector(".sec-ph-proker")
    ?.setAttribute("data-ready", "true");
}

export default function ProkerCards() {
  // null = masih memuat; [] = memang belum ada proker tayang
  const [posts, setPosts] = useState<Post[] | null>(() => (db ? null : []));
  const [gagal, setGagal] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const [canPrev, setCanPrev] = useState(false);
  const [canNext, setCanNext] = useState(false);

  const syncScrollNav = useCallback(() => {
    const el = trackRef.current;
    if (!el) {
      setCanPrev(false);
      setCanNext(false);
      return;
    }
    setCanPrev(el.scrollLeft > 4);
    setCanNext(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  }, []);

  useLayoutEffect(() => {
    if (posts !== null) markReady();
    syncScrollNav();
  }, [posts, syncScrollNav]);

  useEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    const onResize = () => syncScrollNav();
    window.addEventListener("resize", onResize);
    let ro: ResizeObserver | undefined;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(onResize);
      ro.observe(el);
    }
    return () => {
      window.removeEventListener("resize", onResize);
      ro?.disconnect();
    };
  }, [posts, syncScrollNav]);

  useEffect(() => {
    if (!db) return;
    // ponytail: collection kecil → ambil semua, sort + filter "draft" client-side.
    getDocs(collection(db, "proker"))
      .then((snap) => {
        setGagal(false);
        setPosts(
          snap.docs
            .filter((d) => d.data().status !== "draft")
            .map((d) => {
              const x = d.data();
              const mulai = x.tanggal?.toDate ? x.tanggal.toDate() : null;
              const selesai = x.tanggalSelesai?.toDate
                ? x.tanggalSelesai.toDate()
                : null;
              return {
                ts: x.tanggal?.seconds ?? -1,
                post: {
                  id: d.id,
                  title: x.judul ?? "",
                  description: x.deskripsi ?? "",
                  images: ekstrakGambarProker(x),
                  date: formatRentangTanggal(mulai, selesai),
                  categoryTitle: x.kategori ?? "",
                } as Post,
              };
            })
            .sort((a, b) => b.ts - a.ts)
            .map((r) => r.post),
        );
      })
      .catch((e) => {
        console.warn("gagal ambil proker dari Firestore:", e);
        setGagal(true);
        setPosts([]);
      });
  }, []);

  function geserDaftar(arah: -1 | 1) {
    const el = trackRef.current;
    if (!el) return;
    const firstCard = el.querySelector<HTMLElement>(".proker-carousel-card");
    const style = window.getComputedStyle(el);
    const gap = parseFloat(style.columnGap || style.gap || "0") || 0;
    const step = firstCard ? firstCard.offsetWidth + gap : el.clientWidth * 0.85;
    const reduceMotion =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollBy({
      left: arah * step,
      behavior: reduceMotion ? "auto" : "smooth",
    });
  }

  if (posts === null) return <div className="sec-ph-inner" aria-hidden />; // masih memuat

  if (gagal)
    return (
      <div className="pb-24 sm:pb-32">
        <div className="mx-auto max-w-2xl px-6">
          <p className="adm-err" style={{ textAlign: "center", margin: 0 }}>
            Gagal memuat daftar program kerja. Silakan muat ulang halaman.
          </p>
        </div>
      </div>
    );

  if (posts.length === 0)
    return (
      <div className="pb-24 sm:pb-32">
        <div className="mx-auto max-w-2xl px-6">
          <p className="asp-intro" style={{ textAlign: "center", margin: 0 }}>
            Program kerja periode ini sedang disusun. Pantau terus halaman ini dan media sosial kami untuk pembaruan.
          </p>
        </div>
      </div>
    );

  const tampilkanNav = canPrev || canNext;

  return (
    <div className="pb-24 sm:pb-32">
      <div className="mx-auto max-w-7xl px-6 lg:px-8">
        {tampilkanNav && (
          <div className="proker-carousel-bar">
            <span className="proker-carousel-hint">
              {posts.length} program kerja · geser untuk melihat yang lain
            </span>
            <div className="proker-carousel-nav">
              <button
                type="button"
                className="proker-carousel-btn"
                aria-label="Program kerja sebelumnya"
                disabled={!canPrev}
                onClick={() => geserDaftar(-1)}
              >
                <ChevronLeft size={18} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="proker-carousel-btn"
                aria-label="Program kerja berikutnya"
                disabled={!canNext}
                onClick={() => geserDaftar(1)}
              >
                <ChevronRight size={18} aria-hidden="true" />
              </button>
            </div>
          </div>
        )}

        <div
          ref={trackRef}
          className={`proker-carousel-track${posts.length === 1 ? " is-single" : ""}`}
          role="region"
          aria-label="Daftar program kerja"
          tabIndex={0}
          onScroll={syncScrollNav}
          onKeyDown={(e) => {
            if (e.key === "ArrowLeft") {
              e.preventDefault();
              geserDaftar(-1);
            } else if (e.key === "ArrowRight") {
              e.preventDefault();
              geserDaftar(1);
            }
          }}
        >
          {posts.map((post, idx) => (
            <article
              key={post.id}
              className="proker-carousel-card flex flex-col items-start"
            >
              <ProkerMediaSlider
                images={post.images}
                title={post.title}
                staggerMs={idx * 700}
              />
              <div className="flex w-full flex-col">
                <div className="mt-8 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
                  {post.date && (
                    <time className="text-gray-500">{post.date}</time>
                  )}
                  {post.categoryTitle && (
                    <span className="relative z-10 rounded-full bg-gray-50 px-3 py-1.5 font-medium text-gray-600">
                      {post.categoryTitle}
                    </span>
                  )}
                </div>
                <div className="group relative">
                  <h3 className="mt-3 text-lg/6 font-semibold text-gray-900">
                    {post.title}
                  </h3>
                  <div className="mt-5">
                    <p className={`text-sm/6 text-gray-600 ${expanded === post.id ? "" : "line-clamp-3"}`}>
                      {post.description}
                    </p>
                    {post.description.length > 150 && (
                      <button
                        type="button"
                        onClick={() => setExpanded(expanded === post.id ? null : post.id)}
                        className="mt-2 text-sm font-medium text-blue-600 underline hover:text-blue-700"
                      >
                        {expanded === post.id ? "Tutup" : "Baca selengkapnya"}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </article>
          ))}
        </div>
      </div>
    </div>
  );
}
