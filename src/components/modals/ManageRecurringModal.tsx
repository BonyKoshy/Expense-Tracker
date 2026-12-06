import { useState, useId } from "react";
import { Plus, Repeat, Trash2, AlertCircle } from "lucide-react";
import type {
  RecurringCommitment,
  RecurringCommitmentType,
  Account,
  Category,
} from "@/types";
import { db } from "@/db";
import { formatINR } from "@/utils/formatters";
import { toLocalDateKey } from "@/utils/budgetCycle";
import { roundMoney } from "@/utils/money";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { StatusBadge } from "@/components/ui/StatusBadge";

interface ManageRecurringModalProps {
  isOpen: boolean;
  onClose: () => void;
  accounts: Account[];
  categories: Category[];
  recurringCommitments: RecurringCommitment[];
  onSuccess?: (msg: string) => void;
}

export function ManageRecurringModal({
  isOpen,
  onClose,
  accounts,
  categories,
  recurringCommitments,
  onSuccess,
}: ManageRecurringModalProps) {
  const [name, setName] = useState("");
  const [type, setType] = useState<RecurringCommitmentType>("emi");
  const [amountStr, setAmountStr] = useState("");
  const [accountId, setAccountId] = useState(accounts[0]?.id || "");
  const [toAccountId, setToAccountId] = useState("");
  const [categoryId, setCategoryId] = useState(
    () =>
      categories.find((c) => c.id === "cat_debt")?.id ||
      categories[0]?.id ||
      "",
  );
  const [dayOfMonth, setDayOfMonth] = useState("5");
  const [startDate, setStartDate] = useState(() =>
    toLocalDateKey(new Date()),
  );
  const [totalInstallmentsStr, setTotalInstallmentsStr] = useState("");
  const [paidInstallmentsStr, setPaidInstallmentsStr] = useState("0");
  const [isReservedCommitment, setIsReservedCommitment] = useState(true);
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const idPrefix = useId();
  const effectiveAccountId = accountId || accounts[0]?.id || "";
  const effectiveCategoryId =
    categoryId ||
    categories.find((c) => c.id === "cat_debt")?.id ||
    categories[0]?.id ||
    "";

  const handleDelete = async (comm: RecurringCommitment) => {
    try {
      await db.recurringCommitments.delete(comm.id);
      if (onSuccess) onSuccess(`Recurring commitment "${comm.name}" deleted.`);
      setDeletingId(null);
    } catch (err: unknown) {
      console.error(err);
      setError(
        err instanceof Error ? err.message : "Failed to delete commitment",
      );
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const amount = roundMoney(parseFloat(amountStr) || 0);
    if (!Number.isFinite(amount) || amount <= 0) {
      setError("Please enter a valid commitment amount.");
      return;
    }
    if (!name.trim()) {
      setError("Commitment name is required.");
      return;
    }

    const totalInstallments = totalInstallmentsStr
      ? parseInt(totalInstallmentsStr)
      : undefined;
    const paidInstallments = parseInt(paidInstallmentsStr) || 0;
    const remainingCount = totalInstallments
      ? Math.max(0, totalInstallments - paidInstallments)
      : undefined;
    const remainingAmount =
      remainingCount !== undefined ? roundMoney(remainingCount * amount) : undefined;

    try {
      const newCommitment: RecurringCommitment = {
        id: `rec_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        name: name.trim(),
        type,
        amount,
        accountId: effectiveAccountId,
        toAccountId:
          (type === "recurring_investment" || type === "emi") && toAccountId
            ? toAccountId
            : undefined,
        categoryId: effectiveCategoryId,
        frequency: "monthly",
        dayOfMonth: parseInt(dayOfMonth) || 1,
        startDate,
        totalInstallments,
        paidInstallments,
        remainingAmount,
        isReservedCommitment,
        isActive: true,
        notes: notes.trim() || undefined,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      await db.recurringCommitments.add(newCommitment);
      if (onSuccess)
        onSuccess(`Recurring commitment "${newCommitment.name}" added.`);
      setName("");
      setAmountStr("");
      setToAccountId("");
      setTotalInstallmentsStr("");
      setPaidInstallmentsStr("0");
      setNotes("");
    } catch (err: unknown) {
      console.error(err);
      setError(
        err instanceof Error ? err.message : "Failed to save commitment",
      );
    }
  };

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={onClose}
      title="Recurring Commitments"
      subtitle="EMIs, duration-bound RDs, and fixed rent"
      icon={<Repeat className="h-5 w-5" />}
      maxWidthClass="max-w-2xl"
    >
      {error && (
        <div
          role="alert"
          className="p-3 rounded-2xl bg-[#2d191b] border border-[#52272c] text-[#f2b8b5] text-xs flex items-center gap-2"
        >
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Form */}
      <form
        onSubmit={handleSave}
        className="bg-[#121318] rounded-[24px] p-4 space-y-3.5"
      >
        <span className="text-xs font-semibold text-[#a8c7fa] block">
          Add New Commitment
        </span>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label
              htmlFor={`${idPrefix}-name`}
              className="text-xs font-medium text-[#c4c7d0] block mb-1.5"
            >
              Name
            </label>
            <input
              id={`${idPrefix}-name`}
              type="text"
              required
              placeholder="Phone EMI, PG Rent..."
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full min-h-[46px] bg-[#17181e] border border-[#252730] focus:border-[#a8c7fa] rounded-2xl px-4 text-sm text-[#e4e5ea] placeholder-[#9b9ea9] focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor={`${idPrefix}-type`}
              className="text-xs font-medium text-[#c4c7d0] block mb-1.5"
            >
              Type
            </label>
            <select
              id={`${idPrefix}-type`}
              value={type}
              onChange={(e) => {
                const nextType = e.target.value as RecurringCommitmentType;
                setType(nextType);
                if (nextType === "emi") {
                  const debtCat = categories.find((c) => c.id === "cat_debt");
                  if (debtCat) setCategoryId(debtCat.id);
                } else if (nextType === "recurring_investment") {
                  const invCat = categories.find(
                    (c) => c.id === "cat_investments",
                  );
                  if (invCat) setCategoryId(invCat.id);
                  if (!toAccountId) {
                    const invAcc =
                      accounts.find(
                        (a) =>
                          !a.isArchived &&
                          a.id !== accountId &&
                          a.type === "investment",
                      ) || accounts.find((a) => !a.isArchived && a.id === "acc_iccsl_rd");
                    if (invAcc) setToAccountId(invAcc.id);
                  }
                } else if (nextType === "recurring_expense") {
                  const expCat = categories.find(
                    (c) => c.id === "cat_expenses",
                  );
                  if (expCat) setCategoryId(expCat.id);
                }
              }}
              className="w-full min-h-[46px] bg-[#17181e] border border-[#252730] focus:border-[#a8c7fa] rounded-2xl px-4 text-sm text-[#e4e5ea] focus:outline-none"
            >
              <option value="emi">EMI (Duration-bound)</option>
              <option value="recurring_investment">
                Recurring Deposit (RD)
              </option>
              <option value="recurring_expense">
                Ongoing Expense (Rent, Internet)
              </option>
            </select>
          </div>

          <div>
            <label
              htmlFor={`${idPrefix}-amt`}
              className="text-xs font-medium text-[#c4c7d0] block mb-1.5"
            >
              Monthly Amount (₹)
            </label>
            <input
              id={`${idPrefix}-amt`}
              type="number"
              inputMode="decimal"
              step="0.01"
              required
              placeholder="0.00"
              value={amountStr}
              onChange={(e) => setAmountStr(e.target.value)}
              className="w-full min-h-[46px] bg-[#17181e] border border-[#252730] focus:border-[#a8c7fa] rounded-2xl px-4 text-sm text-[#e4e5ea] font-mono focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor={`${idPrefix}-cat`}
              className="text-xs font-medium text-[#c4c7d0] block mb-1.5"
            >
              Category
            </label>
            <select
              id={`${idPrefix}-cat`}
              value={effectiveCategoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              className="w-full min-h-[46px] bg-[#17181e] border border-[#252730] focus:border-[#a8c7fa] rounded-2xl px-4 text-sm text-[#e4e5ea] focus:outline-none"
            >
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor={`${idPrefix}-acc`}
              className="text-xs font-medium text-[#c4c7d0] block mb-1.5"
            >
              Deducted From Account
            </label>
            <select
              id={`${idPrefix}-acc`}
              value={effectiveAccountId}
              onChange={(e) => setAccountId(e.target.value)}
              className="w-full min-h-[46px] bg-[#17181e] border border-[#252730] focus:border-[#a8c7fa] rounded-2xl px-4 text-sm text-[#e4e5ea] focus:outline-none"
            >
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </div>

          {(type === "recurring_investment" || type === "emi") && (
            <div>
              <label
                htmlFor={`${idPrefix}-to-acc`}
                className="text-xs font-medium text-[#c4c7d0] block mb-1.5"
              >
                {type === "emi"
                  ? "Linked Loan Account (Optional)"
                  : "Transfer to Account (Optional)"}
              </label>
              <select
                id={`${idPrefix}-to-acc`}
                value={toAccountId}
                onChange={(e) => setToAccountId(e.target.value)}
                className="w-full min-h-[46px] bg-[#17181e] border border-[#252730] focus:border-[#a8c7fa] rounded-2xl px-4 text-sm text-[#e4e5ea] focus:outline-none"
              >
                <option value="">-- None (Standard record) --</option>
                {accounts
                  .filter(
                    (a) =>
                      a.id !== accountId &&
                      (type === "emi" ? a.type === "loan" : a.type !== "loan"),
                  )
                  .map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} (
                      {a.type === "investment"
                        ? "RD / Investment"
                        : a.type === "loan"
                          ? "Loan Liability"
                          : a.type}
                      )
                    </option>
                  ))}
              </select>
            </div>
          )}

          <div>
            <label
              htmlFor={`${idPrefix}-day`}
              className="text-xs font-medium text-[#c4c7d0] block mb-1.5"
            >
              Due Day of Month (1-31)
            </label>
            <input
              id={`${idPrefix}-day`}
              type="number"
              inputMode="numeric"
              min="1"
              max="31"
              value={dayOfMonth}
              onChange={(e) => setDayOfMonth(e.target.value)}
              className="w-full min-h-[46px] bg-[#17181e] border border-[#252730] focus:border-[#a8c7fa] rounded-2xl px-4 text-sm text-[#e4e5ea] focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor={`${idPrefix}-start`}
              className="text-xs font-medium text-[#c4c7d0] block mb-1.5"
            >
              Start Date
            </label>
            <input
              id={`${idPrefix}-start`}
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="w-full min-h-[46px] bg-[#17181e] border border-[#252730] focus:border-[#a8c7fa] rounded-2xl px-4 text-sm text-[#e4e5ea] focus:outline-none"
            />
          </div>

          {type !== "recurring_expense" && (
            <>
              <div>
                <label
                  htmlFor={`${idPrefix}-total-inst`}
                  className="text-xs font-medium text-[#c4c7d0] block mb-1.5"
                >
                  Total Installments
                </label>
                <input
                  id={`${idPrefix}-total-inst`}
                  type="number"
                  inputMode="numeric"
                  placeholder="Total"
                  value={totalInstallmentsStr}
                  onChange={(e) => setTotalInstallmentsStr(e.target.value)}
                  className="w-full min-h-[46px] bg-[#17181e] border border-[#252730] focus:border-[#a8c7fa] rounded-2xl px-4 text-sm text-[#e4e5ea] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor={`${idPrefix}-paid-inst`}
                  className="text-xs font-medium text-[#c4c7d0] block mb-1.5"
                >
                  Paid Installments
                </label>
                <input
                  id={`${idPrefix}-paid-inst`}
                  type="number"
                  inputMode="numeric"
                  placeholder="0"
                  value={paidInstallmentsStr}
                  onChange={(e) => setPaidInstallmentsStr(e.target.value)}
                  className="w-full min-h-[46px] bg-[#17181e] border border-[#252730] focus:border-[#a8c7fa] rounded-2xl px-4 text-sm text-[#e4e5ea] focus:outline-none"
                />
              </div>
            </>
          )}

          <div className="sm:col-span-2">
            <label
              htmlFor={`${idPrefix}-notes`}
              className="text-xs font-medium text-[#c4c7d0] block mb-1.5"
            >
              Notes
            </label>
            <input
              id={`${idPrefix}-notes`}
              type="text"
              placeholder="Notes (optional)"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full min-h-[46px] bg-[#17181e] border border-[#252730] focus:border-[#a8c7fa] rounded-2xl px-4 text-sm text-[#e4e5ea] placeholder-[#9b9ea9] focus:outline-none"
            />
          </div>
        </div>

        <div className="pt-1 flex flex-wrap items-center justify-between gap-2">
          <label className="flex items-center gap-2.5 cursor-pointer text-xs text-[#c4c7d0] min-h-[44px]">
            <input
              type="checkbox"
              checked={isReservedCommitment}
              onChange={(e) => setIsReservedCommitment(e.target.checked)}
              className="h-4 w-4 rounded border-[#252730] text-[#a8c7fa] bg-[#17181e]"
            />
            <span>Reserve in &quot;Available to Spend&quot;</span>
          </label>

          <button
            type="submit"
            className="min-h-[44px] px-5 py-2 rounded-full bg-[#a8c7fa] hover:bg-[#b8d4ff] text-[#062e6f] text-xs font-semibold flex items-center gap-1.5 transition-colors active:scale-95"
          >
            <Plus className="h-4 w-4" />
            <span>Save Commitment</span>
          </button>
        </div>
      </form>

      {/* Commitments List */}
      <div className="space-y-2">
        {recurringCommitments.map((comm) => (
          <div
            key={comm.id}
            className="p-3.5 rounded-2xl bg-[#121318] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          >
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-semibold text-[#e4e5ea] truncate">
                  {comm.name}
                </span>
                <StatusBadge
                  tone="primary"
                  className="text-[10px] uppercase font-mono"
                >
                  {comm.type.replace("_", " ")}
                </StatusBadge>
              </div>
              <div className="text-xs text-[#9b9ea9] mt-0.5">
                <span className="font-mono">{formatINR(comm.amount)}/mo</span>{" "}
                · Day {comm.dayOfMonth}
                {comm.toAccountId && (
                  <span className="text-[#a8c7fa]">
                    {" "}
                    →{" "}
                    {accounts.find((a) => a.id === comm.toAccountId)?.name ||
                      "RD"}
                  </span>
                )}
                {comm.totalInstallments &&
                  ` · ${comm.paidInstallments}/${comm.totalInstallments} paid`}
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={async () => {
                  await db.recurringCommitments.update(comm.id, {
                    isActive: !comm.isActive,
                  });
                }}
                className={`min-h-[40px] px-3.5 rounded-full text-xs font-medium transition-colors ${
                  comm.isActive
                    ? "bg-[#14251b] text-[#a8dab5] border border-[#233d2d]"
                    : "bg-[#1e2028] text-[#9b9ea9]"
                }`}
              >
                {comm.isActive ? "Active" : "Paused"}
              </button>

              {deletingId === comm.id ? (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleDelete(comm)}
                    className="min-h-[40px] px-3 rounded-full bg-[#2d191b] text-[#f2b8b5] border border-[#52272c] text-xs font-semibold"
                  >
                    Confirm
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeletingId(null)}
                    className="min-h-[40px] px-3 rounded-full bg-[#1e2028] text-[#c4c7d0] text-xs"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setDeletingId(comm.id)}
                  className="h-11 w-11 rounded-full flex items-center justify-center text-[#9b9ea9] hover:text-[#f2b8b5] hover:bg-[#2d191b] transition-colors"
                  title={`Delete ${comm.name}`}
                  aria-label={`Delete ${comm.name}`}
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    </BottomSheet>
  );
}
