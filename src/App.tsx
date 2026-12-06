import { useEffect, useState, useCallback, useRef } from "react";
import { Plus } from "lucide-react";
import { db, ensureSeeded, resetDatabaseToDefaults } from "./db";
import { Snackbar } from "./components/ui/Snackbar";
import { formatINR } from "./utils/formatters";
import {
  type BudgetCycle,
  computeCycleForStartDate,
  formatCycleShortDate,
  getCyclePaceStats,
  resolveActiveCycle,
  toLocalDateKey,
} from "./utils/budgetCycle";
import type { RecurringCommitment } from "./types";
import { useFinanceData } from "./hooks/useFinanceData";
import { usePwaInstall } from "./hooks/usePwaInstall";
import { TopAppBar, type NavigationTab } from "./components/layout/TopAppBar";
import { BottomNavBar } from "./components/layout/BottomNavBar";
import { HomeView } from "./components/home/HomeView";
import { SplitsView } from "./components/splits/SplitsView";
import { BudgetView } from "./components/budget/BudgetView";
import { TransactionsView } from "./components/transactions/TransactionsView";
import { SettingsView } from "./components/settings/SettingsView";
import { AddTransactionModal } from "./components/modals/AddTransactionModal";
import { ManageAccountsModal } from "./components/modals/ManageAccountsModal";
import { ManagePeopleGroupsModal } from "./components/modals/ManagePeopleGroupsModal";
import { ManageCategoriesModal } from "./components/modals/ManageCategoriesModal";
import { ManageRecurringModal } from "./components/modals/ManageRecurringModal";
import { BackupRestoreModal } from "./components/modals/BackupRestoreModal";
import { UserNameModal } from "./components/modals/UserNameModal";
import { checkAndTriggerDailyReminder } from "./utils/notifications";

export default function App() {
  const [activeTab, setActiveTab] = useState<NavigationTab>("home");
  const [previousTab, setPreviousTab] = useState<NavigationTab>("home");
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showNotice = useCallback((msg: string, durationMs = 4000) => {
    setActionNotice(msg);
    if (noticeTimerRef.current) {
      clearTimeout(noticeTimerRef.current);
    }
    noticeTimerRef.current = setTimeout(() => setActionNotice(null), durationMs);
  }, []);

  // User Profile Name State
  const [userName, setUserName] = useState<string>(() => {
    try {
      return localStorage.getItem("fintrack_user_name") || "Bony";
    } catch {
      return "Bony";
    }
  });

  const [isNameModalOpen, setIsNameModalOpen] = useState<boolean>(() => {
    try {
      return localStorage.getItem("fintrack_user_name") === null;
    } catch {
      return false;
    }
  });

  const handleSaveUserName = (newName: string) => {
    try {
      localStorage.setItem("fintrack_user_name", newName);
    } catch {
      // ignore
    }
    setUserName(newName);
    setIsNameModalOpen(false);
  };

  // Modals Visibility State
  const [isAddTxOpen, setIsAddTxOpen] = useState(false);
  const [addTxInitialType, setAddTxInitialType] =
    useState<import("./types").TransactionType | undefined>(undefined);
  const [addTxInitialPersonId, setAddTxInitialPersonId] = useState<
    string | undefined
  >(undefined);
  const [editingTx, setEditingTx] =
    useState<import("./types").Transaction | null>(null);
  const [isAccountsOpen, setIsAccountsOpen] = useState(false);
  const [isPeopleOpen, setIsPeopleOpen] = useState(false);
  const [isCategoriesOpen, setIsCategoriesOpen] = useState(false);
  const [isRecurringOpen, setIsRecurringOpen] = useState(false);
  const [isBackupOpen, setIsBackupOpen] = useState(false);
  const [backupModalTab, setBackupModalTab] = useState<
    "backup" | "restore" | "cashew"
  >("backup");

  // Overall Monthly Spending Budget Target
  const [overallMonthlyBudget, setOverallMonthlyBudget] = useState<number>(
    () => {
      try {
        const stored = localStorage.getItem("fintrack_monthly_budget");
        return stored ? Number(stored) : 25000;
      } catch {
        return 25000;
      }
    },
  );

  const handleUpdateOverallBudget = (amount: number) => {
    setOverallMonthlyBudget(amount);
    try {
      localStorage.setItem("fintrack_monthly_budget", String(amount));
    } catch {
      // ignore
    }
    showNotice(`Overall monthly budget set to ${formatINR(amount)}.`);
  };

  // Custom Salary / Budget Cycle State (persisted in localStorage)
  const [storedBudgetCycle, setStoredBudgetCycle] =
    useState<BudgetCycle | null>(() => {
      try {
        const raw = localStorage.getItem("fintrack_budget_cycle");
        return raw ? (JSON.parse(raw) as BudgetCycle) : null;
      } catch {
        return null;
      }
    });

  const activeBudgetCycle = resolveActiveCycle(storedBudgetCycle);

  const handleRefreshBudgetCycle = () => {
    const todayKey = toLocalDateKey(new Date());
    const nextCycle = computeCycleForStartDate(todayKey);
    setStoredBudgetCycle(nextCycle);
    try {
      localStorage.setItem("fintrack_budget_cycle", JSON.stringify(nextCycle));
    } catch {
      // ignore
    }
    const { totalDays } = getCyclePaceStats(nextCycle);
    showNotice(
      `Budget cycle refreshed: ${formatCycleShortDate(nextCycle.startDate)} – ${formatCycleShortDate(nextCycle.endDate)} (${totalDays} days).`,
    );
  };

  const handleResetBudgetCycle = () => {
    setStoredBudgetCycle(null);
    try {
      localStorage.removeItem("fintrack_budget_cycle");
    } catch {
      // ignore
    }
    showNotice("Budget cycle reset to standard calendar month.");
  };

  const handleUpdateCategoryBudget = async (
    categoryId: string,
    monthlyBudget: number,
  ) => {
    try {
      await db.categories.update(categoryId, {
        monthlyBudget,
        updatedAt: new Date().toISOString(),
      });
      showNotice("Category budget limit saved.");
    } catch (err) {
      console.error("Failed to update category budget:", err);
    }
  };

  // Cashew Killer Architecture Banner Dismissal State
  const [showArchitectureBanner, setShowArchitectureBanner] = useState(() => {
    try {
      return localStorage.getItem("fintrack_dismiss_arch_banner") !== "true";
    } catch {
      return true;
    }
  });

  const handleDismissBanner = () => {
    setShowArchitectureBanner(false);
    try {
      localStorage.setItem("fintrack_dismiss_arch_banner", "true");
    } catch {
      // ignore
    }
  };

  // Financial Data Hook
  const finance = useFinanceData();

  // PWA Install Prompt Hook
  const pwa = usePwaInstall(showNotice);

  // Initialize and seed database if empty
  useEffect(() => {
    ensureSeeded().catch((err) =>
      console.error("Failed to seed IndexedDB:", err),
    );
  }, []);

  // Daily Push Notification Scheduler
  useEffect(() => {
    checkAndTriggerDailyReminder().catch((err) =>
      console.warn("FinTrack: Daily reminder startup check failed:", err),
    );

    const interval = setInterval(() => {
      checkAndTriggerDailyReminder().catch((err) =>
        console.warn("FinTrack: Daily reminder interval check failed:", err),
      );
    }, 30000);

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        checkAndTriggerDailyReminder().catch((err) =>
          console.warn(
            "FinTrack: Daily reminder visibility check failed:",
            err,
          ),
        );
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, []);

  const handleNavigate = (tab: NavigationTab) => {
    if (tab === "settings") {
      setPreviousTab(activeTab);
    }
    setActiveTab(tab);
  };

  const handleConfirmRecurring = async (comm: RecurringCommitment) => {
    try {
      await finance.confirmRecurringCommitment(comm);
      showNotice(
        `Confirmed & recorded payment of ${formatINR(comm.amount)} for ${comm.name}!`,
        5000,
      );
    } catch (err) {
      console.error(err);
    }
  };

  const handleDeleteTx = async (txId: string) => {
    if (
      confirm(
        "Delete this transaction and revert all account and friend balances?",
      )
    ) {
      try {
        await finance.deleteTransactionWithRevert(txId);
        showNotice("Transaction deleted and balances reverted.");
      } catch (err) {
        console.error(err);
      }
    }
  };

  const handleSimulateSettlement = async (
    personId: string,
    personName: string,
    amount: number,
  ) => {
    try {
      await finance.simulateFriendSettlement(personId, personName, amount);
      showNotice(
        `Recorded ₹${amount.toFixed(2)} settlement from ${personName}. Liquid balance increased; friend debt cleared; ₹0 counted as income!`,
        5000,
      );
    } catch (err) {
      console.error(err);
    }
  };

  const handleResetData = async () => {
    if (
      confirm(
        "Reset App & Clear All Data?\n\nThis will wipe all transactions, friends, groups, commitments, and reset account balances to 0.00.\n\nAre you sure you want to proceed?",
      )
    ) {
      try {
        await resetDatabaseToDefaults();
        localStorage.removeItem("fintrack_monthly_budget");
        localStorage.removeItem("fintrack_budget_cycle");
        setStoredBudgetCycle(null);
        setOverallMonthlyBudget(25000);
        showNotice("App reset successfully to clean factory state.");
      } catch (err) {
        console.error(err);
      }
    }
  };

  return (
    <div className="min-h-screen bg-[#0e0f12] text-[#e2e2e7] flex flex-col font-sans">
      {/* Android 17 / Material 3 Top App Bar */}
      <TopAppBar
        activeTab={activeTab}
        previousTab={previousTab}
        userName={userName}
        recurringCount={finance.recurringCommitments.length}
        transactionsCount={finance.transactions.length}
        peopleCount={finance.people.length}
        onNavigate={handleNavigate}
        onBackFromSettings={() => setActiveTab(previousTab)}
      />

      {/* Main Content Area */}
      <main
        className="flex-1 w-full max-w-5xl mx-auto pt-3 sm:pt-4"
        style={{
          paddingLeft: "max(0.75rem, env(safe-area-inset-left, 0px))",
          paddingRight: "max(0.75rem, env(safe-area-inset-right, 0px))",
          paddingBottom: "calc(8rem + env(safe-area-inset-bottom, 0px))",
        }}
      >
        {activeTab === "home" && (
          <HomeView
            breakdown={finance.breakdown}
            accounts={finance.accounts}
            categories={finance.categories}
            transactions={finance.transactions}
            todaysTransactions={finance.todaysTransactions}
            dueCommitments={finance.dueCommitments}
            showArchitectureBanner={showArchitectureBanner}
            onDismissBanner={handleDismissBanner}
            onConfirmRecurring={handleConfirmRecurring}
            onOpenAddTx={() => setIsAddTxOpen(true)}
            onNavigateToTransactions={() => setActiveTab("transactions")}
          />
        )}

        {activeTab === "budget" && (
          <BudgetView
            accounts={finance.accounts}
            recurringCommitments={finance.recurringCommitments}
            categories={finance.categories}
            subcategories={finance.subcategories}
            transactions={finance.transactions}
            people={finance.people}
            breakdown={finance.breakdown}
            overallMonthlyBudget={overallMonthlyBudget}
            budgetCycle={activeBudgetCycle}
            onRefreshBudgetCycle={handleRefreshBudgetCycle}
            onResetBudgetCycle={handleResetBudgetCycle}
            onOpenAccounts={() => setIsAccountsOpen(true)}
            onOpenRecurring={() => setIsRecurringOpen(true)}
            onOpenSettings={() => handleNavigate("settings")}
          />
        )}

        {activeTab === "transactions" && (
          <TransactionsView
            transactions={finance.transactions}
            accounts={finance.accounts}
            categories={finance.categories}
            subcategories={finance.subcategories}
            groups={finance.groups}
            people={finance.people}
            onDeleteTx={handleDeleteTx}
            onEditTx={(tx) => {
              setEditingTx(tx);
              setIsAddTxOpen(true);
            }}
            onNewTx={() => setIsAddTxOpen(true)}
          />
        )}

        {activeTab === "splits" && (
          <SplitsView
            groups={finance.groups}
            people={finance.people}
            transactions={finance.transactions}
            totalReceivables={finance.breakdown.totalReceivables}
            totalPayables={finance.breakdown.totalPayables}
            onOpenPeople={() => setIsPeopleOpen(true)}
            onLendMoney={(personId) => {
              setAddTxInitialType("lent");
              setAddTxInitialPersonId(personId);
              setIsAddTxOpen(true);
            }}
            onSimulateSettlement={handleSimulateSettlement}
          />
        )}

        {activeTab === "settings" && (
          <SettingsView
            userName={userName}
            onEditName={() => setIsNameModalOpen(true)}
            accounts={finance.accounts}
            categories={finance.categories}
            subcategories={finance.subcategories}
            people={finance.people}
            groups={finance.groups}
            recurringCommitments={finance.recurringCommitments}
            overallMonthlyBudget={overallMonthlyBudget}
            onUpdateOverallBudget={handleUpdateOverallBudget}
            onUpdateCategoryBudget={handleUpdateCategoryBudget}
            installPrompt={pwa.installPrompt}
            isAppInstalled={pwa.isAppInstalled}
            onInstallApp={pwa.handleInstallApp}
            onOpenAccounts={() => setIsAccountsOpen(true)}
            onOpenPeople={() => setIsPeopleOpen(true)}
            onOpenCategories={() => setIsCategoriesOpen(true)}
            onOpenRecurring={() => setIsRecurringOpen(true)}
            onOpenBackup={() => {
              setBackupModalTab("backup");
              setIsBackupOpen(true);
            }}
            onOpenCashewImport={() => {
              setBackupModalTab("cashew");
              setIsBackupOpen(true);
            }}
            onResetData={handleResetData}
          />
        )}
      </main>

      {/* Floating Action Button (Material 3 Expressive 56x56px FAB, hidden in Settings) */}
      {activeTab !== "settings" && (
        <button
          type="button"
          onClick={() => setIsAddTxOpen(true)}
          title="New Transaction"
          aria-label="New Transaction"
          style={{
            bottom: "calc(5.75rem + env(safe-area-inset-bottom, 0px))",
            right: "max(1rem, env(safe-area-inset-right, 0px))",
          }}
          className="fixed sm:right-7 z-40 h-14 w-14 rounded-[18px] bg-[#a8c7fa] hover:bg-[#b8d4ff] text-[#062e6f] shadow-xl flex items-center justify-center active:scale-95 transition-transform"
        >
          <Plus className="h-6 w-6 stroke-[2.5]" />
        </button>
      )}

      {/* Floating Material 3 Snackbar */}
      <Snackbar message={actionNotice} onDismiss={() => setActionNotice(null)} />

      {/* Android 17 / Material 3 Bottom Navigation Bar */}
      <BottomNavBar activeTab={activeTab} onNavigate={handleNavigate} />

      {/* Modals Styled as Material 3 Bottom Sheets */}
      <AddTransactionModal
        isOpen={isAddTxOpen}
        onClose={() => {
          setIsAddTxOpen(false);
          setAddTxInitialType(undefined);
          setAddTxInitialPersonId(undefined);
          setEditingTx(null);
        }}
        accounts={finance.accounts}
        categories={finance.categories}
        subcategories={finance.subcategories}
        people={finance.people}
        groups={finance.groups}
        initialType={addTxInitialType}
        initialPersonId={addTxInitialPersonId}
        editingTx={editingTx}
        onSuccess={showNotice}
      />

      <ManageAccountsModal
        isOpen={isAccountsOpen}
        onClose={() => setIsAccountsOpen(false)}
        accounts={finance.accounts}
        onSuccess={showNotice}
      />

      <ManagePeopleGroupsModal
        isOpen={isPeopleOpen}
        onClose={() => setIsPeopleOpen(false)}
        people={finance.people}
        groups={finance.groups}
        onSuccess={showNotice}
      />

      <ManageCategoriesModal
        isOpen={isCategoriesOpen}
        onClose={() => setIsCategoriesOpen(false)}
        categories={finance.categories}
        subcategories={finance.subcategories}
        onSuccess={showNotice}
      />

      <ManageRecurringModal
        isOpen={isRecurringOpen}
        onClose={() => setIsRecurringOpen(false)}
        accounts={finance.accounts}
        categories={finance.categories}
        recurringCommitments={finance.recurringCommitments}
        onSuccess={showNotice}
      />

      <BackupRestoreModal
        isOpen={isBackupOpen}
        initialTab={backupModalTab}
        onClose={() => setIsBackupOpen(false)}
        onSuccess={showNotice}
      />

      <UserNameModal
        isOpen={isNameModalOpen}
        initialName={userName}
        onClose={() => setIsNameModalOpen(false)}
        onSave={handleSaveUserName}
      />
    </div>
  );
}
