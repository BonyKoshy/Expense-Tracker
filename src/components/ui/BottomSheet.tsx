import { useEffect, useId, type ReactNode } from "react";
import { X } from "lucide-react";

interface BottomSheetProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  icon?: ReactNode;
  leadingAction?: ReactNode;
  maxWidthClass?: string;
  subHeader?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
  disableBackdropClose?: boolean;
}

/**
 * Accessible Material 3 Expressive modal container:
 * Renders as a rounded bottom sheet on mobile viewports and a centered dialog on sm+ screens.
 */
export function BottomSheet({
  isOpen,
  onClose,
  title,
  subtitle,
  icon,
  leadingAction,
  maxWidthClass = "max-w-xl",
  subHeader,
  footer,
  children,
  disableBackdropClose = false,
}: BottomSheetProps) {
  const titleId = useId();

  useEffect(() => {
    if (!isOpen) return;

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);

    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="presentation"
      onClick={(e) => {
        if (!disableBackdropClose && e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={`bg-[#17181e] border border-[#252730] rounded-t-[28px] sm:rounded-[28px] w-full ${maxWidthClass} max-h-[96dvh] sm:max-h-[92dvh] flex flex-col shadow-2xl overflow-hidden animate-in slide-in-from-bottom-4 sm:zoom-in-95 duration-150`}
      >
        {/* Mobile Drag Handle */}
        <div
          className="w-10 h-1 rounded-full bg-[#353844] mx-auto mt-3 mb-1 shrink-0 sm:hidden"
          aria-hidden="true"
        />

        {/* Sheet Header */}
        <div className="px-4 sm:px-5 py-3 border-b border-[#252730] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            {leadingAction ||
              (icon && (
                <div className="h-10 w-10 rounded-2xl bg-[#1e2028] text-[#a8c7fa] flex items-center justify-center shrink-0">
                  {icon}
                </div>
              ))}
            <div className="min-w-0">
              <h2
                id={titleId}
                className="text-base font-semibold text-[#e4e5ea] m-0 truncate"
              >
                {title}
              </h2>
              {subtitle && (
                <p className="text-xs text-[#9b9ea9] mt-0.5 truncate">
                  {subtitle}
                </p>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="h-11 w-11 -mr-1.5 rounded-full flex items-center justify-center text-[#c4c7d0] hover:text-[#e4e5ea] hover:bg-[#262934] active:scale-95 transition-colors shrink-0"
            aria-label={`Close ${title}`}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Optional Fixed Sub-header (e.g. Segmented Tabs) */}
        {subHeader}

        {/* Scrollable Sheet Body */}
        <div
          className="p-3.5 sm:p-5 overflow-y-auto flex-1 overscroll-contain space-y-3.5 sm:space-y-4"
          style={{
            paddingBottom: footer
              ? undefined
              : "calc(1.25rem + env(safe-area-inset-bottom, 0px))",
          }}
        >
          {children}
        </div>

        {/* Optional Fixed Action Footer */}
        {footer && (
          <div
            className="px-4 sm:px-5 py-3 border-t border-[#252730] bg-[#121318] shrink-0"
            style={{
              paddingBottom: "calc(0.75rem + env(safe-area-inset-bottom, 0px))",
            }}
          >
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
