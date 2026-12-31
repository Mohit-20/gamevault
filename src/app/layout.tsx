import type { Metadata } from "next";
import { JetBrains_Mono, Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";
import { ThemeProvider } from "@/components/providers/theme-provider";
import { GameVaultProvider } from "@/components/providers/gamevault-provider";
import { AppShell } from "@/components/layout/app-shell";

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
  variable: "--font-plus-jakarta",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-jetbrains-mono",
});

export const metadata: Metadata = {
  title: "GameVault — Track. Play. Complete. Compete.",
  description:
    "Next-generation unified gaming intelligence platform for PlayStation 5, Xbox Series X, achievements, trophies, sessions, and analytics.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${plusJakarta.variable} ${jetbrainsMono.variable}`}
    >
      <body className="min-h-screen font-sans antialiased selection:bg-[#38bdf8]/25 selection:text-[var(--text)]">
        <ThemeProvider>
          <GameVaultProvider>
            <AppShell>{children}</AppShell>
          </GameVaultProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
