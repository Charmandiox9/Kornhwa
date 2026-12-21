import type { Metadata } from "next";
import AuthPage from "../auth-page";

export const metadata: Metadata = {
  title: "Mi perfil · Kornhwa",
};

export default function ProfilePage() {
  return <AuthPage section="perfil" />;
}
