import type { Metadata, Viewport } from "next";
import { Barlow, Barlow_Condensed } from "next/font/google";
import "@astryxdesign/core/reset.css";
import "@astryxdesign/core/astryx.css";
import { Providers } from "./providers";

// Barlow for every UI word; Barlow Condensed only for headings (read through the kesari theme's font tokens).
const body = Barlow({ subsets: ["latin"], weight: ["400", "500", "600", "700"], variable: "--font-barlow", display: "swap" });
const display = Barlow_Condensed({ subsets: ["latin"], weight: ["600", "700"], variable: "--font-barlow-condensed", display: "swap" });

export const metadata: Metadata = {
  metadataBase: new URL("https://repvault.craftlayer.store"),
  title: { default: "RepVault: QR check-in and renewals for gyms", template: "%s | RepVault" },
  description:
    "QR check-in, walk-in trial leads, WhatsApp renewal reminders with UPI links, churn alerts and PT booking for Indian gyms and studios.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#F4F1EA" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-IN" className={`${body.variable} ${display.variable}`}>
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
