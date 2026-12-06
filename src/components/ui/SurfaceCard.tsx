import type { ReactNode } from "react";

interface SurfaceCardProps {
  children: ReactNode;
  variant?: "container" | "low" | "high" | "accent" | "outlined";
  className?: string;
}

const VARIANT_CLASSES = {
  container: "bg-[#17181e] border border-[#252730]/70",
  low: "bg-[#121318] border border-[#1f212a]/70",
  high: "bg-[#1e2028] border border-[#2b2e3a]/70",
  accent: "bg-[#1a2536] border border-[#2b3f5e]",
  outlined: "bg-[#121318] border border-[#252730]",
} as const;

export function SurfaceCard({
  children,
  variant = "container",
  className = "",
}: SurfaceCardProps) {
  return (
    <div
      className={`rounded-[24px] sm:rounded-[28px] min-w-0 ${VARIANT_CLASSES[variant]} ${className}`}
    >
      {children}
    </div>
  );
}
