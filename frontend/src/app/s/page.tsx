import type { Metadata } from "next";
import { SharedNote } from "./SharedNote";

export const metadata: Metadata = {
  title: "Shared note",
  description: "A note shared from Quanta",
  robots: { index: false, follow: false },
  // The address is what gives access: do not pass it on to sites the note links to or loads images from.
  referrer: "no-referrer",
};

/** One page for every link: the server sends it for /s/<token>, and the browser reads the token from the address. */
export default function SharedNotePage() {
  return <SharedNote />;
}
