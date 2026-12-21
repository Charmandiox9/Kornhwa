import type { Metadata } from "next";
import AppShell from "@/components/AppShell";

export const metadata: Metadata = {
  title: "Lector",
  robots: { index: false, follow: false },
};

export default async function LeerPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <AppShell initialSection="publicado" initialArg={id} />;
}
