"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { CalendarClock, ChevronLeft, ChevronRight, X } from "lucide-react";

const BULAN_PANJANG = [
  "Januari",
  "Februari",
  "Maret",
  "April",
  "Mei",
  "Juni",
  "Juli",
  "Agustus",
  "September",
  "Oktober",
  "November",
  "Desember",
];

const BULAN_PENDEK = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "Mei",
  "Jun",
  "Jul",
  "Agu",
  "Sep",
  "Okt",
  "Nov",
  "Des",
];

const HARI_SENIN = ["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"];

const JAM_LIST = Array.from({ length: 24 }, (_, i) => i);
const MENIT_LIST = Array.from({ length: 60 }, (_, i) => i);

const pad2 = (n: number) => String(n).padStart(2, "0");

function formatLocalValue(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function parseLocalValue(v: string): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
} | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(v.trim());
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]) - 1;
  const day = Number(m[3]);
  const hour = Number(m[4]);
  const minute = Number(m[5]);
  if (
    month < 0 ||
    month > 11 ||
    day < 1 ||
    day > 31 ||
    hour < 0 ||
    hour > 23 ||
    minute < 0 ||
    minute > 59
  ) {
    return null;
  }
  return { year, month, day, hour, minute };
}

function formatTampilanIndo(v: string): string {
  const p = parseLocalValue(v);
  if (!p) return "";
  return `${p.day} ${BULAN_PENDEK[p.month]} ${p.year}, ${pad2(p.hour)}:${pad2(p.minute)} WIB`;
}

type Props = {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  defaultViewValue?: string;
};

/** Pemilih tanggal dan jam format Indonesia 24 jam (WIB) tanpa AM/PM. */
export function DateTimeIndo({
  id,
  value,
  onChange,
  placeholder = "Pilih tanggal & jam (24 jam)",
  defaultViewValue,
}: Props) {
  const parsed = useMemo(() => parseLocalValue(value), [value]);
  const [open, setOpen] = useState(false);

  const [viewYear, setViewYear] = useState(() => parsed?.year ?? new Date().getFullYear());
  const [viewMonth, setViewMonth] = useState(() => parsed?.month ?? new Date().getMonth());
  const [jamInput, setJamInput] = useState(() => (parsed ? pad2(parsed.hour) : ""));
  const [menitInput, setMenitInput] = useState(() => (parsed ? pad2(parsed.minute) : ""));

  const wrapRef = useRef<HTMLDivElement>(null);
  const hourListRef = useRef<HTMLDivElement>(null);
  const minuteListRef = useRef<HTMLDivElement>(null);

  function bukaPicker() {
    const base =
      parseLocalValue(value) ??
      (defaultViewValue ? parseLocalValue(defaultViewValue) : null);
    const now = new Date();
    setViewYear(base?.year ?? now.getFullYear());
    setViewMonth(base?.month ?? now.getMonth());
    setJamInput(pad2(base?.hour ?? now.getHours()));
    setMenitInput(pad2(base?.minute ?? now.getMinutes()));
    setOpen(true);
  }

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    function onPointerDown(e: MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onPointerDown);
    };
  }, [open]);

  // Gulir pilihan jam & menit aktif agar langsung terlihat saat dibuka
  useEffect(() => {
    if (!open) return;
    const raf = requestAnimationFrame(() => {
      hourListRef.current
        ?.querySelector<HTMLElement>("[aria-selected='true']")
        ?.scrollIntoView({ block: "center" });
      minuteListRef.current
        ?.querySelector<HTMLElement>("[aria-selected='true']")
        ?.scrollIntoView({ block: "center" });
    });
    return () => cancelAnimationFrame(raf);
  }, [open]);

  function pastikanBagian(): {
    year: number;
    month: number;
    day: number;
    hour: number;
    minute: number;
  } {
    if (parsed) return parsed;
    const now = new Date();
    return {
      year: now.getFullYear(),
      month: now.getMonth(),
      day: now.getDate(),
      hour: jamInput !== "" ? Number(jamInput) : now.getHours(),
      minute: menitInput !== "" ? Number(menitInput) : now.getMinutes(),
    };
  }

  function terapkan(next: {
    year: number;
    month: number;
    day: number;
    hour: number;
    minute: number;
  }) {
    const h = Math.max(0, Math.min(23, next.hour));
    const m = Math.max(0, Math.min(59, next.minute));
    setJamInput(pad2(h));
    setMenitInput(pad2(m));
    onChange(
      `${next.year}-${pad2(next.month + 1)}-${pad2(next.day)}T${pad2(h)}:${pad2(m)}`,
    );
  }

  function pilihHari(day: number) {
    const cur = pastikanBagian();
    terapkan({ ...cur, year: viewYear, month: viewMonth, day });
  }

  function pilihJam(hour: number) {
    const cur = pastikanBagian();
    terapkan({ ...cur, hour });
  }

  function pilihMenit(minute: number) {
    const cur = pastikanBagian();
    terapkan({ ...cur, minute });
  }

  function gantiBulan(delta: number) {
    let m = viewMonth + delta;
    let y = viewYear;
    if (m < 0) {
      m = 11;
      y -= 1;
    } else if (m > 11) {
      m = 0;
      y += 1;
    }
    setViewMonth(m);
    setViewYear(y);
  }

  function isiCepat(menitTambah: number) {
    const d = new Date(Date.now() + menitTambah * 60_000);
    setViewYear(d.getFullYear());
    setViewMonth(d.getMonth());
    setJamInput(pad2(d.getHours()));
    setMenitInput(pad2(d.getMinutes()));
    onChange(formatLocalValue(d));
  }

  const cells = useMemo(() => {
    const first = new Date(viewYear, viewMonth, 1);
    const offset = (first.getDay() + 6) % 7; // Senin = 0
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const list: (number | null)[] = [];
    for (let i = 0; i < offset; i++) list.push(null);
    for (let d = 1; d <= daysInMonth; d++) list.push(d);
    while (list.length % 7 !== 0) list.push(null);
    return list;
  }, [viewYear, viewMonth]);

  const today = new Date();
  const activeHour = parsed?.hour ?? Number(jamInput || 0);
  const activeMinute = parsed?.minute ?? Number(menitInput || 0);
  const labelTampil = formatTampilanIndo(value);

  return (
    <div className="adm-dt" ref={wrapRef}>
      <button
        id={id}
        type="button"
        className={`adm-in adm-dt-trigger${labelTampil ? "" : " is-empty"}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => (open ? setOpen(false) : bukaPicker())}
      >
        <span className="adm-dt-text">{labelTampil || placeholder}</span>
        <CalendarClock size={17} aria-hidden="true" className="adm-dt-ico" />
      </button>

      {open && (
        <div
          className="adm-dt-popover-wrap"
          onClick={(e) => {
            if (e.target === e.currentTarget) setOpen(false);
          }}
        >
          <div
            className="adm-dt-popover"
            role="dialog"
            aria-label="Pilih tanggal dan jam 24 jam"
          >
            <div className="adm-dt-top">
              <div className="adm-dt-presets">
                <button
                  type="button"
                  className="adm-dt-chip"
                  onClick={() => isiCepat(0)}
                >
                  Sekarang
                </button>
                <button
                  type="button"
                  className="adm-dt-chip"
                  onClick={() => isiCepat(15)}
                >
                  +15 mnt
                </button>
                <button
                  type="button"
                  className="adm-dt-chip"
                  onClick={() => isiCepat(60)}
                >
                  +1 jam
                </button>
              </div>
              <button
                type="button"
                className="adm-dt-close"
                aria-label="Tutup pemilih waktu"
                onClick={() => setOpen(false)}
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>

            <div className="adm-dt-body">
              <div className="adm-dt-cal">
                <div className="adm-dt-cal-head">
                  <button
                    type="button"
                    className="adm-dt-nav"
                    aria-label="Bulan sebelumnya"
                    onClick={() => gantiBulan(-1)}
                  >
                    <ChevronLeft size={16} aria-hidden="true" />
                  </button>
                  <strong>
                    {BULAN_PANJANG[viewMonth]} {viewYear}
                  </strong>
                  <button
                    type="button"
                    className="adm-dt-nav"
                    aria-label="Bulan berikutnya"
                    onClick={() => gantiBulan(1)}
                  >
                    <ChevronRight size={16} aria-hidden="true" />
                  </button>
                </div>

                <div className="adm-dt-weekdays" aria-hidden="true">
                  {HARI_SENIN.map((h) => (
                    <span key={h}>{h}</span>
                  ))}
                </div>

                <div className="adm-dt-days">
                  {cells.map((day, idx) => {
                    if (day === null) {
                      return <span key={`e-${idx}`} className="adm-dt-day-empty" />;
                    }
                    const isSelected =
                      !!parsed &&
                      parsed.year === viewYear &&
                      parsed.month === viewMonth &&
                      parsed.day === day;
                    const isToday =
                      today.getFullYear() === viewYear &&
                      today.getMonth() === viewMonth &&
                      today.getDate() === day;
                    return (
                      <button
                        key={day}
                        type="button"
                        className={`adm-dt-day${isSelected ? " is-selected" : ""}${
                          isToday ? " is-today" : ""
                        }`}
                        aria-pressed={isSelected}
                        onClick={() => pilihHari(day)}
                      >
                        {day}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="adm-dt-time">
                <div className="adm-dt-time-head">
                  <span>Jam (24 jam)</span>
                  <div className="adm-dt-time-inputs">
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={2}
                      aria-label="Jam (00 sampai 23)"
                      className="adm-dt-num"
                      value={jamInput}
                      onChange={(e) => {
                        const raw = e.target.value.replace(/\D/g, "").slice(0, 2);
                        setJamInput(raw);
                        if (raw === "") return;
                        const n = Math.min(23, Number(raw));
                        const cur = pastikanBagian();
                        onChange(
                          `${cur.year}-${pad2(cur.month + 1)}-${pad2(cur.day)}T${pad2(n)}:${pad2(cur.minute)}`,
                        );
                      }}
                      onBlur={() => {
                        const n = Math.max(0, Math.min(23, Number(jamInput || 0)));
                        setJamInput(pad2(n));
                      }}
                    />
                    <span className="adm-dt-colon" aria-hidden="true">
                      :
                    </span>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={2}
                      aria-label="Menit (00 sampai 59)"
                      className="adm-dt-num"
                      value={menitInput}
                      onChange={(e) => {
                        const raw = e.target.value.replace(/\D/g, "").slice(0, 2);
                        setMenitInput(raw);
                        if (raw === "") return;
                        const n = Math.min(59, Number(raw));
                        const cur = pastikanBagian();
                        onChange(
                          `${cur.year}-${pad2(cur.month + 1)}-${pad2(cur.day)}T${pad2(cur.hour)}:${pad2(n)}`,
                        );
                      }}
                      onBlur={() => {
                        const n = Math.max(0, Math.min(59, Number(menitInput || 0)));
                        setMenitInput(pad2(n));
                      }}
                    />
                    <span className="adm-dt-tz">WIB</span>
                  </div>
                </div>

                <div className="adm-dt-cols">
                  <div
                    className="adm-dt-col"
                    role="listbox"
                    aria-label="Pilih jam"
                    ref={hourListRef}
                  >
                    {JAM_LIST.map((h) => {
                      const sel = h === activeHour;
                      return (
                        <button
                          key={h}
                          type="button"
                          role="option"
                          aria-selected={sel}
                          className={`adm-dt-opt${sel ? " is-selected" : ""}`}
                          onClick={() => pilihJam(h)}
                        >
                          {pad2(h)}
                        </button>
                      );
                    })}
                  </div>
                  <div
                    className="adm-dt-col"
                    role="listbox"
                    aria-label="Pilih menit"
                    ref={minuteListRef}
                  >
                    {MENIT_LIST.map((m) => {
                      const sel = m === activeMinute;
                      return (
                        <button
                          key={m}
                          type="button"
                          role="option"
                          aria-selected={sel}
                          className={`adm-dt-opt${sel ? " is-selected" : ""}`}
                          onClick={() => pilihMenit(m)}
                        >
                          {pad2(m)}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>

            <div className="adm-dt-foot">
              <span className="adm-dt-preview">
                {labelTampil || "Belum dipilih"}
              </span>
              <div className="adm-dt-foot-actions">
                {value && (
                  <button
                    type="button"
                    className="adm-btn small ghost"
                    onClick={() => {
                      onChange("");
                      setOpen(false);
                    }}
                  >
                    Hapus
                  </button>
                )}
                <button
                  type="button"
                  className="adm-btn small"
                  onClick={() => {
                    if (!value) isiCepat(0);
                    setOpen(false);
                  }}
                >
                  Selesai
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
