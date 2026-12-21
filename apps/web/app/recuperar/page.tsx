import type { Metadata } from "next";
import AuthPage from "../auth-page";

export const metadata: Metadata = {
  title: "Recuperar contraseña · Kornhwa",
};

export default function RecoverPage() {
  return <AuthPage section="recuperar" />;
}
