import { CheckCircle2, X } from "lucide-react";

interface SnackbarProps {
  message: string | null;
  onDismiss: () => void;
}

/**
 * Material 3 floating snackbar positioned cleanly above the bottom navigation bar.
 * Does not push layout or cause content jumps.
 */
export function Snackbar({ message, onDismiss }: SnackbarProps) {
  if (!message) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed left-3 right-3 sm:left-1/2 sm:-translate-x-1/2 sm:max-w-md z-40 pointer-events-none"
      style={{
        bottom: "calc(5.75rem + env(safe-area-inset-bottom, 0px))",
      }}
    >
      <div className="pointer-events-auto bg-[#1e2028] border border-[#2d303c] text-[#e4e5ea] rounded-2xl pl-4 pr-2 py-2.5 shadow-2xl flex items-center justify-between gap-3 animate-in slide-in-from-bottom-2 fade-in duration-150">
        <div className="flex items-center gap-2.5 min-w-0">
          <CheckCircle2 className="h-4 w-4 text-[#a8dab5] shrink-0" />
          <span className="text-xs sm:text-sm leading-snug text-[#e4e5ea]">
            {message}
          </span>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          className="h-11 w-11 -mr-1 rounded-full flex items-center justify-center text-[#9b9ea9] hover:text-[#e4e5ea] hover:bg-[#262934] active:scale-95 transition-colors shrink-0"
          aria-label="Dismiss notification"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
