import type { Metadata } from "next";
import AuthPage from "@/features/account/AuthPage";

export const metadata: Metadata = {
  title: "Restablecer contraseña",
  description: "Elige una nueva contraseña para tu cuenta de Kornhwa.",
  robots: { index: false, follow: false },
};

export default function ResetPasswordPage() {
  return <AuthPage section="restablecer" />;
}
