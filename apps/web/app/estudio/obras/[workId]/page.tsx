import type { Metadata } from "next";
import AppShell from "@/components/AppShell";

export const metadata: Metadata = {
  title: "Obra · Estudio editorial",
  robots: { index: false, follow: false },
};

export default async function EstudioObraPage({
  params,
}: {
  params: Promise<{ workId: string }>;
}) {
  const { workId } = await params;
  return <AppShell initialSection="estudio" initialArg={workId} />;
}
