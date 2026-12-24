"use client";

import { useEffect, useRef, useState } from "react";
import { AlertTriangle } from "lucide-react";

export type ConfirmHapusTarget = {
  title: string;
  description: string;
  confirmLabel?: string;
  onConfirm: () => Promise<void> | void;
};

/** Modal konfirmasi hapus agar admin/anggota tidak salah hapus data. */
export function ConfirmHapusModal({
  target,
  onClose,
}: {
  target: ConfirmHapusTarget | null;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const cancelBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!target) {
      busyRef.current = false;
      return;
    }
    busyRef.current = false;
    const raf = requestAnimationFrame(() => cancelBtnRef.current?.focus());
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && !busyRef.current) onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("keydown", onKey);
    };
  }, [target, onClose]);

  if (!target) return null;

  async function handleConfirm() {
    if (!target || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await target.onConfirm();
      onClose();
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  return (
    <div
      className="adm-confirm-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="adm-confirm-title"
      aria-describedby="adm-confirm-desc"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busyRef.current) onClose();
      }}
    >
      <div className="adm-confirm-modal">
        <div className="adm-confirm-head">
          <span className="adm-confirm-icon" aria-hidden="true">
            <AlertTriangle size={20} />
          </span>
          <div>
            <h3 id="adm-confirm-title" className="adm-confirm-title">
              {target.title}
            </h3>
            <p id="adm-confirm-desc" className="adm-confirm-desc">
              {target.description}
            </p>
          </div>
        </div>
        <div className="adm-confirm-actions">
          <button
            ref={cancelBtnRef}
            type="button"
            className="adm-btn ghost"
            disabled={busy}
            onClick={onClose}
          >
            Batal
          </button>
          <button
            type="button"
            className="adm-btn adm-btn-danger-solid"
            disabled={busy}
            onClick={() => void handleConfirm()}
          >
            {busy ? "Menghapus…" : target.confirmLabel ?? "Hapus"}
          </button>
        </div>
      </div>
    </div>
  );
}
