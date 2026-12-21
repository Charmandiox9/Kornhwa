import type { Metadata } from "next";
import AppShell from "@/components/AppShell";

export const metadata: Metadata = {
  title: "Últimos capítulos",
  description:
    "Descubre los capítulos publicados más recientemente en Kornhwa.",
  alternates: { canonical: "/ultimos" },
};

export default function UltimosPage() {
  return <AppShell initialSection="ultimos" />;
}
