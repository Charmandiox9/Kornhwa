import type { Metadata } from "next";
import AuthPage from "@/features/account/AuthPage";

export const metadata: Metadata = {
  title: "Crear cuenta",
  description:
    "Crea tu cuenta gratuita en Kornhwa para seguir mangas y manhwas y guardar tu progreso de lectura.",
  robots: { index: false, follow: false },
};

export default function RegisterPage() {
  return <AuthPage section="registro" />;
}
