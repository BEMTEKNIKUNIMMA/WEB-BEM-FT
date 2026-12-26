const formatTanggalTunggal = (d: Date): string =>
  d.toLocaleDateString("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });

/** Format tanggal atau rentang tanggal mulai - berakhir dalam format Indonesia singkat. */
export function formatRentangTanggal(
  mulai?: Date | null,
  selesai?: Date | null,
): string {
  if (!mulai && !selesai) return "";
  if (!mulai && selesai) return formatTanggalTunggal(selesai);
  if (!mulai) return "";
  if (!selesai) return formatTanggalTunggal(mulai);

  const samaHari =
    mulai.getFullYear() === selesai.getFullYear() &&
    mulai.getMonth() === selesai.getMonth() &&
    mulai.getDate() === selesai.getDate();
  if (samaHari) return formatTanggalTunggal(mulai);

  if (
    mulai.getFullYear() === selesai.getFullYear() &&
    mulai.getMonth() === selesai.getMonth()
  ) {
    return `${mulai.getDate()} - ${formatTanggalTunggal(selesai)}`;
  }

  if (mulai.getFullYear() === selesai.getFullYear()) {
    const awalTanpaTahun = mulai.toLocaleDateString("id-ID", {
      day: "numeric",
      month: "short",
    });
    return `${awalTanpaTahun} - ${formatTanggalTunggal(selesai)}`;
  }

  return `${formatTanggalTunggal(mulai)} - ${formatTanggalTunggal(selesai)}`;
}
