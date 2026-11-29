import type { Metadata } from "next";
import "./globals.css";
export const metadata: Metadata = {
  title: "CoverShell · Gestion",
  description: "Suivi des ventes, production, livraisons, stock et finances.",
  icons: { icon: "/favicon.png" },
};
export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="fr">
      <body>{children}</body>
    </html>
  );
}
