import type { Metadata } from "next";
import AuthPage from "../auth-page";

export const metadata: Metadata = {
  title: "Restablecer contraseña · Kornhwa",
};

export default function ResetPasswordPage() {
  return <AuthPage section="restablecer" />;
}
