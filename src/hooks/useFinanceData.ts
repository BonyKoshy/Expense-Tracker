import { useMemo } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { db } from "../db";
import { toLocalDateKey } from "../utils/budgetCycle";
import {
  calculateAvailableToSpend,
  confirmRecurringCommitmentAtomic,
  isCommitmentDueInCycle,
  isLiabilityAccount,
  recordTransaction,
  deleteTransaction,
} from "../services/accountingEngine";
import { roundMoney } from "../utils/money";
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

  const todayStr = useMemo(() => toLocalDateKey(new Date()), []);

  const todaysTransactions = useMemo(() => {
    return transactions.filter((tx) => toLocalDateKey(tx.date) === todayStr);
  }, [transactions, todayStr]);

  const dueCommitments = useMemo(() => {
    const today = new Date();
    return recurringCommitments.filter((comm) =>
      isCommitmentDueInCycle(comm, transactions, today),
    );
  }, [recurringCommitments, transactions]);

  const confirmRecurringCommitment = async (comm: RecurringCommitment) => {
    await confirmRecurringCommitmentAtomic(db, comm, accounts, subcategories);
  };

  const deleteTransactionWithRevert = async (txId: string) => {
    await deleteTransaction(db, txId);
  };

  const recordFriendSettlement = async (
    personId: string,
    personName: string,
    amount: number,
  ) => {
    const cleanAmount = roundMoney(amount);
    if (cleanAmount <= 0) return;

    const primaryAcc =
      accounts.find(
        (a) =>
          !a.isArchived &&
          a.isDefault &&
          !isLiabilityAccount(a.type) &&
          a.type !== "investment",
      ) ||
      accounts.find((a) => !a.isArchived && a.type === "bank") ||
      accounts.find((a) => !a.isArchived && !isLiabilityAccount(a.type));
    if (!primaryAcc) {
      throw new Error("No active liquid account available to receive settlement.");
    }

    const person = people.find((p) => p.id === personId);
    const nowIso = new Date().toISOString();

    const settlementTx: Transaction = {
      id: `tx_settle_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      type: "settlement_received",
      title: `${personName} GPay Settlement`,
      date: nowIso,
      amount: cleanAmount,
      accountId: primaryAcc.id,
      personalExpenseAmount: 0,
      isShared: false,
      groupId: person?.groupIds?.[0],
      paidByPersonId: personId,
      splits: [{ personId: personId, amount: cleanAmount, isSettled: true }],
      notes: `Settlement received from ${personName} via GPay UPI into ${primaryAcc.name}.`,
      tags: ["gpay", "settlement"],
      createdAt: nowIso,
      updatedAt: nowIso,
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
