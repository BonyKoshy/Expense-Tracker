import { useState, useMemo } from "react";
import {
  PiggyBank,
  Target,
  Landmark,
  Plus,
  Check,
  SlidersHorizontal,
  Wallet,
  CreditCard,
  Banknote,
  Layers,
  ArrowDownLeft,
} from "lucide-react";
import type { Account, Category, Transaction } from "@/types";
import { formatINR } from "@/utils/formatters";
import { toLocalDateKey } from "@/utils/budgetCycle";
import { addMoney, roundMoney } from "@/utils/money";
import { isLiabilityAccount } from "@/services/accountingEngine";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { SurfaceCard } from "@/components/ui/SurfaceCard";
import { StatusBadge } from "@/components/ui/StatusBadge";

interface SavingsGoalCardProps {
  accounts?: Account[];
  categories?: Category[];
  transactions?: Transaction[];
  savingsBalance?: number;
  canaraBalance?: number;
  totalInvestments?: number;
  onQuickTransferToSavings?: () => void;
}

export function SavingsGoalCard({
  accounts = [],
  categories = [],
  transactions = [],
  savingsBalance = 0,
  canaraBalance = 0,
  totalInvestments = 0,
  onQuickTransferToSavings,
}: SavingsGoalCardProps) {
  // Tracking Mode: 'accounts' (balance of selected accounts) or 'transactions' (sum of transactions in savings category)
  const [trackingMode, setTrackingMode] = useState<"accounts" | "transactions">(
    () => {
      try {
        return (
          (localStorage.getItem("fintrack_savings_mode") as
            | "accounts"
            | "transactions") || "accounts"
        );
      } catch {
        return "accounts";
      }
    },
  );

  const [savingsTarget, setSavingsTarget] = useState<number>(() => {
    try {
      const saved = localStorage.getItem("fintrack_savings_target");
      return saved ? Number(saved) : 50000;
    } catch {
      return 50000;
    }
  });

  const [selectedCategoryId, setSelectedCategoryId] = useState<string>(() => {
    try {
      const saved = localStorage.getItem("fintrack_savings_cat_id");
      if (saved) return saved;
    } catch {
      // ignore
    }
    const defaultCat = categories.find(
      (c) =>
        c.id === "cat_investments" ||
        c.name.toLowerCase().includes("saving") ||
        c.name.toLowerCase().includes("invest"),
    );
    return defaultCat ? defaultCat.id : "cat_investments";
  });

  const [selectedAccountIds, setSelectedAccountIds] = useState<string[]>(() => {
    try {
      const stored = localStorage.getItem("fintrack_savings_acc_ids");
      if (stored) return JSON.parse(stored);
    } catch {
      // ignore
    }
    // Auto-select accounts matching canara or investment type
    const defaultIds = accounts
      .filter(
        (a) =>
          !a.isArchived &&
          (a.name.toLowerCase().includes("canara") ||
            a.type === "investment" ||
            a.name.toLowerCase().includes("saving") ||
            a.name.toLowerCase().includes("rd")),
      )
      .map((a) => a.id);
    return defaultIds.length > 0 ? defaultIds : [];
  });

  const [isCustomizeOpen, setIsCustomizeOpen] = useState(false);
  const [isEditingTarget, setIsEditingTarget] = useState(false);
  const [targetInput, setTargetInput] = useState(String(savingsTarget));

  const handleSaveTarget = () => {
    const val = parseFloat(targetInput);
    if (!isNaN(val) && val > 0) {
      setSavingsTarget(val);
      try {
        localStorage.setItem("fintrack_savings_target", String(val));
      } catch {
        // ignore
      }
    }
    setIsEditingTarget(false);
  };

  const isCategoryMode = trackingMode === "transactions";

  // Category mode calculation: sum of all transactions under selected category
  const targetCategory = useMemo(() => {
    return categories.find((c) => c.id === selectedCategoryId);
  }, [categories, selectedCategoryId]);

  const categoryTxs = useMemo(() => {
    const investmentIds = new Set(
      accounts
        .filter((a) => !a.isArchived && a.type === "investment")
        .map((a) => a.id),
    );
    return transactions.filter((t) => {
      if (t.categoryId !== selectedCategoryId) return false;
      // Exclude withdrawals from investment accounts when summing savings deposits
      if (
        t.type === "transfer" &&
        investmentIds.has(t.accountId) &&
        (!t.toAccountId || !investmentIds.has(t.toAccountId))
      ) {
        return false;
      }
      return t.type === "expense" || t.type === "shared_expense" || t.type === "transfer";
    });
  }, [transactions, accounts, selectedCategoryId]);

  const getTxSavingsContribution = (t: Transaction): number => {
    if (t.type === "transfer") return roundMoney(t.amount || 0);
    if (t.type === "shared_expense") return roundMoney(t.personalExpenseAmount || 0);
    return roundMoney(t.personalExpenseAmount === 0 ? t.amount : (t.personalExpenseAmount ?? t.amount ?? 0));
  };

  const categorySavingsTotal = useMemo(() => {
    return categoryTxs.reduce(
      (sum, t) => addMoney(sum, getTxSavingsContribution(t)),
      0,
    );
  }, [categoryTxs]);

  const currentMonthCategorySavings = useMemo(() => {
    const curMonth = toLocalDateKey(new Date()).slice(0, 7);
    return categoryTxs
      .filter((t) => toLocalDateKey(t.date).slice(0, 7) === curMonth)
      .reduce((sum, t) => addMoney(sum, getTxSavingsContribution(t)), 0);
  }, [categoryTxs]);

  // Account mode calculation: sum of balances of selected non-liability active accounts
  const activeSelectedAccounts = useMemo(() => {
    const eligible = accounts.filter(
      (a) => !a.isArchived && !isLiabilityAccount(a.type),
    );
    if (selectedAccountIds.length === 0) {
      const matching = eligible.filter(
        (a) =>
          a.name.toLowerCase().includes("canara") ||
          a.type === "investment" ||
          a.name.toLowerCase().includes("saving"),
      );
      return matching.length > 0 ? matching : eligible.slice(0, 1);
    }
    return eligible.filter((a) => selectedAccountIds.includes(a.id));
  }, [accounts, selectedAccountIds]);

  const accountSavingsTotal = useMemo(() => {
    if (activeSelectedAccounts.length === 0) {
      return savingsBalance || 0;
    }
    return activeSelectedAccounts.reduce(
      (sum, a) => addMoney(sum, a.balance || 0),
      0,
    );
  }, [activeSelectedAccounts, savingsBalance]);

  // Effective Savings Balance depending on mode
  const effectiveSavingsBalance = isCategoryMode
    ? categorySavingsTotal
    : accountSavingsTotal;
  const progressPct = Math.max(
    0,
    Math.min(
      100,
      Math.round((effectiveSavingsBalance / (savingsTarget || 1)) * 100),
    ),
  );

  const handleToggleAccount = (id: string) => {
    const next = selectedAccountIds.includes(id)
      ? selectedAccountIds.filter((x) => x !== id)
      : [...selectedAccountIds, id];
    setSelectedAccountIds(next);
    try {
      localStorage.setItem("fintrack_savings_acc_ids", JSON.stringify(next));
    } catch {
      // ignore
    }
  };

  const handleModeChange = (mode: "accounts" | "transactions") => {
    setTrackingMode(mode);
    try {
      localStorage.setItem("fintrack_savings_mode", mode);
    } catch {
      // ignore
    }
  };

  const handleCategoryChange = (catId: string) => {
    setSelectedCategoryId(catId);
    try {
      localStorage.setItem("fintrack_savings_cat_id", catId);
    } catch {
      // ignore
    }
  };

  const getAccountIcon = (type: string) => {
    switch (type) {
      case "credit_card":
        return <CreditCard className="h-4 w-4 text-[#f2b8b5]" />;
      case "cash":
        return <Banknote className="h-4 w-4 text-[#a8dab5]" />;
      case "wallet":
        return <Wallet className="h-4 w-4 text-[#ffb787]" />;
      case "investment":
        return <PiggyBank className="h-4 w-4 text-[#d0bcff]" />;
      default:
        return <Landmark className="h-4 w-4 text-[#9fd5cb]" />;
    }
  };

  return (
    <SurfaceCard className="p-4 sm:p-5 space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="h-10 w-10 rounded-2xl bg-[#14251b] text-[#a8dab5] flex items-center justify-center shrink-0">
            <PiggyBank className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm sm:text-base font-semibold text-[#e4e5ea] m-0">
                Savings &amp; Buffer
              </h3>
              <StatusBadge tone="success">{progressPct}% of goal</StatusBadge>
            </div>
            <p className="text-xs text-[#9b9ea9] mt-0.5 truncate">
              {isCategoryMode
                ? `Tracked via ${targetCategory?.name || "Investments & Savings"}`
                : activeSelectedAccounts.length > 0
                  ? `In ${activeSelectedAccounts.map((a) => a.name).join(" & ")}`
                  : "Accumulated in Canara Bank & RD investments"}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => setIsCustomizeOpen(true)}
            className="min-h-[44px] px-3.5 py-2 rounded-full bg-[#1e2028] hover:bg-[#262934] text-xs font-medium text-[#c4c7d0] flex items-center gap-1.5 transition-colors active:scale-95"
            title="Customize Tracking Source"
          >
            <SlidersHorizontal className="h-4 w-4 text-[#a8dab5]" />
            <span>Customize</span>
          </button>

          {isEditingTarget ? (
            <div className="flex items-center gap-1.5">
              <input
                type="number"
                inputMode="decimal"
                value={targetInput}
                onChange={(e) => setTargetInput(e.target.value)}
                placeholder="Target"
                aria-label="Savings target goal"
                className="w-28 min-h-[44px] bg-[#121318] border border-[#a8c7fa] rounded-full px-3.5 text-xs text-[#e4e5ea] focus:outline-none font-mono"
              />
              <button
                type="button"
                onClick={handleSaveTarget}
                className="h-11 w-11 rounded-full bg-[#a8c7fa] text-[#062e6f] flex items-center justify-center hover:bg-[#b8d4ff] transition-colors shrink-0"
                title="Save target"
                aria-label="Save savings target"
              >
                <Check className="h-4 w-4" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => {
                setTargetInput(String(savingsTarget));
                setIsEditingTarget(true);
              }}
              className="min-h-[44px] px-3.5 py-2 rounded-full bg-[#1e2028] hover:bg-[#262934] text-xs font-medium text-[#c4c7d0] flex items-center gap-1.5 transition-colors active:scale-95"
            >
              <Target className="h-4 w-4 text-[#a8dab5]" />
              <span className="font-mono">Target: {formatINR(savingsTarget)}</span>
            </button>
          )}

          {onQuickTransferToSavings && (
            <button
              type="button"
              onClick={onQuickTransferToSavings}
              className="min-h-[44px] px-3.5 py-2 rounded-full bg-[#14251b] hover:bg-[#1c3224] text-xs font-semibold text-[#a8dab5] border border-[#233d2d] flex items-center gap-1.5 transition-colors active:scale-95"
            >
              <Plus className="h-4 w-4" />
              <span>Add Savings</span>
            </button>
          )}
        </div>
      </div>

      {/* Big Savings Metric & Progress Bar */}
      <div className="space-y-2">
        <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-1">
          <div className="flex flex-wrap items-baseline gap-2">
            <span className="text-2xl sm:text-3xl font-semibold font-mono text-[#e4e5ea]">
              {formatINR(effectiveSavingsBalance)}
            </span>
            <span className="text-xs text-[#9b9ea9]">
              of {formatINR(savingsTarget)} goal
            </span>
          </div>

          <span className="text-xs text-[#a8dab5] font-medium font-mono">
            {formatINR(Math.max(0, savingsTarget - effectiveSavingsBalance))}{" "}
            remaining
          </span>
        </div>

        <div
          className="w-full bg-[#121318] h-2.5 rounded-full overflow-hidden"
          role="progressbar"
          aria-valuenow={progressPct}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Savings goal progress"
        >
          <div
            className="bg-[#a8dab5] h-full rounded-full transition-all duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </div>

      {/* Dynamic Breakdown Chips */}
      {isCategoryMode ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1 text-xs">
          <div className="p-3.5 rounded-2xl bg-[#121318] flex items-center justify-between gap-2 min-w-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <ArrowDownLeft className="h-4 w-4 text-[#a8dab5] shrink-0" />
              <div className="min-w-0">
                <div className="text-[#e4e5ea] font-medium truncate">
                  This Month Deposits
                </div>
                <div className="text-[11px] text-[#9b9ea9] truncate">
                  {targetCategory?.name || "Category"}
                </div>
              </div>
            </div>
            <span className="font-mono text-sm font-semibold text-[#a8dab5] shrink-0">
              +{formatINR(currentMonthCategorySavings)}
            </span>
          </div>

          <div className="p-3.5 rounded-2xl bg-[#121318] flex items-center justify-between gap-2 min-w-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <Layers className="h-4 w-4 text-[#d0bcff] shrink-0" />
              <div className="min-w-0">
                <div className="text-[#e4e5ea] font-medium truncate">
                  All-Time Cumulative
                </div>
                <div className="text-[11px] text-[#9b9ea9] truncate">
                  {categoryTxs.length} savings record(s)
                </div>
              </div>
            </div>
            <span className="font-mono text-sm font-semibold text-[#e4e5ea] shrink-0">
              {formatINR(categorySavingsTotal)}
            </span>
          </div>
        </div>
      ) : activeSelectedAccounts.length > 0 ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1 text-xs">
          {activeSelectedAccounts.map((acc) => (
            <div
              key={acc.id}
              className="p-3.5 rounded-2xl bg-[#121318] flex items-center justify-between gap-2 min-w-0"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                {getAccountIcon(acc.type)}
                <div className="min-w-0">
                  <div className="text-[#e4e5ea] font-medium truncate">
                    {acc.name}
                  </div>
                  <div className="text-[11px] text-[#9b9ea9] truncate">
                    {acc.institution || acc.type.replace("_", " ")}
                  </div>
                </div>
              </div>
              <span className="font-mono text-sm font-semibold text-[#e4e5ea] shrink-0">
                {formatINR(acc.balance)}
              </span>
            </div>
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1 text-xs">
          <div className="p-3.5 rounded-2xl bg-[#121318] flex items-center justify-between gap-2 min-w-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <Landmark className="h-4 w-4 text-[#9fd5cb] shrink-0" />
              <div className="min-w-0">
                <div className="text-[#e4e5ea] font-medium truncate">
                  CANARA Bank
                </div>
                <div className="text-[11px] text-[#9b9ea9] truncate">
                  Savings &amp; Emergency Buffer
                </div>
              </div>
            </div>
            <span className="font-mono text-sm font-semibold text-[#e4e5ea] shrink-0">
              {formatINR(canaraBalance)}
            </span>
          </div>

          <div className="p-3.5 rounded-2xl bg-[#121318] flex items-center justify-between gap-2 min-w-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <PiggyBank className="h-4 w-4 text-[#d0bcff] shrink-0" />
              <div className="min-w-0">
                <div className="text-[#e4e5ea] font-medium truncate">
                  ICCSL RD
                </div>
                <div className="text-[11px] text-[#9b9ea9] truncate">
                  Recurring Deposit Investment
                </div>
              </div>
            </div>
            <span className="font-mono text-sm font-semibold text-[#e4e5ea] shrink-0">
              {formatINR(totalInvestments)}
            </span>
          </div>
        </div>
      )}

      {/* Customization Bottom Sheet */}
      <BottomSheet
        isOpen={isCustomizeOpen}
        onClose={() => setIsCustomizeOpen(false)}
        title="Customize Savings Tracker"
        subtitle="Choose how your savings goal is measured"
        maxWidthClass="max-w-lg"
        icon={<SlidersHorizontal className="h-5 w-5 text-[#a8dab5]" />}
        footer={
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setIsCustomizeOpen(false)}
              className="min-h-[44px] px-4 py-2 rounded-full text-xs font-medium text-[#c4c7d0] hover:bg-[#1e2028]"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => {
                handleSaveTarget();
                setIsCustomizeOpen(false);
              }}
              className="min-h-[44px] px-5 py-2 rounded-full bg-[#a8c7fa] hover:bg-[#b8d4ff] text-[#062e6f] font-semibold text-xs transition-colors"
            >
              Save Preferences
            </button>
          </div>
        }
      >
        <div className="space-y-4">
          <div className="space-y-2">
            <span className="text-xs font-semibold text-[#c4c7d0] block">
              Tracking Method
            </span>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => handleModeChange("accounts")}
                className={`min-h-[48px] p-3 rounded-2xl text-left border transition-all ${
                  !isCategoryMode
                    ? "bg-[#1a2536] border-[#a8c7fa] text-[#d3e3fd]"
                    : "bg-[#121318] border-[#252730] text-[#9b9ea9] hover:text-[#e4e5ea]"
                }`}
              >
                <div className="font-semibold text-xs">Account Balances</div>
                <div className="text-[11px] mt-0.5 opacity-85">
                  Sum selected savings accounts
                </div>
              </button>

              <button
                type="button"
                onClick={() => handleModeChange("transactions")}
                className={`min-h-[48px] p-3 rounded-2xl text-left border transition-all ${
                  isCategoryMode
                    ? "bg-[#14251b] border-[#a8dab5] text-[#a8dab5]"
                    : "bg-[#121318] border-[#252730] text-[#9b9ea9] hover:text-[#e4e5ea]"
                }`}
              >
                <div className="font-semibold text-xs">Category Deposits</div>
                <div className="text-[11px] mt-0.5 opacity-85">
                  Track deposits in category
                </div>
              </button>
            </div>
          </div>

          {isCategoryMode ? (
            <div className="space-y-2 bg-[#121318] rounded-2xl p-3.5">
              <label
                htmlFor="savings-cat-select"
                className="text-xs font-medium text-[#c4c7d0] block"
              >
                Savings &amp; Investment Category
              </label>
              <select
                id="savings-cat-select"
                value={selectedCategoryId}
                onChange={(e) => handleCategoryChange(e.target.value)}
                className="w-full min-h-[46px] bg-[#17181e] border border-[#252730] focus:border-[#a8c7fa] rounded-2xl px-3.5 text-sm text-[#e4e5ea] focus:outline-none"
              >
                {categories
                  .filter((c) => c.type === "expense" || c.type === "both")
                  .map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.name}
                    </option>
                  ))}
              </select>
              <p className="text-[11px] text-[#9b9ea9]">
                Every transaction logged in this category adds toward your goal.
              </p>
            </div>
          ) : (
            <div className="space-y-2 bg-[#121318] rounded-2xl p-3.5">
              <span className="text-xs font-medium text-[#c4c7d0] block">
                Accounts to Count Toward Savings
              </span>
              <div className="max-h-44 overflow-y-auto space-y-1.5">
                {accounts
                  .filter((acc) => !acc.isArchived && !isLiabilityAccount(acc.type))
                  .map((acc) => {
                  const isChecked = selectedAccountIds.includes(acc.id);
                  return (
                    <label
                      key={acc.id}
                      className="flex items-center justify-between min-h-[44px] px-3 py-2 rounded-xl bg-[#17181e] hover:bg-[#1e2028] cursor-pointer text-xs"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => handleToggleAccount(acc.id)}
                          className="h-4 w-4 rounded border-[#252730] text-[#a8c7fa] bg-[#121318]"
                        />
                        <span className="font-medium text-[#e4e5ea] truncate">
                          {acc.name}
                        </span>
                      </div>
                      <span className="font-mono text-[#a8dab5] shrink-0">
                        {formatINR(acc.balance)}
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            <label
              htmlFor="savings-target-input"
              className="text-xs font-medium text-[#c4c7d0] block"
            >
              Savings Target Goal (₹)
            </label>
            <input
              id="savings-target-input"
              type="number"
              inputMode="decimal"
              min="0"
              step="1000"
              value={targetInput}
              onChange={(e) => setTargetInput(e.target.value)}
              placeholder="Target amount"
              className="w-full min-h-[48px] bg-[#121318] border border-[#252730] focus:border-[#a8c7fa] rounded-2xl px-4 text-sm font-mono text-[#e4e5ea] focus:outline-none"
            />
          </div>
        </div>
      </BottomSheet>
    </SurfaceCard>
  );
}
