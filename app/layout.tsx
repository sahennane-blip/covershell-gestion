import type { Metadata, Viewport } from "next";
import "./globals.css";
import "./ops.css";
export const metadata: Metadata = {
  title: "CoverShell · Gestion",
  description: "Suivi des ventes, production, livraisons, stock et finances.",
  icons: { icon: "/favicon.png" },
};
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#0b2057",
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
