import type { Metadata } from "next";
import { SetupForm } from "@/components/auth/SetupForm";

export const metadata: Metadata = { title: "Setup: Quanta" };

export default function Page() {
  return <SetupForm />;
}
