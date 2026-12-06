import { Home, PieChart, Receipt, Users, Settings } from "lucide-react";
import type { NavigationTab } from "./TopAppBar";

interface BottomNavBarProps {
  activeTab: NavigationTab;
  onNavigate: (tab: NavigationTab) => void;
}

export function BottomNavBar({ activeTab, onNavigate }: BottomNavBarProps) {
  const destinations: {
    id: NavigationTab;
    label: string;
    shortLabel?: string;
    icon: React.ReactNode;
  }[] = [
    { id: "home", label: "Home", icon: <Home className="h-5 w-5" /> },
    { id: "budget", label: "Budget", icon: <PieChart className="h-5 w-5" /> },
    {
      id: "transactions",
      label: "Transactions",
      shortLabel: "History",
      icon: <Receipt className="h-5 w-5" />,
    },
    { id: "splits", label: "Splits", icon: <Users className="h-5 w-5" /> },
    {
      id: "settings",
      label: "Settings",
      icon: <Settings className="h-5 w-5" />,
    },
  ];

  return (
    <>
      {/* Subtle non-interactive bottom edge scrim so content fades behind the floating pill */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed bottom-0 left-0 right-0 h-24 bg-gradient-to-t from-[#0e0f12] via-[#0e0f12]/75 to-transparent z-30"
      />

      {/* Material 3 Expressive Floating Navigation Bar */}
      <nav
        aria-label="Primary navigation"
        className="pointer-events-none fixed left-0 right-0 z-40 flex justify-center px-3"
        style={{
          bottom: "max(0.75rem, env(safe-area-inset-bottom, 0px))",
          paddingLeft: "max(0.75rem, env(safe-area-inset-left, 0px))",
          paddingRight: "max(0.75rem, env(safe-area-inset-right, 0px))",
        }}
      >
        <div className="pointer-events-auto w-full max-w-[440px] rounded-full bg-[#1b1d25]/92 backdrop-blur-xl border border-[#2d303c]/90 p-1.5 shadow-[0_12px_32px_rgba(0,0,0,0.6),0_2px_10px_rgba(0,0,0,0.4)] flex items-center gap-1">
          {destinations.map((dest) => {
            const isActive = activeTab === dest.id;
            return (
              <button
                key={dest.id}
                type="button"
                onClick={() => onNavigate(dest.id)}
                aria-current={isActive ? "page" : undefined}
                aria-label={dest.label}
                className={`flex flex-col items-center justify-center gap-0.5 min-h-[52px] min-w-[48px] flex-1 py-1 px-1 rounded-full transition-all duration-200 active:scale-95 ${
                  isActive
                    ? "bg-[#1a2536] text-[#d3e3fd] shadow-[inset_0_1px_0_rgba(168,199,250,0.18)]"
                    : "text-[#9b9ea9] hover:text-[#e4e5ea] hover:bg-[#262934]/65"
                }`}
              >
                <span
                  className={`flex items-center justify-center transition-transform duration-200 ${
                    isActive ? "text-[#a8c7fa] scale-105" : ""
                  }`}
                >
                  {dest.icon}
                </span>
                <span
                  className={`text-[10px] sm:text-[11px] leading-tight truncate max-w-full transition-colors ${
                    isActive ? "text-[#d3e3fd] font-semibold" : "font-medium"
                  }`}
                >
                  {dest.shortLabel ? (
                    <>
                      <span className="sm:hidden">{dest.shortLabel}</span>
                      <span className="hidden sm:inline">{dest.label}</span>
                    </>
                  ) : (
                    dest.label
                  )}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    </>
  );
}
