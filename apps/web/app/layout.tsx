import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "HepiPro — Bisnismu. Jaringanmu. Satu Genggaman.",
  description:
    "Kelola hubungan, PIN, dan aktivitas member bersama HepiPro.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="id">
      <body>{children}</body>
    </html>
  );
}
