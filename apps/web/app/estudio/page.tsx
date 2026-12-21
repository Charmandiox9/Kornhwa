import type { Metadata } from "next";
import AppShell from "@/components/AppShell";

export const metadata: Metadata = {
  title: "Estudio editorial",
  robots: { index: false, follow: false },
};

export default function EstudioPage() {
  return <AppShell initialSection="estudio" />;
}
