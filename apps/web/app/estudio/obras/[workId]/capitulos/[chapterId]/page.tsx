import type { Metadata } from "next";
import AppShell from "@/components/AppShell";

export const metadata: Metadata = {
  title: "Capítulo · Estudio editorial",
  robots: { index: false, follow: false },
};

export default async function EstudioCapituloPage({
  params,
}: {
  params: Promise<{ workId: string; chapterId: string }>;
}) {
  const { workId, chapterId } = await params;
  return (
    <AppShell initialSection="estudio" initialArg={`${workId}/${chapterId}`} />
  );
}
