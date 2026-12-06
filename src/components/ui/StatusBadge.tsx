import type { ReactNode } from "react";

export type StatusTone =
  | "neutral"
  | "primary"
  | "success"
  | "warning"
  | "danger"
  | "tertiary";

interface StatusBadgeProps {
  children: ReactNode;
  tone?: StatusTone;
  icon?: ReactNode;
  className?: string;
}

const TONE_STYLES: Record<StatusTone, string> = {
  neutral: "bg-[#1e2028] text-[#c4c7d0] border-[#2c2f3b]",
  primary: "bg-[#1a2536] text-[#d3e3fd] border-[#2b3f5e]",
  success: "bg-[#14251b] text-[#a8dab5] border-[#233d2d]",
  warning: "bg-[#2b1f16] text-[#ffb787] border-[#463122]",
  danger: "bg-[#2d191b] text-[#f2b8b5] border-[#52272c]",
  tertiary: "bg-[#251d36] text-[#d0bcff] border-[#3b2d56]",
};

export function StatusBadge({
  children,
  tone = "neutral",
  icon,
  className = "",
}: StatusBadgeProps) {
  return (
    <span
      className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-medium border whitespace-nowrap shrink-0 ${TONE_STYLES[tone]} ${className}`}
    >
      {icon}
      <span>{children}</span>
    </span>
  );
}
