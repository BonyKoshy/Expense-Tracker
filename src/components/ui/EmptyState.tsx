import type { ReactNode } from "react";

interface EmptyStateProps {
  icon: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
  tone?: "primary" | "success" | "warning" | "neutral";
}

const TONE_MAP = {
  primary: "bg-[#1a2536] text-[#a8c7fa]",
  success: "bg-[#14251b] text-[#a8dab5]",
  warning: "bg-[#2b1f16] text-[#ffb787]",
  neutral: "bg-[#1e2028] text-[#c4c7d0]",
} as const;

export function EmptyState({
  icon,
  title,
  description,
  action,
  tone = "primary",
}: EmptyStateProps) {
  return (
    <div className="rounded-[24px] bg-[#121318] p-6 sm:p-8 text-center space-y-3">
      <div
        className={`h-12 w-12 rounded-2xl flex items-center justify-center mx-auto ${TONE_MAP[tone]}`}
      >
        {icon}
      </div>
      <div className="space-y-1">
        <h3 className="text-sm sm:text-base font-semibold text-[#e4e5ea] m-0">
          {title}
        </h3>
        <p className="text-xs text-[#9b9ea9] max-w-sm mx-auto leading-relaxed">
          {description}
        </p>
      </div>
      {action && <div className="pt-1 flex justify-center">{action}</div>}
    </div>
  );
}
