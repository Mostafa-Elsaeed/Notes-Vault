import type { Metadata } from "next";
import { RegisterForm } from "@/components/auth/RegisterForm";

export const metadata: Metadata = { title: "Create an account: Quanta" };

export default function Page() {
  return <RegisterForm />;
}
