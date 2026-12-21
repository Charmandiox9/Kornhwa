import type { Metadata } from "next";
import AuthPage from "../auth-page";

export const metadata: Metadata = {
  title: "Iniciar sesión · Kornhwa",
};

export default function SignInPage() {
  return <AuthPage section="ingresar" />;
}
