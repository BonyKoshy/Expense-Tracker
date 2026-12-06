import { useMemo } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { db } from "../db";
import { toLocalDateKey } from "../utils/budgetCycle";
import {
  calculateAvailableToSpend,
  recordTransaction,
  deleteTransaction,
} from "../services/accountingEngine";
import type {
  Account,
  Category,
  Subcategory,
  Person,
  Group,
  Transaction,
  RecurringCommitment,
} from "../types";

const EMPTY_ACCOUNTS: Account[] = [];
const EMPTY_CATEGORIES: Category[] = [];
const EMPTY_SUBCATEGORIES: Subcategory[] = [];
const EMPTY_PEOPLE: Person[] = [];
const EMPTY_GROUPS: Group[] = [];
const EMPTY_TRANSACTIONS: Transaction[] = [];
const EMPTY_RECURRING: RecurringCommitment[] = [];

export function useFinanceData() {
  const accounts =
    useLiveQuery(() => db.accounts.toArray(), []) ?? EMPTY_ACCOUNTS;
  const categories =
    useLiveQuery(() => db.categories.toArray(), []) ?? EMPTY_CATEGORIES;
  const subcategories =
    useLiveQuery(() => db.subcategories.toArray(), []) ?? EMPTY_SUBCATEGORIES;
  const people = useLiveQuery(() => db.people.toArray(), []) ?? EMPTY_PEOPLE;
  const groups = useLiveQuery(() => db.groups.toArray(), []) ?? EMPTY_GROUPS;
  const transactions =
    useLiveQuery(
      () => db.transactions.orderBy("date").reverse().toArray(),
      [],
    ) ?? EMPTY_TRANSACTIONS;
  const recurringCommitments =
    useLiveQuery(() => db.recurringCommitments.toArray(), []) ??
    EMPTY_RECURRING;

  const breakdown = useMemo(() => {
    return calculateAvailableToSpend(
      accounts,
      recurringCommitments,
      people,
      transactions,
    );
  }, [accounts, recurringCommitments, people, transactions]);

  const todayStr = useMemo(() => new Date().toISOString().slice(0, 10), []);

  const todaysTransactions = useMemo(() => {
    return transactions.filter((tx) => tx.date.slice(0, 10) === todayStr);
  }, [transactions, todayStr]);

  const dueCommitments = useMemo(() => {
    const today = new Date();
    const currentMonthKey =
      toLocalDateKey(today).slice(0, 7) ||
      `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}`;

    return recurringCommitments.filter((comm) => {
      if (!comm.isActive) return false;
      // Future commitments starting in next month must not be marked due for current month
      if (comm.startDate && comm.startDate.slice(0, 7) > currentMonthKey) {
        return false;
      }
      if (comm.endDate && comm.endDate.slice(0, 7) < currentMonthKey) {
        return false;
      }
      if (
        comm.totalInstallments &&
        comm.totalInstallments > 0 &&
        comm.paidInstallments >= comm.totalInstallments
      ) {
        return false;
      }
      const alreadyPaid = transactions.some(
        (tx) =>
          tx.recurringCommitmentId === comm.id &&
          (toLocalDateKey(tx.date)?.slice(0, 7) || tx.date.slice(0, 7)) ===
            currentMonthKey,
      );
      return !alreadyPaid;
    });
  }, [recurringCommitments, transactions]);

  const confirmRecurringCommitment = async (comm: RecurringCommitment) => {
    const isRD = comm.type === "recurring_investment";
    const isEmi = comm.type === "emi";
    const fallbackInvestmentAcc = isRD
      ? accounts.find((a) => !a.isArchived && a.id === "acc_iccsl_rd") ||
        accounts.find((a) => !a.isArchived && a.type === "investment")
      : undefined;
    const destAccount =
      comm.toAccountId || (isRD ? fallbackInvestmentAcc?.id : undefined);
    const isTransfer = isRD && Boolean(destAccount);

    // Ensure EMI commitments mark under Debt & EMIs if no specific category was set,
    // while recurring investments (RD/savings) never count toward expense budget consumption.
    const resolvedCategoryId = isEmi
      ? comm.categoryId && comm.categoryId !== "cat_investments"
        ? comm.categoryId
        : "cat_debt"
      : isRD
        ? comm.categoryId || "cat_investments"
        : comm.categoryId;

    const destAccName = accounts
      .find((a) => a.id === destAccount)
      ?.name?.toLowerCase();
    const inferredSubId =
      comm.subcategoryId ||
      (resolvedCategoryId === "cat_investments"
        ? subcategories.find(
            (s) =>
              s.categoryId === "cat_investments" &&
              ((destAccName && s.name.toLowerCase() === destAccName) ||
                comm.name.toLowerCase().includes(s.name.toLowerCase())),
          )?.id
        : undefined);

    const tx: Transaction = {
      id: `tx_rec_${Date.now()}`,
      type: isTransfer ? "transfer" : "expense",
      title: comm.name,
      date: new Date().toISOString(),
      amount: comm.amount,
      accountId: comm.accountId,
      toAccountId: isTransfer ? destAccount : undefined,
      categoryId: resolvedCategoryId,
      subcategoryId: inferredSubId,
      personalExpenseAmount: isRD || isTransfer ? 0 : comm.amount,
      isShared: false,
      paidByPersonId: "user",
      splits: [{ personId: "user", amount: comm.amount, isSettled: true }],
      notes: isTransfer
        ? `Confirmed monthly investment transfer: ${comm.name}`
        : `Confirmed monthly commitment: ${comm.name}`,
      recurringCommitmentId: comm.id,
      isRecurring: true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    await recordTransaction(db, tx);

    const nextPaid = comm.paidInstallments + 1;
    const nextRemaining = comm.remainingAmount
      ? Math.max(0, comm.remainingAmount - comm.amount)
      : undefined;

    await db.recurringCommitments.update(comm.id, {
      paidInstallments: nextPaid,
      remainingAmount: nextRemaining,
      updatedAt: new Date().toISOString(),
    });
  };

  const deleteTransactionWithRevert = async (txId: string) => {
    await deleteTransaction(db, txId);
  };

  const recordFriendSettlement = async (
    personId: string,
    personName: string,
    amount: number,
  ) => {
    if (amount <= 0) return;

    const primaryAcc =
      accounts.find(
        (a) =>
          !a.isArchived &&
          a.isDefault &&
          a.type !== "credit_card" &&
          a.type !== "investment",
      ) ||
      accounts.find((a) => !a.isArchived && a.type === "bank") ||
      accounts.find((a) => !a.isArchived && a.type !== "credit_card");
    const targetAccountId = primaryAcc?.id || "acc_hdfc_salary";
    const targetAccountName = primaryAcc?.name || "Primary Bank";

    const settlementTx: Transaction = {
      id: `tx_settle_${Date.now()}`,
      type: "settlement_received",
      title: `${personName} GPay Settlement`,
      date: new Date().toISOString(),
      amount: amount,
      accountId: targetAccountId,
      personalExpenseAmount: 0,
      isShared: false,
      groupId: "group_514",
      paidByPersonId: personId,
      splits: [{ personId: personId, amount: amount, isSettled: true }],
      notes: `Settlement received from ${personName} via GPay UPI into ${targetAccountName}.`,
      tags: ["gpay", "settlement", "pg-split"],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    await recordTransaction(db, settlementTx);
  };

  return {
    accounts,
    categories,
    subcategories,
    people,
    groups,
    transactions,
    recurringCommitments,
    breakdown,
    todayStr,
    todaysTransactions,
    dueCommitments,
    confirmRecurringCommitment,
    deleteTransactionWithRevert,
    recordFriendSettlement,
  };
}
