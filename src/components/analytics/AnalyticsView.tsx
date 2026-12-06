import { useMemo } from "react";
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip } from "recharts";
import { PieChart as PieChartIcon } from "lucide-react";
import type { Transaction, Category } from "@/types";
import { formatINR } from "@/utils/formatters";
import { toLocalDateKey } from "@/utils/budgetCycle";
import { SurfaceCard } from "../ui/SurfaceCard";
import { EmptyState } from "../ui/EmptyState";
import { StatusBadge } from "../ui/StatusBadge";

interface AnalyticsViewProps {
  transactions: Transaction[];
  categories: Category[];
}

// Material You Minimalist Pastel Palette (Low Glare on Dark Surfaces)
const M3_PASTEL_PALETTE = [
  "#f3b791",
  "#a8dab5",
  "#d0bcff",
  "#9fd3e6",
  "#eedc96",
  "#e2b6e8",
  "#f2b8b5",
  "#a8c7fa",
  "#a1e5c0",
  "#bec6dc",
];

export function AnalyticsView({
  transactions,
  categories,
}: AnalyticsViewProps) {
  const { currentMonthKey, currentMonthLabel } = useMemo(() => {
    const now = new Date();
    const key = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
    const label = now.toLocaleDateString("en-US", {
      month: "long",
      year: "numeric",
    });
    return { currentMonthKey: key, currentMonthLabel: label };
  }, []);

  const { categorySpendingData, totalSpend } = useMemo(() => {
    const map = new Map<string, number>();

    for (const tx of transactions) {
      if (
        (tx.type === "expense" || tx.type === "shared_expense") &&
        tx.categoryId &&
        tx.personalExpenseAmount > 0
      ) {
        if (tx.isRecurring && tx.categoryId === "cat_investments") {
          continue;
        }
        const txDateKey = toLocalDateKey(tx.date);
        if (!txDateKey || txDateKey.slice(0, 7) !== currentMonthKey) {
          continue;
        }
        map.set(
          tx.categoryId,
          (map.get(tx.categoryId) || 0) + tx.personalExpenseAmount,
        );
      }
    }

    let total = 0;
    const rows = Array.from(map.entries())
      .map(([catId, amount], index) => {
        const cat = categories.find((c) => c.id === catId);
        const rounded = Math.round(amount * 100) / 100;
        total += rounded;
        return {
          id: catId,
          name: cat?.name || "Other",
          amount: rounded,
          color:
            cat?.color ||
            M3_PASTEL_PALETTE[index % M3_PASTEL_PALETTE.length],
        };
      })
      .sort((a, b) => b.amount - a.amount);

    return { categorySpendingData: rows, totalSpend: total };
  }, [transactions, categories, currentMonthKey]);

  return (
    <SurfaceCard className="p-4 sm:p-5 space-y-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm sm:text-base font-semibold text-[#e4e5ea] m-0">
              Personal Spend by Category
            </h3>
            <StatusBadge tone="primary" className="text-[10px]">
              {currentMonthLabel}
            </StatusBadge>
          </div>
          <p className="text-xs text-[#9b9ea9] mt-0.5">
            Your personal share across categories this month
          </p>
        </div>
        {totalSpend > 0 && (
          <span className="font-mono text-xs sm:text-sm font-semibold text-[#a8c7fa] shrink-0">
            {formatINR(totalSpend)}
          </span>
        )}
      </div>

      {categorySpendingData.length === 0 ? (
        <EmptyState
          icon={<PieChartIcon className="h-6 w-6" />}
          title={`No Expenses in ${currentMonthLabel}`}
          description="Record a personal or shared expense this month to see your category spending breakdown."
          tone="neutral"
        />
      ) : (
        <div className="flex flex-col sm:flex-row items-center gap-5">
          <div className="h-52 sm:h-56 w-full sm:w-56 shrink-0">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={categorySpendingData}
                  dataKey="amount"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  innerRadius={52}
                  outerRadius={82}
                  paddingAngle={3}
                  stroke="none"
                >
                  {categorySpendingData.map((entry) => (
                    <Cell key={entry.id} fill={entry.color} />
                  ))}
                </Pie>
                <Tooltip
                  content={({ active, payload }) => {
                    if (active && payload && payload.length) {
                      const item = payload[0].payload as {
                        name: string;
                        amount: number;
                      };
                      const sharePct =
                        totalSpend > 0
                          ? Math.round((item.amount / totalSpend) * 100)
                          : 0;
                      return (
                        <div className="bg-[#121318] border border-[#252730] rounded-2xl px-3 py-2 text-xs shadow-xl">
                          <div className="font-medium text-[#e4e5ea]">
                            {item.name} ({sharePct}%)
                          </div>
                          <div className="font-mono text-[#a8c7fa] font-semibold mt-0.5">
                            {formatINR(item.amount)}
                          </div>
                        </div>
                      );
                    }
                    return null;
                  }}
                />
              </PieChart>
            </ResponsiveContainer>
          </div>

          {/* Readable Mobile Legend List */}
          <div className="w-full flex-1 space-y-2.5 min-w-0">
            {categorySpendingData.slice(0, 6).map((entry) => {
              const pct =
                totalSpend > 0
                  ? Math.round((entry.amount / totalSpend) * 100)
                  : 0;
              return (
                <div
                  key={entry.id}
                  className="flex items-center justify-between gap-3 text-xs"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="h-2.5 w-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: entry.color }}
                      aria-hidden="true"
                    />
                    <span className="text-[#c4c7d0] truncate">
                      {entry.name}
                    </span>
                    <span className="text-[11px] font-mono text-[#9b9ea9] shrink-0">
                      {pct}%
                    </span>
                  </div>
                  <span className="font-mono text-[#e4e5ea] font-medium shrink-0">
                    {formatINR(entry.amount)}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </SurfaceCard>
  );
}
