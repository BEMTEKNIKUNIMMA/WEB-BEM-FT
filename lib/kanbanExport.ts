import {
  idBoardTertua,
  localDateIso,
  statusDeadlineTask,
  tugasMilikBoard,
  type KanbanBoard,
  type KanbanTask,
} from "./kanban";

export type SieRingkasanRow = {
  boardId: string;
  boardJudul: string;
  sie: string;
  todo: number;
  selesai: number;
  terlambat: number;
  total: number;
};

export type ExportTaskRow = {
  boardJudul: string;
  sie: string;
  judul: string;
  pic: string;
  statusLabel: "To Do" | "Selesai";
  deadlineDate: Date | null;
  deadlineKet: string;
  catatan: string;
  fotoUrl: string;
  dokumenUrl: string;
  dokumenNama: string;
};

export type KanbanExportData = {
  multiBoard: boolean;
  ringkasan: SieRingkasanRow[];
  totalRingkasan: {
    todo: number;
    selesai: number;
    terlambat: number;
    total: number;
  };
  tugas: ExportTaskRow[];
};

/** Pastikan nilai user selalu berupa string biasa (bukan objek formula Excel) tanpa mengubah isinya. */
export function teksBiasaExcel(value: unknown): string {
  return typeof value === "string" ? value : String(value ?? "");
}

/** Buat slug aman untuk nama file ekspor. */
export function slugNamaFile(text: string, fallback = "papan"): string {
  const clean = text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return clean || fallback;
}

/** Buat nama file standar: kanban-<nama-papan>-<tanggal>.xlsx */
export function namaFileExportKanban(
  targetBoards: Pick<KanbanBoard, "judul">[],
  now: Date = new Date(),
): string {
  const tanggal = localDateIso(now);
  const label =
    targetBoards.length === 1
      ? slugNamaFile(targetBoards[0].judul)
      : "semua-papan-aktif";
  return `kanban-${label}-${tanggal}.xlsx`;
}

/** Parse tanggal YYYY-MM-DD menjadi Date UTC midnight agar tersimpan sebagai tipe tanggal di Excel tanpa geser zona waktu. */
export function parseDeadlineUtcDate(deadlineIso: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(deadlineIso.trim());
  if (!match) return null;
  const [, y, m, d] = match.map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() !== m - 1 ||
    dt.getUTCDate() !== d
  ) {
    return null;
  }
  return dt;
}

function safeHttpUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (trimmed.startsWith("/") && typeof window !== "undefined") {
    return `${window.location.origin}${trimmed}`;
  }
  return "";
}

/** Susun data ringkasan per sie & daftar tugas dari papan yang dipilih (termasuk isolasi tugas lama ke board tertua). */
export function susunDataExportKanban(
  targetBoards: KanbanBoard[],
  allBoards: KanbanBoard[],
  allTasks: KanbanTask[],
  now: Date = new Date(),
): KanbanExportData {
  const oldestBoardId = idBoardTertua(allBoards);
  const ringkasan: SieRingkasanRow[] = [];
  const tugas: ExportTaskRow[] = [];
  const totalRingkasan = { todo: 0, selesai: 0, terlambat: 0, total: 0 };

  for (const board of targetBoards) {
    const boardTasks = allTasks.filter((t) =>
      tugasMilikBoard(t.boardId, board.id, oldestBoardId),
    );

    const sieSet = new Set<string>(board.sieList);
    for (const t of boardTasks) {
      sieSet.add(t.sie.trim() || "(Tanpa Sie)");
    }

    const perSie = new Map<string, SieRingkasanRow>();
    for (const sie of sieSet) {
      perSie.set(sie, {
        boardId: board.id,
        boardJudul: board.judul,
        sie,
        todo: 0,
        selesai: 0,
        terlambat: 0,
        total: 0,
      });
    }

    const sortedTasks = [...boardTasks].sort((a, b) => {
      if (a.status !== b.status) return a.status === "todo" ? -1 : 1;
      if (a.deadline && b.deadline && a.deadline !== b.deadline) {
        return a.deadline.localeCompare(b.deadline);
      }
      if (a.deadline && !b.deadline) return -1;
      if (!a.deadline && b.deadline) return 1;
      return a.judul.localeCompare(b.judul, "id");
    });

    for (const t of sortedTasks) {
      const sieKey = t.sie.trim() || "(Tanpa Sie)";
      const stat = perSie.get(sieKey)!;
      const dlStatus = statusDeadlineTask(t, now);

      if (t.status === "done") {
        stat.selesai++;
      } else {
        stat.todo++;
        if (dlStatus?.level === "overdue") {
          stat.terlambat++;
        }
      }
      // Terlambat adalah bagian dari To Do, jadi Total = To Do + Selesai.
      stat.total = stat.todo + stat.selesai;

      tugas.push({
        boardJudul: board.judul,
        sie: sieKey,
        judul: t.judul,
        pic: t.pic.trim(),
        statusLabel: t.status === "done" ? "Selesai" : "To Do",
        deadlineDate: parseDeadlineUtcDate(t.deadline),
        deadlineKet: dlStatus?.detailLabel ?? "",
        catatan: t.catatan.trim(),
        fotoUrl: safeHttpUrl(t.foto),
        dokumenUrl: safeHttpUrl(t.dokumen),
        dokumenNama: t.dokumenNama.trim() || "Lihat Dokumen",
      });
    }

    for (const row of perSie.values()) {
      ringkasan.push(row);
      totalRingkasan.todo += row.todo;
      totalRingkasan.selesai += row.selesai;
      totalRingkasan.terlambat += row.terlambat;
      totalRingkasan.total += row.total;
    }
  }

  return {
    multiBoard: targetBoards.length > 1,
    ringkasan,
    totalRingkasan,
    tugas,
  };
}

/** Generate workbook Excel (.xlsx) menggunakan dynamic import exceljs. */
export async function buatWorkbookKanbanExcel(
  targetBoards: KanbanBoard[],
  allBoards: KanbanBoard[],
  allTasks: KanbanTask[],
  now: Date = new Date(),
) {
  const ExcelJSModule = await import("exceljs");
  const ExcelJS =
    (ExcelJSModule as unknown as { default?: typeof ExcelJSModule }).default ??
    ExcelJSModule;

  const data = susunDataExportKanban(targetBoards, allBoards, allTasks, now);
  const wb = new ExcelJS.Workbook();
  wb.creator = "Admin BEM FT UNIMMA";
  wb.created = now;

  // ==================== SHEET 1: RINGKASAN PER SIE ====================
  const s1 = wb.addWorksheet("Ringkasan per Sie");
  const judulLaporan =
    targetBoards.length === 1
      ? `Ringkasan Kanban: ${teksBiasaExcel(targetBoards[0].judul)}`
      : `Ringkasan ${targetBoards.length} Papan Kanban Aktif`;
  const tanggalCetak = now.toLocaleDateString("id-ID", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });

  s1.addRow([judulLaporan]);
  s1.getRow(1).font = { bold: true, size: 13, color: { argb: "FF21164C" } };

  s1.addRow([`Tanggal Export: ${tanggalCetak} · Catatan: Terlambat adalah bagian dari To Do (tidak dijumlahkan ke Total).`]);
  s1.getRow(2).font = { italic: true, size: 10, color: { argb: "FF475569" } };
  s1.addRow([]);

  const s1Headers = data.multiBoard
    ? ["Papan Kanban", "Sie / Divisi", "To Do", "Selesai", "Terlambat", "Total"]
    : ["Sie / Divisi", "To Do", "Selesai", "Terlambat", "Total"];
  const s1HeaderRow = s1.addRow(s1Headers);
  s1HeaderRow.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FF21164C" },
    };
    cell.alignment = { vertical: "middle", horizontal: "center" };
    cell.border = {
      top: { style: "thin", color: { argb: "FFCBD5E1" } },
      bottom: { style: "thin", color: { argb: "FFCBD5E1" } },
      left: { style: "thin", color: { argb: "FFCBD5E1" } },
      right: { style: "thin", color: { argb: "FFCBD5E1" } },
    };
  });
  s1HeaderRow.height = 24;

  for (const r of data.ringkasan) {
    const vals = data.multiBoard
      ? [
          teksBiasaExcel(r.boardJudul),
          teksBiasaExcel(r.sie),
          r.todo,
          r.selesai,
          r.terlambat,
          r.total,
        ]
      : [teksBiasaExcel(r.sie), r.todo, r.selesai, r.terlambat, r.total];
    const row = s1.addRow(vals);
    const numStartCol = data.multiBoard ? 3 : 2;
    row.eachCell((cell, colNumber) => {
      if (colNumber < numStartCol) cell.numFmt = "@";
      cell.border = {
        top: { style: "thin", color: { argb: "FFE2E8F0" } },
        bottom: { style: "thin", color: { argb: "FFE2E8F0" } },
        left: { style: "thin", color: { argb: "FFE2E8F0" } },
        right: { style: "thin", color: { argb: "FFE2E8F0" } },
      };
      cell.alignment = {
        vertical: "middle",
        horizontal: colNumber >= numStartCol ? "center" : "left",
      };
      if (colNumber === numStartCol + 2 && r.terlambat > 0) {
        cell.font = { bold: true, color: { argb: "FFB91C1C" } };
      }
    });
  }

  const totalVals = data.multiBoard
    ? [
        "TOTAL",
        "",
        data.totalRingkasan.todo,
        data.totalRingkasan.selesai,
        data.totalRingkasan.terlambat,
        data.totalRingkasan.total,
      ]
    : [
        "TOTAL",
        data.totalRingkasan.todo,
        data.totalRingkasan.selesai,
        data.totalRingkasan.terlambat,
        data.totalRingkasan.total,
      ];
  const s1TotalRow = s1.addRow(totalVals);
  const numStartCol = data.multiBoard ? 3 : 2;
  s1TotalRow.eachCell((cell, colNumber) => {
    cell.font = { bold: true, color: { argb: "FF0F172A" } };
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FFF1F5F9" },
    };
    cell.border = {
      top: { style: "medium", color: { argb: "FF94A3B8" } },
      bottom: { style: "medium", color: { argb: "FF94A3B8" } },
      left: { style: "thin", color: { argb: "FFCBD5E1" } },
      right: { style: "thin", color: { argb: "FFCBD5E1" } },
    };
    cell.alignment = {
      vertical: "middle",
      horizontal: colNumber >= numStartCol ? "center" : "left",
    };
  });

  if (data.multiBoard) {
    s1.getColumn(1).width = 28;
    s1.getColumn(2).width = 24;
    s1.getColumn(3).width = 12;
    s1.getColumn(4).width = 12;
    s1.getColumn(5).width = 14;
    s1.getColumn(6).width = 12;
  } else {
    s1.getColumn(1).width = 28;
    s1.getColumn(2).width = 12;
    s1.getColumn(3).width = 12;
    s1.getColumn(4).width = 14;
    s1.getColumn(5).width = 12;
  }
  s1.views = [{ state: "frozen", ySplit: 4 }];

  // ==================== SHEET 2: DAFTAR TUGAS ====================
  const s2 = wb.addWorksheet("Daftar Tugas");
  const s2Headers = [
    "Papan Kanban",
    "Sie / Divisi",
    "Judul Tugas",
    "PIC",
    "Status",
    "Deadline",
    "Keterangan Deadline",
    "Catatan",
    "Link Foto",
    "Link Dokumen",
  ];
  const s2HeaderRow = s2.addRow(s2Headers);
  s2HeaderRow.height = 24;
  s2HeaderRow.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FF21164C" },
    };
    cell.alignment = { vertical: "middle", horizontal: "center" };
    cell.border = {
      top: { style: "thin", color: { argb: "FFCBD5E1" } },
      bottom: { style: "thin", color: { argb: "FFCBD5E1" } },
      left: { style: "thin", color: { argb: "FFCBD5E1" } },
      right: { style: "thin", color: { argb: "FFCBD5E1" } },
    };
  });

  for (const t of data.tugas) {
    const row = s2.addRow([
      teksBiasaExcel(t.boardJudul),
      teksBiasaExcel(t.sie),
      teksBiasaExcel(t.judul),
      teksBiasaExcel(t.pic),
      t.statusLabel,
      t.deadlineDate ?? "",
      teksBiasaExcel(t.deadlineKet),
      teksBiasaExcel(t.catatan),
      t.fotoUrl
        ? { text: "Lihat Foto", hyperlink: t.fotoUrl }
        : "",
      t.dokumenUrl
        ? { text: teksBiasaExcel(t.dokumenNama), hyperlink: t.dokumenUrl }
        : "",
    ]);

    row.eachCell((cell, colNumber) => {
      if (colNumber !== 6 && colNumber !== 9 && colNumber !== 10) {
        cell.numFmt = "@";
      }
      cell.border = {
        top: { style: "thin", color: { argb: "FFE2E8F0" } },
        bottom: { style: "thin", color: { argb: "FFE2E8F0" } },
        left: { style: "thin", color: { argb: "FFE2E8F0" } },
        right: { style: "thin", color: { argb: "FFE2E8F0" } },
      };
      cell.alignment = {
        vertical: "top",
        horizontal: colNumber === 5 || colNumber === 6 ? "center" : "left",
        wrapText: colNumber === 3 || colNumber === 8,
      };
    });

    if (t.deadlineDate) {
      const dlCell = row.getCell(6);
      dlCell.numFmt = "dd/mm/yyyy";
    }
    if (t.deadlineKet.startsWith("Terlambat")) {
      row.getCell(7).font = { bold: true, color: { argb: "FFB91C1C" } };
    }
    if (t.fotoUrl) {
      row.getCell(9).font = {
        color: { argb: "FF1D4ED8" },
        underline: true,
      };
    }
    if (t.dokumenUrl) {
      row.getCell(10).font = {
        color: { argb: "FF1D4ED8" },
        underline: true,
      };
    }
  }

  s2.getColumn(1).width = 24;
  s2.getColumn(2).width = 22;
  s2.getColumn(3).width = 32;
  s2.getColumn(4).width = 20;
  s2.getColumn(5).width = 12;
  s2.getColumn(6).width = 14;
  s2.getColumn(7).width = 20;
  s2.getColumn(8).width = 40;
  s2.getColumn(9).width = 16;
  s2.getColumn(10).width = 24;

  s2.views = [{ state: "frozen", ySplit: 1 }];
  s2.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: Math.max(1, data.tugas.length + 1), column: s2Headers.length },
  };

  return wb;
}

/** Ekspor Kanban ke file .xlsx dan picu unduhan browser. */
export async function exportKanbanExcel(
  targetBoards: KanbanBoard[],
  allBoards: KanbanBoard[],
  allTasks: KanbanTask[],
  now: Date = new Date(),
): Promise<string> {
  const wb = await buatWorkbookKanbanExcel(targetBoards, allBoards, allTasks, now);
  const buffer = await wb.xlsx.writeBuffer();
  const namaFile = namaFileExportKanban(targetBoards, now);
  const blob = new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = namaFile;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return namaFile;
}
