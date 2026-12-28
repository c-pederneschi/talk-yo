import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "talk yo — chat",
  description: "Um chat simples para conversar em tempo real.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="pt-BR">
      <body>{children}</body>
    </html>
  );
}
