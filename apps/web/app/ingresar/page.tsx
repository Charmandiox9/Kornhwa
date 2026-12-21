import type { Metadata } from "next";
import AuthPage from "@/features/account/AuthPage";

export const metadata: Metadata = {
  title: "Iniciar sesión",
  description:
    "Inicia sesión en Kornhwa para sincronizar tu progreso, guardar series y gestionar tu biblioteca.",
  robots: { index: false, follow: false },
};

export default function SignInPage() {
  return <AuthPage section="ingresar" />;
}
