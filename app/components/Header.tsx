"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { WA_LINK } from "@/lib/konfig";

export default function Header() {
  const [isOpen, setIsOpen] = useState(false);
  const isOpenRef = useRef(false);

  const toggleMenu = () => {
    const next = !isOpen;
    setIsOpen(next);
    document.body.classList.toggle("menu-open", next);
  };

  // Link nav hanya boleh MENUTUP menu — toggle saat menu tertutup
  // akan membuka menu mobile saat user klik link di desktop.
  const closeMenu = () => {
    if (!isOpenRef.current) return;
    setIsOpen(false);
    document.body.classList.remove("menu-open");
  };

  // Jangan sembunyikan navbar selama menu mobile terbuka + tutup pakai Escape
  useEffect(() => {
    isOpenRef.current = isOpen;
    if (!isOpen) return;
    document.body.classList.remove("nav-hide");
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") closeMenu();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isOpen]);

  // Sembunyikan saat scroll turun, munculkan saat scroll naik sedikit
  useEffect(() => {
    let lastY = window.scrollY;
    const onScroll = () => {
      const y = window.scrollY;
      const delta = y - lastY;
      lastY = y;
      if (isOpenRef.current) return;
      if (y > 140 && delta > 6) {
        document.body.classList.add("nav-hide");
      } else if (delta < -6 || y < 140) {
        document.body.classList.remove("nav-hide");
      }
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
<header className="header-module-scss-module__N7vucW__wrapper" >
      <div className="header-module-scss-module__N7vucW__inner">
        <div className="header-module-scss-module__N7vucW__logo"><Link href="/"><Image src="/logo.png" alt="Logo BEM FT" width={447} height={559} loading="eager" /><span className="logo-text">BEM FT</span></Link></div>
        <div className="header-module-scss-module__N7vucW__mobile">
          <div className="header-module-scss-module__N7vucW__trigger"><button type="button" aria-label="Menu navigasi" aria-expanded={isOpen} onClick={toggleMenu}><span className="header-module-scss-module__N7vucW__hamburger" aria-hidden="true"><span></span><span></span><span></span></span></button></div>
        </div>
        <div className="header-module-scss-module__N7vucW__nav">
          <div className="header-module-scss-module__N7vucW__dropdown">
            <div className="header-module-scss-module__N7vucW__menu">
              <ul>
                <li><Link href="/#tentang" onClick={closeMenu}>Tentang</Link></li>
                <li><Link href="/#alasan" onClick={closeMenu}>Alasan</Link></li>
                <li><Link href="/#proker" onClick={closeMenu}>Program Kerja</Link></li>
                <li><Link href="/#rekrutmen" onClick={closeMenu}>Rekrutmen</Link></li>
                <li><Link href="/#aspirasi" onClick={closeMenu}>Aspirasi</Link></li>
              </ul>
            </div>
            <div className="header-module-scss-module__N7vucW__btn">
              <div className="button-module-scss-module__REpPyW__wrapper primary"><a className="primary" href={WA_LINK} target="_blank" rel="noopener noreferrer" onClick={closeMenu}><span><em>Kontak</em><em>Kontak</em></span></a></div>
            </div>
          </div>
        </div>
      </div>
    </header>
  );
}
