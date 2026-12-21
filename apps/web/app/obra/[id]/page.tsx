import type { Metadata } from "next";
import AppShell from "@/components/AppShell";

export const metadata: Metadata = {
  title: "Obra",
  description: "Ficha editorial y capítulos disponibles en Kornhwa.",
};

export default async function ObraPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <AppShell initialSection="serie" initialArg={id} />;
}
