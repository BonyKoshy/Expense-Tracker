import { useState, useId } from "react";
import {
  Plus,
  CreditCard,
  Landmark,
  Wallet,
  Banknote,
  Edit2,
  Archive,
  Trash2,
  AlertCircle,
} from "lucide-react";
import type { Account, AccountType } from "@/types";
import { db, safeDeleteAccount } from "@/db";
import { formatINR } from "@/utils/formatters";
import { roundMoney, addMoney } from "@/utils/money";
import {
  calculateTransactionDeltas,
  isLiabilityAccount,
  revertAccountBalanceDelta,
} from "@/services/accountingEngine";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { StatusBadge } from "@/components/ui/StatusBadge";

interface ManageAccountsModalProps {
  isOpen: boolean;
  onClose: () => void;
  accounts: Account[];
  onSuccess?: (msg: string) => void;
}

export function ManageAccountsModal({
  isOpen,
  onClose,
  accounts,
  onSuccess,
}: ManageAccountsModalProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [type, setType] = useState<AccountType>("bank");
  const [balanceStr, setBalanceStr] = useState("");
  const [creditLimitStr, setCreditLimitStr] = useState("");
  const [billingCycleDay, setBillingCycleDay] = useState("15");
  const [paymentDueDay, setPaymentDueDay] = useState("5");
  const [institution, setInstitution] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [color, setColor] = useState("#1a2536");
  const [isArchived, setIsArchived] = useState(false);
  const [isDefault, setIsDefault] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const formIdPrefix = useId();

  const startEdit = (acc: Account) => {
    setEditingId(acc.id);
    setName(acc.name);
    setType(acc.type);
    setBalanceStr(acc.balance.toString());
    setCreditLimitStr(acc.creditLimit ? acc.creditLimit.toString() : "");
    setBillingCycleDay(
      acc.billingCycleDay ? acc.billingCycleDay.toString() : "15",
    );
    setPaymentDueDay(acc.paymentDueDay ? acc.paymentDueDay.toString() : "5");
    setInstitution(acc.institution || "");
    setAccountNumber(acc.accountNumber || "");
    setColor(acc.color || "#1a2536");
    setIsArchived(acc.isArchived || false);
    setIsDefault(acc.isDefault || false);
  };

  const resetForm = () => {
    setEditingId(null);
    setName("");
    setType("bank");
    setBalanceStr("");
    setCreditLimitStr("");
    setBillingCycleDay("15");
    setPaymentDueDay("5");
    setInstitution("");
    setAccountNumber("");
    setColor("#1a2536");
    setIsArchived(false);
    setIsDefault(false);
    setError(null);
  };

  const handleDelete = async (acc: Account) => {
    try {
      let sourceCount = 0;
      try {
        sourceCount = await db.transactions
          .where("accountId")
          .equals(acc.id)
          .count();
      } catch {
        sourceCount = await db.transactions
          .filter((tx) => tx.accountId === acc.id)
          .count();
      }

      let destCount = 0;
      try {
        destCount = await db.transactions
          .where("toAccountId")
          .equals(acc.id)
          .count();
      } catch {
        destCount = await db.transactions
          .filter((tx) => tx.toAccountId === acc.id)
          .count();
      }

      const txCount = sourceCount + destCount;

      if (txCount > 0) {
        const archiveChoice = window.confirm(
          `Account "${acc.name}" has ${txCount} transaction(s) associated with it.\n\n` +
            `Would you like to ARCHIVE this account instead?\n\n` +
            `• Click OK to Archive (recommended: keeps transaction history and splits intact)\n` +
            `• Click Cancel to choose permanent deletion with transaction reversal`,
        );

        if (archiveChoice) {
          await safeDeleteAccount(db, acc.id, "archive");
          if (editingId === acc.id) resetForm();
          if (onSuccess)
            onSuccess(`Account "${acc.name}" archived successfully.`);
          return;
        }

        const forceChoice = window.confirm(
          `PERMANENT DELETION WARNING:\n\n` +
            `Permanently deleting "${acc.name}" will REVERT all ${txCount} transaction(s), reversing any shared split debts with friends and linked account transfers.\n\n` +
            `Are you sure you want to proceed with permanent deletion and reversal?`,
        );

        if (forceChoice) {
          const res = await safeDeleteAccount(db, acc.id, "cascade_revert");
          if (editingId === acc.id) resetForm();
          if (onSuccess)
            onSuccess(
              `Account "${acc.name}" deleted and ${res.transactionsReverted} transaction(s) reverted.`,
            );
        }
      } else {
        if (
          window.confirm(
            `Are you sure you want to delete account "${acc.name}"?`,
          )
        ) {
          await safeDeleteAccount(db, acc.id, "cascade_revert");
          if (editingId === acc.id) resetForm();
          if (onSuccess) onSuccess(`Account "${acc.name}" deleted.`);
        }
      }
    } catch (err: unknown) {
      console.error(err);
      setError(err instanceof Error ? err.message : "Failed to delete account");
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!name.trim()) {
      setError("Please enter an account name.");
      return;
    }

    const rawBalance = balanceStr.trim() === "" ? 0 : parseFloat(balanceStr);
    if (!Number.isFinite(rawBalance)) {
      setError("Please enter a valid account balance.");
      return;
    }
    const balance = roundMoney(rawBalance);

    const rawLimit = creditLimitStr ? parseFloat(creditLimitStr) : undefined;
    if (rawLimit !== undefined && (!Number.isFinite(rawLimit) || rawLimit < 0)) {
      setError("Credit limit must be zero or positive.");
      return;
    }
    const creditLimit = rawLimit !== undefined ? roundMoney(rawLimit) : undefined;

    const stmtDay = billingCycleDay ? parseInt(billingCycleDay, 10) : undefined;
    const dueDay = paymentDueDay ? parseInt(paymentDueDay, 10) : undefined;
    if (
      type === "credit_card" &&
      ((stmtDay !== undefined && (stmtDay < 1 || stmtDay > 31)) ||
        (dueDay !== undefined && (dueDay < 1 || dueDay > 31)))
    ) {
      setError("Statement and payment due days must be between 1 and 31.");
      return;
    }

    try {
      const nowIso = new Date().toISOString();
      const effectiveDefault =
        !isLiabilityAccount(type) && type !== "investment" ? isDefault : false;

      await db.transaction("rw", [db.accounts, db.transactions], async () => {
        if (effectiveDefault) {
          await db.accounts.toCollection().modify((acc) => {
            if (acc.id !== editingId && acc.isDefault) {
              acc.isDefault = false;
              acc.updatedAt = nowIso;
            }
          });
        }

        if (editingId) {
          const existingAcc = await db.accounts.get(editingId);
          let nextInitialBalance = existingAcc?.initialBalance;

          if (
            nextInitialBalance === undefined ||
            Math.abs((existingAcc?.balance || 0) - balance) > 0.001
          ) {
            const allTxs = await db.transactions.toArray();
            let ledgerDelta = 0;
            for (const tx of allTxs) {
              const { accountDeltas } = calculateTransactionDeltas(tx);
              const d = accountDeltas.get(editingId);
              if (d) ledgerDelta = addMoney(ledgerDelta, d);
            }
            nextInitialBalance = revertAccountBalanceDelta(
              balance,
              ledgerDelta,
              type,
            );
          }

          await db.accounts.update(editingId, {
            name: name.trim(),
            type,
            balance,
            initialBalance: nextInitialBalance,
            creditLimit,
            billingCycleDay: stmtDay,
            paymentDueDay: dueDay,
            institution: institution.trim() || undefined,
            accountNumber: accountNumber.trim() || undefined,
            color,
            isArchived,
            isDefault: effectiveDefault,
            updatedAt: nowIso,
          });
        } else {
          const newAccount: Account = {
            id: `acc_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
            name: name.trim(),
            type,
            balance,
            initialBalance: balance,
            creditLimit,
            billingCycleDay: stmtDay,
            paymentDueDay: dueDay,
            currency: "INR",
            color,
            icon:
              type === "credit_card" || type === "loan"
                ? "CreditCard"
                : type === "cash"
                  ? "Banknote"
                  : type === "wallet"
                    ? "Wallet"
                    : "Landmark",
            isArchived: false,
            isDefault: effectiveDefault,
            institution: institution.trim() || undefined,
            accountNumber: accountNumber.trim() || undefined,
            createdAt: nowIso,
            updatedAt: nowIso,
          };
          await db.accounts.add(newAccount);
        }
      });

      if (onSuccess) {
        onSuccess(
          editingId
            ? `Account "${name.trim()}" updated.`
            : `New account "${name.trim()}" created.`,
        );
      }
      resetForm();
    } catch (err: unknown) {
      console.error(err);
      setError(err instanceof Error ? err.message : "Failed to save account");
    }
  };

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={onClose}
      title="Accounts & Cards"
      subtitle="Bank balances, limits, and settlement sources"
      icon={<Landmark className="h-5 w-5" />}
      maxWidthClass="max-w-2xl"
    >
      {/* Form */}
      <form
        onSubmit={handleSave}
        className="bg-[#121318] rounded-[24px] p-4 space-y-3.5"
      >
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-[#a8c7fa]">
            {editingId ? "Edit Account" : "Add New Account"}
          </span>
          {editingId && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const acc = accounts.find((a) => a.id === editingId);
                  if (acc) handleDelete(acc);
                }}
                className="min-h-[36px] px-2.5 rounded-full text-xs text-[#f2b8b5] hover:bg-[#2d191b] flex items-center gap-1 transition-colors"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Delete</span>
              </button>
              <button
                type="button"
                onClick={resetForm}
                className="min-h-[36px] px-2.5 rounded-full text-xs text-[#9b9ea9] hover:text-[#e4e5ea]"
              >
                Cancel
              </button>
            </div>
          )}
        </div>

        {error && (
          <div
            role="alert"
            className="p-3 rounded-2xl bg-[#2d191b] border border-[#52272c] text-[#f2b8b5] text-xs flex items-center gap-2"
          >
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label
              htmlFor={`${formIdPrefix}-name`}
              className="text-xs font-medium text-[#c4c7d0] block mb-1.5"
            >
              Account Name
            </label>
            <input
              id={`${formIdPrefix}-name`}
              type="text"
              required
              placeholder="Salary, Cash..."
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full min-h-[46px] bg-[#17181e] border border-[#252730] focus:border-[#a8c7fa] rounded-2xl px-4 text-sm text-[#e4e5ea] placeholder-[#9b9ea9] focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor={`${formIdPrefix}-type`}
              className="text-xs font-medium text-[#c4c7d0] block mb-1.5"
            >
              Account Type
            </label>
            <select
              id={`${formIdPrefix}-type`}
              value={type}
              onChange={(e) => setType(e.target.value as AccountType)}
              className="w-full min-h-[46px] bg-[#17181e] border border-[#252730] focus:border-[#a8c7fa] rounded-2xl px-4 text-sm text-[#e4e5ea] focus:outline-none"
            >
              <option value="bank">Bank Account</option>
              <option value="credit_card">Credit Card (Liability)</option>
              <option value="loan">Loan Payable (Liability)</option>
              <option value="wallet">Digital Wallet</option>
              <option value="cash">Cash</option>
              <option value="investment">Investment</option>
            </select>
          </div>

          <div>
            <label
              htmlFor={`${formIdPrefix}-bal`}
              className="text-xs font-medium text-[#c4c7d0] block mb-1.5"
            >
              {isLiabilityAccount(type) ? "Current Liability (₹)" : "Balance (₹)"}
            </label>
            <input
              id={`${formIdPrefix}-bal`}
              type="number"
              inputMode="decimal"
              step="0.01"
              placeholder="0.00"
              value={balanceStr}
              onChange={(e) => setBalanceStr(e.target.value)}
              className="w-full min-h-[46px] bg-[#17181e] border border-[#252730] focus:border-[#a8c7fa] rounded-2xl px-4 text-sm text-[#e4e5ea] font-mono focus:outline-none"
            />
          </div>

          {type === "credit_card" && (
            <div>
              <label
                htmlFor={`${formIdPrefix}-limit`}
                className="text-xs font-medium text-[#c4c7d0] block mb-1.5"
              >
                Credit Limit (₹)
              </label>
              <input
                id={`${formIdPrefix}-limit`}
                type="number"
                inputMode="decimal"
                step="0.01"
                placeholder="50000"
                value={creditLimitStr}
                onChange={(e) => setCreditLimitStr(e.target.value)}
                className="w-full min-h-[46px] bg-[#17181e] border border-[#252730] focus:border-[#a8c7fa] rounded-2xl px-4 text-sm text-[#e4e5ea] font-mono focus:outline-none"
              />
            </div>
          )}

          {type === "credit_card" && (
            <>
              <div>
                <label
                  htmlFor={`${formIdPrefix}-stmt`}
                  className="text-xs font-medium text-[#c4c7d0] block mb-1.5"
                >
                  Statement Day (1-31)
                </label>
                <input
                  id={`${formIdPrefix}-stmt`}
                  type="number"
                  inputMode="numeric"
                  min="1"
                  max="31"
                  value={billingCycleDay}
                  onChange={(e) => setBillingCycleDay(e.target.value)}
                  className="w-full min-h-[46px] bg-[#17181e] border border-[#252730] focus:border-[#a8c7fa] rounded-2xl px-4 text-sm text-[#e4e5ea] focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor={`${formIdPrefix}-due`}
                  className="text-xs font-medium text-[#c4c7d0] block mb-1.5"
                >
                  Payment Due Day (1-31)
                </label>
                <input
                  id={`${formIdPrefix}-due`}
                  type="number"
                  inputMode="numeric"
                  min="1"
                  max="31"
                  value={paymentDueDay}
                  onChange={(e) => setPaymentDueDay(e.target.value)}
                  className="w-full min-h-[46px] bg-[#17181e] border border-[#252730] focus:border-[#a8c7fa] rounded-2xl px-4 text-sm text-[#e4e5ea] focus:outline-none"
                />
              </div>
            </>
          )}

          <div>
            <label
              htmlFor={`${formIdPrefix}-inst`}
              className="text-xs font-medium text-[#c4c7d0] block mb-1.5"
            >
              Institution
            </label>
            <input
              id={`${formIdPrefix}-inst`}
              type="text"
              placeholder="HDFC, SBI..."
              value={institution}
              onChange={(e) => setInstitution(e.target.value)}
              className="w-full min-h-[46px] bg-[#17181e] border border-[#252730] focus:border-[#a8c7fa] rounded-2xl px-4 text-sm text-[#e4e5ea] focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor={`${formIdPrefix}-num`}
              className="text-xs font-medium text-[#c4c7d0] block mb-1.5"
            >
              Last 4 Digits
            </label>
            <input
              id={`${formIdPrefix}-num`}
              type="text"
              placeholder="1234"
              value={accountNumber}
              onChange={(e) => setAccountNumber(e.target.value)}
              className="w-full min-h-[46px] bg-[#17181e] border border-[#252730] focus:border-[#a8c7fa] rounded-2xl px-4 text-sm text-[#e4e5ea] font-mono focus:outline-none"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          {!isLiabilityAccount(type) && type !== "investment" ? (
            <label className="flex items-center gap-2.5 cursor-pointer text-xs text-[#c4c7d0] min-h-[44px]">
              <input
                type="checkbox"
                checked={isDefault}
                onChange={(e) => setIsDefault(e.target.checked)}
                className="h-4 w-4 rounded border-[#252730] text-[#a8c7fa] bg-[#17181e]"
              />
              <span>Set as primary account (Available to Spend)</span>
            </label>
          ) : (
            <span className="text-[11px] text-[#9b9ea9]">
              Primary account applies to bank, cash &amp; wallet accounts
            </span>
          )}

          <button
            type="submit"
            className="min-h-[44px] px-5 py-2 rounded-full bg-[#a8c7fa] hover:bg-[#b8d4ff] text-[#062e6f] text-xs font-semibold flex items-center gap-1.5 transition-colors active:scale-95"
          >
            <Plus className="h-4 w-4" />
            <span>{editingId ? "Update Account" : "Save Account"}</span>
          </button>
        </div>
      </form>

      {/* Accounts List */}
      <div className="space-y-2">
        <h3 className="text-xs font-semibold text-[#9b9ea9]">
          Configured Accounts ({accounts.length})
        </h3>
        {accounts.map((acc) => (
          <div
            key={acc.id}
            className="p-3 rounded-2xl bg-[#121318] flex items-center justify-between gap-2 hover:bg-[#1e2028]/50 transition-colors"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="h-10 w-10 rounded-xl bg-[#1e2028] text-[#a8c7fa] flex items-center justify-center shrink-0">
                {acc.type === "credit_card" ? (
                  <CreditCard className="h-4 w-4" />
                ) : acc.type === "cash" ? (
                  <Banknote className="h-4 w-4" />
                ) : acc.type === "wallet" ? (
                  <Wallet className="h-4 w-4" />
                ) : (
                  <Landmark className="h-4 w-4" />
                )}
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-sm font-semibold text-[#e4e5ea] truncate">
                    {acc.name}
                  </span>
                  {acc.isDefault && (
                    <StatusBadge tone="primary" className="text-[10px]">
                      Primary
                    </StatusBadge>
                  )}
                  {acc.isArchived && (
                    <StatusBadge tone="neutral" className="text-[10px]">
                      Archived
                    </StatusBadge>
                  )}
                </div>
                <div className="text-[11px] text-[#9b9ea9] font-mono truncate">
                  {acc.institution || acc.type} · {formatINR(acc.balance)}
                </div>
              </div>
            </div>

            <div className="flex items-center shrink-0">
              {!acc.isDefault &&
                !acc.isArchived &&
                !isLiabilityAccount(acc.type) &&
                acc.type !== "investment" && (
                  <button
                    type="button"
                    onClick={async () => {
                      const nowIso = new Date().toISOString();
                      await db.transaction("rw", db.accounts, async () => {
                        await db.accounts.toCollection().modify((item) => {
                          item.isDefault = item.id === acc.id;
                          item.updatedAt = nowIso;
                        });
                      });
                      if (editingId === acc.id) setIsDefault(true);
                      if (onSuccess) {
                        onSuccess(
                          `"${acc.name}" set as primary account for Available to Spend.`,
                        );
                      }
                    }}
                    className="min-h-[44px] px-3 rounded-full text-xs font-medium text-[#a8c7fa] hover:bg-[#1a2536] transition-colors"
                    title={`Set ${acc.name} as primary account`}
                  >
                    Set Primary
                  </button>
                )}
              <button
                type="button"
                onClick={() => startEdit(acc)}
                className="h-11 w-11 rounded-full flex items-center justify-center text-[#9b9ea9] hover:text-[#e4e5ea] hover:bg-[#1e2028] transition-colors"
                title={`Edit ${acc.name}`}
                aria-label={`Edit ${acc.name}`}
              >
                <Edit2 className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={async () => {
                  await db.accounts.update(acc.id, {
                    isArchived: !acc.isArchived,
                  });
                }}
                className="h-11 w-11 rounded-full flex items-center justify-center text-[#9b9ea9] hover:text-[#e4e5ea] hover:bg-[#1e2028] transition-colors"
                title={acc.isArchived ? "Unarchive" : "Archive"}
                aria-label={
                  acc.isArchived
                    ? `Unarchive ${acc.name}`
                    : `Archive ${acc.name}`
                }
              >
                <Archive className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => handleDelete(acc)}
                className="h-11 w-11 rounded-full flex items-center justify-center text-[#9b9ea9] hover:text-[#f2b8b5] hover:bg-[#2d191b] transition-colors"
                title={`Delete ${acc.name}`}
                aria-label={`Delete ${acc.name}`}
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          </div>
        ))}
      </div>
    </BottomSheet>
  );
}
