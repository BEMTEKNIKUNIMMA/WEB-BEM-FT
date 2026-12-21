import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Absensi Anggota: BEM FT UNIMMA",
  robots: "noindex",
};

export default function AbsenLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
