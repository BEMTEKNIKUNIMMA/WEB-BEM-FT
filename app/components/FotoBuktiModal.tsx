"use client";

import { useEffect } from "react";

export type FotoBuktiPreview = {
  src: string;
  judul: string;
  alasan?: string;
};

/** Modal ringan untuk melihat foto bukti izin secara penuh (tutup dengan Escape atau klik luar) */
export function FotoBuktiModal({
  preview,
  onClose,
}: {
  preview: FotoBuktiPreview | null;
  onClose: () => void;
}) {
  useEffect(() => {
    if (!preview) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [preview, onClose]);

  if (!preview) return null;

  return (
    <div
      className="abs-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={`Foto bukti izin ${preview.judul}`}
      onClick={onClose}
    >
      <div className="abs-modal" onClick={(e) => e.stopPropagation()}>
        <div className="abs-modal-head">
          <div>
            <h3>Foto Bukti Izin</h3>
            <p>{preview.judul}</p>
          </div>
          <button
            type="button"
            className="adm-btn small ghost"
            onClick={onClose}
            autoFocus
          >
            Tutup
          </button>
        </div>
        {preview.alasan && <p className="abs-modal-alasan">Alasan: {preview.alasan}</p>}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={preview.src}
          alt={`Foto bukti izin ${preview.judul}`}
          className="abs-modal-img"
        />
      </div>
    </div>
  );
}
