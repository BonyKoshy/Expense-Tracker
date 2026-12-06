import { useState, useEffect, useId, useCallback, useMemo } from "react";
import {
  CreditCard,
  ArrowRightLeft,
  Users,
  ArrowDownLeft,
  ArrowUpRight,
  AlertCircle,
  CheckCircle,
  Calculator,
  ArrowRight,
  ArrowLeft,
  Delete,
} from "lucide-react";
import { BottomSheet } from "@/components/ui/BottomSheet";
import type {
  Account,
  Category,
  Subcategory,
  Person,
  Group,
  Transaction,
  TransactionType,
  SplitMode,
  TransactionSplit,
} from "@/types";
import { recordTransaction, updateTransaction } from "@/services/accountingEngine";
import { db } from "@/db";
import { formatINR } from "@/utils/formatters";
import { toLocalDateKey } from "@/utils/budgetCycle";
import { evaluateExpression, handleKeypadInput } from "@/utils/calculator";
import {
  allocateEqualSplit,
  addMoney,
  subMoney,
  roundMoney,
  validateSplitReconciliation,
} from "@/utils/money";

function buildEqualSplitMap(
  amount: number,
  participantIds: string[],
): Record<string, string> {
  const allocations = allocateEqualSplit(amount, participantIds);
  const map: Record<string, string> = {};
  for (const a of allocations) {
    map[a.participantId] = a.amount.toString();
  }
  return map;
}

function serializeLocalDate(dateKey: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey.trim());
  if (match) {
    const [, y, m, d] = match.map(Number);
    // Store at local noon so the calendar date stays invariant across timezones
    return new Date(y, m - 1, d, 12, 0, 0).toISOString();
  }
  const parsed = new Date(dateKey);
  return Number.isNaN(parsed.getTime())
    ? new Date().toISOString()
    : parsed.toISOString();
}

interface AddTransactionModalProps {
  isOpen: boolean;
  onClose: () => void;
  accounts: Account[];
  categories: Category[];
  subcategories: Subcategory[];
  people: Person[];
  groups: Group[];
  initialType?: TransactionType;
  initialPersonId?: string;
  editingTx?: Transaction | null;
  onSuccess?: (msg: string) => void;
}

export function AddTransactionModal({
  isOpen,
  onClose,
  accounts,
  categories,
  subcategories,
  people,
  groups,
  initialType,
  initialPersonId,
  editingTx,
  onSuccess,
}: AddTransactionModalProps) {
  // Two-step flow: 1. Calculator / Amount Entry -> 2. Transaction Details
  const [step, setStep] = useState<"calculator" | "details">("calculator");
  const [calcExpr, setCalcExpr] = useState("0");

  // Transaction Configuration State
  const [type, setType] = useState<TransactionType>("shared_expense");
  const [title, setTitle] = useState("");
  const [amountStr, setAmountStr] = useState("");
  const [accountId, setAccountId] = useState("");
  const [toAccountId, setToAccountId] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [subcategoryId, setSubcategoryId] = useState("");
  const [date, setDate] = useState(() => toLocalDateKey(new Date()));
  const [notes, setNotes] = useState("");
  const [tagsStr, setTagsStr] = useState("");
  const [interestAmountStr, setInterestAmountStr] = useState("");
  const [loanCounterpartyMode, setLoanCounterpartyMode] = useState<
    "account" | "person"
  >("account");

  // Shared Expense Specific State
  const [selectedGroupId, setSelectedGroupId] = useState<string>("");
  const [paidByPersonId, setPaidByPersonId] = useState<string>("user");
  const [splitMode, setSplitMode] = useState<SplitMode>("equal");
  const [selectedParticipants, setSelectedParticipants] = useState<string[]>([]);
  const [customSplits, setCustomSplits] = useState<Record<string, string>>({});
  const [settlementPersonId, setSettlementPersonId] = useState<string>("");

  const [splitInlineError, setSplitInlineError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const formId = useId();
  const idPrefix = useId();

  // Derive effective defaults dynamically so async useLiveQuery hydration never submits empty IDs
  const effectiveAccountId =
    accountId ||
    accounts.find((a) => !a.isArchived)?.id ||
    accounts[0]?.id ||
    "";
  const effectiveToAccountId =
    toAccountId ||
    accounts.find((a) => !a.isArchived && a.id !== effectiveAccountId)?.id ||
    accounts[1]?.id ||
    "";
  const effectiveCategoryId =
    categoryId ||
    categories.find((c) => c.type !== "income")?.id ||
    categories[0]?.id ||
    "";
  const effectiveSettlementPersonId = settlementPersonId || people[0]?.id || "";
  const effectiveParticipants = useMemo(
    () =>
      selectedParticipants.length > 0
        ? selectedParticipants
        : ["user", ...people.slice(0, 3).map((p) => p.id)],
    [selectedParticipants, people],
  );

  const payerPerson = people.find((p) => p.id === paidByPersonId);

  // Evaluate calculation in real-time
  const evaluatedAmount = evaluateExpression(calcExpr);
  const totalAmount = parseFloat(amountStr) || evaluatedAmount || 0;

  // Whenever modal opens, initialize for either editing or new transaction
  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    setSplitInlineError(null);

    if (editingTx) {
      setStep("details");
      const amtStr = String(editingTx.amount || 0);
      setAmountStr(amtStr);
      setCalcExpr(amtStr);
      setType(editingTx.type);
      setTitle(editingTx.title);
      setAccountId(editingTx.accountId || "");
      setToAccountId(editingTx.toAccountId || "");
      setCategoryId(editingTx.categoryId || "");
      setSubcategoryId(editingTx.subcategoryId || "");
      setDate(toLocalDateKey(editingTx.date) || toLocalDateKey(new Date()));
      setNotes(editingTx.notes || "");
      setTagsStr((editingTx.tags || []).join(", "));
      setSelectedGroupId(editingTx.groupId || "");
      setPaidByPersonId(editingTx.paidByPersonId || "user");
      setInterestAmountStr(
        editingTx.interestAmount !== undefined
          ? String(editingTx.interestAmount)
          : "",
      );
      if (
        editingTx.type === "loan_received" ||
        editingTx.type === "loan_repayment"
      ) {
        setLoanCounterpartyMode(editingTx.toAccountId ? "account" : "person");
      }

      if (
        editingTx.type === "settlement_received" ||
        editingTx.type === "settlement_paid" ||
        editingTx.type === "lent" ||
        editingTx.type === "loan_received" ||
        editingTx.type === "loan_repayment"
      ) {
        const friendId =
          editingTx.splits?.[0]?.personId ||
          (editingTx.paidByPersonId !== "user" ? editingTx.paidByPersonId : "") ||
          "";
        setSettlementPersonId(friendId);
      }

      if (editingTx.type === "shared_expense" && editingTx.splits?.length) {
        const participantIds = editingTx.splits.map((s) => s.personId);
        setSelectedParticipants(participantIds);
        const splitMap: Record<string, string> = {};
        for (const s of editingTx.splits) {
          splitMap[s.personId] = String(s.amount);
        }
        setSplitMode("exact");
        setCustomSplits(splitMap);
      }
      return;
    }

    setStep("calculator");
    setCalcExpr("0");
    setDate(toLocalDateKey(new Date()));
    setInterestAmountStr("");
    setSelectedParticipants([]);
    if (initialType) {
      setType(initialType);
    }
    if (initialPersonId) {
      setSettlementPersonId(initialPersonId);
    }
  }, [isOpen, editingTx, initialType, initialPersonId]);

  const handleClose = useCallback(() => {
    setStep("calculator");
    setCalcExpr("0");
    setTitle("");
    setAmountStr("");
    setNotes("");
    setTagsStr("");
    setInterestAmountStr("");
    setError(null);
    setSplitInlineError(null);
    onClose();
  }, [onClose]);

  const handleKeypad = useCallback((key: string) => {
    setError(null);
    setSplitInlineError(null);
    setCalcExpr((prev) => handleKeypadInput(prev, key));
  }, []);

  const goToDetailsStep = useCallback(() => {
    const finalVal = evaluateExpression(calcExpr);
    if (finalVal <= 0) {
      setError("Please enter a valid amount greater than ₹0.");
      return;
    }
    setAmountStr(finalVal.toString());
    setStep("details");
    setError(null);
    setSplitInlineError(null);

    if (type === "shared_expense" && splitMode === "exact" && effectiveParticipants.length > 0) {
      setCustomSplits(buildEqualSplitMap(finalVal, effectiveParticipants));
    }
  }, [calcExpr, type, splitMode, effectiveParticipants]);

  // Keyboard support for desktop / hardware typing when in calculator mode
  useEffect(() => {
    if (!isOpen || step !== "calculator") return;

    const handleKeyDown = (e: KeyboardEvent) => {
      // Don't intercept if an actual input is focused
      if (
        document.activeElement?.tagName === "INPUT" ||
        document.activeElement?.tagName === "TEXTAREA" ||
        document.activeElement?.tagName === "SELECT"
      ) {
        return;
      }

      if (e.key === "Escape") {
        handleClose();
        return;
      }

      if (e.key === "Enter") {
        e.preventDefault();
        goToDetailsStep();
        return;
      }

      if (e.key === "Backspace") {
        e.preventDefault();
        handleKeypad("⌫");
        return;
      }

      if (e.key === "c" || e.key === "C") {
        e.preventDefault();
        handleKeypad("C");
        return;
      }

      if (e.key === "=") {
        e.preventDefault();
        handleKeypad("=");
        return;
      }

      if (
        /^[0-9]$/.test(e.key) ||
        e.key === "." ||
        e.key === "+" ||
        e.key === "-" ||
        e.key === "*" ||
        e.key === "/"
      ) {
        e.preventDefault();
        handleKeypad(e.key);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, step, handleClose, goToDetailsStep, handleKeypad]);

  const availableSubcategories = subcategories.filter(
    (s) => s.categoryId === effectiveCategoryId,
  );

  const handleGroupChange = (grpId: string) => {
    setSelectedGroupId(grpId);
    if (!grpId) {
      setSelectedParticipants(["user", ...people.map((p) => p.id)]);
      return;
    }
    const grp = groups.find((g) => g.id === grpId);
    if (grp) {
      setSelectedParticipants(["user", ...grp.memberIds]);
    }
  };

  const toggleParticipant = (id: string) => {
    let next: string[];
    if (effectiveParticipants.includes(id)) {
      if (effectiveParticipants.length <= 1) {
        setSplitInlineError("At least one participant must be selected.");
        return;
      }
      next = effectiveParticipants.filter((p) => p !== id);
    } else {
      next = [...effectiveParticipants, id];
    }
    setSelectedParticipants(next);
    setError(null);
    setSplitInlineError(null);

    if (splitMode === "exact" && next.length > 0 && totalAmount > 0) {
      setCustomSplits(buildEqualSplitMap(totalAmount, next));
    }
  };

  const handleSplitModeChange = (mode: SplitMode) => {
    setSplitMode(mode);
    setSplitInlineError(null);
    if (mode === "exact" && effectiveParticipants.length > 0 && totalAmount > 0) {
      setCustomSplits(buildEqualSplitMap(totalAmount, effectiveParticipants));
    }
  };

  const handleCustomAmountChange = (targetId: string, val: string) => {
    const rawNum = parseFloat(val);
    const numVal = !isNaN(rawNum) && rawNum >= 0 ? roundMoney(rawNum) : 0;
    const newSplits = { ...customSplits, [targetId]: val };

    const otherParticipants = effectiveParticipants.filter((id) => id !== targetId);

    if (otherParticipants.length === 1) {
      const otherId = otherParticipants[0];
      const remaining = Math.max(0, subMoney(totalAmount, numVal));
      newSplits[otherId] = remaining > 0 ? remaining.toString() : "0";
    } else if (otherParticipants.length > 1) {
      const autoTargetId =
        targetId === "user"
          ? otherParticipants[otherParticipants.length - 1]
          : "user";

      const staticSum = otherParticipants
        .filter((id) => id !== autoTargetId)
        .reduce(
          (sum, id) =>
            addMoney(sum, Math.max(0, parseFloat(newSplits[id] || "0") || 0)),
          0,
        );

      const remaining = Math.max(
        0,
        subMoney(subMoney(totalAmount, numVal), staticSum),
      );
      newSplits[autoTargetId] = remaining > 0 ? remaining.toString() : "0";
    }

    setCustomSplits(newSplits);
    setSplitInlineError(null);
  };

  const computeSplits = (): {
    splits: TransactionSplit[];
    userShare: number;
  } => {
    const cleanTotal = roundMoney(totalAmount);
    if (paidByPersonId !== "user") {
      // Friend paid for the user: user only enters their personal share
      return {
        splits: [
          { personId: "user", amount: cleanTotal, isSettled: false },
          { personId: paidByPersonId, amount: cleanTotal, isSettled: true },
        ],
        userShare: cleanTotal,
      };
    }

    const splits: TransactionSplit[] = [];

    if (splitMode === "equal") {
      const count = effectiveParticipants.length;
      if (count === 0 || cleanTotal <= 0) return { splits: [], userShare: 0 };

      const allocations = allocateEqualSplit(cleanTotal, effectiveParticipants);
      for (const alloc of allocations) {
        splits.push({
          personId: alloc.participantId,
          amount: alloc.amount,
          isSettled: alloc.participantId === paidByPersonId,
        });
      }
    } else {
      for (const id of effectiveParticipants) {
        const val = roundMoney(parseFloat(customSplits[id] || "0") || 0);
        splits.push({
          personId: id,
          amount: val,
          isSettled: id === paidByPersonId,
        });
      }
    }

    const userSplit = splits.find((s) => s.personId === "user");
    const userShare = userSplit ? userSplit.amount : 0;
    return { splits, userShare };
  };

  const { splits: calculatedSplits, userShare: calculatedUserShare } =
    computeSplits();
  const splitsSum = calculatedSplits.reduce(
    (s, item) => addMoney(s, item.amount),
    0,
  );
  const splitRecon = validateSplitReconciliation(totalAmount, calculatedSplits);
  const splitDifference = splitRecon.difference;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSplitInlineError(null);

    const cleanAmount = roundMoney(totalAmount);
    if (!Number.isFinite(cleanAmount) || cleanAmount <= 0) {
      setError("Please enter a valid amount greater than 0.");
      return;
    }
    if (!title.trim()) {
      setError("Please provide a title or description.");
      return;
    }

    const needsAccount = !(type === "shared_expense" && paidByPersonId !== "user");
    if (needsAccount && !effectiveAccountId) {
      setError("Please select an account first.");
      return;
    }

    if (type === "shared_expense" && paidByPersonId === "user") {
      if (calculatedSplits.some((s) => s.amount < 0)) {
        setSplitInlineError("Split amounts cannot be negative.");
        return;
      }
      if (splitMode !== "equal" && !splitRecon.isValid) {
        setSplitInlineError(
          `The sum of split amounts (${formatINR(splitsSum)}) must equal the total bill (${formatINR(cleanAmount)}). Difference: ${formatINR(splitDifference)}`,
        );
        return;
      }
    }

    if (
      (type === "settlement_received" ||
        type === "settlement_paid" ||
        type === "lent" ||
        ((type === "loan_received" || type === "loan_repayment") &&
          loanCounterpartyMode === "person")) &&
      !effectiveSettlementPersonId
    ) {
      setError("Please add or select a friend first.");
      return;
    }

    if (type === "transfer" || type === "credit_card_payment") {
      if (!effectiveToAccountId) {
        setError("Please select a destination account.");
        return;
      }
      if (effectiveAccountId === effectiveToAccountId) {
        setError(
          "Source and destination accounts must be different.",
        );
        return;
      }
    }

    const parsedInterest =
      type === "loan_repayment" && interestAmountStr.trim() !== ""
        ? roundMoney(parseFloat(interestAmountStr) || 0)
        : 0;
    if (type === "loan_repayment") {
      if (parsedInterest < 0 || parsedInterest > cleanAmount) {
        setError("Interest amount must be between ₹0 and the total repayment amount.");
        return;
      }
      if (loanCounterpartyMode === "account" && !effectiveToAccountId) {
        setError("Please select the loan account being repaid.");
        return;
      }
    }
    if (type === "loan_received" && loanCounterpartyMode === "account" && !effectiveToAccountId) {
      setError("Please select the loan liability account.");
      return;
    }

    setIsSubmitting(true);

    try {
      const tags = tagsStr
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean);

      let finalPersonalExpense = 0;
      let finalSplits: TransactionSplit[] = [];

      if (type === "shared_expense") {
        if (paidByPersonId !== "user") {
          finalPersonalExpense = cleanAmount;
          finalSplits = [
            { personId: "user", amount: cleanAmount, isSettled: false },
            { personId: paidByPersonId, amount: cleanAmount, isSettled: true },
          ];
        } else {
          finalPersonalExpense = calculatedUserShare;
          finalSplits = calculatedSplits;
        }
      } else if (type === "expense" || type === "refund") {
        finalPersonalExpense = cleanAmount;
        finalSplits = [
          { personId: "user", amount: cleanAmount, isSettled: true },
        ];
      } else if (type === "loan_repayment") {
        finalPersonalExpense = parsedInterest;
        finalSplits =
          loanCounterpartyMode === "person"
            ? [{ personId: effectiveSettlementPersonId, amount: cleanAmount, isSettled: true }]
            : [{ personId: "user", amount: cleanAmount, isSettled: true }];
      } else if (type === "loan_received") {
        finalPersonalExpense = 0;
        finalSplits =
          loanCounterpartyMode === "person"
            ? [{ personId: effectiveSettlementPersonId, amount: cleanAmount, isSettled: false }]
            : [];
      } else if (type === "settlement_received" || type === "settlement_paid") {
        finalPersonalExpense = 0; // Pure debt clearance: zero income or expense
        finalSplits = [
          {
            personId: effectiveSettlementPersonId,
            amount: cleanAmount,
            isSettled: true,
          },
        ];
      } else if (type === "lent") {
        finalPersonalExpense = 0; // Lending is an asset transfer to receivables, NOT an expense
        finalSplits = [
          {
            personId: effectiveSettlementPersonId,
            amount: cleanAmount,
            isSettled: false,
          },
        ];
      }

      const usesToAccount =
        type === "transfer" ||
        type === "credit_card_payment" ||
        ((type === "loan_received" || type === "loan_repayment") &&
          loanCounterpartyMode === "account");
      const usesCategory =
        type === "expense" ||
        type === "shared_expense" ||
        type === "refund" ||
        (type === "loan_repayment" && parsedInterest > 0);

      const tx: Transaction = {
        id: editingTx
          ? editingTx.id
          : `tx_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
        type,
        title: title.trim(),
        date: serializeLocalDate(date),
        amount: cleanAmount,
        accountId: effectiveAccountId,
        toAccountId: usesToAccount ? effectiveToAccountId : undefined,
        categoryId: usesCategory ? effectiveCategoryId : undefined,
        subcategoryId: usesCategory ? subcategoryId || undefined : undefined,
        personalExpenseAmount: finalPersonalExpense,
        isShared: type === "shared_expense",
        groupId:
          type === "shared_expense" && selectedGroupId
            ? selectedGroupId
            : undefined,
        paidByPersonId:
          type === "shared_expense"
            ? paidByPersonId
            : type === "settlement_received" ||
                ((type === "loan_received" || type === "loan_repayment") &&
                  loanCounterpartyMode === "person")
              ? effectiveSettlementPersonId
              : "user",
        splits: finalSplits,
        notes: notes.trim() || undefined,
        tags: tags.length ? tags : undefined,
        interestAmount: type === "loan_repayment" ? parsedInterest : undefined,
        isRecurring: editingTx?.isRecurring,
        recurringCommitmentId: editingTx?.recurringCommitmentId,
        createdAt: editingTx?.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      if (editingTx) {
        await updateTransaction(db, editingTx, tx);
      } else {
        await recordTransaction(db, tx);
      }

      if (onSuccess) {
        const payerName = payerPerson?.name || "Friend";
        const targetFriendName =
          people.find((p) => p.id === effectiveSettlementPersonId)?.name || "Friend";
        onSuccess(
          editingTx
            ? `Transaction "${tx.title}" updated and balances reconciled.`
            : type === "shared_expense"
              ? paidByPersonId !== "user"
                ? `Shared expense logged: ${formatINR(cleanAmount)} owed to ${payerName}.`
                : `Shared expense logged: ${formatINR(cleanAmount)} total, personal share ${formatINR(finalPersonalExpense)}.`
              : type === "settlement_received"
                ? `Settlement recorded: ${formatINR(cleanAmount)} received without impacting income.`
                : type === "lent"
                  ? `Lent ${formatINR(cleanAmount)} to ${targetFriendName}. Added to receivables.`
                  : type === "refund"
                    ? `Refund recorded: ${formatINR(cleanAmount)} credited without inflating income.`
                    : type === "loan_received"
                      ? `Loan proceeds of ${formatINR(cleanAmount)} recorded as asset + liability.`
                      : type === "loan_repayment"
                        ? `Loan repayment of ${formatINR(cleanAmount)} recorded (Interest: ${formatINR(parsedInterest)}).`
                        : `Transaction "${tx.title}" recorded successfully.`,
        );
      }

      handleClose();
    } catch (err: unknown) {
      console.error(err);
      setError(
        err instanceof Error ? err.message : "Failed to record transaction",
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={handleClose}
      title={
        editingTx
          ? "Edit Transaction"
          : step === "calculator"
            ? "Enter Amount"
            : "Transaction Details"
      }
      subtitle={
        editingTx
          ? "Update details and reconcile balances"
          : step === "calculator"
            ? "Step 1 of 2 · Calculate or enter amount"
            : "Step 2 of 2 · Categorize, split, and record"
      }
      icon={<Calculator className="h-5 w-5" />}
      leadingAction={
        step === "details" ? (
          <button
            type="button"
            onClick={() => {
              setCalcExpr(amountStr || "0");
              setStep("calculator");
            }}
            className="h-11 w-11 -ml-1 rounded-full bg-[#1e2028] hover:bg-[#262934] text-[#a8c7fa] flex items-center justify-center transition-colors shrink-0"
            title="Back to Calculator"
            aria-label="Back to Calculator"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
        ) : undefined
      }
      footer={
        step === "calculator" ? (
          <button
            type="button"
            disabled={evaluatedAmount <= 0}
            onClick={goToDetailsStep}
            className={`w-full min-h-[48px] px-6 rounded-full font-semibold text-sm flex items-center justify-center gap-2 transition-transform active:scale-[0.98] ${
              evaluatedAmount > 0
                ? "bg-[#a8c7fa] hover:bg-[#b8d4ff] text-[#062e6f]"
                : "bg-[#1e2028] text-[#9b9ea9] cursor-not-allowed"
            }`}
          >
            <span>
              {evaluatedAmount > 0
                ? `Next: Add Details (${formatINR(evaluatedAmount)})`
                : "Enter an amount to continue"}
            </span>
            <ArrowRight className="h-4 w-4" />
          </button>
        ) : (
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                setCalcExpr(amountStr || "0");
                setStep("calculator");
              }}
              aria-label="Back to Calculator"
              className="min-h-[44px] min-w-[44px] px-3.5 rounded-full text-xs font-medium text-[#c4c7d0] hover:bg-[#1e2028] flex items-center justify-center gap-1.5 transition-colors"
            >
              <ArrowLeft className="h-4 w-4" />
              <span className="hidden sm:inline">Calculator</span>
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleClose}
                disabled={isSubmitting}
                className="min-h-[44px] px-4 rounded-full text-xs sm:text-sm font-medium text-[#c4c7d0] hover:bg-[#1e2028] transition-colors"
              >
                Cancel
              </button>
              <button
                type="submit"
                form={formId}
                disabled={isSubmitting}
                className="min-h-[44px] px-5 sm:px-6 rounded-full bg-[#a8c7fa] hover:bg-[#b8d4ff] active:scale-95 text-[#062e6f] text-xs sm:text-sm font-semibold transition-all flex items-center gap-1.5"
              >
                <CheckCircle className="h-4 w-4" />
                <span>
                  {isSubmitting
                    ? "Saving..."
                    : editingTx
                      ? "Save Changes"
                      : "Save"}
                </span>
              </button>
            </div>
          </div>
        )
      }
    >
      {/* STEP 1: CALCULATOR VIEW */}
      {step === "calculator" && (
        <div className="flex flex-col gap-2 sm:gap-3">
          {error && (
            <div
              role="alert"
              className="p-2.5 rounded-2xl bg-[#2d191b] border border-[#52272c] text-[#f2b8b5] text-xs flex items-center gap-2"
            >
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Quick Transaction Type Rail */}
          <div
            className="flex sm:flex-wrap items-center gap-1.5 overflow-x-auto scrollbar-none pb-0.5"
            aria-label="Transaction type"
          >
              <button
                type="button"
                onClick={() => setType("shared_expense")}
                className={`shrink-0 min-h-[44px] flex items-center gap-1.5 px-3 rounded-full text-xs font-medium border transition-colors ${
                  type === "shared_expense"
                    ? "bg-[#1a2536] text-[#d3e3fd] border-[#2b3f5e]"
                    : "bg-[#121318] text-[#c4c7d0] hover:bg-[#1e2028] border-[#252730]"
                }`}
              >
                <Users className="h-3.5 w-3.5" />
                <span>Shared Split</span>
              </button>

              <button
                type="button"
                onClick={() => setType("expense")}
                className={`shrink-0 min-h-[44px] flex items-center gap-1.5 px-3 rounded-full text-xs font-medium border transition-colors ${
                  type === "expense"
                    ? "bg-[#1a2536] text-[#d3e3fd] border-[#2b3f5e]"
                    : "bg-[#121318] text-[#c4c7d0] hover:bg-[#1e2028] border-[#252730]"
                }`}
              >
                <ArrowUpRight className="h-3.5 w-3.5" />
                <span>Expense</span>
              </button>

              <button
                type="button"
                onClick={() => setType("lent")}
                className={`shrink-0 min-h-[44px] flex items-center gap-1.5 px-3 rounded-full text-xs font-medium border transition-colors ${
                  type === "lent"
                    ? "bg-[#2b1f16] text-[#ffb787] border-[#463122]"
                    : "bg-[#121318] text-[#c4c7d0] hover:bg-[#1e2028] border-[#252730]"
                }`}
              >
                <ArrowUpRight className="h-3.5 w-3.5" />
                <span>Lent</span>
              </button>

              <button
                type="button"
                onClick={() => setType("settlement_received")}
                className={`shrink-0 min-h-[44px] flex items-center gap-1.5 px-3 rounded-full text-xs font-medium border transition-colors ${
                  type === "settlement_received"
                    ? "bg-[#14251b] text-[#a8dab5] border-[#233d2d]"
                    : "bg-[#121318] text-[#c4c7d0] hover:bg-[#1e2028] border-[#252730]"
                }`}
              >
                <ArrowDownLeft className="h-3.5 w-3.5" />
                <span>Settlement</span>
              </button>

              <button
                type="button"
                onClick={() => setType("transfer")}
                className={`shrink-0 min-h-[44px] flex items-center gap-1.5 px-3 rounded-full text-xs font-medium border transition-colors ${
                  type === "transfer"
                    ? "bg-[#1a2536] text-[#d3e3fd] border-[#2b3f5e]"
                    : "bg-[#121318] text-[#c4c7d0] hover:bg-[#1e2028] border-[#252730]"
                }`}
              >
                <ArrowRightLeft className="h-3.5 w-3.5" />
                <span>Transfer</span>
              </button>

              <button
                type="button"
                onClick={() => setType("credit_card_payment")}
                className={`shrink-0 min-h-[44px] flex items-center gap-1.5 px-3 rounded-full text-xs font-medium border transition-colors ${
                  type === "credit_card_payment"
                    ? "bg-[#1a2536] text-[#d3e3fd] border-[#2b3f5e]"
                    : "bg-[#121318] text-[#c4c7d0] hover:bg-[#1e2028] border-[#252730]"
                }`}
              >
                <CreditCard className="h-3.5 w-3.5" />
                <span>CC Bill</span>
              </button>

              <button
                type="button"
                onClick={() => setType("income")}
                className={`shrink-0 min-h-[44px] flex items-center gap-1.5 px-3 rounded-full text-xs font-medium border transition-colors ${
                  type === "income"
                    ? "bg-[#14251b] text-[#a8dab5] border-[#233d2d]"
                    : "bg-[#121318] text-[#c4c7d0] hover:bg-[#1e2028] border-[#252730]"
                }`}
              >
                <ArrowDownLeft className="h-3.5 w-3.5" />
                <span>Income</span>
              </button>
          </div>

          {/* Calculator Display Screen */}
          <div className="bg-[#121318] rounded-2xl sm:rounded-3xl px-4 py-2.5 sm:p-5 flex flex-col justify-center min-h-[64px] sm:min-h-[96px]">
            {calcExpr !== "0" &&
              (calcExpr.includes("+") ||
                calcExpr.includes("-") ||
                calcExpr.includes("×") ||
                calcExpr.includes("÷")) && (
                <div className="text-right text-xs sm:text-sm font-mono text-[#9b9ea9] truncate mb-0.5">
                  <span className="inline-flex items-center justify-end gap-1.5">
                    <span>{calcExpr}</span>
                    <span className="text-[#a8c7fa] font-bold">=</span>
                  </span>
                </div>
              )}

            <div className="flex items-baseline justify-end gap-1.5 overflow-x-auto scrollbar-none">
              <span className="text-2xl sm:text-3xl font-bold font-mono text-[#a8c7fa] select-none">
                ₹
              </span>
              <span
                className={`text-3xl sm:text-4xl font-bold font-mono tracking-tight leading-none ${
                  evaluatedAmount > 0 ? "text-[#e4e5ea]" : "text-[#9b9ea9]"
                }`}
              >
                {evaluatedAmount > 0
                  ? evaluatedAmount.toLocaleString("en-IN", {
                      minimumFractionDigits: calcExpr.includes(".") ? 2 : 0,
                      maximumFractionDigits: 2,
                    })
                  : "0"}
              </span>
            </div>
          </div>

          {/* Tactile Material 3 Keypad Grid (fits completely above fold at 320x568) */}
          <div className="grid grid-cols-4 gap-1.5 sm:gap-2 select-none">
            <button
              type="button"
              onClick={() => handleKeypad("C")}
              aria-label="Clear"
              className="h-11 sm:h-14 rounded-2xl bg-[#2d191b] hover:bg-[#3d2427] active:scale-95 text-[#f2b8b5] font-bold text-base sm:text-lg flex items-center justify-center transition-transform"
            >
              C
            </button>
            <button
              type="button"
              onClick={() => handleKeypad("÷")}
              aria-label="Divide"
              className="h-11 sm:h-14 rounded-2xl bg-[#1a2536] hover:bg-[#22334a] active:scale-95 text-[#a8c7fa] font-bold text-lg sm:text-xl flex items-center justify-center transition-transform"
            >
              ÷
            </button>
            <button
              type="button"
              onClick={() => handleKeypad("×")}
              aria-label="Multiply"
              className="h-11 sm:h-14 rounded-2xl bg-[#1a2536] hover:bg-[#22334a] active:scale-95 text-[#a8c7fa] font-bold text-lg sm:text-xl flex items-center justify-center transition-transform"
            >
              ×
            </button>
            <button
              type="button"
              onClick={() => handleKeypad("⌫")}
              aria-label="Backspace"
              className="h-11 sm:h-14 rounded-2xl bg-[#1e2028] hover:bg-[#262934] active:scale-95 text-[#c4c7d0] flex items-center justify-center transition-transform"
            >
              <Delete className="h-5 w-5" />
            </button>

            {["7", "8", "9"].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => handleKeypad(d)}
                className="h-11 sm:h-14 rounded-2xl bg-[#1e2028] hover:bg-[#262934] active:scale-95 text-[#e4e5ea] font-semibold text-lg sm:text-xl flex items-center justify-center transition-transform"
              >
                {d}
              </button>
            ))}
            <button
              type="button"
              onClick={() => handleKeypad("-")}
              aria-label="Subtract"
              className="h-11 sm:h-14 rounded-2xl bg-[#1a2536] hover:bg-[#22334a] active:scale-95 text-[#a8c7fa] font-bold text-lg sm:text-xl flex items-center justify-center transition-transform"
            >
              −
            </button>

            {["4", "5", "6"].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => handleKeypad(d)}
                className="h-11 sm:h-14 rounded-2xl bg-[#1e2028] hover:bg-[#262934] active:scale-95 text-[#e4e5ea] font-semibold text-lg sm:text-xl flex items-center justify-center transition-transform"
              >
                {d}
              </button>
            ))}
            <button
              type="button"
              onClick={() => handleKeypad("+")}
              aria-label="Add"
              className="h-11 sm:h-14 rounded-2xl bg-[#1a2536] hover:bg-[#22334a] active:scale-95 text-[#a8c7fa] font-bold text-lg sm:text-xl flex items-center justify-center transition-transform"
            >
              +
            </button>

            {["1", "2", "3"].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => handleKeypad(d)}
                className="h-11 sm:h-14 rounded-2xl bg-[#1e2028] hover:bg-[#262934] active:scale-95 text-[#e4e5ea] font-semibold text-lg sm:text-xl flex items-center justify-center transition-transform"
              >
                {d}
              </button>
            ))}
            <button
              type="button"
              onClick={() => handleKeypad(".")}
              aria-label="Decimal point"
              className="h-11 sm:h-14 rounded-2xl bg-[#1e2028] hover:bg-[#262934] active:scale-95 text-[#e4e5ea] font-bold text-lg sm:text-xl flex items-center justify-center transition-transform"
            >
              .
            </button>

            <button
              type="button"
              onClick={() => handleKeypad("00")}
              className="h-11 sm:h-14 rounded-2xl bg-[#1e2028] hover:bg-[#262934] active:scale-95 text-[#e4e5ea] font-semibold text-base sm:text-lg flex items-center justify-center transition-transform"
            >
              00
            </button>
            <button
              type="button"
              onClick={() => handleKeypad("0")}
              className="h-11 sm:h-14 rounded-2xl bg-[#1e2028] hover:bg-[#262934] active:scale-95 text-[#e4e5ea] font-semibold text-lg sm:text-xl flex items-center justify-center transition-transform"
            >
              0
            </button>
            <button
              type="button"
              onClick={() => handleKeypad("=")}
              aria-label="Equals"
              className="col-span-2 h-11 sm:h-14 rounded-2xl bg-[#a8c7fa] hover:bg-[#b8d4ff] active:scale-95 text-[#062e6f] font-bold text-lg sm:text-xl flex items-center justify-center transition-transform"
            >
              =
            </button>
          </div>
        </div>
      )}

      {/* STEP 2: TRANSACTION DETAILS VIEW */}
      {step === "details" && (
        <form id={formId} onSubmit={handleSubmit} className="space-y-4">
          {error && (
            <div
              role="alert"
              className="p-3 rounded-2xl bg-[#2d191b] border border-[#52272c] text-[#f2b8b5] text-xs flex items-center gap-2"
            >
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Calculated Amount Summary */}
          <div className="bg-[#121318] rounded-2xl p-3.5 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#9b9ea9]">
                {type === "shared_expense" && paidByPersonId !== "user"
                  ? "Your Share (Amount You Owe)"
                  : "Transaction Amount"}
              </div>
              <div className="text-xl sm:text-2xl font-bold font-mono text-[#a8c7fa] mt-0.5 truncate">
                {formatINR(totalAmount)}
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setCalcExpr(amountStr || "0");
                setStep("calculator");
              }}
              className="min-h-[44px] px-3.5 rounded-full bg-[#1e2028] hover:bg-[#262934] active:scale-95 text-[#e4e5ea] text-xs font-medium flex items-center gap-1.5 transition-colors shrink-0"
            >
              <Calculator className="h-4 w-4 text-[#a8c7fa]" />
              <span>Recalculate</span>
            </button>
          </div>

          {/* Transaction Type Chips */}
          <div>
            <span className="text-xs font-medium text-[#c4c7d0] block mb-2">
              Transaction Type
            </span>
            <div className="flex flex-wrap gap-1.5">
              {[
                { id: "shared_expense" as TransactionType, label: "Shared Split", icon: <Users className="h-3.5 w-3.5" />, active: "bg-[#1a2536] text-[#d3e3fd] border-[#2b3f5e]" },
                { id: "expense" as TransactionType, label: "Personal Expense", icon: <ArrowUpRight className="h-3.5 w-3.5" />, active: "bg-[#1a2536] text-[#d3e3fd] border-[#2b3f5e]" },
                { id: "lent" as TransactionType, label: "Lent Money", icon: <ArrowUpRight className="h-3.5 w-3.5" />, active: "bg-[#2b1f16] text-[#ffb787] border-[#463122]" },
                { id: "settlement_received" as TransactionType, label: "Settlement Received", icon: <ArrowDownLeft className="h-3.5 w-3.5" />, active: "bg-[#14251b] text-[#a8dab5] border-[#233d2d]" },
                { id: "settlement_paid" as TransactionType, label: "Settlement Paid", icon: <ArrowRightLeft className="h-3.5 w-3.5" />, active: "bg-[#2b1f16] text-[#ffb787] border-[#463122]" },
                { id: "transfer" as TransactionType, label: "Transfer", icon: <ArrowRightLeft className="h-3.5 w-3.5" />, active: "bg-[#1a2536] text-[#d3e3fd] border-[#2b3f5e]" },
                { id: "credit_card_payment" as TransactionType, label: "CC Payment", icon: <CreditCard className="h-3.5 w-3.5" />, active: "bg-[#1a2536] text-[#d3e3fd] border-[#2b3f5e]" },
                { id: "refund" as TransactionType, label: "Refund", icon: <ArrowDownLeft className="h-3.5 w-3.5" />, active: "bg-[#14251b] text-[#a8dab5] border-[#233d2d]" },
                { id: "loan_received" as TransactionType, label: "Loan In", icon: <ArrowDownLeft className="h-3.5 w-3.5" />, active: "bg-[#1a2536] text-[#d3e3fd] border-[#2b3f5e]" },
                { id: "loan_repayment" as TransactionType, label: "Loan Pay", icon: <ArrowUpRight className="h-3.5 w-3.5" />, active: "bg-[#2b1f16] text-[#ffb787] border-[#463122]" },
                { id: "income" as TransactionType, label: "Income", icon: <ArrowDownLeft className="h-3.5 w-3.5" />, active: "bg-[#14251b] text-[#a8dab5] border-[#233d2d]" },
              ].map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setType(item.id)}
                  className={`min-h-[40px] flex items-center gap-1.5 px-3 rounded-full text-xs font-medium border transition-colors ${
                    type === item.id
                      ? item.active
                      : "bg-[#121318] text-[#c4c7d0] hover:bg-[#1e2028] border-[#252730]"
                  }`}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Description & Amount */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label
                htmlFor={`${idPrefix}-title`}
                className="text-xs font-medium text-[#c4c7d0] block mb-1.5"
              >
                Description
              </label>
              <input
                id={`${idPrefix}-title`}
                type="text"
                autoFocus
                required
                placeholder={
                  type === "shared_expense"
                    ? "Groceries, dinner..."
                    : type === "lent"
                      ? "Money lent, cash loan..."
                      : type === "settlement_received" ||
                          type === "settlement_paid"
                        ? "GPay repayment..."
                        : type === "transfer"
                          ? "Transfer..."
                          : "Coffee, lunch..."
                }
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full min-h-[48px] bg-[#121318] border border-[#252730] focus:border-[#a8c7fa] rounded-2xl px-4 text-sm text-[#e4e5ea] placeholder-[#9b9ea9] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor={`${idPrefix}-amount`}
                className="text-xs font-medium text-[#c4c7d0] block mb-1.5"
              >
                {type === "shared_expense" && paidByPersonId !== "user"
                  ? `Your Share (${payerPerson?.name || "Owed"}) (₹)`
                  : "Amount (₹)"}
              </label>
              <input
                id={`${idPrefix}-amount`}
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0.01"
                required
                placeholder="0.00"
                value={amountStr}
                onChange={(e) => {
                  setAmountStr(e.target.value);
                  setCalcExpr(e.target.value);
                  setSplitInlineError(null);
                }}
                className="w-full min-h-[48px] bg-[#121318] border border-[#252730] focus:border-[#a8c7fa] rounded-2xl px-4 text-sm text-[#e4e5ea] font-mono placeholder-[#9b9ea9] focus:outline-none"
              />
            </div>
          </div>

          {/* Accounts, Categories & Date */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {type === "shared_expense" && paidByPersonId !== "user" ? (
              <div>
                <span className="text-xs font-medium text-[#c4c7d0] block mb-1.5">
                  Payment Covered By
                </span>
                <div className="w-full min-h-[48px] bg-[#121318] border border-[#252730] rounded-2xl px-4 text-sm text-[#e4e5ea] flex items-center justify-between">
                  <span className="font-medium text-[#a8c7fa]">
                    {payerPerson?.name || "Friend"} paid
                  </span>
                  <span className="text-xs text-[#9b9ea9]">No bank debit</span>
                </div>
              </div>
            ) : (
              <div>
                <label
                  htmlFor={`${idPrefix}-account`}
                  className="text-xs font-medium text-[#c4c7d0] block mb-1.5"
                >
                  {type === "settlement_received" || type === "refund" || type === "loan_received" || type === "income"
                    ? "Deposit into"
                    : type === "transfer" || type === "credit_card_payment"
                      ? "From Account"
                      : "Paid from"}
                </label>
                <select
                  id={`${idPrefix}-account`}
                  value={effectiveAccountId}
                  onChange={(e) => setAccountId(e.target.value)}
                  className="w-full min-h-[48px] bg-[#121318] border border-[#252730] focus:border-[#a8c7fa] rounded-2xl px-4 text-sm text-[#e4e5ea] focus:outline-none"
                >
                  {accounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.name} ({formatINR(acc.balance)})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {(type === "loan_received" || type === "loan_repayment") && (
              <div>
                <label
                  htmlFor={`${idPrefix}-loan-mode`}
                  className="text-xs font-medium text-[#c4c7d0] block mb-1.5"
                >
                  Lender / Loan Source
                </label>
                <select
                  id={`${idPrefix}-loan-mode`}
                  value={loanCounterpartyMode}
                  onChange={(e) =>
                    setLoanCounterpartyMode(e.target.value as "account" | "person")
                  }
                  className="w-full min-h-[48px] bg-[#121318] border border-[#252730] focus:border-[#a8c7fa] rounded-2xl px-4 text-sm text-[#e4e5ea] focus:outline-none"
                >
                  <option value="account">Loan Account (Bank / EMI)</option>
                  <option value="person">Friend (Personal Payable)</option>
                </select>
              </div>
            )}

            {(type === "transfer" ||
              type === "credit_card_payment" ||
              ((type === "loan_received" || type === "loan_repayment") &&
                loanCounterpartyMode === "account")) && (
              <div>
                <label
                  htmlFor={`${idPrefix}-to-account`}
                  className="text-xs font-medium text-[#c4c7d0] block mb-1.5"
                >
                  {type === "loan_received" || type === "loan_repayment"
                    ? "Loan Account"
                    : "To Account"}
                </label>
                <select
                  id={`${idPrefix}-to-account`}
                  value={effectiveToAccountId}
                  onChange={(e) => setToAccountId(e.target.value)}
                  className="w-full min-h-[48px] bg-[#121318] border border-[#252730] focus:border-[#a8c7fa] rounded-2xl px-4 text-sm text-[#e4e5ea] focus:outline-none"
                >
                  {accounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.name} ({formatINR(acc.balance)})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {type === "loan_repayment" && (
              <div>
                <label
                  htmlFor={`${idPrefix}-interest`}
                  className="text-xs font-medium text-[#c4c7d0] block mb-1.5"
                >
                  Interest Portion (₹, booked as expense)
                </label>
                <input
                  id={`${idPrefix}-interest`}
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  min="0"
                  placeholder="0.00"
                  value={interestAmountStr}
                  onChange={(e) => setInterestAmountStr(e.target.value)}
                  className="w-full min-h-[48px] bg-[#121318] border border-[#252730] focus:border-[#a8c7fa] rounded-2xl px-4 text-sm text-[#e4e5ea] font-mono placeholder-[#9b9ea9] focus:outline-none"
                />
              </div>
            )}

            {(type === "expense" ||
              type === "shared_expense" ||
              type === "refund" ||
              type === "loan_repayment") && (
              <div>
                <label
                  htmlFor={`${idPrefix}-category`}
                  className="text-xs font-medium text-[#c4c7d0] block mb-1.5"
                >
                  Category
                </label>
                <select
                  id={`${idPrefix}-category`}
                  value={effectiveCategoryId}
                  onChange={(e) => {
                    setCategoryId(e.target.value);
                    setSubcategoryId("");
                  }}
                  className="w-full min-h-[48px] bg-[#121318] border border-[#252730] focus:border-[#a8c7fa] rounded-2xl px-4 text-sm text-[#e4e5ea] focus:outline-none"
                >
                  {categories
                    .filter((c) => c.type !== "income" || c.id === effectiveCategoryId)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                </select>
              </div>
            )}

            {(type === "expense" || type === "shared_expense" || type === "refund") &&
              availableSubcategories.length > 0 && (
                <div>
                  <label
                    htmlFor={`${idPrefix}-subcategory`}
                    className="text-xs font-medium text-[#c4c7d0] block mb-1.5"
                  >
                    Subcategory
                  </label>
                  <select
                    id={`${idPrefix}-subcategory`}
                    value={subcategoryId}
                    onChange={(e) => setSubcategoryId(e.target.value)}
                    className="w-full min-h-[48px] bg-[#121318] border border-[#252730] focus:border-[#a8c7fa] rounded-2xl px-4 text-sm text-[#e4e5ea] focus:outline-none"
                  >
                    <option value="">-- General --</option>
                    {availableSubcategories.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

            {(type === "settlement_received" ||
              type === "settlement_paid" ||
              type === "lent" ||
              ((type === "loan_received" || type === "loan_repayment") &&
                loanCounterpartyMode === "person")) && (
              <div>
                <label
                  htmlFor={`${idPrefix}-person`}
                  className="text-xs font-medium text-[#c4c7d0] block mb-1.5"
                >
                  {type === "settlement_received"
                    ? "Friend Repaying"
                    : type === "lent"
                      ? "Lent To (Friend)"
                      : "Friend You Are Repaying"}
                </label>
                <select
                  id={`${idPrefix}-person`}
                  value={effectiveSettlementPersonId}
                  onChange={(e) => setSettlementPersonId(e.target.value)}
                  className="w-full min-h-[48px] bg-[#121318] border border-[#252730] focus:border-[#a8c7fa] rounded-2xl px-4 text-sm text-[#e4e5ea] focus:outline-none"
                >
                  {people.length === 0 && (
                    <option value="">No friends added yet</option>
                  )}
                  {people.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} (
                      {p.netBalance > 0
                        ? `Owes ₹${p.netBalance}`
                        : p.netBalance < 0
                          ? `You owe ₹${Math.abs(p.netBalance)}`
                          : "Settled ₹0"}
                      )
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label
                htmlFor={`${idPrefix}-date`}
                className="text-xs font-medium text-[#c4c7d0] block mb-1.5"
              >
                Date
              </label>
              <input
                id={`${idPrefix}-date`}
                type="date"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full min-h-[48px] bg-[#121318] border border-[#252730] focus:border-[#a8c7fa] rounded-2xl px-4 text-sm text-[#e4e5ea] focus:outline-none"
              />
            </div>
          </div>

            {/* SHARED EXPENSE SPLIT CONFIGURATION */}
            {type === "shared_expense" && (
              <div className="bg-[#121318] rounded-[24px] p-4 space-y-3.5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[#252730] pb-2.5">
                  <div className="flex items-center gap-2">
                    <Users className="h-4 w-4 text-[#ffb787]" />
                    <span className="text-xs font-semibold text-[#e4e5ea]">
                      Split Options
                    </span>
                  </div>

                  {paidByPersonId === "user" && (
                    <div className="flex items-center gap-2">
                      <label
                        htmlFor={`${idPrefix}-group`}
                        className="text-xs text-[#9b9ea9]"
                      >
                        Group:
                      </label>
                      <select
                        id={`${idPrefix}-group`}
                        value={selectedGroupId}
                        onChange={(e) => handleGroupChange(e.target.value)}
                        className="min-h-[40px] bg-[#17181e] border border-[#252730] rounded-xl px-3 text-xs text-[#e4e5ea] focus:outline-none focus:border-[#a8c7fa]"
                      >
                        <option value="">No Group (Ad-hoc)</option>
                        {groups.map((g) => (
                          <option key={g.id} value={g.id}>
                            {g.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>

                {/* Payer and Split Mode */}
                <div
                  className={`grid grid-cols-1 ${paidByPersonId === "user" ? "sm:grid-cols-2" : ""} gap-3`}
                >
                  <div>
                    <label
                      htmlFor={`${idPrefix}-payer`}
                      className="text-xs font-medium text-[#c4c7d0] block mb-1.5"
                    >
                      Who Paid?
                    </label>
                    <select
                      id={`${idPrefix}-payer`}
                      value={paidByPersonId}
                      onChange={(e) => {
                        setPaidByPersonId(e.target.value);
                        setSplitInlineError(null);
                      }}
                      className="w-full min-h-[44px] bg-[#17181e] border border-[#252730] rounded-2xl px-3.5 text-xs text-[#e4e5ea] focus:outline-none focus:border-[#a8c7fa]"
                    >
                      <option value="user">Me (I swiped the bill)</option>
                      {people.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} (Friend paid for me)
                        </option>
                      ))}
                    </select>
                  </div>

                  {paidByPersonId === "user" && (
                    <div>
                      <span className="text-xs font-medium text-[#c4c7d0] block mb-1.5">
                        Split Type
                      </span>
                      <div className="flex rounded-2xl bg-[#17181e] p-1 border border-[#252730]">
                        <button
                          type="button"
                          onClick={() => handleSplitModeChange("equal")}
                          className={`flex-1 min-h-[36px] text-xs font-medium rounded-xl transition-colors ${
                            splitMode === "equal"
                              ? "bg-[#1a2536] text-[#d3e3fd]"
                              : "text-[#9b9ea9] hover:text-[#e4e5ea]"
                          }`}
                        >
                          Equal
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSplitModeChange("exact")}
                          className={`flex-1 min-h-[36px] text-xs font-medium rounded-xl transition-colors ${
                            splitMode === "exact"
                              ? "bg-[#1a2536] text-[#d3e3fd]"
                              : "text-[#9b9ea9] hover:text-[#e4e5ea]"
                          }`}
                        >
                          Exact (₹)
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* Friend Paid Info Card: No need to enter total bill or split with others! */}
                {paidByPersonId !== "user" ? (
                  <div className="bg-[#1a2536]/40 border border-[#263750] rounded-2xl p-4 space-y-2.5">
                    <div className="flex items-center gap-2 text-xs font-semibold text-[#a8c7fa]">
                      <CheckCircle className="h-4 w-4 text-[#a8c7fa]" />
                      <span>Simplified: Entering Your Share Only</span>
                    </div>
                    <p className="text-xs text-[#c4c6cf] leading-relaxed">
                      Since{" "}
                      <strong className="text-[#e2e2e7]">
                        {payerPerson?.name || "Friend"}
                      </strong>{" "}
                      paid this bill, you only need to enter your personal share.
                      There is no need to enter or divide the full bill among
                      everyone else.
                    </p>
                    <div className="bg-[#111216] border border-[#23252c] rounded-xl p-3 flex items-center justify-between">
                      <div>
                        <div className="text-[11px] text-[#90929d]">
                          Amount You Owe {payerPerson?.name || "Friend"}:
                        </div>
                        <div className="text-base font-bold text-[#ffb77c] font-mono">
                          {formatINR(totalAmount)}
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="text-[11px] text-[#90929d]">
                          Bank Account:
                        </div>
                        <div className="text-xs font-medium text-[#a8c7fa]">
                          Untouched (₹0 debited)
                        </div>
                      </div>
                    </div>
                  </div>
                ) : (
                  <>
                    {/* Participants */}
                    <div className="space-y-2">
                      <ParticipantRow
                        id="user"
                        name="My Personal Share"
                        avatar="👤"
                        isSelected={effectiveParticipants.includes("user")}
                        onToggle={() => toggleParticipant("user")}
                        isSplitModeExact={splitMode === "exact"}
                        shareAmount={
                          splitMode === "equal"
                            ? calculatedUserShare
                            : parseFloat(customSplits["user"] || "0")
                        }
                        customValue={customSplits["user"]}
                        onCustomAmountChange={(val) =>
                          handleCustomAmountChange("user", val)
                        }
                      />

                      {people.map((p) => {
                        const isSelected = effectiveParticipants.includes(p.id);
                        const friendShare =
                          splitMode === "equal"
                            ? calculatedSplits.find((s) => s.personId === p.id)
                                ?.amount || 0
                            : parseFloat(customSplits[p.id] || "0");

                        return (
                          <ParticipantRow
                            key={p.id}
                            id={p.id}
                            name={p.name}
                            avatar={p.avatar || "👤"}
                            isSelected={isSelected}
                            onToggle={() => toggleParticipant(p.id)}
                            isSplitModeExact={splitMode === "exact"}
                            shareAmount={friendShare}
                            customValue={customSplits[p.id]}
                            onCustomAmountChange={(val) =>
                              handleCustomAmountChange(p.id, val)
                            }
                          />
                        );
                      })}
                    </div>

                    {/* Summary */}
                    <div className="bg-[#111216] border border-[#1a1c22] rounded-2xl p-3 flex items-center justify-between text-xs">
                      <div>
                        <div className="text-[#90929d]">Personal Share:</div>
                        <div className="text-sm font-semibold text-[#a8dab5] font-mono">
                          {formatINR(calculatedUserShare)}
                        </div>
                      </div>

                      <div className="text-right">
                        <div className="text-[#90929d]">Friend Receivables:</div>
                        <div className="text-sm font-semibold text-[#ffb77c] font-mono">
                          {formatINR(subMoney(totalAmount, calculatedUserShare))}
                        </div>
                      </div>
                    </div>

            {/* Inline Warning & Auto-balance Button */}
                    {splitMode === "exact" &&
                      (!splitRecon.isValid || splitInlineError) && (
                        <div className="p-3 rounded-2xl bg-[#2b1b1d] border border-[#48282b] text-[#f2b8b5] text-xs flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 animate-in fade-in duration-200">
                          <div className="flex items-center gap-2">
                            <AlertCircle className="h-4 w-4 shrink-0 text-[#f2b8b5]" />
                            <span>
                              {splitInlineError ||
                                `Split difference: ${formatINR(splitDifference)} (Bill: ${formatINR(totalAmount)})`}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              const currentVal = roundMoney(
                                parseFloat(customSplits["user"] || "0") || 0,
                              );
                              const adjusted = Math.max(
                                0,
                                addMoney(currentVal, splitDifference),
                              );
                              setCustomSplits({
                                ...customSplits,
                                user: adjusted.toString(),
                              });
                              setSplitInlineError(null);
                            }}
                            className="px-2.5 py-1 rounded-lg bg-[#3d2427] hover:bg-[#4d2d31] text-[#f2b8b5] font-medium text-[11px] transition-colors self-end sm:self-auto shrink-0"
                          >
                            Auto-balance to My Share
                          </button>
                        </div>
                      )}
                  </>
                )}
              </div>
            )}

            {/* Settlement Clarification */}
            {type === "settlement_received" && (
              <div className="p-3.5 rounded-2xl bg-[#15241b] border border-[#22382a] text-[#a8dab5] text-xs flex items-start gap-2.5">
                <CheckCircle className="h-4 w-4 shrink-0 text-[#a8dab5] mt-0.5" />
                <div>
                  <strong>Asset Transfer (Zero Income):</strong> Liquid account
                  balance increases and friend debt reduces. No artificial
                  income is created.
                </div>
              </div>
            )}

            {type === "settlement_paid" && (
              <div className="p-3.5 rounded-2xl bg-[#3b2d18] border border-[#5a4220] text-[#ffb77c] text-xs flex items-start gap-2.5">
                <CheckCircle className="h-4 w-4 shrink-0 text-[#ffb77c] mt-0.5" />
                <div>
                  <strong>Debt Repayment (Zero Expense):</strong> Outflow
                  settles payable balance to the friend without inflating your
                  expense budgets.
                </div>
              </div>
            )}

            {/* Notes & Tags */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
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
                  className="w-full min-h-[46px] bg-[#121318] border border-[#252730] focus:border-[#a8c7fa] rounded-2xl px-4 text-sm text-[#e4e5ea] placeholder-[#9b9ea9] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor={`${idPrefix}-tags`}
                  className="text-xs font-medium text-[#c4c7d0] block mb-1.5"
                >
                  Tags
                </label>
                <input
                  id={`${idPrefix}-tags`}
                  type="text"
                  placeholder="food, travel"
                  value={tagsStr}
                  onChange={(e) => setTagsStr(e.target.value)}
                  className="w-full min-h-[46px] bg-[#121318] border border-[#252730] focus:border-[#a8c7fa] rounded-2xl px-4 text-sm text-[#e4e5ea] placeholder-[#9b9ea9] focus:outline-none"
                />
              </div>
            </div>
          </form>
        )}
    </BottomSheet>
  );
}

interface ParticipantRowProps {
  id: string;
  name: string;
  avatar: string;
  isSelected: boolean;
  onToggle: () => void;
  isSplitModeExact: boolean;
  shareAmount: number;
  customValue?: string;
  onCustomAmountChange: (val: string) => void;
}

function ParticipantRow({
  name,
  avatar,
  isSelected,
  onToggle,
  isSplitModeExact,
  shareAmount,
  customValue,
  onCustomAmountChange,
}: ParticipantRowProps) {
  const inputId = useId();

  return (
    <div
      className={`p-3 rounded-2xl border flex items-center justify-between gap-3 min-h-[52px] transition-colors ${
        isSelected
          ? "bg-[#17181e] border-[#252730] text-[#e4e5ea]"
          : "bg-[#121318] border-transparent text-[#9b9ea9]"
      }`}
    >
      <label
        htmlFor={inputId}
        className="flex items-center gap-3 cursor-pointer flex-1 min-w-0 min-h-[40px]"
      >
        <input
          type="checkbox"
          id={inputId}
          checked={isSelected}
          onChange={onToggle}
          className="rounded-lg border-[#252730] text-[#a8c7fa] bg-[#121318] h-5 w-5 cursor-pointer shrink-0"
        />
        <span className="text-lg select-none shrink-0">{avatar}</span>
        <span className="text-sm font-medium select-none truncate">
          {name}
        </span>
      </label>

      <div className="shrink-0">
        {isSelected ? (
          isSplitModeExact ? (
            <input
              type="number"
              inputMode="decimal"
              step="0.01"
              min="0"
              placeholder="0.00"
              aria-label={`${name} split amount`}
              value={customValue !== undefined ? customValue : (shareAmount || "")}
              onChange={(e) => onCustomAmountChange(e.target.value)}
              className="w-28 min-h-[44px] bg-[#121318] border border-[#252730] rounded-xl px-3 text-sm text-right text-[#e4e5ea] font-mono focus:outline-none focus:border-[#a8c7fa]"
            />
          ) : (
            <span className="text-sm font-bold text-[#ffb787] font-mono">
              {formatINR(shareAmount)}
            </span>
          )
        ) : (
          <span className="text-xs text-[#9b9ea9] font-mono">Excluded</span>
        )}
      </div>
    </div>
  );
}
