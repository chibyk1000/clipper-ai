import type { Metadata } from "next";
import { Inter, Inter_Tight } from "next/font/google";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-inter",
  display: "swap",
});

const interTight = Inter_Tight({
  subsets: ["latin"],
  weight: ["300", "400", "500", "600", "700"],
  variable: "--font-inter-tight",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Clipper AI — AI Video, Meme & Livestream Clipping Studio",
  description:
    "Turn Kick, Twitch, YouTube, and Rumble streams into viral vertical clips with AI high-catching moment detection, beat-synced meme video insertion, Nano Banana / Seedance / Kling / Wan generation, and animated captions.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`dark ${inter.variable} ${interTight.variable}`}>
      <body className="min-h-screen bg-[var(--bg)] text-[var(--ink)] antialiased selection:bg-[#53FC18]/30 selection:text-white">
        {children}
      </body>
    </html>
  );
}
