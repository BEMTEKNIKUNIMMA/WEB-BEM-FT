import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Kanban Tugas: BEM FT UNIMMA",
  robots: { index: false, follow: false },
};

export default function KanbanLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
