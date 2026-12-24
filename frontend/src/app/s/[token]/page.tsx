import type { Metadata } from "next";
import { Suspense } from "react";
import { SharedNote } from "./SharedNote";

export const metadata: Metadata = {
  title: "Shared note",
  description: "A note shared from Notes Vault",
  robots: { index: false, follow: false },
  // The address is what gives access: do not pass it on to sites the note links to or loads images from.
  referrer: "no-referrer",
};

export default function SharedNotePage() {
  return (
    <Suspense fallback={<div className="app-loading">Loading…</div>}>
      <SharedNote />
    </Suspense>
  );
}
