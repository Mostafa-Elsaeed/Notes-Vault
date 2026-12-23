import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Notes Vault",
  description: "Self-hosted markdown knowledge base",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body className="theme-dark">{children}</body>
    </html>
  );
}
