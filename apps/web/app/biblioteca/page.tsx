import type { Metadata } from "next";
import AppShell from "@/components/AppShell";

export const metadata: Metadata = {
  title: "Biblioteca",
  description:
    "Explora el catálogo completo de mangas, manhwas, manhuas y cómics en español con filtros por género, formato y estado.",
  alternates: { canonical: "/biblioteca" },
};

export default function BibliotecaPage() {
  return <AppShell initialSection="biblioteca" />;
}
