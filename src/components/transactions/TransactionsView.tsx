import { useState, useMemo, useRef, type TouchEvent } from "react";
import {
  Users,
  ArrowUpRight,
  ArrowDownLeft,
  CreditCard,
  Trash2,
  Pencil,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Search,
  X,
} from "lucide-react";
import type {
  Transaction,
  Account,
  Category,
  Subcategory,
  Group,
  Person,
} from "@/types";
import { formatINR, formatDate } from "@/utils/formatters";
import { toLocalDateKey } from "@/utils/budgetCycle";
import { calculatePeriodFinancialSummary } from "@/services/accountingEngine";
import { SurfaceCard } from "@/components/ui/SurfaceCard";
import { EmptyState } from "@/components/ui/EmptyState";
import { StatusBadge } from "@/components/ui/StatusBadge";

interface TransactionsViewProps {
  transactions: Transaction[];
  accounts: Account[];
  categories: Category[];
  subcategories: Subcategory[];
  groups: Group[];
  people: Person[];
  onDeleteTx: (id: string) => void;
  onEditTx?: (tx: Transaction) => void;
  onNewTx?: () => void;
}

interface MonthGroup {
  key: string; // "2026-11"
  label: string; // "November 2026"
  year: number;
  month: number;
  transactions: Transaction[];
  personalSpend: number;
  totalSwiped: number;
  totalIncome: number;
  settlementsReceived: number;
}

export function TransactionsView({
  transactions,
  accounts,
  categories = [],
  subcategories = [],
  groups,
  people,
  onDeleteTx,
  onEditTx,
  onNewTx,
}: TransactionsViewProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedType, setSelectedType] = useState<string>("all");
  const touchStartRef = useRef<{
    x: number;
    y: number;
    locked: "x" | "y" | null;
  } | null>(null);
  const [dragOffsetX, setDragOffsetX] = useState(0);

  const currentMonthKey = useMemo(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  }, []);

  // Group transactions by local YYYY-MM (always include currentMonthKey)
  const monthGroups: MonthGroup[] = useMemo(() => {
    const map = new Map<string, Transaction[]>();
    map.set(currentMonthKey, []);

    for (const tx of transactions) {
      const localKey = toLocalDateKey(tx.date);
      const key = localKey && localKey.length >= 7 ? localKey.slice(0, 7) : "unknown";

      if (!map.has(key)) {
        map.set(key, []);
      }
      map.get(key)!.push(tx);
    }

    // Sort keys ascending: earlier months on left, current/newer month on right
    const sortedKeys = Array.from(map.keys()).sort((a, b) => {
      if (a === "unknown") return -1;
      if (b === "unknown") return 1;
      return a.localeCompare(b);
    });

    return sortedKeys.map((key) => {
      const txs = map.get(key)!;
      let label = "Other";
      let year = 0;
      let month = 0;

      if (key !== "unknown") {
        const [y, m] = key.split("-").map(Number);
        year = y;
        month = m;
        const d = new Date(year, month - 1, 1);
        label = d.toLocaleDateString("en-US", {
          month: "long",
          year: "numeric",
        });
      }

      const summary = calculatePeriodFinancialSummary(txs);

      return {
        key,
        label,
        year,
        month,
        transactions: txs,
        personalSpend: summary.personalSpend,
        totalSwiped: summary.totalBilled,
        totalIncome: summary.totalIncome,
        settlementsReceived: summary.settlementsReceived,
      };
    });
  }, [transactions, currentMonthKey]);

  const defaultMonthKey = useMemo(() => {
    if (monthGroups.some((m) => m.key === currentMonthKey)) {
      return currentMonthKey;
    }
    return monthGroups[monthGroups.length - 1]?.key || monthGroups[0]?.key || "";
  }, [monthGroups, currentMonthKey]);

  const [selectedMonthKey, setSelectedMonthKey] = useState<string>(
    () => currentMonthKey,
  );

  const activeMonthKey = useMemo(() => {
    if (monthGroups.some((m) => m.key === selectedMonthKey)) {
      return selectedMonthKey;
    }
    return defaultMonthKey;
  }, [monthGroups, selectedMonthKey, defaultMonthKey]);

  const currentMonthIndex = useMemo(() => {
    const idx = monthGroups.findIndex((m) => m.key === activeMonthKey);
    return idx >= 0 ? idx : monthGroups.length - 1;
  }, [monthGroups, activeMonthKey]);

  const scrollToMonth = (key: string) => {
    setSelectedMonthKey(key);
  };

  const handlePrevMonth = () => {
    if (currentMonthIndex > 0) {
      setSelectedMonthKey(monthGroups[currentMonthIndex - 1].key);
    }
  };

  const handleNextMonth = () => {
    if (currentMonthIndex >= 0 && currentMonthIndex < monthGroups.length - 1) {
      setSelectedMonthKey(monthGroups[currentMonthIndex + 1].key);
    }
  };

  const resetSwipe = () => {
    touchStartRef.current = null;
    setDragOffsetX(0);
  };

  const handleTouchStart = (e: TouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 1) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest("button, input, select, textarea, a")) return;
    touchStartRef.current = {
      x: e.touches[0].clientX,
      y: e.touches[0].clientY,
      locked: null,
    };
  };

  const handleTouchMove = (e: TouchEvent<HTMLDivElement>) => {
    const start = touchStartRef.current;
    if (!start || e.touches.length !== 1) return;

    const dx = e.touches[0].clientX - start.x;
    const dy = e.touches[0].clientY - start.y;

    if (!start.locked && (Math.abs(dx) > 12 || Math.abs(dy) > 12)) {
      start.locked = Math.abs(dx) > Math.abs(dy) * 1.2 ? "x" : "y";
    }

    if (start.locked !== "x") return;

    const hasPrev = currentMonthIndex > 0;
    const hasNext =
      currentMonthIndex >= 0 && currentMonthIndex < monthGroups.length - 1;
    const atBoundary = (dx > 0 && !hasPrev) || (dx < 0 && !hasNext);
    const damped = atBoundary ? dx * 0.2 : dx * 0.45;
    setDragOffsetX(Math.max(-88, Math.min(88, damped)));
  };

  const handleTouchEnd = (e: TouchEvent<HTMLDivElement>) => {
    const start = touchStartRef.current;
    if (!start) return;

    if (start.locked === "x" && e.changedTouches.length > 0) {
      const dx = e.changedTouches[0].clientX - start.x;
      if (dx > 52) {
        handlePrevMonth();
      } else if (dx < -52) {
        handleNextMonth();
      }
    }

    resetSwipe();
  };

  const filterTxs = (txs: Transaction[]) => {
    return txs.filter((tx) => {
      if (selectedType !== "all" && tx.type !== selectedType) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchTitle = tx.title.toLowerCase().includes(q);
        const matchNote = tx.notes?.toLowerCase().includes(q);
        const matchTag = tx.tags?.some((t) => t.toLowerCase().includes(q));
        if (!matchTitle && !matchNote && !matchTag) return false;
      }
      return true;
    });
  };

  // Group filtered transactions by day for fast scanning
  const groupByDate = (txs: Transaction[]) => {
    const groupsList: { dateKey: string; label: string; items: Transaction[] }[] = [];
    const byKey = new Map<string, Transaction[]>();

    for (const tx of txs) {
      const k = toLocalDateKey(tx.date) || "unknown";
      if (!byKey.has(k)) {
        byKey.set(k, []);
      }
      byKey.get(k)!.push(tx);
    }

    const todayKey = toLocalDateKey(new Date());
    const yest = new Date();
    yest.setDate(yest.getDate() - 1);
    const yesterdayKey = toLocalDateKey(yest);

    for (const [k, items] of byKey.entries()) {
      let label = "Other";
      if (k === todayKey) {
        label = "Today";
      } else if (k === yesterdayKey) {
        label = "Yesterday";
      } else if (k !== "unknown") {
        label = formatDate(items[0].date);
      }
      groupsList.push({ dateKey: k, label, items });
    }

    return groupsList;
  };

  const activeMonth =
    monthGroups[currentMonthIndex] ?? monthGroups[monthGroups.length - 1];
  const filteredTxs = activeMonth ? filterTxs(activeMonth.transactions) : [];
  const dateSections = groupByDate(filteredTxs);
  const swipeStyle =
    dragOffsetX !== 0
      ? {
          transform: `translateX(${dragOffsetX}px)`,
          transition: "none",
        }
      : {
          transform: "translateX(0px)",
          transition: "transform 180ms ease-out",
        };

  if (transactions.length === 0) {
    return (
      <SurfaceCard className="p-4 sm:p-6">
        <EmptyState
          icon={<Calendar className="h-6 w-6" />}
          title="No Transactions Recorded"
          description="Record your first expense, shared PG bill, loan, or GPay settlement to start your monthly timeline."
          action={
            onNewTx && (
              <button
                type="button"
                onClick={onNewTx}
                className="min-h-[44px] px-5 py-2.5 rounded-full bg-[#a8c7fa] hover:bg-[#b8d4ff] text-[#062e6f] text-xs sm:text-sm font-semibold transition-colors active:scale-95"
              >
                Add First Transaction
              </button>
            )
          }
        />
      </SurfaceCard>
    );
  }

  return (
    <div className="space-y-4">
      {/* Top Controls: Month Traverser, Search & Filter Pills */}
      <SurfaceCard className="p-3.5 sm:p-4 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          {/* Month Traversal */}
          <div className="flex items-center justify-between sm:justify-start gap-2">
            <button
              type="button"
              onClick={handlePrevMonth}
              disabled={currentMonthIndex <= 0}
              className="h-11 w-11 rounded-full bg-[#121318] hover:bg-[#1e2028] disabled:opacity-30 disabled:pointer-events-none text-[#c4c7d0] hover:text-[#e4e5ea] border border-[#252730] flex items-center justify-center transition-colors shrink-0 active:scale-95"
              title="Previous Month"
              aria-label="Previous Month"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>

            <div className="relative flex items-center flex-1 sm:flex-initial justify-center min-w-0">
              <div className="min-h-[44px] w-full sm:w-auto min-w-0 flex items-center justify-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2 rounded-full bg-[#1a2536] text-[#d3e3fd] text-xs sm:text-sm font-semibold border border-[#2b3f5e] hover:bg-[#223147] transition-colors cursor-pointer">
                <Calendar className="h-4 w-4 text-[#a8c7fa] shrink-0" />
                <span className="truncate">
                  {monthGroups[currentMonthIndex]?.label || "Select Month"}
                </span>
                <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-[#062e6f] text-[#a8c7fa] shrink-0">
                  {monthGroups[currentMonthIndex]?.transactions.length || 0}
                </span>
              </div>

              <select
                value={activeMonthKey}
                onChange={(e) => scrollToMonth(e.target.value)}
                aria-label="Select Month"
                className="absolute inset-0 opacity-0 cursor-pointer w-full h-full"
              >
                {monthGroups.map((mg) => (
                  <option
                    key={mg.key}
                    value={mg.key}
                    className="bg-[#17181e] text-[#e4e5ea]"
                  >
                    {mg.label} ({mg.transactions.length} entries)
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={handleNextMonth}
              disabled={
                currentMonthIndex < 0 ||
                currentMonthIndex >= monthGroups.length - 1
              }
              className="h-11 w-11 rounded-full bg-[#121318] hover:bg-[#1e2028] disabled:opacity-30 disabled:pointer-events-none text-[#c4c7d0] hover:text-[#e4e5ea] border border-[#252730] flex items-center justify-center transition-colors shrink-0 active:scale-95"
              title="Next Month"
              aria-label="Next Month"
            >
              <ChevronRight className="h-5 w-5" />
            </button>

            {/* Quick Month Jump on Desktop */}
            <div className="hidden lg:flex items-center gap-1 pl-2 border-l border-[#252730]">
              {monthGroups.slice(-5).map((mg) => (
                <button
                  key={mg.key}
                  type="button"
                  onClick={() => scrollToMonth(mg.key)}
                  className={`min-h-[44px] px-3 rounded-full text-xs transition-colors ${
                    activeMonthKey === mg.key
                      ? "bg-[#1a2536] text-[#a8c7fa] font-semibold"
                      : "text-[#9b9ea9] hover:text-[#e4e5ea]"
                  }`}
                >
                  {mg.label.split(" ")[0].slice(0, 3)}
                </button>
              ))}
            </div>
          </div>

          {/* Search Input */}
          <div className="relative flex-1 sm:max-w-xs">
            <Search className="h-4 w-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#9b9ea9] pointer-events-none" />
            <input
              type="text"
              placeholder="Search title, notes, tags..."
              aria-label="Search transactions"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full min-h-[44px] bg-[#121318] border border-[#252730] focus:border-[#a8c7fa] rounded-full pl-10 pr-10 text-xs sm:text-sm text-[#e4e5ea] placeholder-[#9b9ea9] focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                aria-label="Clear search"
                className="absolute right-1 top-1/2 -translate-y-1/2 h-9 w-9 rounded-full flex items-center justify-center text-[#9b9ea9] hover:text-[#e4e5ea]"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>

        {/* Type Filter Chips */}
        <div
          className="flex items-center gap-1.5 overflow-x-auto scrollbar-none pb-0.5"
          role="tablist"
          aria-label="Filter transactions by type"
        >
          {[
            { id: "all", label: "All" },
            { id: "shared_expense", label: "Splits" },
            { id: "expense", label: "Personal" },
            { id: "lent", label: "Lent" },
            { id: "settlement_received", label: "Settlements" },
            { id: "income", label: "Inflow" },
            { id: "refund", label: "Refunds" },
            { id: "transfer", label: "Transfers" },
          ].map((tab) => {
            const isSelected = selectedType === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => setSelectedType(tab.id)}
                className={`shrink-0 min-h-[40px] px-3.5 rounded-full text-xs font-medium border transition-colors ${
                  isSelected
                    ? "bg-[#1a2536] text-[#d3e3fd] border-[#2b3f5e] font-semibold"
                    : "bg-[#121318] text-[#9b9ea9] hover:text-[#e4e5ea] border-[#252730]"
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {monthGroups.length > 1 && (
          <p className="text-[11px] text-[#9b9ea9] sm:hidden m-0 text-center">
            Swipe left-to-right for previous months
          </p>
        )}
      </SurfaceCard>

      {/* Active Month Summary + Flat Timeline (swipe left-to-right for older months) */}
      {activeMonth && (
        <div
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          onTouchCancel={resetSwipe}
          style={swipeStyle}
          className="space-y-4 touch-pan-y"
        >
          {/* Compact Month Summary Card */}
          <SurfaceCard className="p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h2 className="text-base font-semibold text-[#e4e5ea] m-0 truncate">
                  {activeMonth.label}
                </h2>
                <p className="text-xs text-[#9b9ea9] mt-0.5">
                  {filteredTxs.length} of {activeMonth.transactions.length}{" "}
                  transactions
                </p>
              </div>
              <StatusBadge tone="primary" className="font-mono shrink-0">
                {activeMonth.key}
              </StatusBadge>
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="p-2.5 sm:p-3 rounded-2xl bg-[#121318] min-w-0">
                <div className="text-[11px] text-[#9b9ea9] truncate">
                  Personal Spend
                </div>
                <div className="text-sm font-semibold text-[#f2b8b5] font-mono mt-0.5 truncate tabular-nums">
                  {formatINR(activeMonth.personalSpend)}
                </div>
              </div>

              <div className="p-2.5 sm:p-3 rounded-2xl bg-[#121318] min-w-0">
                <div className="text-[11px] text-[#9b9ea9] truncate">
                  Total Billed
                </div>
                <div className="text-sm font-semibold text-[#e4e5ea] font-mono mt-0.5 truncate tabular-nums">
                  {formatINR(activeMonth.totalSwiped)}
                </div>
              </div>

              {activeMonth.totalIncome > 0 && (
                <div className="p-2.5 sm:p-3 rounded-2xl bg-[#121318] min-w-0">
                  <div className="text-[11px] text-[#9b9ea9] truncate">
                    Income / Inflow
                  </div>
                  <div className="text-sm font-semibold text-[#a8dab5] font-mono mt-0.5 truncate tabular-nums">
                    +{formatINR(activeMonth.totalIncome)}
                  </div>
                </div>
              )}

              {activeMonth.settlementsReceived > 0 && (
                <div className="p-2.5 sm:p-3 rounded-2xl bg-[#121318] min-w-0">
                  <div className="text-[11px] text-[#9b9ea9] truncate">
                    Recovered
                  </div>
                  <div className="text-sm font-semibold text-[#a8dab5] font-mono mt-0.5 truncate tabular-nums">
                    +{formatINR(activeMonth.settlementsReceived)}
                  </div>
                </div>
              )}
            </div>
          </SurfaceCard>

          {/* Flat Date-Grouped Transactions List (directly on background, no card container) */}
          {filteredTxs.length === 0 ? (
            <div className="py-10 px-4 text-center space-y-3">
              <p className="text-xs sm:text-sm text-[#9b9ea9]">
                {activeMonth.transactions.length === 0
                  ? `No transactions recorded for ${activeMonth.label} yet.`
                  : `No transactions match current filters in ${activeMonth.label}.`}
              </p>
              {activeMonth.transactions.length === 0 &&
                currentMonthIndex > 0 && (
                  <button
                    type="button"
                    onClick={handlePrevMonth}
                    className="min-h-[44px] px-4 py-2 rounded-full bg-[#1a2536] hover:bg-[#223147] text-[#d3e3fd] text-xs font-semibold transition-colors inline-flex items-center gap-1.5"
                  >
                    <ChevronLeft className="h-4 w-4" />
                    <span>
                      View {monthGroups[currentMonthIndex - 1]?.label}
                    </span>
                  </button>
                )}
            </div>
          ) : (
            <div className="space-y-4">
              {dateSections.map((sec) => (
                <section key={sec.dateKey} className="space-y-1">
                  <div className="px-1 pt-1 pb-1.5 text-[11px] font-semibold text-[#9b9ea9] uppercase tracking-wider border-b border-[#252730]/80">
                    {sec.label}
                  </div>

                  <div className="divide-y divide-[#252730]/60">
                    {sec.items.map((tx) => {
                      const account = accounts.find(
                        (a) => a.id === tx.accountId,
                      );
                      const category = categories.find(
                        (c) => c.id === tx.categoryId,
                      );
                      const subcategory = subcategories.find(
                        (s) => s.id === tx.subcategoryId,
                      );
                      const isShared = tx.type === "shared_expense";
                      const isLent = tx.type === "lent";
                      const isSettlement =
                        tx.type === "settlement_received";
                      const isIncome = tx.type === "income";
                      const isRefund = tx.type === "refund";
                      const isLoanReceived = tx.type === "loan_received";
                      const isLoanRepay = tx.type === "loan_repayment";
                      const isCCPay = tx.type === "credit_card_payment";
                      const isTransfer = tx.type === "transfer";

                      const friend = people.find(
                        (p) =>
                          p.id === tx.paidByPersonId ||
                          p.id === tx.splits?.[0]?.personId,
                      );

                      return (
                        <div
                          key={tx.id}
                          className="py-3 px-1 sm:px-2 hover:bg-[#17181e]/70 rounded-xl transition-colors flex items-start justify-between gap-2.5"
                        >
                                <div className="flex items-start gap-2.5 min-w-0 flex-1">
                                  <div
                                    className={`h-10 w-10 rounded-2xl shrink-0 flex items-center justify-center ${
                                      isShared || isLent
                                        ? "bg-[#2b1f16] text-[#ffb787]"
                                        : isSettlement || isIncome || isRefund || isLoanReceived
                                          ? "bg-[#14251b] text-[#a8dab5]"
                                          : isCCPay || isLoanRepay
                                            ? "bg-[#1a2536] text-[#a8c7fa]"
                                            : "bg-[#1e2028] text-[#a8c7fa]"
                                    }`}
                                  >
                                    {isShared ? (
                                      <Users className="h-4 w-4" />
                                    ) : isSettlement || isIncome || isRefund || isLoanReceived ? (
                                      <ArrowDownLeft className="h-4 w-4" />
                                    ) : isCCPay || isLoanRepay ? (
                                      <CreditCard className="h-4 w-4" />
                                    ) : (
                                      <ArrowUpRight className="h-4 w-4" />
                                    )}
                                  </div>

                                  <div className="min-w-0 flex-1 space-y-1">
                                    <div className="font-medium text-[#e4e5ea] text-xs sm:text-sm leading-snug break-words">
                                      {tx.title}
                                    </div>

                                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#9b9ea9]">
                                      {isShared &&
                                      tx.paidByPersonId &&
                                      tx.paidByPersonId !== "user" ? (
                                        <span className="text-[#ffb787] font-medium">
                                          Paid by{" "}
                                          {people.find(
                                            (p) => p.id === tx.paidByPersonId,
                                          )?.name || "Friend"}
                                        </span>
                                      ) : (
                                        <span className="text-[#c4c7d0]">
                                          {account?.name || "Account"}
                                        </span>
                                      )}
                                      {friend && isSettlement && (
                                        <span>· From {friend.name}</span>
                                      )}
                                      {category && (
                                        <span
                                          className="inline-flex items-center gap-1 max-w-full px-2 py-0.5 rounded-full text-[10px] font-medium"
                                          style={{
                                            backgroundColor: `${category.color}20`,
                                            color: category.color,
                                          }}
                                        >
                                          <span
                                            className="w-1.5 h-1.5 rounded-full shrink-0"
                                            style={{
                                              backgroundColor: category.color,
                                            }}
                                          />
                                          <span className="truncate">
                                            {category.name}
                                            {subcategory
                                              ? ` › ${subcategory.name}`
                                              : ""}
                                          </span>
                                        </span>
                                      )}
                                      {isShared && (
                                        <StatusBadge
                                          tone="warning"
                                          className="text-[10px] px-2 py-0"
                                        >
                                          Split
                                        </StatusBadge>
                                      )}
                                      {isLent && (
                                        <StatusBadge
                                          tone="warning"
                                          className="text-[10px] px-2 py-0"
                                        >
                                          Lent
                                          {friend ? ` · ${friend.name}` : ""}
                                        </StatusBadge>
                                      )}
                                      {isSettlement && (
                                        <StatusBadge
                                          tone="success"
                                          className="text-[10px] px-2 py-0"
                                        >
                                          Settlement
                                        </StatusBadge>
                                      )}
                                      {isRefund && (
                                        <StatusBadge
                                          tone="success"
                                          className="text-[10px] px-2 py-0"
                                        >
                                          Refund
                                        </StatusBadge>
                                      )}
                                      {isLoanReceived && (
                                        <StatusBadge
                                          tone="primary"
                                          className="text-[10px] px-2 py-0"
                                        >
                                          Loan Received
                                        </StatusBadge>
                                      )}
                                      {isLoanRepay && (
                                        <StatusBadge
                                          tone="primary"
                                          className="text-[10px] px-2 py-0"
                                        >
                                          Loan Repayment
                                        </StatusBadge>
                                      )}
                                      {tx.groupId && (
                                        <StatusBadge
                                          tone="primary"
                                          className="text-[10px] px-2 py-0"
                                        >
                                          {groups.find(
                                            (g) => g.id === tx.groupId,
                                          )?.name || tx.groupId}
                                        </StatusBadge>
                                      )}
                                    </div>

                                    {tx.notes && (
                                      <p className="text-[11px] text-[#9b9ea9] italic line-clamp-2 leading-relaxed">
                                        {tx.notes}
                                      </p>
                                    )}

                                    {isShared &&
                                      tx.splits &&
                                      tx.splits.length > 1 && (
                                        <div className="pt-0.5 flex flex-wrap gap-1 text-[10px]">
                                          {tx.splits
                                            .filter(
                                              (s) => s.personId !== "user",
                                            )
                                            .map((s) => {
                                              const pName =
                                                people.find(
                                                  (p) => p.id === s.personId,
                                                )?.name || "Friend";
                                              return (
                                                <span
                                                  key={s.personId}
                                                  className={`px-1.5 py-0.5 rounded-md ${
                                                    s.isSettled
                                                      ? "bg-[#14251b] text-[#a8dab5]"
                                                      : "bg-[#2b1f16] text-[#ffb787]"
                                                  }`}
                                                >
                                                  {pName}: {formatINR(s.amount)}{" "}
                                                  ({s.isSettled ? "paid" : "due"})
                                                </span>
                                              );
                                            })}
                                        </div>
                                      )}
                                  </div>
                                </div>

                                {/* Amount & 44px Touch Action Buttons */}
                                <div className="flex flex-col items-end shrink-0">
                                  {isShared ? (
                                    <div className="text-right">
                                      <div className="font-mono text-xs sm:text-sm font-bold text-[#ffb787]">
                                        -{formatINR(tx.personalExpenseAmount)}
                                      </div>
                                      <div className="text-[10px] text-[#9b9ea9] font-mono">
                                        Bill {formatINR(tx.amount)}
                                      </div>
                                    </div>
                                  ) : (
                                    <div
                                      className={`font-mono text-xs sm:text-sm font-bold ${
                                        isIncome || isSettlement || isRefund || isLoanReceived
                                          ? "text-[#a8dab5]"
                                          : isTransfer || isCCPay || isLoanRepay
                                            ? "text-[#a8c7fa]"
                                            : isLent
                                              ? "text-[#ffb787]"
                                              : "text-[#e4e5ea]"
                                      }`}
                                    >
                                      {isIncome || isSettlement || isRefund || isLoanReceived ? "+" : "-"}
                                      {formatINR(tx.amount)}
                                    </div>
                                  )}

                                  <div className="flex items-center -mr-2 mt-0.5">
                                    {onEditTx && (
                                      <button
                                        type="button"
                                        onClick={() => onEditTx(tx)}
                                        className="h-11 w-11 rounded-full flex items-center justify-center text-[#9b9ea9] hover:text-[#a8c7fa] hover:bg-[#1a2536] active:scale-95 transition-colors"
                                        title={`Edit ${tx.title}`}
                                        aria-label={`Edit ${tx.title}`}
                                      >
                                        <Pencil className="h-4 w-4" />
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => onDeleteTx(tx.id)}
                                      className="h-11 w-11 rounded-full flex items-center justify-center text-[#9b9ea9] hover:text-[#f2b8b5] hover:bg-[#2d191b] active:scale-95 transition-colors"
                                      title={`Delete ${tx.title}`}
                                      aria-label={`Delete ${tx.title}`}
                                    >
                                      <Trash2 className="h-4 w-4" />
                                    </button>
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </section>
                    ))}
                  </div>
                )}
        </div>
      )}
    </div>
  );
}
