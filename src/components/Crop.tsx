"use client";
import { useEffect, useRef } from "react";
import { crop, type Fig } from "@/lib/job";
import type { Box } from "@/engine/image";

export function Crop({ fig, box, className, style, label }: { fig: Fig; box: Box; className?: string; style?: React.CSSProperties; label?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => { const c = ref.current!, s = crop(fig.img, box); c.width = s.width; c.height = s.height; c.getContext("2d")!.drawImage(s, 0, 0); }, [fig, box]);
  return <canvas ref={ref} className={className} style={style} {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })} />;
}
