import { describe, it, expect, beforeEach } from "vitest";
import "fake-indexeddb/auto";
import {
  FinanceTrackerDatabase,
  safeDeleteAccount,
  safeDeletePerson,
} from "@/db";
import {
  calculateAvailableToSpend,
  calculatePeriodFinancialSummary,
  calculateTransactionDeltas,
  computePersonPendingItems,
  confirmRecurringCommitmentAtomic,
  deleteTransaction,
  isCommitmentDueInCycle,
  reconcileAllBalances,
  recordTransaction,
  updateTransaction,
} from "@/services/accountingEngine";
import { importCashewCSV, previewCashewCSV } from "@/services/cashewImporter";
import {
  exportEncryptedBackup,
  exportPlainBackup,
  restoreBackup,
  validateBackupSchema,
} from "@/utils/cryptoBackup";
import {
  computeCycleForStartDate,
  getLastDayOfMonth,
  toLocalDateKey,
} from "@/utils/budgetCycle";
import { aggregateBudgetSpending } from "@/utils/budgetSpending";
import { formatINR, formatDate } from "@/utils/formatters";
import { evaluateExpression } from "@/utils/calculator";
import {
  allocateEqualSplit,
  toPaise,
  toRupees,
  validateSplitReconciliation,
} from "@/utils/money";
import type {
  Account,
  Category,
  Group,
  Person,
  RecurringCommitment,
  Subcategory,
  Transaction,
} from "@/types";

const NOW = "2026-12-06T10:00:00.000Z";

function makeAccount(
  overrides: Partial<Account> & Pick<Account, "id" | "name" | "type">,
): Account {
  const balance = overrides.balance ?? 0;
  return {
    currency: "INR",
    color: "#0284c7",
    icon: "Landmark",
    isArchived: false,
    initialBalance: balance,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
    balance,
  };
}

function makePerson(
  overrides: Partial<Person> & Pick<Person, "id" | "name">,
): Person {
  return {
    netBalance: 0,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function makeTx(
  overrides: Partial<Transaction> &
    Pick<Transaction, "id" | "type" | "title" | "date" | "amount" | "accountId">,
): Transaction {
  return {
    personalExpenseAmount:
      overrides.type === "expense" ? overrides.amount : 0,
    isShared: overrides.type === "shared_expense",
    paidByPersonId: "user",
    splits: [],
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

/**
 * Independent reference oracle (does not call accountingEngine functions)
 * verifying the fundamental accounting equation:
 *   Assets - Liabilities = Initial Equity + Income - Net Personal Spend
 */
function independentLedgerOracle(
  accounts: Account[],
  people: Person[],
  transactions: Transaction[],
) {
  let assetsPaise = 0;
  let liabilitiesPaise = 0;

  for (const acc of accounts) {
    if (acc.isArchived) continue;
    const balPaise = Math.round((acc.balance || 0) * 100);
    if (acc.type === "credit_card" || acc.type === "loan") {
      if (balPaise >= 0) {
        liabilitiesPaise += balPaise;
      } else {
        // Overpayment / credit on liability card is an asset claim
        assetsPaise += Math.abs(balPaise);
      }
    } else {
      assetsPaise += balPaise;
    }
  }

  for (const p of people) {
    const netPaise = Math.round((p.netBalance || 0) * 100);
    if (netPaise > 0) assetsPaise += netPaise;
    else if (netPaise < 0) liabilitiesPaise += Math.abs(netPaise);
  }

  let incomePaise = 0;
  let expensePaise = 0;

  for (const tx of transactions) {
    const amtPaise = Math.round((tx.amount || 0) * 100);
    if (tx.type === "income") {
      incomePaise += amtPaise;
    } else if (tx.type === "expense" || tx.type === "shared_expense") {
      const sharePaise = Math.round(
        ((tx.type === "expense"
          ? (tx.personalExpenseAmount ?? tx.amount)
          : tx.personalExpenseAmount) || 0) * 100,
      );
      if (!(tx.isRecurring && tx.categoryId === "cat_investments")) {
        expensePaise += sharePaise;
      }
    } else if (tx.type === "refund") {
      const sharePaise = Math.round(
        ((tx.personalExpenseAmount ?? tx.amount) || 0) * 100,
      );
      expensePaise -= sharePaise;
    } else if (tx.type === "loan_repayment") {
      const interestPaise = Math.min(
        amtPaise,
        Math.max(0, Math.round((tx.interestAmount || 0) * 100)),
      );
      expensePaise += interestPaise;
    }
  }

  return {
    assets: assetsPaise / 100,
    liabilities: liabilitiesPaise / 100,
    netWorth: (assetsPaise - liabilitiesPaise) / 100,
    income: incomePaise / 100,
    netPersonalSpend: expensePaise / 100,
  };
}

describe("Independent FinTrack Financial & Accounting Audit Suite", () => {
  let db: FinanceTrackerDatabase;

  beforeEach(async () => {
    db = new FinanceTrackerDatabase(
      `fintrack_audit_${Date.now()}_${Math.random()}`,
    );
    await db.open();
  });

  it("Scenario 1-5: Opening balance, salary, normal expense, internal transfer, and ATM cash withdrawal", async () => {
    const hdfc = makeAccount({
      id: "acc_hdfc",
      name: "HDFC Bank",
      type: "bank",
      balance: 50000,
      isDefault: true,
    });
    const canara = makeAccount({
      id: "acc_canara",
      name: "Canara Savings",
      type: "bank",
      balance: 10000,
    });
    const cash = makeAccount({
      id: "acc_cash",
      name: "CASH",
      type: "cash",
      balance: 500,
    });
    await db.accounts.bulkAdd([hdfc, canara, cash]);

    const openingOracle = independentLedgerOracle([hdfc, canara, cash], [], []);
    expect(openingOracle.netWorth).toBe(60500);

    // 2. Salary received: ₹75,000
    await recordTransaction(
      db,
      makeTx({
        id: "tx_salary",
        type: "income",
        title: "December Salary",
        date: "2026-12-01T12:00:00.000Z",
        amount: 75000,
        accountId: "acc_hdfc",
      }),
    );

    // 3. Normal expense: ₹1,250.75
    await recordTransaction(
      db,
      makeTx({
        id: "tx_groceries",
        type: "expense",
        title: "Supermarket",
        date: "2026-12-02T12:00:00.000Z",
        amount: 1250.75,
        accountId: "acc_hdfc",
        categoryId: "cat_groceries",
      }),
    );

    // 4. Internal bank transfer: HDFC -> Canara ₹20,000
    await recordTransaction(
      db,
      makeTx({
        id: "tx_transfer_savings",
        type: "transfer",
        title: "Transfer to Canara",
        date: "2026-12-03T12:00:00.000Z",
        amount: 20000,
        accountId: "acc_hdfc",
        toAccountId: "acc_canara",
      }),
    );

    // 5. Cash withdrawal (ATM): HDFC -> CASH ₹2,500
    await recordTransaction(
      db,
      makeTx({
        id: "tx_atm",
        type: "transfer",
        title: "ATM Withdrawal",
        date: "2026-12-04T12:00:00.000Z",
        amount: 2500,
        accountId: "acc_hdfc",
        toAccountId: "acc_cash",
      }),
    );

    const accounts = await db.accounts.toArray();
    const txs = await db.transactions.toArray();
    const oracle = independentLedgerOracle(accounts, [], txs);
    const breakdown = calculateAvailableToSpend(accounts, [], [], txs);
    const summary = calculatePeriodFinancialSummary(txs);

    // Independent expected balances:
    // HDFC = 50000 + 75000 - 1250.75 - 20000 - 2500 = 101249.25
    // Canara = 10000 + 20000 = 30000
    // Cash = 500 + 2500 = 3000
    // Total Liquid = 134249.25 = Initial(60500) + Income(75000) - Expense(1250.75)
    expect(accounts.find((a) => a.id === "acc_hdfc")?.balance).toBe(101249.25);
    expect(accounts.find((a) => a.id === "acc_canara")?.balance).toBe(30000);
    expect(accounts.find((a) => a.id === "acc_cash")?.balance).toBe(3000);

    expect(breakdown.totalLiquidBalances).toBe(134249.25);
    expect(breakdown.totalNetWorth).toBe(oracle.netWorth);
    expect(summary.totalIncome).toBe(75000);
    expect(summary.personalSpend).toBe(1250.75);
    expect(summary.netOperatingCashFlow).toBe(73749.25);
    expect(oracle.netWorth).toBe(60500 + 75000 - 1250.75);
  });

  it("Scenario 6-9 & 20 & 23: Credit card purchase, bill payment, interest charge, partial & full refund reversals, and credit limit exclusion", async () => {
    const hdfc = makeAccount({
      id: "acc_hdfc",
      name: "HDFC Bank",
      type: "bank",
      balance: 40000,
      isDefault: true,
    });
    const cc = makeAccount({
      id: "acc_cc",
      name: "HDFC MoneyBack+",
      type: "credit_card",
      balance: 0,
      creditLimit: 250000, // Unused credit limit MUST NEVER increase Net Worth
    });
    await db.accounts.bulkAdd([hdfc, cc]);

    // 6. CC purchase: ₹5,000
    await recordTransaction(
      db,
      makeTx({
        id: "tx_cc_buy",
        type: "expense",
        title: "Gadget Purchase",
        date: "2026-12-01T12:00:00.000Z",
        amount: 5000,
        accountId: "acc_cc",
        categoryId: "cat_shopping",
      }),
    );

    let accounts = await db.accounts.toArray();
    let breakdown = calculateAvailableToSpend(accounts, [], []);
    expect(accounts.find((a) => a.id === "acc_hdfc")?.balance).toBe(40000); // Bank untouched
    expect(accounts.find((a) => a.id === "acc_cc")?.balance).toBe(5000); // CC liability +5000
    expect(breakdown.totalNetWorth).toBe(35000); // Credit limit excluded!

    // 9. CC interest / fee charge: ₹250
    await recordTransaction(
      db,
      makeTx({
        id: "tx_cc_fee",
        type: "expense",
        title: "CC Late Interest",
        date: "2026-12-02T12:00:00.000Z",
        amount: 250,
        accountId: "acc_cc",
        categoryId: "cat_financial",
      }),
    );

    // 7. CC bill payment: ₹4,000 from HDFC Bank
    await recordTransaction(
      db,
      makeTx({
        id: "tx_cc_pay",
        type: "credit_card_payment",
        title: "CC Bill Payment",
        date: "2026-12-03T12:00:00.000Z",
        amount: 4000,
        accountId: "acc_hdfc",
        toAccountId: "acc_cc",
      }),
    );

    accounts = await db.accounts.toArray();
    breakdown = calculateAvailableToSpend(accounts, [], []);
    let txs = await db.transactions.toArray();
    let summary = calculatePeriodFinancialSummary(txs);

    expect(accounts.find((a) => a.id === "acc_hdfc")?.balance).toBe(36000);
    expect(accounts.find((a) => a.id === "acc_cc")?.balance).toBe(1250); // 5250 - 4000
    expect(summary.personalSpend).toBe(5250); // Bill payment did NOT create second expense
    expect(summary.totalIncome).toBe(0);
    expect(breakdown.totalNetWorth).toBe(34750); // 36000 - 1250 = 40000 - 5250

    // 20 & 8. Partial CC refund: ₹1,000 on Gadget Purchase
    await recordTransaction(
      db,
      makeTx({
        id: "tx_cc_partial_refund",
        type: "refund",
        title: "Partial Merchant Refund",
        date: "2026-12-04T12:00:00.000Z",
        amount: 1000,
        personalExpenseAmount: 1000,
        accountId: "acc_cc",
        categoryId: "cat_shopping",
      }),
    );

    // 23 & 8. Another refund causing CC credit balance (overpayment): ₹1,000
    // CC liability drops from +250 to -750 (₹750 credit claim against bank)
    await recordTransaction(
      db,
      makeTx({
        id: "tx_cc_over_refund",
        type: "refund",
        title: "Second Refund Reversal",
        date: "2026-12-05T12:00:00.000Z",
        amount: 1000,
        personalExpenseAmount: 1000,
        accountId: "acc_cc",
        categoryId: "cat_shopping",
      }),
    );

    accounts = await db.accounts.toArray();
    txs = await db.transactions.toArray();
    const oracle = independentLedgerOracle(accounts, [], txs);
    breakdown = calculateAvailableToSpend(accounts, [], [], txs);
    summary = calculatePeriodFinancialSummary(txs);

    expect(accounts.find((a) => a.id === "acc_cc")?.balance).toBe(-750);
    expect(breakdown.unbilledCCLiability).toBe(0);
    expect(summary.totalIncome).toBe(0); // Refunds NEVER become income
    expect(summary.personalSpend).toBe(3250); // 5000 + 250 - 1000 - 1000
    expect(summary.categorySpendMap.get("cat_shopping")).toBe(3000);
    expect(breakdown.totalNetWorth).toBe(oracle.netWorth);
    expect(breakdown.totalNetWorth).toBe(40000 - 3250); // 36750 (36000 bank + 750 CC credit)
  });

  it("Scenario 10-12: Formal loan received, principal repayment, and separated interest expense", async () => {
    const hdfc = makeAccount({
      id: "acc_hdfc",
      name: "HDFC Bank",
      type: "bank",
      balance: 20000,
      isDefault: true,
    });
    const carLoan = makeAccount({
      id: "acc_car_loan",
      name: "Car Loan",
      type: "loan",
      balance: 0,
    });
    await db.accounts.bulkAdd([hdfc, carLoan]);

    // 10. Receive ₹2,00,000 loan into HDFC Bank
    await recordTransaction(
      db,
      makeTx({
        id: "tx_loan_in",
        type: "loan_received",
        title: "Car Loan Disbursal",
        date: "2026-12-01T12:00:00.000Z",
        amount: 200000,
        accountId: "acc_hdfc",
        toAccountId: "acc_car_loan",
      }),
    );

    let accounts = await db.accounts.toArray();
    let txs = await db.transactions.toArray();
    let breakdown = calculateAvailableToSpend(accounts, [], [], txs);
    let summary = calculatePeriodFinancialSummary(txs);

    expect(accounts.find((a) => a.id === "acc_hdfc")?.balance).toBe(220000);
    expect(accounts.find((a) => a.id === "acc_car_loan")?.balance).toBe(200000);
    expect(summary.totalIncome).toBe(0); // Loan proceeds are NOT income!
    expect(breakdown.totalLoanLiability).toBe(200000);
    expect(breakdown.totalNetWorth).toBe(20000); // Unchanged! (+200k asset - 200k liability)

    // 11. Pure principal repayment: ₹10,000
    await recordTransaction(
      db,
      makeTx({
        id: "tx_loan_principal",
        type: "loan_repayment",
        title: "Car Loan Principal Prepayment",
        date: "2026-12-05T12:00:00.000Z",
        amount: 10000,
        interestAmount: 0,
        accountId: "acc_hdfc",
        toAccountId: "acc_car_loan",
      }),
    );

    // 12. EMI with principal ₹8,500 + interest ₹1,500 = ₹10,000 total outflow
    await recordTransaction(
      db,
      makeTx({
        id: "tx_loan_emi",
        type: "loan_repayment",
        title: "Car Loan EMI",
        date: "2026-12-10T12:00:00.000Z",
        amount: 10000,
        interestAmount: 1500,
        personalExpenseAmount: 1500,
        accountId: "acc_hdfc",
        toAccountId: "acc_car_loan",
        categoryId: "cat_financial",
      }),
    );

    accounts = await db.accounts.toArray();
    txs = await db.transactions.toArray();
    const oracle = independentLedgerOracle(accounts, [], txs);
    breakdown = calculateAvailableToSpend(accounts, [], [], txs);
    summary = calculatePeriodFinancialSummary(txs);

    // Bank: 220000 - 10000 - 10000 = 200000
    // Loan balance: 200000 - 10000 - 8500 = 181500
    // Net Worth: 200000 - 181500 = 18500 (decreased ONLY by 1500 interest!)
    expect(accounts.find((a) => a.id === "acc_hdfc")?.balance).toBe(200000);
    expect(accounts.find((a) => a.id === "acc_car_loan")?.balance).toBe(181500);
    expect(summary.personalSpend).toBe(1500);
    expect(summary.totalLoanPrincipalRepaid).toBe(18500);
    expect(breakdown.totalNetWorth).toBe(18500);
    expect(breakdown.totalNetWorth).toBe(oracle.netWorth);
  });

  it("Scenario 13-17: Lending, partial/full settlement, equal & unequal shared splits, and FIFO pending reconciliation", async () => {
    const hdfc = makeAccount({
      id: "acc_hdfc",
      name: "HDFC Bank",
      type: "bank",
      balance: 20000,
      isDefault: true,
    });
    const friendA = makePerson({ id: "p_a", name: "Rijosh", netBalance: 0 });
    const friendB = makePerson({ id: "p_b", name: "Jithu", netBalance: 0 });
    const friendC = makePerson({ id: "p_c", name: "Sreerag", netBalance: 0 });
    await db.accounts.add(hdfc);
    await db.people.bulkAdd([friendA, friendB, friendC]);

    // 16. Shared expense with equal split: ₹1,000 among 4 people
    const eqAlloc = allocateEqualSplit(1000, ["user", "p_a", "p_b", "p_c"]);
    expect(validateSplitReconciliation(1000, eqAlloc).isValid).toBe(true);
    await recordTransaction(
      db,
      makeTx({
        id: "tx_eq_split",
        type: "shared_expense",
        title: "Flat Groceries",
        date: "2026-12-01T12:00:00.000Z",
        amount: 1000,
        personalExpenseAmount: 250,
        accountId: "acc_hdfc",
        categoryId: "cat_groceries",
        splits: eqAlloc.map((a) => ({
          personId: a.participantId,
          amount: a.amount,
          isSettled: a.participantId === "user",
        })),
      }),
    );

    // 17. Shared expense with unequal split: ₹1,000 -> User ₹400, Rijosh ₹350, Jithu ₹250
    await recordTransaction(
      db,
      makeTx({
        id: "tx_uneq_split",
        type: "shared_expense",
        title: "Dinner Unequal",
        date: "2026-12-02T12:00:00.000Z",
        amount: 1000,
        personalExpenseAmount: 400,
        accountId: "acc_hdfc",
        categoryId: "cat_food",
        splits: [
          { personId: "user", amount: 400, isSettled: true },
          { personId: "p_a", amount: 350, isSettled: false },
          { personId: "p_b", amount: 250, isSettled: false },
        ],
      }),
    );

    // 13. Lend ₹500 to Rijosh
    await recordTransaction(
      db,
      makeTx({
        id: "tx_lent_a",
        type: "lent",
        title: "Lent to Rijosh",
        date: "2026-12-03T12:00:00.000Z",
        amount: 500,
        accountId: "acc_hdfc",
        splits: [{ personId: "p_a", amount: 500, isSettled: false }],
      }),
    );

    // At this point:
    // Bank: 20000 - 1000 - 1000 - 500 = 17500
    // Rijosh owes: 250 + 350 + 500 = 1100
    // Jithu owes: 250 + 250 = 500
    // Sreerag owes: 250
    // Total Receivables = 1850
    // Personal Expense = 250 + 400 = 650 (NOT 2500!)
    // Net Worth = 17500 + 1850 = 19350 = 20000 - 650
    let accounts = await db.accounts.toArray();
    let people = await db.people.toArray();
    let txs = await db.transactions.toArray();
    let breakdown = calculateAvailableToSpend(accounts, [], people, txs);
    const summary = calculatePeriodFinancialSummary(txs);

    expect(accounts[0].balance).toBe(17500);
    expect(breakdown.totalReceivables).toBe(1850);
    expect(breakdown.availableToSpend).toBe(17500); // Receivables excluded from Available to Spend
    expect(summary.personalSpend).toBe(650);
    expect(breakdown.totalNetWorth).toBe(19350);

    // 14. Partial settlement from Rijosh: ₹400 (clears tx_eq_split 250 + 150 of tx_uneq_split!)
    await recordTransaction(
      db,
      makeTx({
        id: "tx_part_settle_a",
        type: "settlement_received",
        title: "Rijosh Partial GPay",
        date: "2026-12-04T12:00:00.000Z",
        amount: 400,
        accountId: "acc_hdfc",
        paidByPersonId: "p_a",
        splits: [{ personId: "p_a", amount: 400, isSettled: true }],
      }),
    );

    let rijosh = (await db.people.get("p_a"))!;
    expect(rijosh.netBalance).toBe(700);
    let rijoshTxs = (await db.transactions.toArray()).filter(
      (tx) =>
        tx.paidByPersonId === "p_a" ||
        tx.splits.some((s) => s.personId === "p_a"),
    );
    let pendingRijosh = computePersonPendingItems(rijosh, rijoshTxs);
    const pendingTotal = pendingRijosh.reduce((s, i) => s + i.shareAmount, 0);
    expect(pendingTotal).toBe(700); // Exact FIFO reconciliation!
    expect(pendingRijosh.some((i) => i.tx.id === "tx_eq_split")).toBe(false);

    // 15. Full settlement of remaining ₹700 from Rijosh
    await recordTransaction(
      db,
      makeTx({
        id: "tx_full_settle_a",
        type: "settlement_received",
        title: "Rijosh Full Settlement",
        date: "2026-12-05T12:00:00.000Z",
        amount: 700,
        accountId: "acc_hdfc",
        paidByPersonId: "p_a",
        splits: [{ personId: "p_a", amount: 700, isSettled: true }],
      }),
    );

    rijosh = (await db.people.get("p_a"))!;
    expect(rijosh.netBalance).toBe(0);
    rijoshTxs = (await db.transactions.toArray()).filter(
      (tx) =>
        tx.paidByPersonId === "p_a" ||
        tx.splits.some((s) => s.personId === "p_a"),
    );
    pendingRijosh = computePersonPendingItems(rijosh, rijoshTxs);
    expect(pendingRijosh).toHaveLength(0); // Settled friend shows ZERO pending dues!

    txs = await db.transactions.toArray();
    expect(calculatePeriodFinancialSummary(txs).totalIncome).toBe(0); // Zero false income!
  });

  it("Scenario 18-19 & 21-22: Recurring monthly expense, duplicate confirmation prevention, edit, and deletion with installment revert", async () => {
    const hdfc = makeAccount({
      id: "acc_hdfc",
      name: "HDFC Bank",
      type: "bank",
      balance: 30000,
      isDefault: true,
    });
    await db.accounts.add(hdfc);

    const rentComm: RecurringCommitment = {
      id: "rec_rent",
      name: "PG Rent",
      type: "recurring_expense",
      amount: 9000,
      accountId: "acc_hdfc",
      categoryId: "cat_expenses",
      frequency: "monthly",
      dayOfMonth: 5,
      startDate: "2026-01-01",
      totalInstallments: 12,
      paidInstallments: 2,
      remainingAmount: 90000,
      isReservedCommitment: true,
      isActive: true,
      createdAt: NOW,
      updatedAt: NOW,
    };
    await db.recurringCommitments.add(rentComm);

    const refDate = new Date(2026, 11, 5, 12, 0, 0); // Dec 5, 2026 local

    // Before confirmation: 9000 reserved
    let breakdown = calculateAvailableToSpend(
      await db.accounts.toArray(),
      [rentComm],
      [],
      [],
      refDate,
    );
    expect(breakdown.availableToSpend).toBe(21000);

    // 19. Attempt concurrent duplicate confirmation of the same monthly commitment!
    const [res1, res2] = await Promise.all([
      confirmRecurringCommitmentAtomic(db, rentComm, [hdfc], [], refDate),
      confirmRecurringCommitmentAtomic(db, rentComm, [hdfc], [], refDate),
    ]);

    const confirmedCount = [!res1.alreadyConfirmed, !res2.alreadyConfirmed].filter(
      Boolean,
    ).length;
    expect(confirmedCount).toBe(1);

    const txsAfter = await db.transactions.toArray();
    expect(txsAfter).toHaveLength(1);
    expect((await db.accounts.get("acc_hdfc"))?.balance).toBe(21000);
    expect((await db.recurringCommitments.get("rec_rent"))?.paidInstallments).toBe(3);
    expect((await db.recurringCommitments.get("rec_rent"))?.remainingAmount).toBe(81000);

    // Anti-double-deduction invariant: availableToSpend stays 21000!
    breakdown = calculateAvailableToSpend(
      await db.accounts.toArray(),
      await db.recurringCommitments.toArray(),
      [],
      txsAfter,
      refDate,
    );
    expect(breakdown.hdfcReservedCommitments).toBe(0);
    expect(breakdown.availableToSpend).toBe(21000);

    // 21. Transaction edit: change amount from 9000 to 9500
    const createdTx = txsAfter[0];
    const editedTx: Transaction = {
      ...createdTx,
      amount: 9500,
      personalExpenseAmount: 9500,
    };
    await updateTransaction(db, createdTx, editedTx);
    expect((await db.accounts.get("acc_hdfc"))?.balance).toBe(20500);

    // 22. Transaction deletion: must revert bank balance AND revert recurring paidInstallments/remainingAmount!
    await deleteTransaction(db, createdTx.id);
    expect((await db.accounts.get("acc_hdfc"))?.balance).toBe(30000);
    expect((await db.recurringCommitments.get("rec_rent"))?.paidInstallments).toBe(2);
    expect((await db.recurringCommitments.get("rec_rent"))?.remainingAmount).toBe(90500);
  });

  it("Scenario 24-29: Multi-account, month-end, year-end, leap-year, zero-value, and large INR amounts", async () => {
    const accounts: Account[] = [
      makeAccount({ id: "a_bank1", name: "HDFC", type: "bank", balance: 100000, isDefault: true }),
      makeAccount({ id: "a_bank2", name: "Canara", type: "bank", balance: 250000 }),
      makeAccount({ id: "a_wallet", name: "Amazon Pay", type: "wallet", balance: 1500.5 }),
      makeAccount({ id: "a_cash", name: "Cash", type: "cash", balance: 750.25 }),
      makeAccount({ id: "a_rd", name: "RD", type: "investment", balance: 60000 }),
      makeAccount({ id: "a_other", name: "Gold ETF", type: "other", balance: 25000 }),
      makeAccount({ id: "a_cc", name: "CC", type: "credit_card", balance: 12000 }),
      makeAccount({ id: "a_loan", name: "Edu Loan", type: "loan", balance: 100000 }),
    ];
    await db.accounts.bulkAdd(accounts);

    // 25. Month-end & 26. Year-end date keys & formatting
    expect(toLocalDateKey("2026-11-30")).toBe("2026-11-30");
    expect(toLocalDateKey("2026-12-31")).toBe("2026-12-31");
    expect(formatDate("2026-11-30")).toContain("30");
    expect(formatINR(-0.001)).toBe("₹0.00"); // No "-₹0.00"!

    // 27. Leap-year checks
    expect(getLastDayOfMonth(2024, 1)).toBe(29);
    expect(getLastDayOfMonth(2026, 1)).toBe(28);
    expect(computeCycleForStartDate("2024-01-27")).toEqual({
      startDate: "2024-01-27",
      endDate: "2024-02-29",
      isCustom: true,
    });
    expect(computeCycleForStartDate("2026-12-27")).toEqual({
      startDate: "2026-12-27",
      endDate: "2027-01-31",
      isCustom: true,
    });

    // 28. Zero-value transaction
    const zeroTx = makeTx({
      id: "tx_zero",
      type: "expense",
      title: "Zero Promo",
      date: "2024-02-29",
      amount: 0,
      personalExpenseAmount: 0,
      accountId: "a_bank1",
      categoryId: "cat_food",
    });
    await recordTransaction(db, zeroTx);
    expect((await db.accounts.get("a_bank1"))?.balance).toBe(100000);

    // 29. Large financial amount: ₹12,34,56,789.99 income + ₹0.01 expense
    const largeAmount = 123456789.99;
    await recordTransaction(
      db,
      makeTx({
        id: "tx_large_inc",
        type: "income",
        title: "Property Sale",
        date: "2026-12-31",
        amount: largeAmount,
        accountId: "a_bank1",
      }),
    );
    await recordTransaction(
      db,
      makeTx({
        id: "tx_paisa_exp",
        type: "expense",
        title: "Paisa Test",
        date: "2026-12-31",
        amount: 0.01,
        personalExpenseAmount: 0.01,
        accountId: "a_bank1",
        categoryId: "cat_food",
      }),
    );

    const updatedAccounts = await db.accounts.toArray();
    const txs = await db.transactions.toArray();
    const oracle = independentLedgerOracle(updatedAccounts, [], txs);
    const breakdown = calculateAvailableToSpend(updatedAccounts, [], [], txs);
    const summary = calculatePeriodFinancialSummary(txs);

    expect(toPaise(1.005)).toBe(101);
    expect(toRupees(toPaise(largeAmount))).toBe(largeAmount);
    expect(updatedAccounts.find((a) => a.id === "a_bank1")?.balance).toBe(
      123556789.98,
    );
    expect(summary.personalSpend).toBe(0.01); // Zero-value tx NOT treated as tx.amount
    expect(summary.totalIncome).toBe(largeAmount);
    expect(breakdown.totalNetWorth).toBe(oracle.netWorth);
  });

  it("Scenario 30: Concurrent double-delete, atomic cascade account deletion, and person deletion guards", async () => {
    const hdfc = makeAccount({
      id: "acc_hdfc",
      name: "HDFC",
      type: "bank",
      balance: 10000,
      isDefault: true,
    });
    const sbi = makeAccount({
      id: "acc_sbi",
      name: "SBI",
      type: "bank",
      balance: 5000,
    });
    const friend = makePerson({ id: "p_1", name: "Alan", netBalance: 0 });
    const grp: Group = {
      id: "g_1",
      name: "PG",
      memberIds: ["p_1"],
      defaultSplitType: "equal",
      createdAt: NOW,
      updatedAt: NOW,
    };
    await db.accounts.bulkAdd([hdfc, sbi]);
    await db.people.add(friend);
    await db.groups.add(grp);

    await recordTransaction(
      db,
      makeTx({
        id: "tx_1",
        type: "expense",
        title: "Lunch",
        date: "2026-12-06",
        amount: 1000,
        accountId: "acc_hdfc",
      }),
    );

    // Concurrent double-delete MUST only revert once!
    await Promise.all([
      deleteTransaction(db, "tx_1"),
      deleteTransaction(db, "tx_1"),
    ]);
    expect((await db.accounts.get("acc_hdfc"))?.balance).toBe(10000);

    // Shared split referencing friend
    await recordTransaction(
      db,
      makeTx({
        id: "tx_2",
        type: "shared_expense",
        title: "Group Bill",
        date: "2026-12-06",
        amount: 1000,
        personalExpenseAmount: 500,
        accountId: "acc_sbi",
        splits: [
          { personId: "user", amount: 500, isSettled: true },
          { personId: "p_1", amount: 500, isSettled: false },
        ],
      }),
    );

    // Person with unsettled balance cannot be deleted
    await expect(safeDeletePerson(db, "p_1")).rejects.toThrow(/active balance/);

    // Cascade delete of SBI atomically reverts tx_2 and clears Alan's netBalance back to 0
    const res = await safeDeleteAccount(db, "acc_sbi", "cascade_revert");
    expect(res.transactionsReverted).toBe(1);
    expect((await db.people.get("p_1"))?.netBalance).toBe(0);

    // Now Alan can be safely deleted and is removed from group g_1
    await safeDeletePerson(db, "p_1");
    expect(await db.people.get("p_1")).toBeUndefined();
    expect((await db.groups.get("g_1"))?.memberIds).toEqual([]);
  });

  it("Property-Based Accounting Invariant: Assets - Liabilities === Initial Equity + Income - Net Personal Spend across mixed transaction sequences", async () => {
    const initialAccounts: Account[] = [
      makeAccount({ id: "bank1", name: "HDFC", type: "bank", balance: 50000, isDefault: true }),
      makeAccount({ id: "bank2", name: "Canara", type: "bank", balance: 25000 }),
      makeAccount({ id: "cc1", name: "MoneyBack", type: "credit_card", balance: 2000 }),
      makeAccount({ id: "loan1", name: "Phone Loan", type: "loan", balance: 15000 }),
      makeAccount({ id: "rd1", name: "ICCSL RD", type: "investment", balance: 10000 }),
    ];
    const initialPeople: Person[] = [
      makePerson({ id: "p1", name: "Rijosh", netBalance: 0 }),
      makePerson({ id: "p2", name: "Jithu", netBalance: 0 }),
    ];
    await db.accounts.bulkAdd(initialAccounts);
    await db.people.bulkAdd(initialPeople);

    // Initial Equity = 50000 + 25000 + 10000 - 2000 - 15000 = 68000
    const initialEquity = 68000;

    const sequence: Transaction[] = [
      makeTx({ id: "t1", type: "income", title: "Bonus", date: "2026-12-01", amount: 15000.55, accountId: "bank1" }),
      makeTx({ id: "t2", type: "expense", title: "Rent", date: "2026-12-02", amount: 8500.25, accountId: "bank1", categoryId: "cat_expenses" }),
      makeTx({ id: "t3", type: "transfer", title: "Save RD", date: "2026-12-03", amount: 3000, accountId: "bank1", toAccountId: "rd1" }),
      makeTx({ id: "t4", type: "shared_expense", title: "Dinner", date: "2026-12-04", amount: 1000, personalExpenseAmount: 333.34, accountId: "cc1", categoryId: "cat_food", splits: [{ personId: "user", amount: 333.34, isSettled: true }, { personId: "p1", amount: 333.33, isSettled: false }, { personId: "p2", amount: 333.33, isSettled: false }] }),
      makeTx({ id: "t5", type: "shared_expense", title: "Friend Paid", date: "2026-12-05", amount: 450.5, personalExpenseAmount: 450.5, accountId: "bank1", paidByPersonId: "p1", categoryId: "cat_food", splits: [{ personId: "user", amount: 450.5, isSettled: false }, { personId: "p1", amount: 450.5, isSettled: true }] }),
      makeTx({ id: "t6", type: "lent", title: "Loan to Jithu", date: "2026-12-06", amount: 1200, accountId: "bank2", splits: [{ personId: "p2", amount: 1200, isSettled: false }] }),
      makeTx({ id: "t7", type: "settlement_received", title: "Jithu GPay", date: "2026-12-07", amount: 533.33, accountId: "bank1", paidByPersonId: "p2", splits: [{ personId: "p2", amount: 533.33, isSettled: true }] }),
      makeTx({ id: "t8", type: "settlement_paid", title: "Pay Rijosh", date: "2026-12-08", amount: 117.17, accountId: "bank1", splits: [{ personId: "p1", amount: 117.17, isSettled: true }] }),
      makeTx({ id: "t9", type: "credit_card_payment", title: "CC Pay", date: "2026-12-09", amount: 2500, accountId: "bank1", toAccountId: "cc1" }),
      makeTx({ id: "t10", type: "refund", title: "Partial Refund", date: "2026-12-10", amount: 200.1, personalExpenseAmount: 200.1, accountId: "cc1", categoryId: "cat_food" }),
      makeTx({ id: "t11", type: "loan_received", title: "Top-up Loan", date: "2026-12-11", amount: 5000, accountId: "bank1", toAccountId: "loan1" }),
      makeTx({ id: "t12", type: "loan_repayment", title: "Loan EMI", date: "2026-12-12", amount: 4250, interestAmount: 250, personalExpenseAmount: 250, accountId: "bank1", toAccountId: "loan1", categoryId: "cat_financial" }),
    ];

    for (const tx of sequence) {
      await recordTransaction(db, tx);

      const curAccounts = await db.accounts.toArray();
      const curPeople = await db.people.toArray();
      const curTxs = await db.transactions.toArray();

      const breakdown = calculateAvailableToSpend(curAccounts, [], curPeople, curTxs);
      const summary = calculatePeriodFinancialSummary(curTxs);
      const oracle = independentLedgerOracle(curAccounts, curPeople, curTxs);

      // Invariant 1: Net Worth === Assets - Liabilities
      expect(breakdown.totalNetWorth).toBe(oracle.netWorth);
      // Invariant 2: Net Worth === Initial Equity + Genuine Income - Net Personal Spend
      const expectedEquity =
        Math.round(
          (initialEquity + summary.totalIncome - summary.personalSpend) * 100,
        ) / 100;
      expect(breakdown.totalNetWorth).toBe(expectedEquity);
    }

    // Verify reconciliation engine produces zero drift on consistent ledger
    const recon = await reconcileAllBalances(db);
    expect(recon.discrepanciesFound).toBe(0);
  });

  it("Reporting Consistency: BudgetView (aggregateBudgetSpending), PeriodSummary, and Analytics match on identical transactions", async () => {
    const accounts: Account[] = [
      makeAccount({ id: "bank", name: "HDFC", type: "bank", balance: 50000 }),
      makeAccount({ id: "rd", name: "ICCSL RD", type: "investment", balance: 5000 }),
    ];
    const subcats: Subcategory[] = [
      { id: "sub_tea", categoryId: "cat_food", name: "Tea", createdAt: NOW, updatedAt: NOW },
    ];
    const txs: Transaction[] = [
      makeTx({ id: "1", type: "expense", title: "Tea", date: "2026-12-02T12:00:00Z", amount: 25.5, personalExpenseAmount: 25.5, accountId: "bank", categoryId: "cat_food", subcategoryId: "sub_tea" }),
      makeTx({ id: "2", type: "shared_expense", title: "Dinner", date: "2026-12-03T12:00:00Z", amount: 1200, personalExpenseAmount: 400.25, accountId: "bank", categoryId: "cat_food" }),
      makeTx({ id: "3", type: "refund", title: "Swiggy Refund", date: "2026-12-04T12:00:00Z", amount: 100, personalExpenseAmount: 100, accountId: "bank", categoryId: "cat_food" }),
      makeTx({ id: "4", type: "transfer", title: "RD Transfer", date: "2026-12-05T12:00:00Z", amount: 2000, accountId: "bank", toAccountId: "rd" }),
      makeTx({ id: "5", type: "transfer", title: "RD Withdrawal", date: "2026-12-05T13:00:00Z", amount: 1000, accountId: "rd", toAccountId: "bank", categoryId: "cat_investments" }),
      makeTx({ id: "6", type: "expense", title: "Uncategorized Fee", date: "2026-12-06T12:00:00Z", amount: 50, personalExpenseAmount: 50, accountId: "bank" }),
      makeTx({ id: "7", type: "loan_repayment", title: "EMI", date: "2026-12-06T14:00:00Z", amount: 5200, interestAmount: 200, personalExpenseAmount: 200, accountId: "bank", categoryId: "cat_financial" }),
    ];

    const dateFilter = (k: string) => k.slice(0, 7) === "2026-12";
    const budgetSummary = aggregateBudgetSpending({
      transactions: txs,
      accounts,
      subcategories: subcats,
      teaSubcategory: subcats[0],
      dateMatches: dateFilter,
    });
    const periodSummary = calculatePeriodFinancialSummary(txs, dateFilter);

    // Expected personal spend: 25.50 + 400.25 - 100 + 50 + 200 = 575.75
    expect(budgetSummary.totalMonthSpend).toBe(575.75);
    expect(periodSummary.personalSpend).toBe(575.75);
    expect(budgetSummary.map.get("cat_food")).toBe(325.75);
    expect(periodSummary.categorySpendMap.get("cat_food")).toBe(325.75);
    // RD deposit counted (2000), RD withdrawal NOT counted!
    expect(budgetSummary.map.get("cat_investments")).toBe(2000);
  });

  it("Backup & Restore Round-Trip Reconciliation (Plain + Encrypted) and Schema Validation Guards", async () => {
    const hdfc = makeAccount({ id: "acc_1", name: "HDFC", type: "bank", balance: 45123.45, isDefault: true });
    const cc = makeAccount({ id: "acc_cc", name: "Card", type: "credit_card", balance: 3200.5 });
    const cat: Category = { id: "cat_1", name: "Food", type: "expense", icon: "Utensils", color: "#fff", createdAt: NOW, updatedAt: NOW };
    const sub: Subcategory = { id: "sub_1", categoryId: "cat_1", name: "Tea", createdAt: NOW, updatedAt: NOW };
    const person = makePerson({ id: "p_1", name: "Sreerag", netBalance: 500 });
    const grp: Group = { id: "g_1", name: "514", memberIds: ["p_1"], defaultSplitType: "equal", createdAt: NOW, updatedAt: NOW };
    const comm: RecurringCommitment = { id: "r_1", name: "Rent", type: "recurring_expense", amount: 8000, accountId: "acc_1", categoryId: "cat_1", frequency: "monthly", dayOfMonth: 1, startDate: "2026-01-01", paidInstallments: 0, isReservedCommitment: true, isActive: true, createdAt: NOW, updatedAt: NOW };
    const tx = makeTx({ id: "tx_1", type: "expense", title: "Tea", date: "2026-12-06", amount: 20, accountId: "acc_1", categoryId: "cat_1", subcategoryId: "sub_1" });

    await db.accounts.bulkAdd([hdfc, cc]);
    await db.categories.add(cat);
    await db.subcategories.add(sub);
    await db.people.add(person);
    await db.groups.add(grp);
    await db.recurringCommitments.add(comm);
    await db.transactions.add(tx);

    const origBreakdown = calculateAvailableToSpend(
      await db.accounts.toArray(),
      await db.recurringCommitments.toArray(),
      await db.people.toArray(),
      await db.transactions.toArray(),
    );

    const plainJson = await exportPlainBackup(db);
    const encJson = await exportEncryptedBackup("AuditPass#2026", db);

    const restoreDb = new FinanceTrackerDatabase(
      `fintrack_restore_${Date.now()}_${Math.random()}`,
    );
    await restoreDb.open();
    await restoreBackup(encJson, "AuditPass#2026", restoreDb);

    const restoredBreakdown = calculateAvailableToSpend(
      await restoreDb.accounts.toArray(),
      await restoreDb.recurringCommitments.toArray(),
      await restoreDb.people.toArray(),
      await restoreDb.transactions.toArray(),
    );

    expect(restoredBreakdown).toEqual(origBreakdown);
    expect(await restoreDb.subcategories.count()).toBe(1);
    expect(await restoreDb.groups.count()).toBe(1);
    expect(JSON.parse(plainJson).data.transactions).toHaveLength(1);

    // Reject duplicate IDs, negative transaction amounts, and invalid types
    const badDup = JSON.parse(plainJson);
    badDup.data.accounts.push({ ...hdfc });
    expect(validateBackupSchema(badDup).isValid).toBe(false);

    const badNegTx = JSON.parse(plainJson);
    badNegTx.data.transactions[0].amount = -50;
    expect(validateBackupSchema(badNegTx).isValid).toBe(false);

    // Failed restore must NOT wipe existing restoreDb
    await expect(
      restoreBackup(JSON.stringify(badNegTx), undefined, restoreDb),
    ).rejects.toThrow(/validation failed/);
    expect(await restoreDb.accounts.count()).toBe(2);
  });

  it("Cashew Importer Integrity: Lent transactions update friend receivables, CC payments map properly, and opening balances survive", async () => {
    const hdfc = makeAccount({
      id: "acc_hdfc_bank",
      name: "HDFC Bank",
      type: "bank",
      balance: 15000,
      initialBalance: undefined, // Simulates pre-existing manual balance without initialBalance!
    });
    const cc = makeAccount({
      id: "acc_hdfc_moneyback_",
      name: "HDFC MoneyBack+",
      type: "credit_card",
      balance: 2000,
      initialBalance: 2000,
    });
    await db.accounts.bulkAdd([hdfc, cc]);

    const csv =
      "Account,Amount,Amount (Unpaid),Type,Title,Note,Date,Is Income?,Tags,Category,Subcategory\n" +
      "HDFC Bank,-1000.00,,Transfer,CC Bill,Transferred Balance → HDFC MoneyBack+,2026-12-05 21:00:00,false,,Balance Correction,\n" +
      "HDFC Bank,-500.00,500.00,Expense,Rijosh,Lunch loan,2026-12-04 20:30:00,false,,Friends,Lent\n";

    const preview = await previewCashewCSV(csv, db);
    expect(preview.validRows).toBe(2);

    const res = await importCashewCSV(csv, db);
    expect(res.transactionsAdded).toBe(2);

    const txs = await db.transactions.toArray();
    const ccPayTx = txs.find((t) => t.title === "CC Bill");
    const lentTx = txs.find((t) => t.title.includes("Lent"));

    expect(ccPayTx?.type).toBe("credit_card_payment");
    expect(lentTx?.type).toBe("lent"); // Previously misclassified as "expense"!

    const rijosh = await db.people
      .filter((p) => p.name.toLowerCase() === "rijosh")
      .first();
    expect(rijosh?.netBalance).toBe(500); // Receivable properly booked!

    // HDFC opening balance 15000 - 1000 - 500 = 13500 (NOT wiped to -1500!)
    expect((await db.accounts.get("acc_hdfc_bank"))?.balance).toBe(13500);
    // CC liability 2000 - 1000 = 1000
    expect((await db.accounts.get("acc_hdfc_moneyback_"))?.balance).toBe(1000);
  });

  it("Edge Cases: Friend-paid shared expense & settlement_paid, friend loan, yearly commitment filtering, IST midnight boundaries, reconcileAllBalances, and tampered backup protection", async () => {
    const hdfc = makeAccount({
      id: "acc_hdfc",
      name: "HDFC Bank",
      type: "bank",
      balance: 20000,
      isDefault: true,
    });
    const friend = makePerson({ id: "p_sreerag", name: "Sreerag", netBalance: 0 });
    await db.accounts.add(hdfc);
    await db.people.add(friend);

    // 1. Friend paid shared bill (user's share ₹450): Bank untouched, Payable -450
    await recordTransaction(
      db,
      makeTx({
        id: "tx_friend_paid",
        type: "shared_expense",
        title: "Cab Ride",
        date: "2026-12-01T12:00:00.000Z",
        amount: 450,
        personalExpenseAmount: 450,
        accountId: "acc_hdfc",
        paidByPersonId: "p_sreerag",
        categoryId: "cat_transport",
        splits: [
          { personId: "user", amount: 450, isSettled: false },
          { personId: "p_sreerag", amount: 450, isSettled: true },
        ],
      }),
    );

    expect((await db.accounts.get("acc_hdfc"))?.balance).toBe(20000);
    expect((await db.people.get("p_sreerag"))?.netBalance).toBe(-450);

    // Friend loan received ₹1,000 -> Bank +1000, Friend payable -1450
    await recordTransaction(
      db,
      makeTx({
        id: "tx_friend_loan",
        type: "loan_received",
        title: "Borrowed from Sreerag",
        date: "2026-12-02T12:00:00.000Z",
        amount: 1000,
        accountId: "acc_hdfc",
        paidByPersonId: "p_sreerag",
      }),
    );
    expect((await db.accounts.get("acc_hdfc"))?.balance).toBe(21000);
    expect((await db.people.get("p_sreerag"))?.netBalance).toBe(-1450);

    // Pending items for payable must sum to 1450
    let sreerag = (await db.people.get("p_sreerag"))!;
    let sreeragTxs = await db.transactions.toArray();
    let pending = computePersonPendingItems(sreerag, sreeragTxs);
    expect(pending.every((i) => i.type === "payable")).toBe(true);
    expect(pending.reduce((s, i) => s + i.shareAmount, 0)).toBe(1450);

    // User settles ₹1,450 via settlement_paid -> Bank -1450, Friend netBalance 0, pending = []
    await recordTransaction(
      db,
      makeTx({
        id: "tx_pay_friend",
        type: "settlement_paid",
        title: "Paid back Sreerag",
        date: "2026-12-03T12:00:00.000Z",
        amount: 1450,
        accountId: "acc_hdfc",
        splits: [{ personId: "p_sreerag", amount: 1450, isSettled: true }],
      }),
    );

    sreerag = (await db.people.get("p_sreerag"))!;
    expect(sreerag.netBalance).toBe(0);
    expect(computePersonPendingItems(sreerag, await db.transactions.toArray())).toHaveLength(0);

    // 2. Reconcile heals artificial drift
    await db.accounts.update("acc_hdfc", { balance: 99999 });
    const recon = await reconcileAllBalances(db);
    expect(recon.discrepanciesFound).toBe(1);
    expect((await db.accounts.get("acc_hdfc"))?.balance).toBe(19550);

    // 3. Yearly commitment only due in its scheduled month (March), NOT December
    const yearlyComm: RecurringCommitment = {
      id: "rec_yearly",
      name: "Annual Insurance",
      type: "recurring_expense",
      amount: 12000,
      accountId: "acc_hdfc",
      categoryId: "cat_expenses",
      frequency: "yearly",
      dayOfMonth: 15,
      startDate: "2026-03-15",
      paidInstallments: 0,
      isReservedCommitment: true,
      isActive: true,
      createdAt: NOW,
      updatedAt: NOW,
    };
    expect(isCommitmentDueInCycle(yearlyComm, [], new Date(2026, 11, 6))).toBe(false);
    expect(isCommitmentDueInCycle(yearlyComm, [], new Date(2026, 2, 15))).toBe(true);

    // 4. Local vs UTC timestamp boundary check (local 00:30 on Dec 1 constructed locally)
    const dec1MorningLocal = new Date(2026, 11, 1, 0, 30, 0).toISOString();
    expect(toLocalDateKey(dec1MorningLocal)).toBe("2026-12-01");

    // 5. Calculator precision check
    expect(evaluateExpression("0.1 + 0.2")).toBe(0.3);
    expect(calculateTransactionDeltas(makeTx({ id: "z", type: "expense", title: "Zero", date: "2026-12-06", amount: 0, accountId: "acc_hdfc" })).accountDeltas.size).toBe(0);

    // 6. Tampered encrypted backup & wrong password guard
    const enc = await exportEncryptedBackup("SecretKey#99", db);
    await expect(restoreBackup(enc, "WrongKey#00", db)).rejects.toThrow(
      /Authentication Tag Mismatch/,
    );
    const parsedEnc = JSON.parse(enc);
    parsedEnc.ciphertext = btoa("tampered-bytes");
    await expect(
      restoreBackup(JSON.stringify(parsedEnc), "SecretKey#99", db),
    ).rejects.toThrow(/Authentication Tag Mismatch/);
    // DB must remain intact
    expect((await db.accounts.get("acc_hdfc"))?.balance).toBe(19550);
  });
});
