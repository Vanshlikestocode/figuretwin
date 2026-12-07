"use client";
// Watermelon UI "fluid-tabs" (registry.watermelon.sh/r/fluid-tabs.json), inspected and restyled: controlled, plain toggle buttons, our tokens.
import { useId } from "react";
import { motion, useReducedMotion } from "motion/react";

export function FluidTabs<T extends string | number>({ tabs, value, onChange, label }: { tabs: { id: T; label: string }[]; value: T; onChange: (id: T) => void; label: string }) {
  const pill = useId(), calm = useReducedMotion();
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-1">
      {tabs.map((t) => { const on = value === t.id; return (
        <button key={t.id} aria-pressed={on} onClick={() => onChange(t.id)} className={`relative min-h-11 rounded-full px-4 font-semibold transition-colors ${on ? "text-white" : "bg-paper hover:bg-blush"}`}>
          {on && <motion.span layoutId={pill} transition={calm ? { duration: 0 } : { type: "spring", stiffness: 280, damping: 25, mass: 0.8 }} className="absolute inset-0 rounded-full bg-ink" />}
          <motion.span className="relative block whitespace-nowrap" animate={{ filter: on && !calm ? ["blur(0px)", "blur(3px)", "blur(0px)"] : "blur(0px)" }} transition={{ duration: 0.3 }}>{t.label}</motion.span>
        </button>); })}
    </div>
  );
}
