import type { Metadata, Viewport } from "next";
import { Archivo } from "next/font/google";
import "./globals.css";

/** Seul l'alphabet latin est chargé d'avance ; les lettres plus rares arrivent si une page en contient. */
const archivo = Archivo({ subsets: ["latin"], axes: ["wdth"], variable: "--font-archivo" });

export const metadata: Metadata = {
  title: { default: "ARCHI CHAT AI", template: "%s · ARCHI CHAT AI" },
  description: "Copilote de programmation et de conception immobilière.",
};

export const viewport: Viewport = { themeColor: "#14305a" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="fr" className={`${archivo.variable} antialiased`}>
      <body className="font-sans">{children}</body>
    </html>
  );
}
