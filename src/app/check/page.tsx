import type { Metadata } from "next";
import { Check } from "@/components/Check";
export const metadata: Metadata = { title: "Check your figures: FigureTwin" };
export default function Page() { return <Check />; }
