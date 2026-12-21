import type { Metadata } from "next";
import AuthPage from "@/features/account/AuthPage";

export const metadata: Metadata = {
  title: "Recuperar contraseña",
  description: "Recupera el acceso a tu cuenta de Kornhwa.",
  robots: { index: false, follow: false },
};

export default function RecoverPage() {
  return <AuthPage section="recuperar" />;
}
