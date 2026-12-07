import type { Metadata, Viewport } from "next";
import { Gabarito, Instrument_Sans } from "next/font/google";
import "./globals.css";

const display = Gabarito({ subsets: ["latin"], variable: "--font-gabarito" });
const sans = Instrument_Sans({ subsets: ["latin"], variable: "--font-instrument" });
const title = "FigureTwin: find the panel you used twice", description = "Check your paper's figures for reused, turned, flipped or rescaled panels before you submit. Your files never leave your device.";
export const metadata: Metadata = { metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3914"), title, description, openGraph: { title, description, type: "website", images: [{ url: "/card.jpg", width: 1200, height: 630, alt: "A pink wall of microscope pictures. Two are the same." }] }, twitter: { card: "summary_large_image" } };
export const viewport: Viewport = { themeColor: "#f78fb7" };
export default function Layout({ children }: { children: React.ReactNode }) {
  return <html lang="en" className={`${display.variable} ${sans.variable}`}><body>{children}</body></html>;
}
