import type { Account, Subcategory, Transaction } from "@/types";
import { toLocalDateKey } from "@/utils/budgetCycle";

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
 * or calendar month. Also tracks confirmed RD / investment contributions under
 * `cat_investments` without counting them against daily living-expense consumption.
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

  for (const tx of transactions) {
    const txDateKey = toLocalDateKey(tx.date);
    if (!txDateKey || !dateMatches(txDateKey)) {
      continue;
    }

    const isPersonalExpense =
      (tx.type === "expense" || tx.type === "shared_expense") &&
      tx.personalExpenseAmount > 0;

    if (isPersonalExpense) {
      // Recurring investments recorded as expenses mark the Investments category
      // card, without reducing the user's daily living-expense allowance.
      if (tx.isRecurring && tx.categoryId === "cat_investments") {
        map.set(
          "cat_investments",
          (map.get("cat_investments") || 0) + tx.personalExpenseAmount,
        );
        if (tx.subcategoryId) {
          subMap.set(
            tx.subcategoryId,
            (subMap.get(tx.subcategoryId) || 0) + tx.personalExpenseAmount,
          );
        }
        continue;
      }

      totalMonthSpend += tx.personalExpenseAmount;
      if (tx.categoryId) {
        map.set(
          tx.categoryId,
          (map.get(tx.categoryId) || 0) + tx.personalExpenseAmount,
        );
      }
      if (tx.subcategoryId) {
        subMap.set(
          tx.subcategoryId,
          (subMap.get(tx.subcategoryId) || 0) + tx.personalExpenseAmount,
        );
      }

      const titleLower = tx.title.toLowerCase();
      const notesLower = (tx.notes || "").toLowerCase();
      const isTea =
        (teaSubcategory && tx.subcategoryId === teaSubcategory.id) ||
        tx.subcategoryId === "sub_tea" ||
        titleLower.includes("tea") ||
        titleLower.includes("chai") ||
        notesLower.includes("tea") ||
        notesLower.includes("chai");

      if (isTea) {
        teaSpend += tx.personalExpenseAmount;
        teaCount += 1;
      }
      continue;
    }

    // Confirmed RD commitments and transfers into investment accounts count
    // toward the Investments & Savings progress card without consuming daily spend.
    const isInvestmentTransfer =
      tx.categoryId === "cat_investments" ||
      (tx.type === "transfer" &&
        Boolean(tx.toAccountId && investmentAccountIds.has(tx.toAccountId)));

    if (isInvestmentTransfer && (tx.amount || 0) > 0) {
      const targetCatId = tx.categoryId || "cat_investments";
      map.set(targetCatId, (map.get(targetCatId) || 0) + tx.amount);

      let matchedSubId = tx.subcategoryId;
      if (!matchedSubId && targetCatId === "cat_investments") {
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
        subMap.set(matchedSubId, (subMap.get(matchedSubId) || 0) + tx.amount);
      }
    }
  }

  return { map, subMap, totalMonthSpend, teaSpend, teaCount };
}
