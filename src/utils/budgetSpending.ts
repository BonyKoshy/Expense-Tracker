import type { Account, Subcategory, Transaction } from "@/types";
import { toLocalDateKey } from "@/utils/budgetCycle";
import { addMoney, subMoney, roundMoney } from "@/utils/money";

export interface BudgetSpendingParams {
  transactions: Transaction[];
  accounts: Account[];
  subcategories: Subcategory[];
  teaSubcategory?: Subcategory;
  dateMatches: (txDateKey: string) => boolean;
}

export interface BudgetSpendingSummary {
  map: Map<string, number>;
  subMap: Map<string, number>;
  totalMonthSpend: number;
  teaSpend: number;
  teaCount: number;
}

/**
 * Aggregates personal spending per category/subcategory for the selected cycle
 * or calendar month. Uses integer-paise arithmetic via money.ts.
 * Tracks confirmed RD / investment contributions under `cat_investments`
 * without counting them against daily living-expense consumption, and reduces
 * category/total spend for merchant refunds and reversals.
 */
export function aggregateBudgetSpending({
  transactions,
  accounts,
  subcategories,
  teaSubcategory,
  dateMatches,
}: BudgetSpendingParams): BudgetSpendingSummary {
  const map = new Map<string, number>();
  const subMap = new Map<string, number>();

  const investmentAccountIds = new Set(
    accounts
      .filter((a) => !a.isArchived && a.type === "investment")
      .map((a) => a.id),
  );
  const investmentSubcategories = subcategories.filter(
    (s) => s.categoryId === "cat_investments",
  );

  let totalMonthSpend = 0;
  let teaSpend = 0;
  let teaCount = 0;

  const isTeaTransaction = (tx: Transaction): boolean => {
    const titleLower = tx.title.toLowerCase();
    const notesLower = (tx.notes || "").toLowerCase();
    return Boolean(
      (teaSubcategory && tx.subcategoryId === teaSubcategory.id) ||
        tx.subcategoryId === "sub_tea" ||
        titleLower.includes("tea") ||
        titleLower.includes("chai") ||
        notesLower.includes("tea") ||
        notesLower.includes("chai"),
    );
  };

  for (const tx of transactions) {
    const txDateKey = toLocalDateKey(tx.date);
    if (!txDateKey || !dateMatches(txDateKey)) {
      continue;
    }

    if (tx.type === "expense" || tx.type === "shared_expense") {
      const personalShare = roundMoney(
        tx.type === "expense"
          ? (tx.personalExpenseAmount ?? tx.amount ?? 0)
          : (tx.personalExpenseAmount || 0),
      );

      if (personalShare > 0) {
        if (tx.isRecurring && tx.categoryId === "cat_investments") {
          map.set(
            "cat_investments",
            addMoney(map.get("cat_investments") || 0, personalShare),
          );
          if (tx.subcategoryId) {
            subMap.set(
              tx.subcategoryId,
              addMoney(subMap.get(tx.subcategoryId) || 0, personalShare),
            );
          }
          continue;
        }

        totalMonthSpend = addMoney(totalMonthSpend, personalShare);
        if (tx.categoryId) {
          map.set(
            tx.categoryId,
            addMoney(map.get(tx.categoryId) || 0, personalShare),
          );
        }
        if (tx.subcategoryId) {
          subMap.set(
            tx.subcategoryId,
            addMoney(subMap.get(tx.subcategoryId) || 0, personalShare),
          );
        }

        if (isTeaTransaction(tx)) {
          teaSpend = addMoney(teaSpend, personalShare);
          teaCount += 1;
        }
        continue;
      }

      // Expense with personalExpenseAmount === 0 explicitly categorized under investments
      if (
        tx.type === "expense" &&
        tx.categoryId === "cat_investments" &&
        (tx.amount || 0) > 0
      ) {
        const amt = roundMoney(tx.amount);
        map.set("cat_investments", addMoney(map.get("cat_investments") || 0, amt));
        if (tx.subcategoryId) {
          subMap.set(
            tx.subcategoryId,
            addMoney(subMap.get(tx.subcategoryId) || 0, amt),
          );
        }
      }
      continue;
    }

    if (tx.type === "refund") {
      const refundShare = roundMoney(tx.personalExpenseAmount ?? tx.amount ?? 0);
      if (
        refundShare > 0 &&
        !(tx.isRecurring && tx.categoryId === "cat_investments")
      ) {
        totalMonthSpend = subMoney(totalMonthSpend, refundShare);
        if (tx.categoryId) {
          map.set(
            tx.categoryId,
            subMoney(map.get(tx.categoryId) || 0, refundShare),
          );
        }
        if (tx.subcategoryId) {
          subMap.set(
            tx.subcategoryId,
            subMoney(subMap.get(tx.subcategoryId) || 0, refundShare),
          );
        }
        if (isTeaTransaction(tx)) {
          teaSpend = Math.max(0, subMoney(teaSpend, refundShare));
        }
      }
      continue;
    }

    if (tx.type === "loan_repayment") {
      const amt = roundMoney(tx.amount || 0);
      const interest = Math.min(
        amt,
        Math.max(0, roundMoney(tx.interestAmount || 0)),
      );
      if (interest > 0) {
        totalMonthSpend = addMoney(totalMonthSpend, interest);
        const catKey = tx.categoryId || "cat_financial";
        map.set(catKey, addMoney(map.get(catKey) || 0, interest));
        if (tx.subcategoryId) {
          subMap.set(
            tx.subcategoryId,
            addMoney(subMap.get(tx.subcategoryId) || 0, interest),
          );
        }
      }
      continue;
    }

    // Confirmed RD commitments and transfers INTO investment accounts count
    // toward the Investments & Savings progress card without consuming daily spend.
    // Withdrawals FROM investment accounts are excluded.
    const isTransferIntoInvestment =
      tx.type === "transfer" &&
      Boolean(tx.toAccountId && investmentAccountIds.has(tx.toAccountId)) &&
      !investmentAccountIds.has(tx.accountId);

    if (isTransferIntoInvestment && (tx.amount || 0) > 0) {
      const amt = roundMoney(tx.amount);
      map.set("cat_investments", addMoney(map.get("cat_investments") || 0, amt));

      let matchedSubId = tx.subcategoryId;
      if (!matchedSubId) {
        const destAccName = accounts
          .find((a) => a.id === tx.toAccountId)
          ?.name?.toLowerCase();
        const titleLower = tx.title.toLowerCase();
        matchedSubId = investmentSubcategories.find(
          (sub) =>
            (destAccName && sub.name.toLowerCase() === destAccName) ||
            titleLower.includes(sub.name.toLowerCase()),
        )?.id;
      }

      if (matchedSubId) {
        subMap.set(matchedSubId, addMoney(subMap.get(matchedSubId) || 0, amt));
      }
    }
  }

  return { map, subMap, totalMonthSpend, teaSpend, teaCount };
}
