import type { Metadata } from "next";
import { CalendarReturn } from "@/components/auth/CalendarReturn";

export const metadata: Metadata = {
  title: "Connecting your calendar: Quanta",
  robots: { index: false, follow: false },
  // The address has a code for signing in.
  referrer: "no-referrer",
};

/** Google and Microsoft send the browser here after signing in. Its address is entered there: see CalendarAccounts.ReturnPath. */
export default function Page() {
  return <CalendarReturn />;
}
