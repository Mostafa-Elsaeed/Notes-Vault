import type { Metadata } from "next";
import { LoginForm } from "@/components/auth/LoginForm";

export const metadata: Metadata = { title: "Sign in: Quanta" };

export default function Page() {
  return <LoginForm />;
}
