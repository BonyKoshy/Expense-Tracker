import { useMemo } from "react";
import {
  Plus,
  Receipt,
  X,
  ArrowRightLeft,
  Repeat,
  Check,
  Calendar,
  ArrowRight,
  Users,
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  ShieldCheck,
  AlertTriangle,
} from "lucide-react";
import type {
  Account,
  Category,
  Transaction,
  RecurringCommitment,
  AvailableToSpendBreakdown,
} from "../../types";
import { formatINR, formatDate } from "../../utils/formatters";
import { SavingsGoalCard } from "../savings/SavingsGoalCard";
import { AnalyticsView } from "../analytics/AnalyticsView";
import { SurfaceCard } from "../ui/SurfaceCard";
import { StatusBadge } from "../ui/StatusBadge";

interface HomeViewProps {
  breakdown: AvailableToSpendBreakdown;
  accounts: Account[];
  categories: Category[];
  transactions: Transaction[];
  todaysTransactions: Transaction[];
  dueCommitments: RecurringCommitment[];
  showArchitectureBanner: boolean;
  onDismissBanner: () => void;
  onConfirmRecurring: (comm: RecurringCommitment) => void;
  onOpenAddTx: () => void;
  onNavigateToTransactions: () => void;
}

export function HomeView({
  breakdown,
  accounts,
  categories,
  transactions,
  todaysTransactions,
  dueCommitments,
  showArchitectureBanner,
  onDismissBanner,
  onConfirmRecurring,
  onOpenAddTx,
  onNavigateToTransactions,
}: HomeViewProps) {
  const todayFormatted = useMemo(
    () =>
      new Date().toLocaleDateString("en-US", {
        weekday: "long",
        month: "short",
        day: "numeric",
        year: "numeric",
      }),
    [],
  );

  const isSafeMargin = breakdown.availableToSpend > 0;

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Hero: "Available to Spend" Material 3 Expressive Card */}
      <SurfaceCard className="p-4 sm:p-6 space-y-5">
        <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
          <div className="min-w-0 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-semibold tracking-wider uppercase text-[#a8c7fa]">
                Available to Spend
              </span>
              <StatusBadge
                tone={isSafeMargin ? "success" : "warning"}
                icon={
                  isSafeMargin ? (
                    <ShieldCheck className="h-3 w-3" />
                  ) : (
                    <AlertTriangle className="h-3 w-3" />
                  )
                }
              >
                {isSafeMargin ? "Safe Margin" : "Low Safety Buffer"}
              </StatusBadge>
            </div>

            <div className="font-mono font-semibold tracking-tight text-[#e4e5ea] text-[clamp(1.75rem,6vw,2.5rem)] leading-none">
              {formatINR(breakdown.availableToSpend)}
            </div>

            <p className="text-xs text-[#9b9ea9] leading-relaxed">
              <span className="whitespace-nowrap">
                {breakdown.primaryBankName || "Primary Bank"}{" "}
                <span className="font-mono text-[#c4c7d0]">
                  {formatINR(breakdown.hdfcBalance)}
                </span>
              </span>
              {" · "}
              <span className="whitespace-nowrap">
                CC{" "}
                <span className="font-mono text-[#f2b8b5]">
                  -{formatINR(breakdown.unbilledCCLiability)}
                </span>
              </span>
              {" · "}
              <span className="whitespace-nowrap">
                Reserved{" "}
                <span className="font-mono text-[#ffb787]">
                  -{formatINR(breakdown.hdfcReservedCommitments)}
                </span>
              </span>
              {breakdown.totalPayables > 0 && (
                <>
                  {" · "}
                  <span className="whitespace-nowrap">
                    Owed{" "}
                    <span className="font-mono text-[#d0bcff]">
                      -{formatINR(breakdown.totalPayables)}
                    </span>
                  </span>
                </>
              )}
            </p>

            {/* Primary Account Allocation Bar (max = primary account balance) */}
            {(() => {
              const primaryMax = Math.max(0, breakdown.hdfcBalance);
              const availVal = Math.max(0, breakdown.availableToSpend);
              const ccVal = Math.max(0, breakdown.unbilledCCLiability);
              const resVal = Math.max(0, breakdown.hdfcReservedCommitments);
              const owedVal = Math.max(0, breakdown.totalPayables);

              let availPct = 0;
              let ccPct = 0;
              let resPct = 0;
              let owedPct = 0;

              if (primaryMax > 0) {
                const totalAllocated = availVal + ccVal + resVal + owedVal;
                const scale =
                  totalAllocated > primaryMax ? primaryMax / totalAllocated : 1;
                availPct = (availVal * scale * 100) / primaryMax;
                ccPct = (ccVal * scale * 100) / primaryMax;
                resPct = (resVal * scale * 100) / primaryMax;
                owedPct = (owedVal * scale * 100) / primaryMax;
              } else if (ccVal + resVal + owedVal > 0) {
                const totalDebt = ccVal + resVal + owedVal;
                ccPct = (ccVal * 100) / totalDebt;
                resPct = (resVal * 100) / totalDebt;
                owedPct = (owedVal * 100) / totalDebt;
              }

              const isOverdrawn = breakdown.availableToSpend < 0;

              return (
                <div className="pt-1.5 space-y-1.5 max-w-lg">
                  <div
                    className="h-2.5 w-full rounded-full bg-[#121318] ring-1 ring-[#2a2c36] overflow-hidden flex"
                    role="img"
                    aria-label={`Primary account balance allocation out of ${formatINR(breakdown.hdfcBalance)}`}
                  >
                    {availPct > 0 && (
                      <div
                        className="h-full bg-[#a8dab5] transition-all duration-300"
                        style={{ width: `${availPct}%` }}
                        title={`Available: ${formatINR(availVal)}`}
                      />
                    )}
                    {ccPct > 0 && (
                      <div
                        className="h-full bg-[#f2b8b5] transition-all duration-300"
                        style={{ width: `${ccPct}%` }}
                        title={`CC Liability: ${formatINR(ccVal)}`}
                      />
                    )}
                    {resPct > 0 && (
                      <div
                        className="h-full bg-[#ffb787] transition-all duration-300"
                        style={{ width: `${resPct}%` }}
                        title={`Reserved: ${formatINR(resVal)}`}
                      />
                    )}
                    {owedPct > 0 && (
                      <div
                        className="h-full bg-[#d0bcff] transition-all duration-300"
                        style={{ width: `${owedPct}%` }}
                        title={`Owed: ${formatINR(owedVal)}`}
                      />
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px] text-[#9b9ea9]">
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                      <span className="inline-flex items-center gap-1">
                        <span className="h-2 w-2 rounded-full bg-[#a8dab5]" />
                        <span>Free</span>
                      </span>
                      {ccVal > 0 && (
                        <span className="inline-flex items-center gap-1">
                          <span className="h-2 w-2 rounded-full bg-[#f2b8b5]" />
                          <span>CC</span>
                        </span>
                      )}
                      {resVal > 0 && (
                        <span className="inline-flex items-center gap-1">
                          <span className="h-2 w-2 rounded-full bg-[#ffb787]" />
                          <span>Reserved</span>
                        </span>
                      )}
                      {owedVal > 0 && (
                        <span className="inline-flex items-center gap-1">
                          <span className="h-2 w-2 rounded-full bg-[#d0bcff]" />
                          <span>Owed</span>
                        </span>
                      )}
                    </div>
                    <span className="font-mono text-[#c4c7d0]">
                      {isOverdrawn
                        ? `Shortfall vs ${formatINR(primaryMax)}`
                        : `Max ${formatINR(primaryMax)}`}
                    </span>
                  </div>
                </div>
              );
            })()}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onOpenAddTx}
              className="min-h-[44px] px-4 py-2 rounded-full bg-[#a8c7fa] hover:bg-[#b8d4ff] text-[#062e6f] font-semibold text-xs sm:text-sm flex items-center gap-1.5 active:scale-95 transition-transform"
            >
              <Plus className="h-4 w-4" />
              <span>Add Expense</span>
            </button>
            <button
              type="button"
              onClick={onNavigateToTransactions}
              className="min-h-[44px] px-4 py-2 rounded-full bg-[#1e2028] hover:bg-[#262934] text-[#e4e5ea] font-medium text-xs sm:text-sm flex items-center gap-1.5 active:scale-95 transition-colors"
            >
              <Receipt className="h-4 w-4 text-[#a8c7fa]" />
              <span>History</span>
            </button>
          </div>
        </div>

        {/* 4 Metric Tiles (Tonal layering without noisy inner borders) */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <div className="bg-[#121318] rounded-2xl p-3 sm:p-3.5 min-w-0">
            <div className="text-[11px] font-medium text-[#9b9ea9] truncate">
              CC Liability
            </div>
            <div className="text-sm sm:text-base font-semibold text-[#f2b8b5] mt-1 font-mono truncate">
              -{formatINR(breakdown.unbilledCCLiability)}
            </div>
            <div className="text-[11px] text-[#9b9ea9] mt-0.5 truncate">
              Credit card dues
            </div>
          </div>

          <div className="bg-[#121318] rounded-2xl p-3 sm:p-3.5 min-w-0">
            <div className="text-[11px] font-medium text-[#9b9ea9] truncate">
              Net Liquid
            </div>
            <div className="text-sm sm:text-base font-semibold text-[#a8dab5] mt-1 font-mono truncate">
              {formatINR(breakdown.netMoneyOwned)}
            </div>
            <div className="text-[11px] text-[#9b9ea9] mt-0.5 truncate">
              {breakdown.primaryBankName
                ? `${breakdown.primaryBankName} + Wallets + Cash`
                : "Operational liquid balances"}
            </div>
          </div>

          <div className="bg-[#121318] rounded-2xl p-3 sm:p-3.5 min-w-0">
            <div className="text-[11px] font-medium text-[#9b9ea9] truncate">
              Receivables
            </div>
            <div className="text-sm sm:text-base font-semibold text-[#ffb787] mt-1 font-mono truncate">
              +{formatINR(breakdown.lent)}
            </div>
            <div className="text-[11px] text-[#9b9ea9] mt-0.5 truncate">
              Owed by friends
            </div>
          </div>

          <div className="bg-[#121318] rounded-2xl p-3 sm:p-3.5 min-w-0">
            <div className="text-[11px] font-medium text-[#9b9ea9] truncate">
              Net Worth
            </div>
            <div className="text-sm sm:text-base font-semibold text-[#d0bcff] mt-1 font-mono truncate">
              {formatINR(breakdown.totalNetWorth)}
            </div>
            <div className="text-[11px] text-[#9b9ea9] mt-0.5 truncate">
              Assets + Lent − Debt
            </div>
          </div>
        </div>
      </SurfaceCard>

      {/* Dismissible Architecture Overview Banner */}
      {showArchitectureBanner && (
        <SurfaceCard variant="low" className="relative p-4 sm:p-5">
          <button
            type="button"
            onClick={onDismissBanner}
            className="absolute top-2 right-2 h-11 w-11 rounded-full text-[#9b9ea9] hover:text-[#e4e5ea] hover:bg-[#1e2028] flex items-center justify-center transition-colors"
            title="Dismiss architecture note"
            aria-label="Dismiss architecture note"
          >
            <X className="h-4 w-4" />
          </button>
          <div className="flex items-start gap-3 pr-10">
            <div className="h-10 w-10 rounded-2xl bg-[#1a2536] text-[#a8c7fa] flex items-center justify-center shrink-0">
              <ArrowRightLeft className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-[#e4e5ea] m-0">
                Split-Aware Accounting
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-[#c4c7d0]">
                Bulk shared bills only count <strong>your share</strong> as
                personal expense; friend portions go to{" "}
                <strong>receivables</strong>. GPay repayments add liquid cash
                with <strong>₹0</strong> false income.
              </p>
            </div>
          </div>
        </SurfaceCard>
      )}

      {/* Due Recurring Commitments Confirmation Prompt */}
      {dueCommitments.length > 0 && (
        <SurfaceCard className="p-4 sm:p-5 space-y-3 border-[#463122]">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="h-10 w-10 rounded-2xl bg-[#2b1f16] text-[#ffb787] flex items-center justify-center shrink-0">
                <Repeat className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-semibold text-[#e4e5ea] m-0 truncate">
                  Due Commitments ({dueCommitments.length})
                </h3>
                <p className="text-xs text-[#9b9ea9] mt-0.5 truncate">
                  Confirm monthly payment to update balances &amp; tenure
                </p>
              </div>
            </div>
            <StatusBadge tone="warning">Pending</StatusBadge>
          </div>

          <div className="space-y-2">
            {dueCommitments.map((comm) => (
              <div
                key={comm.id}
                className="p-3 rounded-2xl bg-[#121318] flex flex-wrap items-center justify-between gap-3"
              >
                <div className="min-w-0 flex-1">
                  <div className="text-xs sm:text-sm font-medium text-[#e4e5ea] truncate">
                    {comm.name}
                  </div>
                  <div className="text-[11px] text-[#9b9ea9] mt-0.5">
                    {comm.paidInstallments} of {comm.totalInstallments || "∞"}{" "}
                    paid
                    {comm.toAccountId ? " · RD Transfer" : ""}
                    {comm.dayOfMonth ? ` · Day ${comm.dayOfMonth}` : ""}
                  </div>
                </div>
                <div className="flex items-center gap-2.5 shrink-0">
                  <span className="text-xs sm:text-sm font-semibold font-mono text-[#e4e5ea]">
                    {formatINR(comm.amount)}
                  </span>
                  <button
                    type="button"
                    onClick={() => onConfirmRecurring(comm)}
                    className="min-h-[44px] px-4 py-2 rounded-full bg-[#a8dab5] hover:bg-[#b8ebd5] text-[#07381e] font-semibold text-xs flex items-center gap-1.5 active:scale-95 transition-transform"
                  >
                    <Check className="h-4 w-4" />
                    <span>Confirm</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </SurfaceCard>
      )}

      {/* Today's Activity */}
      <SurfaceCard className="p-4 sm:p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-10 w-10 rounded-2xl bg-[#1a2536] text-[#a8c7fa] flex items-center justify-center shrink-0">
              <Calendar className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-semibold text-[#e4e5ea] m-0 truncate">
                Today&apos;s Activity ({todaysTransactions.length})
              </h3>
              <p className="text-xs text-[#9b9ea9] mt-0.5 truncate">
                {todayFormatted}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onNavigateToTransactions}
            className="min-h-[44px] px-3 rounded-full text-xs font-medium text-[#a8c7fa] hover:bg-[#1e2028] flex items-center gap-1 shrink-0 transition-colors"
          >
            <span>All Months</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        {todaysTransactions.length > 0 ? (
          <div className="divide-y divide-[#252730]">
            {todaysTransactions.map((tx) => {
              const account = accounts.find((a) => a.id === tx.accountId);
              const isShared = tx.type === "shared_expense";
              const isLent = tx.type === "lent";
              const isSettlement = tx.type === "settlement_received";
              const isIncome = tx.type === "income";
              const isRefund = tx.type === "refund";
              const isLoanReceived = tx.type === "loan_received";
              const isTransfer =
                tx.type === "transfer" ||
                tx.type === "credit_card_payment" ||
                tx.type === "loan_repayment";
              const isInflow =
                isSettlement || isIncome || isRefund || isLoanReceived;
              const isFriendPaidShared =
                isShared &&
                Boolean(tx.paidByPersonId && tx.paidByPersonId !== "user");

              return (
                <div
                  key={tx.id}
                  className="py-3 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`h-10 w-10 rounded-2xl shrink-0 flex items-center justify-center ${
                        isShared || isLent
                          ? "bg-[#2b1f16] text-[#ffb787]"
                          : isInflow
                            ? "bg-[#14251b] text-[#a8dab5]"
                            : "bg-[#1a2536] text-[#a8c7fa]"
                      }`}
                    >
                      {isShared ? (
                        <Users className="h-4 w-4" />
                      ) : isInflow ? (
                        <ArrowDownLeft className="h-4 w-4" />
                      ) : (
                        <ArrowUpRight className="h-4 w-4" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="font-medium text-xs sm:text-sm text-[#e4e5ea] truncate">
                        {tx.title}
                      </div>
                      <div className="text-[11px] text-[#9b9ea9] truncate">
                        {isFriendPaidShared
                          ? "Paid by friend"
                          : account?.name || "Account"}{" "}
                        · {formatDate(tx.date)}
                      </div>
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    <div
                      className={`font-mono text-xs sm:text-sm font-semibold ${
                        isInflow
                          ? "text-[#a8dab5]"
                          : isShared || isLent
                            ? "text-[#ffb787]"
                            : isTransfer
                              ? "text-[#a8c7fa]"
                              : "text-[#e4e5ea]"
                      }`}
                    >
                      {isInflow ? "+" : "-"}
                      {formatINR(tx.amount)}
                    </div>
                    {isShared && (
                      <div className="text-[11px] text-[#9b9ea9] font-mono">
                        Share {formatINR(tx.personalExpenseAmount)}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="p-4 rounded-2xl bg-[#121318] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-xs text-[#c4c7d0]">
              <CheckCircle2 className="h-4 w-4 text-[#a8dab5] shrink-0" />
              <span>
                No transactions logged today. Your daily margin is intact.
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={onOpenAddTx}
                className="min-h-[44px] px-4 py-2 rounded-full bg-[#a8c7fa] hover:bg-[#b8d4ff] text-[#062e6f] font-semibold text-xs active:scale-95 transition-transform"
              >
                Add Today&apos;s Expense
              </button>
              <button
                type="button"
                onClick={onNavigateToTransactions}
                className="min-h-[44px] px-4 py-2 rounded-full bg-[#1e2028] hover:bg-[#262934] text-[#e4e5ea] text-xs font-medium transition-colors"
              >
                Monthly History
              </button>
            </div>
          </div>
        )}
      </SurfaceCard>

      {/* Savings Goal & Emergency Buffer */}
      <SavingsGoalCard
        accounts={accounts}
        categories={categories}
        transactions={transactions}
        savingsBalance={breakdown.savingsBalance}
        canaraBalance={breakdown.canaraBalance}
        totalInvestments={breakdown.totalInvestments}
        onQuickTransferToSavings={onOpenAddTx}
      />

      {/* Category Spend Donut Chart */}
      <AnalyticsView transactions={transactions} categories={categories} />
    </div>
  );
}
