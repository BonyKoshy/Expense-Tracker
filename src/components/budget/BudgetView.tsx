import { useMemo, useState } from "react";
import {
  CreditCard,
  Building2,
  Landmark,
  Wallet,
  Banknote,
  PiggyBank,
  Repeat,
  Plus,
  Calendar,
  AlertTriangle,
  Coffee,
  Sparkles,
  Users,
  RefreshCw,
  SlidersHorizontal,
  Check,
  CheckCircle2,
} from "lucide-react";
import type {
  Account,
  RecurringCommitment,
  Category,
  Subcategory,
  Transaction,
  Person,
  AvailableToSpendBreakdown,
} from "@/types";
import { formatINR } from "@/utils/formatters";
import {
  type BudgetCycle,
  formatCycleShortDate,
  getCyclePaceStats,
  getDefaultCalendarCycle,
  toLocalDateKey,
} from "@/utils/budgetCycle";
import { aggregateBudgetSpending } from "@/utils/budgetSpending";
import { addMoney, subMoney } from "@/utils/money";
import {
  getCommitmentPeriodKey,
  isCommitmentDueInCycle,
} from "@/services/accountingEngine";
import { SurfaceCard } from "@/components/ui/SurfaceCard";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { EmptyState } from "@/components/ui/EmptyState";

interface BudgetViewProps {
  accounts: Account[];
  recurringCommitments: RecurringCommitment[];
  categories: Category[];
  subcategories?: Subcategory[];
  transactions: Transaction[];
  people?: Person[];
  breakdown?: AvailableToSpendBreakdown;
  overallMonthlyBudget?: number;
  budgetCycle?: BudgetCycle;
  onRefreshBudgetCycle?: () => void;
  onResetBudgetCycle?: () => void;
  onOpenAccounts: () => void;
  onOpenRecurring: () => void;
  onOpenSettings?: () => void;
}

export function BudgetView({
  accounts,
  recurringCommitments,
  categories,
  subcategories = [],
  transactions,
  people = [],
  breakdown,
  overallMonthlyBudget = 25000,
  budgetCycle,
  onRefreshBudgetCycle,
  onResetBudgetCycle,
  onOpenAccounts,
  onOpenRecurring,
  onOpenSettings,
}: BudgetViewProps) {
  const [visibleCategoryIds, setVisibleCategoryIds] = useState<string[] | null>(
    () => {
      try {
        const raw = localStorage.getItem("fintrack_budget_visible_categories");
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : null;
      } catch {
        return null;
      }
    },
  );
  const [isCustomizingCategories, setIsCustomizingCategories] = useState(false);

  const expenseCategories = useMemo(
    () => categories.filter((c) => c.type === "expense" || c.type === "both"),
    [categories],
  );

  const displayedCategories = useMemo(() => {
    if (visibleCategoryIds === null) return expenseCategories;
    const set = new Set(visibleCategoryIds);
    return expenseCategories.filter((c) => set.has(c.id));
  }, [expenseCategories, visibleCategoryIds]);

  const updateVisibleCategories = (next: string[] | null) => {
    setVisibleCategoryIds(next);
    try {
      if (next === null) {
        localStorage.removeItem("fintrack_budget_visible_categories");
      } else {
        localStorage.setItem(
          "fintrack_budget_visible_categories",
          JSON.stringify(next),
        );
      }
    } catch {
      // ignore
    }
  };

  const toggleCategoryVisibility = (catId: string) => {
    const baseIds = visibleCategoryIds ?? expenseCategories.map((c) => c.id);
    const exists = baseIds.includes(catId);
    const next = exists
      ? baseIds.filter((id) => id !== catId)
      : [...baseIds, catId];
    if (next.length === expenseCategories.length) {
      updateVisibleCategories(null);
    } else {
      updateVisibleCategories(next);
    }
  };

  const teaSubcategory = useMemo(() => {
    return subcategories.find(
      (s) => s.id === "sub_tea" || s.name.toLowerCase().includes("tea"),
    );
  }, [subcategories]);

  const now = new Date();
  const currentMonthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  const activeCycle = useMemo(
    () => budgetCycle ?? getDefaultCalendarCycle(now),
    [budgetCycle, currentMonthKey],
  );

  const [selectedCategoryMonth, setSelectedCategoryMonth] =
    useState<string>("current");

  const availableCategoryMonths = useMemo(() => {
    const keys = new Set<string>();
    keys.add(currentMonthKey);
    for (const tx of transactions) {
      const k = toLocalDateKey(tx.date);
      if (k && k.length >= 7) {
        keys.add(k.slice(0, 7));
      }
    }
    return Array.from(keys)
      .sort((a, b) => b.localeCompare(a))
      .map((key) => {
        const [y, m] = key.split("-").map(Number);
        const label = new Date(y, m - 1, 1).toLocaleDateString("en-US", {
          month: "long",
          year: "numeric",
        });
        return { key, label };
      });
  }, [transactions, currentMonthKey]);

  const aggregateSpending = (dateMatches: (txDateKey: string) => boolean) =>
    aggregateBudgetSpending({
      transactions,
      accounts,
      subcategories,
      teaSubcategory,
      dateMatches,
    });

  const currentMonthSpending = useMemo(
    () =>
      aggregateSpending(
        (txDateKey) =>
          txDateKey >= activeCycle.startDate &&
          txDateKey <= activeCycle.endDate,
      ),
    [
      transactions,
      accounts,
      subcategories,
      teaSubcategory,
      activeCycle.startDate,
      activeCycle.endDate,
    ],
  );

  const categoryViewSpending = useMemo(() => {
    if (selectedCategoryMonth === "current") {
      return currentMonthSpending;
    }
    return aggregateSpending(
      (txDateKey) => txDateKey.slice(0, 7) === selectedCategoryMonth,
    );
  }, [
    selectedCategoryMonth,
    currentMonthSpending,
    transactions,
    accounts,
    subcategories,
    teaSubcategory,
  ]);

  const isViewingPastCategoryMonth = selectedCategoryMonth !== "current";
  const selectedCategoryMonthDays = useMemo(() => {
    if (!isViewingPastCategoryMonth) {
      return getCyclePaceStats(activeCycle, new Date()).daysPassed;
    }
    const [y, m] = selectedCategoryMonth.split("-").map(Number);
    return new Date(y, m, 0).getDate();
  }, [isViewingPastCategoryMonth, selectedCategoryMonth, activeCycle]);

  const monthPace = useMemo(() => {
    const { daysLeft, daysPassed, totalDays } = getCyclePaceStats(
      activeCycle,
      new Date(),
    );

    const totalSpent = currentMonthSpending.totalMonthSpend;
    const remaining = overallMonthlyBudget - totalSpent;
    const dailyAllowance = remaining > 0 ? remaining / daysLeft : 0;
    const burnRate = totalSpent / daysPassed;

    return {
      totalDays,
      daysLeft,
      daysPassed,
      remaining,
      dailyAllowance,
      burnRate,
    };
  }, [currentMonthSpending.totalMonthSpend, overallMonthlyBudget, activeCycle]);

  const liquidAccounts = accounts.filter(
    (a) =>
      !a.isArchived &&
      (a.type === "bank" || a.type === "cash" || a.type === "wallet"),
  );
  const creditAccounts = accounts.filter(
    (a) => !a.isArchived && a.type === "credit_card",
  );
  const investmentAccounts = accounts.filter(
    (a) => !a.isArchived && a.type === "investment",
  );

  const totalLiquid = breakdown
    ? breakdown.totalLiquidBalances
    : liquidAccounts.reduce((sum, a) => addMoney(sum, a.balance || 0), 0);
  const totalCCDebt = breakdown
    ? breakdown.unbilledCCLiability
    : creditAccounts.reduce(
        (sum, a) => addMoney(sum, Math.max(0, a.balance || 0)),
        0,
      );
  const totalInvestments = breakdown
    ? breakdown.totalInvestments
    : investmentAccounts.reduce((sum, a) => addMoney(sum, a.balance || 0), 0);

  const totalRecurring = recurringCommitments
    .filter(
      (c) =>
        c.isActive &&
        c.isReservedCommitment &&
        (!c.startDate || c.startDate.slice(0, 7) <= currentMonthKey) &&
        (!c.endDate || c.endDate.slice(0, 7) >= currentMonthKey) &&
        (!c.totalInstallments || c.paidInstallments < c.totalInstallments) &&
        (c.frequency !== "yearly" ||
          !c.startDate ||
          c.startDate.slice(5, 7) === currentMonthKey.slice(5, 7)),
    )
    .reduce((sum, c) => addMoney(sum, c.amount), 0);

  const { totalReceivables, totalPayables } = useMemo(() => {
    if (breakdown) {
      return {
        totalReceivables: breakdown.totalReceivables,
        totalPayables: breakdown.totalPayables,
      };
    }
    let rec = 0;
    let pay = 0;
    for (const p of people) {
      const net = p.netBalance || 0;
      if (net > 0) rec = addMoney(rec, net);
      else if (net < 0) pay = addMoney(pay, Math.abs(net));
    }
    return { totalReceivables: rec, totalPayables: pay };
  }, [breakdown, people]);

  const netSplitBalance = subMoney(totalReceivables, totalPayables);

  const overallPct = Math.max(
    0,
    Math.min(
      100,
      Math.round(
        (currentMonthSpending.totalMonthSpend / (overallMonthlyBudget || 1)) *
          100,
      ),
    ),
  );
  const isOverallOver =
    currentMonthSpending.totalMonthSpend > overallMonthlyBudget;
  const isOverallApproaching = !isOverallOver && overallPct >= 80;

  const getAccountIcon = (iconName: string) => {
    switch (iconName) {
      case "Building2":
        return <Building2 className="h-5 w-5" />;
      case "Landmark":
        return <Landmark className="h-5 w-5" />;
      case "CreditCard":
        return <CreditCard className="h-5 w-5" />;
      case "Wallet":
        return <Wallet className="h-5 w-5" />;
      case "Banknote":
        return <Banknote className="h-5 w-5" />;
      case "PiggyBank":
        return <PiggyBank className="h-5 w-5" />;
      default:
        return <Wallet className="h-5 w-5" />;
    }
  };

  return (
    <div className="space-y-4 sm:space-y-5 pb-4">
      {/* 1. Monthly Budget & Cycle Health */}
      <SurfaceCard className="p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-semibold text-[#e4e5ea] m-0">
                Monthly Budget
              </h2>
              <StatusBadge tone="primary" className="font-mono">
                {formatCycleShortDate(activeCycle.startDate)} –{" "}
                {formatCycleShortDate(activeCycle.endDate)}
              </StatusBadge>
            </div>
            <p className="text-xs text-[#9b9ea9] mt-1">
              Personal consumption versus reserved obligations
              {activeCycle.isCustom && onResetBudgetCycle && (
                <>
                  {" · "}
                  <button
                    type="button"
                    onClick={onResetBudgetCycle}
                    className="text-[#a8c7fa] hover:underline font-medium inline-flex items-center min-h-[44px] px-1"
                  >
                    Reset to 1st
                  </button>
                </>
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onRefreshBudgetCycle && (
              <button
                type="button"
                onClick={onRefreshBudgetCycle}
                title="Start a new budget cycle from today (salary arrived)"
                aria-label="Refresh budget cycle from today"
                className="h-11 w-11 rounded-full bg-[#1a2536] hover:bg-[#223147] text-[#a8c7fa] border border-[#2b3f5e] transition-colors flex items-center justify-center active:scale-95 shrink-0"
              >
                <RefreshCw className="h-4 w-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onOpenRecurring}
              className="min-h-[44px] px-3.5 py-2 rounded-full bg-[#1e2028] hover:bg-[#262934] text-[#e4e5ea] text-xs font-medium transition-colors flex items-center gap-1.5 active:scale-95"
            >
              <Plus className="h-4 w-4 text-[#a8c7fa]" />
              <span>Commitment</span>
            </button>
            <button
              type="button"
              onClick={onOpenAccounts}
              className="min-h-[44px] px-3.5 py-2 rounded-full bg-[#1e2028] hover:bg-[#262934] text-[#e4e5ea] text-xs font-medium transition-colors flex items-center gap-1.5 active:scale-95"
            >
              <Wallet className="h-4 w-4 text-[#a8c7fa]" />
              <span>Accounts</span>
            </button>
          </div>
        </div>

        {/* 6 Metric Summary Tiles */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
          {/* 1. Daily Spend Allowance */}
          <div className="bg-[#1a2536] border border-[#2b3f5e] rounded-2xl p-3 flex flex-col justify-between min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-1">
              <span className="text-[11px] font-semibold text-[#a8c7fa] flex items-center gap-1 min-w-0 leading-tight">
                <Sparkles className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">Daily Pace</span>
              </span>
              <span className="text-[11px] px-2 py-0.5 rounded-full bg-[#121318] text-[#d3e3fd] font-mono whitespace-nowrap shrink-0">
                {monthPace.daysLeft}d left
              </span>
            </div>
            <div className="text-base sm:text-lg font-bold font-mono text-[#d3e3fd] mt-1.5 truncate">
              {formatINR(monthPace.dailyAllowance)}
              <span className="text-[11px] font-normal text-[#9b9ea9]"> /d</span>
            </div>
            <div className="text-[11px] text-[#c4c7d0] mt-0.5 truncate">
              {monthPace.remaining > 0
                ? `${formatINR(monthPace.remaining)} left`
                : "Limit reached"}
            </div>
          </div>

          {/* 2. Personal Spend */}
          <div className="bg-[#121318] rounded-2xl p-3 flex flex-col justify-between min-w-0">
            <div className="text-[11px] text-[#9b9ea9] truncate">
              Personal Spend
            </div>
            <div className="text-base sm:text-lg font-semibold text-[#e4e5ea] font-mono mt-1.5 truncate">
              {formatINR(currentMonthSpending.totalMonthSpend)}
            </div>
            <div className="text-[11px] text-[#a8dab5] mt-0.5 truncate">
              {activeCycle.isCustom ? "This cycle" : "This month"}
            </div>
          </div>

          {/* 3. Commitments */}
          <div className="bg-[#121318] rounded-2xl p-3 flex flex-col justify-between min-w-0">
            <div className="text-[11px] text-[#9b9ea9] truncate">
              Commitments
            </div>
            <div className="text-base sm:text-lg font-semibold text-[#f2b8b5] font-mono mt-1.5 truncate">
              {formatINR(totalRecurring)}
            </div>
            <div className="text-[11px] text-[#9b9ea9] mt-0.5 truncate">
              Rent · EMI · RD
            </div>
          </div>

          {/* 4. CC Liability */}
          <div className="bg-[#121318] rounded-2xl p-3 flex flex-col justify-between min-w-0">
            <div className="text-[11px] text-[#9b9ea9] truncate">
              CC Liability
            </div>
            <div className="text-base sm:text-lg font-semibold text-[#ffb787] font-mono mt-1.5 truncate">
              {formatINR(totalCCDebt)}
            </div>
            <div className="text-[11px] text-[#9b9ea9] mt-0.5 truncate">
              Unbilled due
            </div>
          </div>

          {/* 5. Net Splits */}
          <div className="bg-[#121318] rounded-2xl p-3 flex flex-col justify-between min-w-0">
            <div className="flex items-center justify-between gap-1">
              <span className="text-[11px] text-[#9b9ea9] flex items-center gap-1 truncate">
                <Users className="h-3 w-3 text-[#ffb787] shrink-0" />
                <span className="truncate">Net Splits</span>
              </span>
              <span
                className={`text-[10px] px-1.5 py-0.5 rounded-full font-medium shrink-0 ${
                  netSplitBalance >= 0
                    ? "bg-[#14251b] text-[#a8dab5]"
                    : "bg-[#2d191b] text-[#f2b8b5]"
                }`}
              >
                {netSplitBalance >= 0 ? "Surplus" : "Owe"}
              </span>
            </div>
            <div
              className={`text-base sm:text-lg font-bold font-mono mt-1.5 truncate ${
                netSplitBalance >= 0 ? "text-[#a8dab5]" : "text-[#f2b8b5]"
              }`}
            >
              {netSplitBalance >= 0 ? "+" : ""}
              {formatINR(netSplitBalance)}
            </div>
            <div className="text-[11px] text-[#9b9ea9] mt-0.5 truncate font-mono">
              +{formatINR(totalReceivables)} · -{formatINR(totalPayables)}
            </div>
          </div>

          {/* 6. Active Investments */}
          <div className="bg-[#121318] rounded-2xl p-3 flex flex-col justify-between min-w-0">
            <div className="text-[11px] text-[#9b9ea9] truncate">
              Investments
            </div>
            <div className="text-base sm:text-lg font-semibold text-[#d0bcff] font-mono mt-1.5 truncate">
              {formatINR(totalInvestments)}
            </div>
            <div className="text-[11px] text-[#9b9ea9] mt-0.5 truncate">
              Recurring Deposits
            </div>
          </div>
        </div>

        {/* Overall Monthly Spend Budget Meter */}
        <div className="bg-[#121318] rounded-2xl p-3.5 sm:p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-[#e4e5ea]">
              Overall Monthly Ceiling
            </span>
            <div className="flex items-center gap-2">
              <span className="font-mono font-semibold text-[#e4e5ea]">
                {formatINR(currentMonthSpending.totalMonthSpend)} /{" "}
                {formatINR(overallMonthlyBudget)}
              </span>
              <StatusBadge
                tone={
                  isOverallOver
                    ? "danger"
                    : isOverallApproaching
                      ? "warning"
                      : "success"
                }
                icon={
                  isOverallOver || isOverallApproaching ? (
                    <AlertTriangle className="h-3 w-3" />
                  ) : (
                    <CheckCircle2 className="h-3 w-3" />
                  )
                }
              >
                {overallPct}%
              </StatusBadge>
            </div>
          </div>

          <div
            className="w-full bg-[#1e2028] h-2.5 rounded-full overflow-hidden"
            role="progressbar"
            aria-valuenow={overallPct}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Overall monthly budget usage"
          >
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                isOverallOver
                  ? "bg-[#f2b8b5]"
                  : isOverallApproaching
                    ? "bg-[#ffb787]"
                    : "bg-[#a8dab5]"
              }`}
              style={{ width: `${overallPct}%` }}
            />
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 pt-1 text-xs">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[#a8c7fa] font-bold font-mono text-sm">
                {formatINR(monthPace.dailyAllowance)}/day
              </span>
              <span className="text-[#9b9ea9]">
                across remaining{" "}
                <strong className="text-[#e4e5ea]">
                  {monthPace.daysLeft} days
                </strong>
              </span>
            </div>

            <div className="flex items-center gap-2 text-xs text-[#9b9ea9]">
              <span className="font-mono">
                {isOverallOver
                  ? `Over by ${formatINR(currentMonthSpending.totalMonthSpend - overallMonthlyBudget)}`
                  : `${formatINR(monthPace.remaining)} left`}
              </span>
              {onOpenSettings && (
                <>
                  <span>·</span>
                  <button
                    type="button"
                    onClick={onOpenSettings}
                    className="text-[#a8c7fa] hover:underline font-medium min-h-[44px] px-1.5 inline-flex items-center"
                  >
                    Edit Limit
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      </SurfaceCard>

      {/* 2. Recurring Commitments Engine */}
      <SurfaceCard className="overflow-hidden">
        <div className="px-4 sm:px-5 py-4 border-b border-[#252730] flex items-center justify-between gap-2">
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-10 w-10 rounded-2xl bg-[#1a2536] text-[#a8c7fa] flex items-center justify-center shrink-0">
              <Repeat className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-semibold text-[#e4e5ea] m-0 truncate">
                Recurring Commitments ({recurringCommitments.length})
              </h3>
              <p className="text-xs text-[#9b9ea9] mt-0.5 truncate">
                Tracks EMIs, RDs, and fixed monthly obligations
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onOpenRecurring}
            className="min-h-[44px] px-3.5 rounded-full text-xs text-[#a8c7fa] hover:bg-[#1e2028] font-semibold transition-colors shrink-0"
          >
            Manage
          </button>
        </div>

        <div className="p-3 sm:p-4 space-y-2.5">
          {recurringCommitments.length === 0 ? (
            <EmptyState
              icon={<Repeat className="h-6 w-6" />}
              title="No Recurring Commitments"
              description="Add EMIs, recurring deposits, or rent to reserve them automatically from your available balance."
              action={
                <button
                  type="button"
                  onClick={onOpenRecurring}
                  className="min-h-[44px] px-4 py-2 rounded-full bg-[#1a2536] hover:bg-[#223147] text-[#d3e3fd] text-xs font-semibold"
                >
                  Add Commitment
                </button>
              }
            />
          ) : (
            recurringCommitments.map((comm) => {
              const hasInstallments =
                comm.totalInstallments && comm.totalInstallments > 0;
              const paid = comm.paidInstallments || 0;
              const total = comm.totalInstallments || 1;
              const progressPct = hasInstallments
                ? Math.min(100, (paid / total) * 100)
                : 100;
              const account = accounts.find((a) => a.id === comm.accountId);
              const isFuture =
                comm.startDate && comm.startDate.slice(0, 7) > currentMonthKey;
              const commPeriodKey = getCommitmentPeriodKey(
                comm.frequency || "monthly",
                now,
              );
              const isDoneThisMonth = transactions.some(
                (tx) =>
                  tx.recurringCommitmentId === comm.id &&
                  getCommitmentPeriodKey(
                    comm.frequency || "monthly",
                    tx.date,
                  ) === commPeriodKey,
              );
              const isScheduledNow = isCommitmentDueInCycle(
                comm,
                transactions,
                now,
              );

              return (
                <div
                  key={comm.id}
                  className="p-3.5 rounded-2xl bg-[#121318] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-1.5 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-semibold text-sm text-[#e4e5ea]">
                        {comm.name}
                      </span>
                      <StatusBadge tone="primary" className="text-[10px]">
                        Day {comm.dayOfMonth}
                      </StatusBadge>
                      <StatusBadge tone="neutral" className="text-[10px] uppercase font-mono">
                        {comm.type.replace("_", " ")}
                      </StatusBadge>
                      {isFuture && (
                        <StatusBadge tone="warning" className="text-[10px]">
                          Starts {comm.startDate}
                        </StatusBadge>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 text-xs text-[#9b9ea9]">
                      <span>{account?.name || "Account"}</span>
                      {comm.toAccountId && (
                        <span className="text-[#a8c7fa] font-medium">
                          →{" "}
                          {accounts.find((a) => a.id === comm.toAccountId)
                            ?.name || "RD"}
                        </span>
                      )}
                      {comm.notes && <span>· {comm.notes}</span>}
                    </div>

                    {hasInstallments && (
                      <div className="pt-1 space-y-1 max-w-xs">
                        <div className="flex items-center justify-between text-[11px] text-[#c4c7d0]">
                          <span>
                            {paid} of {total} paid
                          </span>
                          <span className="font-mono text-[#9b9ea9]">
                            Left: {formatINR(comm.remainingAmount || 0)}
                          </span>
                        </div>
                        <div className="w-full bg-[#1e2028] h-1.5 rounded-full overflow-hidden">
                          <div
                            className="bg-[#a8c7fa] h-full rounded-full transition-all"
                            style={{ width: `${progressPct}%` }}
                          />
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="sm:text-right shrink-0 flex sm:flex-col items-center sm:items-end justify-between gap-2">
                    <div className="font-mono text-sm sm:text-base font-semibold text-[#e4e5ea]">
                      {formatINR(comm.amount)}
                      <span className="text-xs text-[#9b9ea9] font-normal">
                        /mo
                      </span>
                    </div>
                    <div className="text-[11px] flex items-center gap-1">
                      {isFuture ? (
                        <span className="text-[#ffb787]">Upcoming</span>
                      ) : isDoneThisMonth ? (
                        <span className="text-[#a8dab5] inline-flex items-center gap-1 font-medium">
                          <CheckCircle2 className="h-3 w-3" />
                          Done
                        </span>
                      ) : isScheduledNow ? (
                        <span className="text-[#a8c7fa] inline-flex items-center gap-1">
                          <Calendar className="h-3 w-3" />
                          Due
                        </span>
                      ) : (
                        <span className="text-[#9b9ea9]">Scheduled</span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </SurfaceCard>

      {/* 3. Category Spending Limits & Monthly History */}
      <SurfaceCard className="p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-base font-semibold text-[#e4e5ea] m-0">
              Category Limits &amp; Breakdown
            </h3>
            <p className="text-xs text-[#9b9ea9] mt-0.5">
              Compare monthly spending and subcategory habits
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Month Selector */}
            <div className="relative flex items-center">
              <div
                className={`min-h-[44px] flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-medium border transition-colors cursor-pointer ${
                  isViewingPastCategoryMonth
                    ? "bg-[#2b1f16] text-[#ffb787] border-[#463122]"
                    : "bg-[#121318] text-[#d3e3fd] border-[#252730]"
                }`}
              >
                <Calendar className="h-4 w-4 text-[#a8c7fa]" />
                <span>
                  {isViewingPastCategoryMonth
                    ? availableCategoryMonths.find(
                        (m) => m.key === selectedCategoryMonth,
                      )?.label || selectedCategoryMonth
                    : "Current Cycle"}
                </span>
              </div>
              <select
                value={selectedCategoryMonth}
                onChange={(e) => setSelectedCategoryMonth(e.target.value)}
                aria-label="Select month for category spending"
                className="absolute inset-0 opacity-0 cursor-pointer w-full h-full"
              >
                <option value="current" className="bg-[#17181e] text-[#e4e5ea]">
                  Current Cycle ({formatCycleShortDate(activeCycle.startDate)} –{" "}
                  {formatCycleShortDate(activeCycle.endDate)})
                </option>
                {availableCategoryMonths.map((m) => (
                  <option
                    key={m.key}
                    value={m.key}
                    className="bg-[#17181e] text-[#e4e5ea]"
                  >
                    {m.label}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={() => setIsCustomizingCategories((v) => !v)}
              className={`min-h-[44px] text-xs font-medium transition-colors border px-3.5 py-2 rounded-full shrink-0 flex items-center gap-1.5 ${
                isCustomizingCategories || visibleCategoryIds !== null
                  ? "bg-[#1a2536] text-[#d3e3fd] border-[#2b3f5e]"
                  : "bg-[#121318] text-[#c4c7d0] hover:text-[#e4e5ea] border-[#252730]"
              }`}
            >
              <SlidersHorizontal className="h-4 w-4 text-[#a8c7fa]" />
              <span>
                {visibleCategoryIds === null
                  ? "Customize"
                  : `${displayedCategories.length}/${expenseCategories.length}`}
              </span>
            </button>

            {onOpenSettings && (
              <button
                type="button"
                onClick={onOpenSettings}
                className="min-h-[44px] text-xs text-[#a8c7fa] hover:bg-[#223147] font-semibold transition-colors border border-[#2b3f5e] bg-[#1a2536] px-3.5 py-2 rounded-full shrink-0 flex items-center gap-1.5"
              >
                <span>Edit Limits</span>
              </button>
            )}
          </div>
        </div>

        {/* Category Visibility Customizer */}
        {isCustomizingCategories && (
          <div className="bg-[#121318] rounded-2xl p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#e4e5ea]">
                Visible Categories
              </span>
              <button
                type="button"
                onClick={() => updateVisibleCategories(null)}
                className="min-h-[44px] px-2.5 text-xs text-[#a8c7fa] hover:underline font-medium"
              >
                Show All
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {expenseCategories.map((cat) => {
                const isVisible =
                  visibleCategoryIds === null ||
                  visibleCategoryIds.includes(cat.id);
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => toggleCategoryVisibility(cat.id)}
                    aria-pressed={isVisible}
                    className={`min-h-[40px] px-3 py-1.5 rounded-full text-xs font-medium border flex items-center gap-1.5 transition-colors ${
                      isVisible
                        ? "bg-[#1a2536] text-[#d3e3fd] border-[#2b3f5e]"
                        : "bg-[#17181e] text-[#9b9ea9] border-[#252730] hover:text-[#e4e5ea]"
                    }`}
                  >
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{
                        backgroundColor: cat.color,
                        opacity: isVisible ? 1 : 0.4,
                      }}
                    />
                    <span>{cat.name}</span>
                    {isVisible && <Check className="h-3.5 w-3.5 text-[#a8c7fa]" />}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Past Month Summary Banner */}
        {isViewingPastCategoryMonth && (
          <div className="bg-[#121318] border border-[#2b3f5e] rounded-2xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-[#c4c7d0]">
              Viewing{" "}
              <strong className="text-[#e4e5ea]">
                {
                  availableCategoryMonths.find(
                    (m) => m.key === selectedCategoryMonth,
                  )?.label
                }
              </strong>{" "}
              · Total:{" "}
              <strong className="font-mono text-[#a8c7fa]">
                {formatINR(categoryViewSpending.totalMonthSpend)}
              </strong>
            </span>
            <button
              type="button"
              onClick={() => setSelectedCategoryMonth("current")}
              className="min-h-[44px] px-2 text-[#a8c7fa] hover:underline font-medium"
            >
              Back to Current
            </button>
          </div>
        )}

        {/* Featured Tea & Daily Micro-Habits Subcategory Card */}
        <div className="bg-[#121318] border border-[#463122]/70 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-10 w-10 rounded-2xl bg-[#2b1f16] text-[#ffb787] flex items-center justify-center shrink-0">
              <Coffee className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-semibold text-[#e4e5ea]">
                  Tea &amp; Chai
                </span>
                <StatusBadge tone="warning" className="text-[10px]">
                  Food Habit
                </StatusBadge>
              </div>
              <p className="text-xs text-[#9b9ea9] mt-0.5 truncate">
                {categoryViewSpending.teaCount > 0
                  ? `${categoryViewSpending.teaCount} breaks · ~${formatINR(categoryViewSpending.teaSpend / selectedCategoryMonthDays)}/day`
                  : "Tracks tea, chai, and coffee micro-expenses"}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-4 shrink-0">
            <div>
              <div className="text-[10px] uppercase tracking-wider font-semibold text-[#9b9ea9]">
                Monthly Spend
              </div>
              <div className="text-lg font-bold font-mono text-[#ffb787]">
                {formatINR(categoryViewSpending.teaSpend)}
              </div>
            </div>
            <div className="border-l border-[#252730] pl-4">
              <div className="text-[10px] uppercase tracking-wider font-semibold text-[#9b9ea9]">
                Daily Avg
              </div>
              <div className="text-sm font-semibold font-mono text-[#e4e5ea]">
                {formatINR(
                  categoryViewSpending.teaSpend / selectedCategoryMonthDays,
                )}
                <span className="text-xs font-normal text-[#9b9ea9]">/d</span>
              </div>
            </div>
          </div>
        </div>

        {/* Category Cards Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {displayedCategories.length === 0 ? (
            <div className="sm:col-span-2">
              <EmptyState
                icon={<SlidersHorizontal className="h-6 w-6" />}
                title="All Categories Hidden"
                description="Enable one or more categories in the customizer above to track their monthly progress."
                action={
                  <button
                    type="button"
                    onClick={() => updateVisibleCategories(null)}
                    className="min-h-[44px] px-4 py-2 rounded-full bg-[#a8c7fa] text-[#062e6f] text-xs font-semibold"
                  >
                    Show All Categories
                  </button>
                }
              />
            </div>
          ) : (
            displayedCategories.map((cat) => {
              const spent = categoryViewSpending.map.get(cat.id) || 0;
              const limit = cat.monthlyBudget || 0;
              const hasLimit = limit > 0;
              const pct = hasLimit
                ? Math.max(0, Math.min(100, Math.round((spent / limit) * 100)))
                : 0;
              const isInvestmentGoal = cat.id === "cat_investments";
              const goalMet = isInvestmentGoal && hasLimit && spent >= limit;
              const isOver = !isInvestmentGoal && hasLimit && spent > limit;
              const isNear =
                !isInvestmentGoal && hasLimit && !isOver && pct >= 80;
              const remainingCat = Math.max(0, limit - spent);
              const catDailyAllowance =
                hasLimit && remainingCat > 0
                  ? remainingCat / monthPace.daysLeft
                  : 0;

              const catSubItems = subcategories
                .filter((s) => s.categoryId === cat.id)
                .map((s) => ({
                  id: s.id,
                  name: s.name,
                  spent: categoryViewSpending.subMap.get(s.id) || 0,
                }))
                .filter((s) => s.spent > 0);

              const isFoodCat =
                cat.id === "cat_food" ||
                cat.name.toLowerCase().includes("food");

              if (
                isFoodCat &&
                categoryViewSpending.teaSpend > 0 &&
                !catSubItems.some(
                  (s) =>
                    s.id === "sub_tea" || s.name.toLowerCase().includes("tea"),
                )
              ) {
                catSubItems.unshift({
                  id: "sub_tea_inferred",
                  name: "Tea",
                  spent: categoryViewSpending.teaSpend,
                });
              }

              return (
                <div
                  key={cat.id}
                  className="bg-[#121318] rounded-2xl p-4 space-y-3 min-w-0"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className="w-3 h-3 rounded-full shrink-0"
                        style={{ backgroundColor: cat.color }}
                        aria-hidden="true"
                      />
                      <h4 className="text-sm sm:text-base font-semibold text-[#e4e5ea] m-0 truncate">
                        {cat.name}
                      </h4>
                    </div>

                    {hasLimit && (
                      <StatusBadge
                        tone={
                          isInvestmentGoal
                            ? goalMet
                              ? "success"
                              : "primary"
                            : isOver
                              ? "danger"
                              : isNear
                                ? "warning"
                                : "success"
                        }
                        icon={
                          isOver || isNear ? (
                            <AlertTriangle className="h-3 w-3" />
                          ) : !isInvestmentGoal || goalMet ? (
                            <CheckCircle2 className="h-3 w-3" />
                          ) : undefined
                        }
                        className="font-mono"
                      >
                        {pct}%
                      </StatusBadge>
                    )}
                  </div>

                  <div className="flex items-baseline gap-1.5 flex-wrap">
                    <span className="font-mono text-xl font-bold text-[#e4e5ea]">
                      {formatINR(spent)}
                    </span>
                    {hasLimit && (
                      <span className="font-mono text-xs text-[#9b9ea9]">
                        / {formatINR(limit)}
                      </span>
                    )}
                  </div>

                  {hasLimit ? (
                    <div className="space-y-1.5">
                      <div
                        className="w-full bg-[#1e2028] h-2 rounded-full overflow-hidden"
                        role="progressbar"
                        aria-valuenow={pct}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-label={`${cat.name} budget usage`}
                      >
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${
                            isInvestmentGoal
                              ? goalMet
                                ? "bg-[#a8dab5]"
                                : "bg-[#d0bcff]"
                              : isOver
                                ? "bg-[#f2b8b5]"
                                : isNear
                                  ? "bg-[#ffb787]"
                                  : "bg-[#a8dab5]"
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
                        {isInvestmentGoal ? (
                          goalMet ? (
                            <span className="text-[#a8dab5] font-medium font-mono">
                              Goal met
                              {spent > limit
                                ? ` (+${formatINR(spent - limit)})`
                                : ""}
                            </span>
                          ) : (
                            <span className="text-[#d0bcff] font-medium font-mono">
                              {formatINR(remainingCat)} to goal
                            </span>
                          )
                        ) : isOver ? (
                          <span className="text-[#f2b8b5] font-medium font-mono">
                            Over by {formatINR(spent - limit)}
                          </span>
                        ) : (
                          <span className="text-[#a8dab5] font-medium font-mono">
                            {formatINR(remainingCat)} left
                            {!isViewingPastCategoryMonth && (
                              <span className="text-[#9b9ea9] font-normal">
                                {" "}
                                (~{formatINR(catDailyAllowance)}/d)
                              </span>
                            )}
                          </span>
                        )}
                        <span className="text-[11px] text-[#9b9ea9]">
                          {isViewingPastCategoryMonth
                            ? "Monthly total"
                            : `${monthPace.daysLeft}d left`}
                        </span>
                      </div>
                    </div>
                  ) : (
                    <div className="text-xs text-[#9b9ea9] flex items-center justify-between pt-1 border-t border-[#1e2028]">
                      <span>No ceiling configured</span>
                      {onOpenSettings && (
                        <button
                          type="button"
                          onClick={onOpenSettings}
                          className="text-[#a8c7fa] hover:underline font-medium min-h-[44px] px-1.5 inline-flex items-center"
                        >
                          Set limit
                        </button>
                      )}
                    </div>
                  )}

                  {catSubItems.length > 0 && (
                    <div className="pt-2 border-t border-[#1e2028] space-y-1">
                      {catSubItems.map((sub) => (
                        <div
                          key={sub.id}
                          className="flex items-center justify-between gap-2 text-[11px]"
                        >
                          <span className="text-[#9b9ea9] flex items-center gap-1.5 min-w-0">
                            <span
                              className="w-1.5 h-1.5 rounded-full shrink-0 opacity-85"
                              style={{ backgroundColor: cat.color }}
                              aria-hidden="true"
                            />
                            <span className="truncate">{sub.name}</span>
                          </span>
                          <span className="font-mono font-semibold text-[#c4c7d0] shrink-0">
                            {formatINR(sub.spent)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </SurfaceCard>

      {/* 4. Accounts & Credit Card Gauges */}
      <SurfaceCard className="p-4 sm:p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h3 className="text-base font-semibold text-[#e4e5ea] m-0">
              Accounts &amp; Credit Cards
            </h3>
            <p className="text-xs text-[#9b9ea9] mt-0.5 truncate">
              Liquid {formatINR(totalLiquid)} · CC Debt{" "}
              {formatINR(totalCCDebt)}
            </p>
          </div>

          <button
            type="button"
            onClick={onOpenAccounts}
            className="min-h-[44px] px-3.5 rounded-full text-xs text-[#a8c7fa] hover:bg-[#1e2028] font-semibold transition-colors shrink-0"
          >
            Configure
          </button>
        </div>

        {accounts.length === 0 ? (
          <EmptyState
            icon={<Wallet className="h-6 w-6" />}
            title="No Accounts Configured"
            description="Add your bank account, cash wallet, or credit card to track live liquidity."
            action={
              <button
                type="button"
                onClick={onOpenAccounts}
                className="min-h-[44px] px-4 py-2 rounded-full bg-[#a8c7fa] text-[#062e6f] text-xs font-semibold"
              >
                Add Account
              </button>
            }
          />
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {accounts.map((acc) => {
              const isCC = acc.type === "credit_card";
              const isLoan = acc.type === "loan";
              const isLiab = isCC || isLoan;
              const limit = acc.creditLimit || 0;
              const hasLimit = isCC && limit > 0;
              const utilPct = hasLimit
                ? Math.max(0, Math.min(100, Math.round(((acc.balance || 0) / limit) * 100)))
                : 0;

              return (
                <div
                  key={acc.id}
                  className="bg-[#121318] rounded-2xl p-4 flex flex-col justify-between gap-3 min-w-0"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className="h-10 w-10 rounded-xl flex items-center justify-center shrink-0"
                      style={{
                        backgroundColor: `${acc.color}20`,
                        color: acc.color,
                      }}
                    >
                      {getAccountIcon(acc.icon)}
                    </div>
                    <div className="min-w-0">
                      <h4 className="text-sm sm:text-base font-semibold text-[#e4e5ea] m-0 truncate">
                        {acc.name}
                      </h4>
                      <div className="text-[11px] text-[#9b9ea9] capitalize truncate">
                        {acc.type.replace("_", " ")}
                        {acc.accountNumber && (
                          <span className="font-mono ml-1.5">
                            {acc.accountNumber}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div>
                    <div className="text-[10px] uppercase tracking-wider font-semibold text-[#9b9ea9]">
                      {isCC
                        ? "Unbilled CC Debt"
                        : isLoan
                          ? "Loan Principal Due"
                          : "Current Balance"}
                    </div>
                    <div
                      className={`font-mono text-xl sm:text-2xl font-bold mt-0.5 truncate ${
                        isLiab
                          ? "text-[#f2b8b5]"
                          : (acc.balance || 0) > 0
                            ? "text-[#a8dab5]"
                            : "text-[#e4e5ea]"
                      }`}
                    >
                      {isLiab && (acc.balance || 0) > 0 ? "-" : ""}
                      {formatINR(acc.balance || 0)}
                    </div>
                  </div>

                  {isCC && (
                    <div className="space-y-1.5 pt-2 border-t border-[#1e2028]">
                      {hasLimit ? (
                        <>
                          <div className="flex items-center justify-between text-xs font-mono">
                            <span className="text-[#c4c7d0]">
                              Limit {formatINR(limit)}
                            </span>
                            <span
                              className={
                                utilPct > 70
                                  ? "text-[#f2b8b5] font-semibold"
                                  : "text-[#9b9ea9]"
                              }
                            >
                              {utilPct}% used
                            </span>
                          </div>
                          <div className="w-full bg-[#1e2028] h-2 rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all duration-300 ${
                                utilPct > 70 ? "bg-[#f2b8b5]" : "bg-[#ffb787]"
                              }`}
                              style={{ width: `${utilPct}%` }}
                            />
                          </div>
                        </>
                      ) : (
                        <div className="text-xs text-[#9b9ea9]">
                          No credit limit configured
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </SurfaceCard>
    </div>
  );
}
