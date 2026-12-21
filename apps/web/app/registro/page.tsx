import type { Metadata } from "next";
import AuthPage from "../auth-page";

export const metadata: Metadata = {
  title: "Crear cuenta · Kornhwa",
};

export default function RegisterPage() {
  return <AuthPage section="registro" />;
}
