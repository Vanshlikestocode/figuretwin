import type { Metadata, Viewport } from "next";
import { Gabarito, Instrument_Sans } from "next/font/google";
import "./globals.css";

const display = Gabarito({ subsets: ["latin"], variable: "--font-gabarito" });
const sans = Instrument_Sans({ subsets: ["latin"], variable: "--font-instrument" });
export const metadata: Metadata = { title: "FigureTwin: find the panel you used twice", description: "Check your paper's figures for reused, turned, flipped or rescaled panels before you submit. Your files never leave your computer." };
export const viewport: Viewport = { themeColor: "#f78fb7" };
export default function Layout({ children }: { children: React.ReactNode }) {
  return <html lang="en" className={`${display.variable} ${sans.variable}`}><body>{children}</body></html>;
}
