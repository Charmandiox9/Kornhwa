import type { Metadata } from "next";
import AppShell from "@/components/AppShell";

export const metadata: Metadata = {
  title: "Mis manhwas",
  description: "Gestiona tu lista personal, pendientes y progreso de lectura.",
  alternates: { canonical: "/mi-biblioteca" },
  robots: { index: false, follow: false },
};

export default function MiBibliotecaPage() {
  return <AppShell initialSection="mis-manhwas" />;
}
