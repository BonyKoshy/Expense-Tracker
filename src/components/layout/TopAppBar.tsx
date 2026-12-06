import { ArrowLeft } from "lucide-react";

export type NavigationTab =
  | "home"
  | "budget"
  | "transactions"
  | "splits"
  | "settings";

interface TopAppBarProps {
  activeTab: NavigationTab;
  previousTab: NavigationTab;
  userName: string;
  recurringCount: number;
  transactionsCount: number;
  peopleCount: number;
  onNavigate: (tab: NavigationTab) => void;
  onBackFromSettings: () => void;
}

export function TopAppBar({
  activeTab,
  userName,
  recurringCount,
  transactionsCount,
  peopleCount,
  onBackFromSettings,
}: TopAppBarProps) {
  const title =
    activeTab === "settings"
      ? "Settings"
      : activeTab === "home"
        ? `Hi, ${userName}`
        : activeTab === "budget"
          ? "Budget"
          : activeTab === "transactions"
            ? "Transactions"
            : "Splits & Lending";

  const subtitle =
    activeTab === "settings"
      ? "Preferences, accounts & encrypted backups"
      : activeTab === "home"
        ? "Available to Spend & Live Liquidity"
        : activeTab === "budget"
          ? `${recurringCount} commitment${recurringCount === 1 ? "" : "s"} · Limits & cycles`
          : activeTab === "transactions"
            ? `${transactionsCount} recorded entr${transactionsCount === 1 ? "y" : "ies"}`
            : `${peopleCount} friend${peopleCount === 1 ? "" : "s"} · Receivables & dues`;

  return (
    <header
      className="sticky top-0 z-30 bg-[#0e0f12]/95 backdrop-blur-md border-b border-[#1f212a]"
      style={{
        paddingTop: "max(0.625rem, env(safe-area-inset-top, 0px))",
        paddingLeft: "max(0.75rem, env(safe-area-inset-left, 0px))",
        paddingRight: "max(0.75rem, env(safe-area-inset-right, 0px))",
      }}
    >
      <div className="max-w-5xl mx-auto pb-2.5 sm:px-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          {activeTab === "settings" && (
            <button
              type="button"
              onClick={onBackFromSettings}
              className="h-11 w-11 -ml-1.5 rounded-full hover:bg-[#1e2028] text-[#e4e5ea] active:scale-95 transition-colors flex items-center justify-center shrink-0"
              title="Go back"
              aria-label="Back to previous tab"
            >
              <ArrowLeft className="h-5 w-5" />
            </button>
          )}
          <div className="min-w-0">
            <h1 className="text-[17px] sm:text-lg font-semibold tracking-tight text-[#e4e5ea] m-0 truncate">
              {title}
            </h1>
            <p className="text-[11px] sm:text-xs text-[#9b9ea9] m-0 truncate">
              {subtitle}
            </p>
          </div>
        </div>

        <div className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#17181e] border border-[#252730] text-[#a8dab5] text-[11px] font-medium shrink-0">
          <span
            className="h-1.5 w-1.5 rounded-full bg-[#a8dab5]"
            aria-hidden="true"
          />
          <span>On-Device</span>
        </div>
      </div>
    </header>
  );
}
