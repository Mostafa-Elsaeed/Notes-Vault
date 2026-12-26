import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Quanta",
  applicationName: "Quanta",
  description: "The networked note architecture: self-hosted, connected, extensible",
};

export const viewport: Viewport = { themeColor: "#10131b" };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body className="theme-dark">{children}</body>
    </html>
  );
}
