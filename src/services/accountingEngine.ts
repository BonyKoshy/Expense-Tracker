import type {
  Account,
  RecurringCommitment,
  Person,
  Transaction,
  Subcategory,
  AvailableToSpendBreakdown,
  AccountType,
} from "../types";
import type { FinanceTrackerDatabase } from "../db";
import { addMoney, subMoney, roundMoney } from "../utils/money";
import { toLocalDateKey } from "../utils/budgetCycle";

/**
 * Returns true if the account type follows liability balance semantics
 * (positive balance = debt owed by user).
 */
export function isLiabilityAccount(accountType: AccountType): boolean {
  return accountType === "credit_card" || accountType === "loan";
}

/**
 * Computes a local-timezone period key for recurring commitment idempotency
 * and due-status checking.
 */
export function getCommitmentPeriodKey(
  frequency: RecurringCommitment["frequency"],
  dateInput: Date | string,
): string {
  const dateKey = toLocalDateKey(dateInput);
  if (!dateKey) return "";
  if (frequency === "yearly") {
    return dateKey.slice(0, 4); // YYYY
  }
  if (frequency === "weekly") {
    const [y, m, d] = dateKey.split("-").map(Number);
    const localDate = new Date(y, m - 1, d);
    const dayOfWeek = localDate.getDay(); // 0=Sun..6=Sat
    const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
    localDate.setDate(localDate.getDate() + diffToMonday);
    return toLocalDateKey(localDate); // Monday YYYY-MM-DD
  }
  return dateKey.slice(0, 7); // YYYY-MM
}

/**
 * Determines whether a recurring commitment is scheduled and unpaid in the reference month.
 */
export function isCommitmentDueInCycle(
  comm: RecurringCommitment,
  transactions: Transaction[] | undefined,
  referenceDate: Date = new Date(),
): boolean {
  if (!comm.isActive) return false;

  const currentDateKey = toLocalDateKey(referenceDate);
  const currentMonthKey = currentDateKey.slice(0, 7);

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

  // Yearly commitments only fall due in the start month
  if (comm.frequency === "yearly" && comm.startDate) {
    const startMonth = comm.startDate.slice(5, 7);
    const currentMonth = currentMonthKey.slice(5, 7);
    if (startMonth && startMonth !== currentMonth) {
      return false;
    }
  }

  if (!transactions || transactions.length === 0) return true;

  const targetPeriodKey = getCommitmentPeriodKey(
    comm.frequency || "monthly",
    referenceDate,
  );
  const alreadyPaid = transactions.some(
    (tx) =>
      tx.recurringCommitmentId === comm.id &&
      getCommitmentPeriodKey(comm.frequency || "monthly", tx.date) ===
        targetPeriodKey,
  );
  return !alreadyPaid;
}

/**
 * Calculates the "Available to Spend" financial intelligence metric:
 *
 * FORMULA:
 * Available to Spend = Primary Bank Balance - Total Credit Card Liability - Primary Bank Reserved Commitments - Payables
 *
 * CRITICAL ACCOUNTING RULE:
 * Uncollected receivables (money friends owe to the user) are NEVER added to available cash,
 * preventing a false sense of liquidity before money actually lands in the bank.
 */
export function calculateAvailableToSpend(
  accounts: Account[],
  recurringCommitments: RecurringCommitment[],
  people: Person[],
  transactions?: Transaction[],
  referenceDate: Date = new Date(),
): AvailableToSpendBreakdown {
  // 1. Identify key individual accounts
  // Prioritize the user-selected primary default liquid account first,
  // falling back to HDFC / first active liquid account. Never fall back to a credit card or loan!
  const defaultBank = accounts.find(
    (acc) =>
      !acc.isArchived &&
      acc.isDefault &&
      !isLiabilityAccount(acc.type) &&
      acc.type !== "investment",
  );
  const hdfcAcc = accounts.find(
    (acc) =>
      !acc.isArchived &&
      acc.type === "bank" &&
      acc.name.toLowerCase().includes("hdfc"),
  );
  const firstBank = accounts.find(
    (acc) => !acc.isArchived && acc.type === "bank",
  );
  const firstLiquid = accounts.find(
    (acc) =>
      !acc.isArchived &&
      (acc.type === "bank" || acc.type === "cash" || acc.type === "wallet"),
  );

  const primaryBankAcc = defaultBank || hdfcAcc || firstBank || firstLiquid;

  const primaryBankName = primaryBankAcc ? primaryBankAcc.name : "Primary Bank";
  const hdfcBalance = primaryBankAcc
    ? roundMoney(primaryBankAcc.balance || 0)
    : 0;

  const canaraAcc = accounts.find(
    (acc) => !acc.isArchived && acc.name.toLowerCase().includes("canara"),
  );
  const canaraBalance = canaraAcc ? roundMoney(canaraAcc.balance || 0) : 0;

  // Sum all active wallets (and Amazon wallet fallback)
  const walletAccounts = accounts.filter(
    (acc) =>
      !acc.isArchived &&
      (acc.type === "wallet" ||
        (acc.type === "other" && acc.name.toLowerCase().includes("amazon"))),
  );
  const amazonWalletBalance = roundMoney(
    walletAccounts.reduce((sum, acc) => addMoney(sum, acc.balance || 0), 0),
  );

  // Sum all active cash accounts
  const cashAccounts = accounts.filter(
    (acc) =>
      !acc.isArchived &&
      (acc.type === "cash" ||
        (acc.type === "other" && acc.name.toLowerCase().includes("cash"))),
  );
  const cashBalance = roundMoney(
    cashAccounts.reduce((sum, acc) => addMoney(sum, acc.balance || 0), 0),
  );

  // 2. Net Money Owned: Daily operational liquid buffer
  // Uses the primary account balance + non-primary wallets + non-primary cash
  const extraWallet = roundMoney(
    walletAccounts
      .filter((acc) => acc.id !== primaryBankAcc?.id)
      .reduce((sum, acc) => addMoney(sum, acc.balance || 0), 0),
  );
  const extraCash = roundMoney(
    cashAccounts
      .filter((acc) => acc.id !== primaryBankAcc?.id && !walletAccounts.some((w) => w.id === acc.id))
      .reduce((sum, acc) => addMoney(sum, acc.balance || 0), 0),
  );
  const netMoneyOwned = primaryBankAcc
    ? addMoney(hdfcBalance, addMoney(extraWallet, extraCash))
    : 0;

  // 3. Total Liquid Balances: All active bank accounts + Cash + Wallets
  const totalLiquidBalances = roundMoney(
    accounts
      .filter(
        (acc) =>
          !acc.isArchived &&
          (acc.type === "bank" || acc.type === "cash" || acc.type === "wallet"),
      )
      .reduce((sum, acc) => addMoney(sum, acc.balance || 0), 0),
  );

  // 4. Active investments (e.g. ICCSL RD, Mutual Funds) & Other tracked assets
  const totalInvestments = roundMoney(
    accounts
      .filter((acc) => !acc.isArchived && acc.type === "investment")
      .reduce((sum, acc) => addMoney(sum, acc.balance || 0), 0),
  );

  const otherAssetBalance = roundMoney(
    accounts
      .filter((acc) => !acc.isArchived && acc.type === "other")
      .reduce((sum, acc) => addMoney(sum, acc.balance || 0), 0),
  );

  // 5. Total Accumulated Savings: Canara Bank + RD investments
  const savingsBalance = addMoney(canaraBalance, totalInvestments);

  // 6. Reserved Commitments (Primary Bank vs Total) using local timezone period
  const isDueInCurrentMonth = (comm: RecurringCommitment) =>
    comm.isReservedCommitment &&
    isCommitmentDueInCycle(comm, transactions, referenceDate);

  const totalReservedCommitments = roundMoney(
    recurringCommitments
      .filter(isDueInCurrentMonth)
      .reduce((sum, comm) => addMoney(sum, comm.amount || 0), 0),
  );

  const hdfcReservedCommitments = roundMoney(
    recurringCommitments
      .filter(
        (comm) =>
          isDueInCurrentMonth(comm) &&
          (comm.accountId === primaryBankAcc?.id ||
            (!comm.accountId &&
              primaryBankAcc &&
              !isLiabilityAccount(primaryBankAcc.type))),
      )
      .reduce((sum, comm) => addMoney(sum, comm.amount || 0), 0),
  );

  // 7. Unbilled Credit Card Liability & Loan Liability across active liability accounts
  // If a credit card has a negative balance (overpayment/refund credit), treat positive excess as asset credit
  // so net worth does not silently lose refunded/overpaid funds.
  let unbilledCCLiability = 0;
  let ccOverpaymentCredit = 0;
  for (const acc of accounts) {
    if (!acc.isArchived && acc.type === "credit_card") {
      const bal = roundMoney(acc.balance || 0);
      if (bal > 0) {
        unbilledCCLiability = addMoney(unbilledCCLiability, bal);
      } else if (bal < 0) {
        ccOverpaymentCredit = addMoney(ccOverpaymentCredit, Math.abs(bal));
      }
    }
  }

  let totalLoanLiability = 0;
  for (const acc of accounts) {
    if (!acc.isArchived && acc.type === "loan") {
      const bal = roundMoney(acc.balance || 0);
      if (bal > 0) {
        totalLoanLiability = addMoney(totalLoanLiability, bal);
      }
    }
  }

  // 8. Shared Group & Friend Balances (Lent vs Borrowed):
  let totalReceivables = 0;
  let totalPayables = 0;

  for (const person of people) {
    const netBal = roundMoney(person.netBalance || 0);
    if (netBal > 0) {
      totalReceivables = addMoney(totalReceivables, netBal);
    } else if (netBal < 0) {
      totalPayables = addMoney(totalPayables, Math.abs(netBal));
    }
  }

  // Lent: Total amount friends owe user (receivables)
  const lent = roundMoney(totalReceivables);

  // Net Money Owed to Others: If payables exceed receivables, reserve the deficit
  const netMoneyOwedToOthers = Math.max(
    0,
    subMoney(totalPayables, totalReceivables),
  );

  // 9. Available to Spend: Primary Bank balance - CC Liability - Reserved commitments - Money owed to friends (Payables)
  const availableToSpend = subMoney(
    subMoney(
      subMoney(hdfcBalance, unbilledCCLiability),
      hdfcReservedCommitments,
    ),
    totalPayables,
  );

  // 10. Total Net Worth:
  // (Liquid Balances + Investments + Other Assets + CC Overpayment Credit + Receivables) - (CC Liability + Loans + Payables)
  const totalAssets = addMoney(
    addMoney(totalLiquidBalances, totalInvestments),
    addMoney(
      totalReceivables,
      addMoney(otherAssetBalance, ccOverpaymentCredit),
    ),
  );
  const totalLiabilities = addMoney(
    addMoney(unbilledCCLiability, totalLoanLiability),
    totalPayables,
  );
  const totalNetWorth = subMoney(totalAssets, totalLiabilities);

  return {
    totalLiquidBalances,
    reservedCommitments: totalReservedCommitments,
    hdfcReservedCommitments,
    unbilledCCLiability,
    totalReceivables,
    totalPayables,
    netMoneyOwedToOthers,
    availableToSpend,
    totalNetWorth,
    netMoneyOwned,
    lent,
    savingsBalance,
    hdfcBalance,
    primaryBankName,
    canaraBalance,
    amazonWalletBalance,
    cashBalance,
    totalInvestments,
    totalLoanLiability,
    otherAssetBalance,
    totalAssets,
    totalLiabilities,
  };
}

export interface BalanceDeltas {
  accountDeltas: Map<string, number>; // accountId -> cashflow delta (+ means inflow, - means outflow)
  peopleDeltas: Map<string, number>; // personId -> netBalance delta (+ means they owe me more, - means they owe me less)
}

/**
 * Standardized helper: Applies cashflow delta to an account balance.
 *
 * STANDARDIZED SIGN CONVENTIONS:
 * 1. Asset Accounts (Bank, Cash, Wallet, Investment, Other):
 *    - Balance represents asset value (>= 0).
 *    - Inflow (+delta) increases balance.
 *    - Outflow (-delta) decreases balance.
 *    newBalance = currentBalance + delta.
 *
 * 2. Liability Accounts (Credit Card, Loan):
 *    - Balance represents outstanding debt/liability (>= 0).
 *    - Spending / borrowing (cashflow -amount) INCREASES liability (+amount).
 *    - Bill payment, principal repayment, or refund (cashflow +amount) DECREASES liability (-amount).
 *    newBalance = currentBalance - delta.
 */
export function applyAccountBalanceDelta(
  currentBalance: number,
  cashflowDelta: number,
  accountType: AccountType,
): number {
  if (isLiabilityAccount(accountType)) {
    return subMoney(currentBalance, cashflowDelta);
  }
  return addMoney(currentBalance, cashflowDelta);
}

/**
 * Standardized helper: Inverts/reverts a previously applied cashflow delta.
 */
export function revertAccountBalanceDelta(
  currentBalance: number,
  cashflowDelta: number,
  accountType: AccountType,
): number {
  if (isLiabilityAccount(accountType)) {
    return addMoney(currentBalance, cashflowDelta);
  }
  return subMoney(currentBalance, cashflowDelta);
}

/**
 * Computes exact cashflow deltas for Accounts and People from a transaction.
 */
export function calculateTransactionDeltas(tx: Transaction): BalanceDeltas {
  const accountDeltas = new Map<string, number>();
  const peopleDeltas = new Map<string, number>();

  const adjustAccount = (accId: string | undefined, delta: number) => {
    if (!accId || delta === 0) return;
    const current = accountDeltas.get(accId) || 0;
    accountDeltas.set(accId, addMoney(current, delta));
  };

  const adjustPerson = (pId: string | undefined, delta: number) => {
    if (!pId || pId === "user" || delta === 0) return;
    const current = peopleDeltas.get(pId) || 0;
    peopleDeltas.set(pId, addMoney(current, delta));
  };

  const amount = roundMoney(tx.amount || 0);
  if (amount <= 0) {
    return { accountDeltas, peopleDeltas };
  }

  switch (tx.type) {
    case "expense": {
      // Outflow from paying account
      adjustAccount(tx.accountId, -amount);
      break;
    }

    case "income": {
      // Inflow to receiving account
      adjustAccount(tx.accountId, amount);
      break;
    }

    case "refund": {
      // Merchant refund / expense reversal:
      // Inflow (+amount) to asset account or credit onto credit card (reduces liability).
      // NOT treated as income; offsets expense reporting.
      adjustAccount(tx.accountId, amount);
      if (Array.isArray(tx.splits)) {
        for (const split of tx.splits) {
          if (split.personId && split.personId !== "user") {
            adjustPerson(split.personId, -roundMoney(split.amount || 0));
          }
        }
      }
      break;
    }

    case "transfer": {
      // Outflow from source, inflow to destination
      adjustAccount(tx.accountId, -amount);
      if (tx.toAccountId) {
        adjustAccount(tx.toAccountId, amount);
      }
      break;
    }

    case "credit_card_payment": {
      // Paid from bank account (outflow: -amount), deposited to CC (inflow: +amount)
      adjustAccount(tx.accountId, -amount);
      if (tx.toAccountId) {
        adjustAccount(tx.toAccountId, amount);
      }
      break;
    }

    case "loan_received": {
      // Proceeds deposited into receiving asset account (+amount)
      // Liability increases equally (either formal loan account or friend payable)
      adjustAccount(tx.accountId, amount);
      if (tx.toAccountId) {
        // Negative cashflow delta on liability account increases its debt balance
        adjustAccount(tx.toAccountId, -amount);
      } else {
        const lenderId =
          tx.paidByPersonId && tx.paidByPersonId !== "user"
            ? tx.paidByPersonId
            : tx.splits?.[0]?.personId;
        adjustPerson(lenderId, -amount);
      }
      break;
    }

    case "loan_repayment": {
      // Cash outflow (-amount) from paying bank/cash account
      // Only principal = (amount - interest) reduces the loan liability;
      // interest portion is booked as genuine interest expense.
      adjustAccount(tx.accountId, -amount);
      const interest = Math.min(
        amount,
        Math.max(0, roundMoney(tx.interestAmount || 0)),
      );
      const principal = subMoney(amount, interest);
      if (principal > 0) {
        if (tx.toAccountId) {
          // Positive cashflow delta on liability account decreases debt balance
          adjustAccount(tx.toAccountId, principal);
        } else {
          const lenderId =
            tx.splits?.[0]?.personId ||
            (tx.paidByPersonId && tx.paidByPersonId !== "user"
              ? tx.paidByPersonId
              : undefined);
          adjustPerson(lenderId, principal);
        }
      }
      break;
    }

    case "settlement_received": {
      // Friend paid user: Liquid balance increases (+amount), friend's receivable decreases (-amount)
      // ZERO PERSONAL INCOME OR EXPENSE RECORDED
      adjustAccount(tx.accountId, amount);
      const payerId =
        tx.paidByPersonId && tx.paidByPersonId !== "user"
          ? tx.paidByPersonId
          : tx.splits?.[0]?.personId;
      adjustPerson(payerId, -amount);
      break;
    }

    case "settlement_paid": {
      // User paid friend: Liquid balance decreases (-amount), user's payable debt decreases (+amount toward 0)
      // ZERO PERSONAL INCOME OR EXPENSE RECORDED
      adjustAccount(tx.accountId, -amount);
      const payeeId = tx.splits?.[0]?.personId || tx.paidByPersonId;
      adjustPerson(payeeId, amount);
      break;
    }

    case "lent": {
      // User lent money to friend: Liquid balance decreases (-amount), friend's receivable increases (+amount)
      // ZERO PERSONAL EXPENSE RECORDED
      adjustAccount(tx.accountId, -amount);
      const borrowerId = tx.splits?.[0]?.personId || tx.paidByPersonId;
      adjustPerson(borrowerId, amount);
      break;
    }

    case "shared_expense": {
      if (!tx.paidByPersonId || tx.paidByPersonId === "user") {
        // User paid the entire bill:
        // 1. Account is charged full amount
        adjustAccount(tx.accountId, -amount);

        // 2. Each friend owes their split share (increases receivable: +split.amount)
        if (Array.isArray(tx.splits)) {
          for (const split of tx.splits) {
            if (split.personId && split.personId !== "user") {
              adjustPerson(split.personId, roundMoney(split.amount || 0));
            }
          }
        }
      } else {
        // Friend paid the bill on user's behalf:
        // User's bank account was NOT charged!
        // User owes the payer their personal share: payer's netBalance decreases by user's personal share
        const personalShare = roundMoney(tx.personalExpenseAmount || 0);
        adjustPerson(tx.paidByPersonId, -personalShare);
      }
      break;
    }
  }

  return { accountDeltas, peopleDeltas };
}

/**
 * Internal helper: applies BalanceDeltas within an active Dexie 'rw' transaction.
 */
async function applyBalanceDeltasInTx(
  database: FinanceTrackerDatabase,
  accountDeltas: Map<string, number>,
  peopleDeltas: Map<string, number>,
  revert: boolean,
): Promise<void> {
  const nowIso = new Date().toISOString();

  for (const [accountId, delta] of accountDeltas.entries()) {
    const acc = await database.accounts.get(accountId);
    if (acc) {
      const newBalance = revert
        ? revertAccountBalanceDelta(acc.balance || 0, delta, acc.type)
        : applyAccountBalanceDelta(acc.balance || 0, delta, acc.type);
      await database.accounts.update(accountId, {
        balance: newBalance,
        updatedAt: nowIso,
      });
    }
  }

  for (const [personId, delta] of peopleDeltas.entries()) {
    const person = await database.people.get(personId);
    if (person) {
      const newNetBalance = revert
        ? subMoney(person.netBalance || 0, delta)
        : addMoney(person.netBalance || 0, delta);
      await database.people.update(personId, {
        netBalance: newNetBalance,
        updatedAt: nowIso,
      });
    }
  }
}

/**
 * Atomically records a transaction and applies resulting balance updates in Dexie.js.
 */
export async function recordTransaction(
  database: FinanceTrackerDatabase,
  transaction: Transaction,
): Promise<void> {
  if (
    typeof transaction.amount !== "number" ||
    !Number.isFinite(transaction.amount) ||
    transaction.amount < 0
  ) {
    throw new Error("Transaction amount must be a finite non-negative number.");
  }

  const { accountDeltas, peopleDeltas } =
    calculateTransactionDeltas(transaction);

  await database.transaction(
    "rw",
    [database.transactions, database.accounts, database.people],
    async () => {
      await database.transactions.add(transaction);
      await applyBalanceDeltasInTx(database, accountDeltas, peopleDeltas, false);
    },
  );
}

/**
 * Deletes a transaction and reverts its balance and recurring commitment effects
 * within the currently active Dexie 'rw' transaction.
 */
export async function deleteTransactionInCurrentTx(
  database: FinanceTrackerDatabase,
  transactionId: string,
): Promise<boolean> {
  const transaction = await database.transactions.get(transactionId);
  if (!transaction) return false;

  const { accountDeltas, peopleDeltas } =
    calculateTransactionDeltas(transaction);

  await database.transactions.delete(transactionId);
  await applyBalanceDeltasInTx(database, accountDeltas, peopleDeltas, true);

  // Revert recurring commitment installment count if linked
  if (transaction.recurringCommitmentId) {
    const comm = await database.recurringCommitments.get(
      transaction.recurringCommitmentId,
    );
    if (comm) {
      const nextPaid = Math.max(0, (comm.paidInstallments || 0) - 1);
      const nextRemaining =
        comm.remainingAmount !== undefined
          ? addMoney(comm.remainingAmount, transaction.amount || 0)
          : comm.totalInstallments && comm.totalInstallments > 0
            ? roundMoney(
                Math.max(0, comm.totalInstallments - nextPaid) * comm.amount,
              )
            : undefined;
      await database.recurringCommitments.update(comm.id, {
        paidInstallments: nextPaid,
        remainingAmount: nextRemaining,
        updatedAt: new Date().toISOString(),
      });
    }
  }

  return true;
}

/**
 * Atomically deletes a transaction and inverts its balance updates from accounts and people.
 * Idempotent under concurrent invocations: reads inside the 'rw' transaction lock.
 */
export async function deleteTransaction(
  database: FinanceTrackerDatabase,
  transactionId: string,
): Promise<void> {
  await database.transaction(
    "rw",
    [
      database.transactions,
      database.accounts,
      database.people,
      database.recurringCommitments,
    ],
    async () => {
      await deleteTransactionInCurrentTx(database, transactionId);
    },
  );
}

/**
 * Atomically updates an existing transaction by reading the authoritative persisted record
 * inside the 'rw' transaction, reverting its old deltas, and applying the updated deltas.
 */
export async function updateTransaction(
  database: FinanceTrackerDatabase,
  oldTransaction: Transaction,
  newTransaction: Transaction,
): Promise<void> {
  if (
    typeof newTransaction.amount !== "number" ||
    !Number.isFinite(newTransaction.amount) ||
    newTransaction.amount < 0
  ) {
    throw new Error("Transaction amount must be a finite non-negative number.");
  }

  await database.transaction(
    "rw",
    [database.transactions, database.accounts, database.people],
    async () => {
      const persistedOld = await database.transactions.get(oldTransaction.id);
      if (!persistedOld) {
        throw new Error("Transaction no longer exists and cannot be updated.");
      }

      const oldDeltas = calculateTransactionDeltas(persistedOld);
      const newDeltas = calculateTransactionDeltas(newTransaction);

      const allAccountIds = new Set<string>([
        ...oldDeltas.accountDeltas.keys(),
        ...newDeltas.accountDeltas.keys(),
      ]);
      const allPersonIds = new Set<string>([
        ...oldDeltas.peopleDeltas.keys(),
        ...newDeltas.peopleDeltas.keys(),
      ]);

      await database.transactions.put(newTransaction);
      const nowIso = new Date().toISOString();

      for (const accountId of allAccountIds) {
        const acc = await database.accounts.get(accountId);
        if (acc) {
          const oldDelta = oldDeltas.accountDeltas.get(accountId) || 0;
          const newDelta = newDeltas.accountDeltas.get(accountId) || 0;
          let bal = revertAccountBalanceDelta(
            acc.balance || 0,
            oldDelta,
            acc.type,
          );
          bal = applyAccountBalanceDelta(bal, newDelta, acc.type);

          await database.accounts.update(accountId, {
            balance: bal,
            updatedAt: nowIso,
          });
        }
      }

      for (const personId of allPersonIds) {
        const person = await database.people.get(personId);
        if (person) {
          const oldDelta = oldDeltas.peopleDeltas.get(personId) || 0;
          const newDelta = newDeltas.peopleDeltas.get(personId) || 0;
          const bal = addMoney(
            subMoney(person.netBalance || 0, oldDelta),
            newDelta,
          );

          await database.people.update(personId, {
            netBalance: bal,
            updatedAt: nowIso,
          });
        }
      }
    },
  );
}

/**
 * Atomically confirms a recurring commitment inside a single Dexie 'rw' transaction.
 * Enforces idempotency per commitment cycle so rapid double-clicks cannot duplicate payments.
 */
export async function confirmRecurringCommitmentAtomic(
  database: FinanceTrackerDatabase,
  comm: RecurringCommitment,
  accounts: Account[],
  subcategories: Subcategory[],
  referenceDate: Date = new Date(),
): Promise<{ alreadyConfirmed: boolean; transaction?: Transaction }> {
  const isRD = comm.type === "recurring_investment";
  const isEmi = comm.type === "emi";
  const destAccount = comm.toAccountId;
  const destAccObj = destAccount
    ? accounts.find((a) => a.id === destAccount)
    : undefined;
  const isLoanPayment = isEmi && destAccObj?.type === "loan";
  const isTransfer = isRD && Boolean(destAccount);

  const resolvedCategoryId = isEmi
    ? comm.categoryId && comm.categoryId !== "cat_investments"
      ? comm.categoryId
      : "cat_debt"
    : isRD
      ? comm.categoryId || "cat_investments"
      : comm.categoryId;

  const destAccName = destAccObj?.name?.toLowerCase();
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

  const nowIso = referenceDate.toISOString();
  const tx: Transaction = {
    id: `tx_rec_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
    type: isTransfer
      ? "transfer"
      : isLoanPayment
        ? "loan_repayment"
        : "expense",
    title: comm.name,
    date: nowIso,
    amount: roundMoney(comm.amount),
    accountId: comm.accountId,
    toAccountId: isTransfer || isLoanPayment ? destAccount : undefined,
    categoryId: resolvedCategoryId,
    subcategoryId: inferredSubId,
    personalExpenseAmount: isRD || isTransfer || isLoanPayment ? 0 : roundMoney(comm.amount),
    isShared: false,
    paidByPersonId: "user",
    splits: [{ personId: "user", amount: roundMoney(comm.amount), isSettled: true }],
    notes: isTransfer
      ? `Confirmed monthly investment transfer: ${comm.name}`
      : `Confirmed monthly commitment: ${comm.name}`,
    recurringCommitmentId: comm.id,
    isRecurring: true,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  let alreadyConfirmed = false;

  await database.transaction(
    "rw",
    [
      database.transactions,
      database.accounts,
      database.people,
      database.recurringCommitments,
    ],
    async () => {
      const liveComm = await database.recurringCommitments.get(comm.id);
      if (!liveComm || !liveComm.isActive) {
        alreadyConfirmed = true;
        return;
      }

      if (
        liveComm.totalInstallments &&
        liveComm.totalInstallments > 0 &&
        liveComm.paidInstallments >= liveComm.totalInstallments
      ) {
        alreadyConfirmed = true;
        return;
      }

      const periodKey = getCommitmentPeriodKey(
        liveComm.frequency || "monthly",
        referenceDate,
      );
      const existingForComm = await database.transactions
        .filter((item) => item.recurringCommitmentId === liveComm.id)
        .toArray();
      const paidThisCycle = existingForComm.some(
        (item) =>
          getCommitmentPeriodKey(liveComm.frequency || "monthly", item.date) ===
          periodKey,
      );

      if (paidThisCycle) {
        alreadyConfirmed = true;
        return;
      }

      await database.transactions.add(tx);
      const { accountDeltas, peopleDeltas } = calculateTransactionDeltas(tx);
      await applyBalanceDeltasInTx(database, accountDeltas, peopleDeltas, false);

      const nextPaid = (liveComm.paidInstallments || 0) + 1;
      const nextRemaining =
        liveComm.remainingAmount !== undefined
          ? Math.max(0, subMoney(liveComm.remainingAmount, liveComm.amount))
          : undefined;

      await database.recurringCommitments.update(liveComm.id, {
        paidInstallments: nextPaid,
        remainingAmount: nextRemaining,
        updatedAt: new Date().toISOString(),
      });
    },
  );

  return {
    alreadyConfirmed,
    transaction: alreadyConfirmed ? undefined : tx,
  };
}

/**
 * Reconciliation Engine:
 * Recomputes all account balances and people net balances from historical transactions
 * inside a single atomic Dexie transaction.
 * Accounts without an explicit `initialBalance` are left untouched to preserve manually
 * initialized balances from earlier app versions.
 */
export async function reconcileAllBalances(
  database: FinanceTrackerDatabase,
): Promise<{
  accountsReconciled: number;
  peopleReconciled: number;
  discrepanciesFound: number;
}> {
  let discrepanciesFound = 0;
  let accountsReconciled = 0;
  let peopleReconciled = 0;

  await database.transaction(
    "rw",
    [database.accounts, database.people, database.transactions],
    async () => {
      const [allAccounts, allPeople, allTransactions] = await Promise.all([
        database.accounts.toArray(),
        database.people.toArray(),
        database.transactions.orderBy("date").toArray(),
      ]);

      const expectedAccountDeltas = new Map<string, number>();
      const expectedPeopleDeltas = new Map<string, number>();

      for (const tx of allTransactions) {
        const { accountDeltas, peopleDeltas } = calculateTransactionDeltas(tx);
        for (const [accId, delta] of accountDeltas.entries()) {
          expectedAccountDeltas.set(
            accId,
            addMoney(expectedAccountDeltas.get(accId) || 0, delta),
          );
        }
        for (const [pId, delta] of peopleDeltas.entries()) {
          expectedPeopleDeltas.set(
            pId,
            addMoney(expectedPeopleDeltas.get(pId) || 0, delta),
          );
        }
      }

      const nowIso = new Date().toISOString();

      // 1. Reconcile people: base is 0 + sum of all transaction deltas
      for (const person of allPeople) {
        const expected = expectedPeopleDeltas.get(person.id) || 0;
        const current = roundMoney(person.netBalance || 0);
        if (Math.abs(expected - current) > 0.001) {
          discrepanciesFound++;
          await database.people.update(person.id, {
            netBalance: expected,
            updatedAt: nowIso,
          });
          peopleReconciled++;
        }
      }

      // 2. Reconcile accounts that have an explicit initialBalance stored
      for (const acc of allAccounts) {
        if (acc.initialBalance === undefined) {
          continue;
        }
        const delta = expectedAccountDeltas.get(acc.id) || 0;
        const expected = applyAccountBalanceDelta(
          acc.initialBalance,
          delta,
          acc.type,
        );
        const current = roundMoney(acc.balance || 0);

        if (Math.abs(expected - current) > 0.001) {
          discrepanciesFound++;
          await database.accounts.update(acc.id, {
            balance: expected,
            updatedAt: nowIso,
          });
          accountsReconciled++;
        }
      }
    },
  );

  return { accountsReconciled, peopleReconciled, discrepanciesFound };
}

export interface PeriodFinancialSummary {
  personalSpend: number;
  totalBilled: number;
  totalIncome: number;
  totalRefunds: number;
  settlementsReceived: number;
  settlementsPaid: number;
  totalLent: number;
  totalLoansReceived: number;
  totalLoanPrincipalRepaid: number;
  netOperatingCashFlow: number;
  categorySpendMap: Map<string, number>;
}

/**
 * Single source of truth for period-level Income, Personal Consumption Spend,
 * Cash Recoveries, and Category Spend across Home, Budget, Analytics, and Transactions.
 */
export function calculatePeriodFinancialSummary(
  transactions: Transaction[],
  dateMatches?: (txDateKey: string) => boolean,
): PeriodFinancialSummary {
  let personalSpend = 0;
  let totalBilled = 0;
  let totalIncome = 0;
  let totalRefunds = 0;
  let settlementsReceived = 0;
  let settlementsPaid = 0;
  let totalLent = 0;
  let totalLoansReceived = 0;
  let totalLoanPrincipalRepaid = 0;
  const categorySpendMap = new Map<string, number>();

  for (const tx of transactions) {
    if (dateMatches) {
      const txDateKey = toLocalDateKey(tx.date);
      if (!txDateKey || !dateMatches(txDateKey)) {
        continue;
      }
    }

    const amount = roundMoney(tx.amount || 0);

    if (tx.type === "expense") {
      const personalShare = roundMoney(tx.personalExpenseAmount ?? amount);
      totalBilled = addMoney(totalBilled, amount);
      if (
        personalShare > 0 &&
        !(tx.isRecurring && tx.categoryId === "cat_investments")
      ) {
        personalSpend = addMoney(personalSpend, personalShare);
        const catKey = tx.categoryId || "uncategorized";
        categorySpendMap.set(
          catKey,
          addMoney(categorySpendMap.get(catKey) || 0, personalShare),
        );
      }
    } else if (tx.type === "shared_expense") {
      const personalShare = roundMoney(tx.personalExpenseAmount || 0);
      if (!tx.paidByPersonId || tx.paidByPersonId === "user") {
        totalBilled = addMoney(totalBilled, amount);
      }
      if (
        personalShare > 0 &&
        !(tx.isRecurring && tx.categoryId === "cat_investments")
      ) {
        personalSpend = addMoney(personalSpend, personalShare);
        const catKey = tx.categoryId || "uncategorized";
        categorySpendMap.set(
          catKey,
          addMoney(categorySpendMap.get(catKey) || 0, personalShare),
        );
      }
    } else if (tx.type === "refund") {
      const refundShare = roundMoney(tx.personalExpenseAmount ?? amount);
      totalRefunds = addMoney(totalRefunds, amount);
      if (
        refundShare > 0 &&
        !(tx.isRecurring && tx.categoryId === "cat_investments")
      ) {
        personalSpend = subMoney(personalSpend, refundShare);
        const catKey = tx.categoryId || "uncategorized";
        categorySpendMap.set(
          catKey,
          subMoney(categorySpendMap.get(catKey) || 0, refundShare),
        );
      }
    } else if (tx.type === "loan_repayment") {
      const interest = Math.min(
        amount,
        Math.max(0, roundMoney(tx.interestAmount || 0)),
      );
      const principal = subMoney(amount, interest);
      totalLoanPrincipalRepaid = addMoney(totalLoanPrincipalRepaid, principal);
      if (interest > 0) {
        personalSpend = addMoney(personalSpend, interest);
        const catKey = tx.categoryId || "cat_financial";
        categorySpendMap.set(
          catKey,
          addMoney(categorySpendMap.get(catKey) || 0, interest),
        );
      }
    } else if (tx.type === "income") {
      totalIncome = addMoney(totalIncome, amount);
    } else if (tx.type === "settlement_received") {
      settlementsReceived = addMoney(settlementsReceived, amount);
    } else if (tx.type === "settlement_paid") {
      settlementsPaid = addMoney(settlementsPaid, amount);
    } else if (tx.type === "lent") {
      totalLent = addMoney(totalLent, amount);
    } else if (tx.type === "loan_received") {
      totalLoansReceived = addMoney(totalLoansReceived, amount);
    }
  }

  return {
    personalSpend,
    totalBilled,
    totalIncome,
    totalRefunds,
    settlementsReceived,
    settlementsPaid,
    totalLent,
    totalLoansReceived,
    totalLoanPrincipalRepaid,
    netOperatingCashFlow: subMoney(totalIncome, personalSpend),
    categorySpendMap,
  };
}

export interface PersonPendingItem {
  tx: Transaction;
  type: "receivable" | "payable";
  shareAmount: number;
  role: string;
}

/**
 * Reconciles itemized pending split/loan items against a person's authoritative netBalance
 * using chronological FIFO allocation so settled obligations never remain "Pending".
 */
export function computePersonPendingItems(
  person: Person | null,
  personTransactions: Transaction[],
): PersonPendingItem[] {
  if (!person) return [];
  const netBal = roundMoney(person.netBalance || 0);
  if (Math.abs(netBal) <= 0.001) return [];

  const chronological = [...personTransactions].sort((a, b) =>
    a.date.localeCompare(b.date),
  );

  if (netBal > 0) {
    // Friend owes user: collect receivables oldest-first and net against repayments/credits
    const receivables: PersonPendingItem[] = [];
    let totalCredits = 0;

    for (const tx of chronological) {
      if (tx.type === "lent") {
        const split = tx.splits?.find((s) => s.personId === person.id);
        const amt = roundMoney(split?.amount ?? tx.amount ?? 0);
        if (amt > 0 && (!split || !split.isSettled)) {
          receivables.push({
            tx,
            type: "receivable",
            shareAmount: amt,
            role: "You lent money",
          });
        }
      } else if (tx.type === "shared_expense") {
        if (!tx.paidByPersonId || tx.paidByPersonId === "user") {
          const split = tx.splits?.find((s) => s.personId === person.id);
          const amt = roundMoney(split?.amount || 0);
          if (split && !split.isSettled && amt > 0) {
            receivables.push({
              tx,
              type: "receivable",
              shareAmount: amt,
              role: "You swiped the bill",
            });
          }
        } else if (tx.paidByPersonId === person.id) {
          totalCredits = addMoney(
            totalCredits,
            roundMoney(tx.personalExpenseAmount || 0),
          );
        }
      } else if (tx.type === "settlement_received") {
        totalCredits = addMoney(totalCredits, roundMoney(tx.amount || 0));
      } else if (tx.type === "settlement_paid") {
        totalCredits = subMoney(totalCredits, roundMoney(tx.amount || 0));
      } else if (tx.type === "refund") {
        const split = tx.splits?.find((s) => s.personId === person.id);
        if (split) {
          totalCredits = addMoney(totalCredits, roundMoney(split.amount || 0));
        }
      }
    }

    // Consume FIFO credits from oldest receivable items
    let remainingCredit = Math.max(0, totalCredits);
    const pending: PersonPendingItem[] = [];
    for (const item of receivables) {
      if (remainingCredit <= 0) {
        pending.push(item);
      } else if (remainingCredit >= item.shareAmount) {
        remainingCredit = subMoney(remainingCredit, item.shareAmount);
      } else {
        pending.push({
          ...item,
          shareAmount: subMoney(item.shareAmount, remainingCredit),
        });
        remainingCredit = 0;
      }
    }

    // Ensure displayed pending items never exceed actual netBalance
    const rawSum = pending.reduce((s, i) => addMoney(s, i.shareAmount), 0);
    if (rawSum > netBal) {
      let excess = subMoney(rawSum, netBal);
      const trimmed: PersonPendingItem[] = [];
      for (const item of pending) {
        if (excess <= 0) {
          trimmed.push(item);
        } else if (excess >= item.shareAmount) {
          excess = subMoney(excess, item.shareAmount);
        } else {
          trimmed.push({
            ...item,
            shareAmount: subMoney(item.shareAmount, excess),
          });
          excess = 0;
        }
      }
      return trimmed.reverse();
    }

    return pending.reverse();
  }

  // netBal < 0: User owes friend
  const payableTarget = Math.abs(netBal);
  const payables: PersonPendingItem[] = [];
  let totalPaidBack = 0;

  for (const tx of chronological) {
    if (tx.type === "shared_expense" && tx.paidByPersonId === person.id) {
      const userSplit = tx.splits?.find((s) => s.personId === "user");
      const userShare = roundMoney(
        userSplit ? userSplit.amount : tx.personalExpenseAmount || 0,
      );
      if (userShare > 0 && (!userSplit || !userSplit.isSettled)) {
        payables.push({
          tx,
          type: "payable",
          shareAmount: userShare,
          role: `${person.name} swiped the bill`,
        });
      }
    } else if (tx.type === "loan_received" && tx.paidByPersonId === person.id) {
      payables.push({
        tx,
        type: "payable",
        shareAmount: roundMoney(tx.amount || 0),
        role: `Borrowed from ${person.name}`,
      });
    } else if (tx.type === "settlement_paid") {
      totalPaidBack = addMoney(totalPaidBack, roundMoney(tx.amount || 0));
    } else if (tx.type === "loan_repayment") {
      const amt = roundMoney(tx.amount || 0);
      const interest = Math.min(amt, Math.max(0, roundMoney(tx.interestAmount || 0)));
      totalPaidBack = addMoney(totalPaidBack, subMoney(amt, interest));
    } else if (
      tx.type === "shared_expense" &&
      (!tx.paidByPersonId || tx.paidByPersonId === "user")
    ) {
      const split = tx.splits?.find((s) => s.personId === person.id);
      if (split && !split.isSettled) {
        totalPaidBack = addMoney(totalPaidBack, roundMoney(split.amount || 0));
      }
    }
  }

  let remainingPaid = Math.max(0, totalPaidBack);
  const pending: PersonPendingItem[] = [];
  for (const item of payables) {
    if (remainingPaid <= 0) {
      pending.push(item);
    } else if (remainingPaid >= item.shareAmount) {
      remainingPaid = subMoney(remainingPaid, item.shareAmount);
    } else {
      pending.push({
        ...item,
        shareAmount: subMoney(item.shareAmount, remainingPaid),
      });
      remainingPaid = 0;
    }
  }

  const rawSum = pending.reduce((s, i) => addMoney(s, i.shareAmount), 0);
  if (rawSum > payableTarget) {
    let excess = subMoney(rawSum, payableTarget);
    const trimmed: PersonPendingItem[] = [];
    for (const item of pending) {
      if (excess <= 0) {
        trimmed.push(item);
      } else if (excess >= item.shareAmount) {
        excess = subMoney(excess, item.shareAmount);
      } else {
        trimmed.push({
          ...item,
          shareAmount: subMoney(item.shareAmount, excess),
        });
        excess = 0;
      }
    }
    return trimmed.reverse();
  }

  return pending.reverse();
}
