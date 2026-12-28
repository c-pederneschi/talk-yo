import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "talkyo — seu espaço de conversa",
  description: "Um chat simples, ao vivo e feito para todo mundo.",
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
