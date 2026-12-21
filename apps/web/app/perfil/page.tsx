import type { Metadata } from "next";
import AuthPage from "@/features/account/AuthPage";

export const metadata: Metadata = {
  title: "Mi perfil",
  description: "Gestiona tu nombre, correo y permisos de cuenta en Kornhwa.",
  robots: { index: false, follow: false },
};

export default function ProfilePage() {
  return <AuthPage section="perfil" />;
}
