import { useState } from "react";
import {
  Users,
  Tags,
  Repeat,
  ShieldCheck,
  RefreshCw,
  ChevronRight,
  Landmark,
  Info,
  FileSpreadsheet,
  PiggyBank,
  Smartphone,
  Download,
  CheckCircle2,
  Save,
  Bell,
  BellRing,
  Clock,
  AlertCircle,
  Check,
} from "lucide-react";
import type {
  Account,
  Category,
  Subcategory,
  Person,
  Group,
  RecurringCommitment,
} from "@/types";
import { formatINR } from "@/utils/formatters";
import {
  getReminderSettings,
  saveReminderSettings,
  requestNotificationPermission,
  sendTestNotification,
  getNotificationPermission,
  isNotificationSupported,
  type NotificationPermissionState,
} from "@/utils/notifications";
import { SurfaceCard } from "@/components/ui/SurfaceCard";
import { StatusBadge } from "@/components/ui/StatusBadge";

interface SettingsViewProps {
  userName?: string;
  onEditName?: () => void;
  accounts: Account[];
  categories: Category[];
  subcategories: Subcategory[];
  people: Person[];
  groups: Group[];
  recurringCommitments: RecurringCommitment[];
  overallMonthlyBudget: number;
  onUpdateOverallBudget: (amount: number) => void;
  onUpdateCategoryBudget: (categoryId: string, monthlyBudget: number) => void;
  installPrompt?: unknown;
  isAppInstalled?: boolean;
  onInstallApp?: () => void;
  onOpenAccounts: () => void;
  onOpenPeople: () => void;
  onOpenCategories: () => void;
  onOpenRecurring: () => void;
  onOpenBackup: () => void;
  onOpenCashewImport?: () => void;
  onResetData: () => void;
}

export function SettingsView({
  userName,
  onEditName,
  accounts,
  categories,
  subcategories,
  people,
  groups,
  recurringCommitments,
  overallMonthlyBudget,
  onUpdateOverallBudget,
  onUpdateCategoryBudget,
  installPrompt,
  isAppInstalled,
  onInstallApp,
  onOpenAccounts,
  onOpenPeople,
  onOpenCategories,
  onOpenRecurring,
  onOpenBackup,
  onOpenCashewImport,
  onResetData,
}: SettingsViewProps) {
  const [editingOverallBudget, setEditingOverallBudget] = useState(
    overallMonthlyBudget.toString(),
  );
  const [overallSaved, setOverallSaved] = useState(false);

  const [categoryBudgetInputs, setCategoryBudgetInputs] = useState<
    Record<string, string>
  >(() => {
    const map: Record<string, string> = {};
    for (const cat of categories) {
      if (cat.type === "expense" || cat.type === "both") {
        map[cat.id] = (cat.monthlyBudget || 0).toString();
      }
    }
    return map;
  });
  const [savedCategoryId, setSavedCategoryId] = useState<string | null>(null);

  const handleSaveOverallBudget = (e: React.FormEvent) => {
    e.preventDefault();
    const val = parseFloat(editingOverallBudget) || 0;
    onUpdateOverallBudget(val);
    setOverallSaved(true);
    setTimeout(() => setOverallSaved(false), 2500);
  };

  const handleCategoryInputChange = (catId: string, val: string) => {
    setCategoryBudgetInputs((prev) => ({ ...prev, [catId]: val }));
  };

  const handleSaveCategoryBudget = (catId: string) => {
    const val = parseFloat(categoryBudgetInputs[catId] || "0") || 0;
    onUpdateCategoryBudget(catId, val);
    setSavedCategoryId(catId);
    setTimeout(() => setSavedCategoryId(null), 2000);
  };

  const [reminderSettings, setReminderSettings] = useState(() =>
    getReminderSettings(),
  );
  const [permissionState, setPermissionState] =
    useState<NotificationPermissionState>(() => getNotificationPermission());
  const [testNotificationStatus, setTestNotificationStatus] = useState<{
    type: "success" | "error" | "loading" | null;
    message: string;
  }>({ type: null, message: "" });
  const [timeSavedNotice, setTimeSavedNotice] = useState(false);

  const handleToggleReminder = async () => {
    if (!isNotificationSupported()) {
      setTestNotificationStatus({
        type: "error",
        message: "Push notifications are not supported in this browser.",
      });
      return;
    }

    if (!reminderSettings.enabled) {
      let perm = getNotificationPermission();
      if (perm !== "granted") {
        perm = await requestNotificationPermission();
        setPermissionState(perm);
      }

      if (perm === "granted") {
        const updated = saveReminderSettings({ enabled: true });
        setReminderSettings(updated);
        setTestNotificationStatus({
          type: "success",
          message: `Daily reminder enabled for ${updated.time}.`,
        });
        setTimeout(
          () => setTestNotificationStatus({ type: null, message: "" }),
          4000,
        );
      } else if (perm === "denied") {
        setTestNotificationStatus({
          type: "error",
          message:
            "Notifications are blocked in your browser or phone settings.",
        });
      }
    } else {
      const updated = saveReminderSettings({ enabled: false });
      setReminderSettings(updated);
      setTestNotificationStatus({
        type: "success",
        message: "Daily reminder turned off.",
      });
      setTimeout(
        () => setTestNotificationStatus({ type: null, message: "" }),
        3000,
      );
    }
  };

  const handleTimeChange = (newTime: string) => {
    if (!newTime) return;
    const updated = saveReminderSettings({ time: newTime });
    setReminderSettings(updated);
    setTimeSavedNotice(true);
    setTimeout(() => setTimeSavedNotice(false), 2000);
  };

  const handleSendTestNotification = async () => {
    setTestNotificationStatus({
      type: "loading",
      message: "Sending test notification...",
    });
    const res = await sendTestNotification();
    setPermissionState(getNotificationPermission());

    if (res.success) {
      setTestNotificationStatus({
        type: "success",
        message: "Test notification sent! Check your notification shade.",
      });
    } else {
      setTestNotificationStatus({
        type: "error",
        message: res.message,
      });
    }
    setTimeout(() => {
      setTestNotificationStatus((prev) =>
        prev.type === "loading" ? { type: null, message: "" } : prev,
      );
    }, 6000);
  };

  const sumOfCategoryBudgets = categories
    .filter((c) => c.type === "expense" || c.type === "both")
    .reduce((sum, c) => {
      const inputVal = categoryBudgetInputs[c.id];
      const val =
        inputVal !== undefined
          ? parseFloat(inputVal) || 0
          : c.monthlyBudget || 0;
      return sum + val;
    }, 0);

  return (
    <div className="space-y-4 sm:space-y-5 max-w-4xl mx-auto pb-4">
      {/* 1. Personalization & Android PWA App */}
      <SurfaceCard className="overflow-hidden divide-y divide-[#252730]">
        <div className="px-4 sm:px-5 pt-4 pb-2.5">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-[#a8c7fa]">
            Personalisation &amp; App
          </span>
        </div>

        {/* Profile Row */}
        <div className="p-4 sm:px-5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="h-11 w-11 rounded-2xl bg-[#1a2536] text-[#d3e3fd] flex items-center justify-center font-bold text-base shrink-0">
              {userName ? userName.charAt(0).toUpperCase() : "B"}
            </div>
            <div className="min-w-0">
              <div className="text-sm font-semibold text-[#e4e5ea] truncate">
                {userName || "Bony"}
              </div>
              <div className="text-xs text-[#9b9ea9] truncate">
                Personal greeting name
              </div>
            </div>
          </div>

          {onEditName && (
            <button
              type="button"
              onClick={onEditName}
              className="min-h-[44px] px-4 py-2 rounded-full bg-[#1e2028] hover:bg-[#262934] text-xs font-semibold text-[#e4e5ea] transition-colors shrink-0 active:scale-95"
            >
              Edit Name
            </button>
          )}
        </div>

        {/* PWA Install Row */}
        <div className="p-4 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="h-11 w-11 rounded-2xl bg-[#1a2536] text-[#a8c7fa] flex items-center justify-center shrink-0">
              <Smartphone className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-semibold text-[#e4e5ea]">
                Android Standalone App
              </div>
              <div className="text-xs text-[#9b9ea9] mt-0.5">
                Offline-ready PWA installation
              </div>
            </div>
          </div>

          {isAppInstalled ? (
            <StatusBadge
              tone="success"
              icon={<CheckCircle2 className="h-3.5 w-3.5" />}
            >
              Installed
            </StatusBadge>
          ) : installPrompt && onInstallApp ? (
            <button
              type="button"
              onClick={onInstallApp}
              className="min-h-[44px] flex items-center justify-center gap-1.5 px-4 py-2 rounded-full bg-[#a8c7fa] hover:bg-[#b8d4ff] text-[#062e6f] text-xs font-semibold active:scale-95 transition-transform shrink-0"
            >
              <Download className="h-4 w-4" />
              <span>Install App</span>
            </button>
          ) : (
            <span className="text-xs text-[#9b9ea9] bg-[#121318] px-3 py-1.5 rounded-full self-start sm:self-auto">
              Chrome Menu ⋮ › Install App
            </span>
          )}
        </div>
      </SurfaceCard>

      {/* 2. Daily Expense Reminder */}
      <SurfaceCard className="p-4 sm:p-5 space-y-4">
        <div className="flex items-center justify-between gap-3 pb-3 border-b border-[#252730]">
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-10 w-10 rounded-2xl bg-[#251d36] text-[#d0bcff] flex items-center justify-center shrink-0">
              <Bell className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-semibold text-[#e4e5ea] m-0">
                  Daily Reminder
                </h3>
                {reminderSettings.enabled && permissionState === "granted" ? (
                  <StatusBadge tone="success" className="text-[10px]">
                    Active · {reminderSettings.time}
                  </StatusBadge>
                ) : permissionState === "denied" ? (
                  <StatusBadge tone="danger" className="text-[10px]">
                    Blocked
                  </StatusBadge>
                ) : (
                  <StatusBadge tone="neutral" className="text-[10px]">
                    Off
                  </StatusBadge>
                )}
              </div>
              <p className="text-xs text-[#9b9ea9] mt-0.5">
                On-device evening alert to log daily spending
              </p>
            </div>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={
              reminderSettings.enabled && permissionState === "granted"
            }
            aria-label="Toggle daily expense reminder"
            onClick={handleToggleReminder}
            className="min-h-[44px] min-w-[52px] flex items-center justify-center shrink-0"
          >
            <span
              className={`relative inline-flex h-7 w-12 rounded-full transition-colors duration-200 p-0.5 ${
                reminderSettings.enabled && permissionState === "granted"
                  ? "bg-[#a8c7fa]"
                  : "bg-[#262934]"
              }`}
            >
              <span
                className={`inline-block h-6 w-6 transform rounded-full shadow transition-transform duration-200 ${
                  reminderSettings.enabled && permissionState === "granted"
                    ? "translate-x-5 bg-[#062e6f]"
                    : "translate-x-0 bg-[#9b9ea9]"
                }`}
              />
            </span>
          </button>
        </div>

        <div className="space-y-3">
          <div className="bg-[#121318] rounded-2xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <Clock className="h-4 w-4 text-[#a8c7fa]" />
                <label
                  htmlFor="reminder-time-input"
                  className="text-xs font-semibold text-[#e4e5ea]"
                >
                  Reminder Time
                </label>
                {timeSavedNotice && (
                  <span className="text-[11px] text-[#a8dab5] font-medium flex items-center gap-1">
                    <Check className="h-3.5 w-3.5" /> Saved
                  </span>
                )}
              </div>
              <div className="text-xs text-[#9b9ea9] mt-0.5">
                Best evening time to log today&apos;s entries
              </div>
            </div>

            <input
              id="reminder-time-input"
              type="time"
              value={reminderSettings.time}
              onChange={(e) => handleTimeChange(e.target.value)}
              className="min-h-[44px] bg-[#17181e] border border-[#252730] focus:border-[#a8c7fa] rounded-2xl px-3.5 text-sm font-mono text-[#e4e5ea] focus:outline-none self-start sm:self-auto"
            />
          </div>

          {/* Quick Presets */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs text-[#9b9ea9] mr-1">Presets:</span>
            {[
              { label: "8:00 PM", value: "20:00" },
              { label: "9:00 PM", value: "21:00" },
              { label: "10:00 PM", value: "22:00" },
              { label: "11:00 PM", value: "23:00" },
            ].map((preset) => {
              const isSelected = reminderSettings.time === preset.value;
              return (
                <button
                  key={preset.value}
                  type="button"
                  onClick={() => handleTimeChange(preset.value)}
                  className={`min-h-[44px] px-3.5 py-1.5 rounded-full text-xs font-mono border transition-colors ${
                    isSelected
                      ? "bg-[#1a2536] text-[#a8c7fa] border-[#2b3f5e]"
                      : "bg-[#121318] text-[#9b9ea9] border-[#252730] hover:text-[#e4e5ea]"
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-1">
            <button
              type="button"
              onClick={handleSendTestNotification}
              className="min-h-[44px] px-4 py-2 rounded-full bg-[#1a2536] hover:bg-[#223147] text-[#d3e3fd] text-xs font-semibold border border-[#2b3f5e] flex items-center justify-center gap-2 active:scale-95 transition-transform self-start"
            >
              <BellRing className="h-4 w-4 text-[#a8c7fa]" />
              <span>Send Test Notification</span>
            </button>

            {testNotificationStatus.type && (
              <StatusBadge
                tone={
                  testNotificationStatus.type === "success"
                    ? "success"
                    : testNotificationStatus.type === "error"
                      ? "danger"
                      : "primary"
                }
                icon={
                  testNotificationStatus.type === "success" ? (
                    <CheckCircle2 className="h-3.5 w-3.5" />
                  ) : testNotificationStatus.type === "error" ? (
                    <AlertCircle className="h-3.5 w-3.5" />
                  ) : undefined
                }
                className="whitespace-normal text-left py-1.5"
              >
                {testNotificationStatus.message}
              </StatusBadge>
            )}
          </div>

          {permissionState === "denied" && (
            <div className="bg-[#2d191b] border border-[#52272c] rounded-2xl p-3 flex items-start gap-2.5 text-xs text-[#f2b8b5]">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <div className="font-semibold">Notifications are blocked</div>
                <div className="text-[11px] leading-relaxed">
                  Enable notifications in your browser site settings or Android
                  App Settings › Notifications to receive reminders.
                </div>
              </div>
            </div>
          )}

          <div className="text-[11px] text-[#9b9ea9] flex items-center gap-1.5">
            <ShieldCheck className="h-3.5 w-3.5 text-[#a8dab5] shrink-0" />
            <span>
              100% On-Device: Scheduled locally with zero external servers.
            </span>
          </div>
        </div>
      </SurfaceCard>

      {/* 3. Monthly Budgets & Category Limits */}
      <SurfaceCard className="p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#252730]">
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-10 w-10 rounded-2xl bg-[#14251b] text-[#a8dab5] flex items-center justify-center shrink-0">
              <PiggyBank className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-[#e4e5ea] m-0">
                Budget Preferences
              </h3>
              <p className="text-xs text-[#9b9ea9] mt-0.5">
                Overall monthly target &amp; per-category ceilings
              </p>
            </div>
          </div>

          <div className="text-xs flex items-center gap-1.5 shrink-0">
            <span className="text-[#9b9ea9]">Category sum:</span>
            <span className="font-mono font-semibold text-[#e4e5ea]">
              {formatINR(sumOfCategoryBudgets)}
            </span>
          </div>
        </div>

        {/* Overall Monthly Spend Target */}
        <form
          onSubmit={handleSaveOverallBudget}
          className="bg-[#121318] rounded-2xl p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div>
            <label
              htmlFor="overall-budget-input"
              className="text-xs sm:text-sm font-semibold text-[#e4e5ea] block"
            >
              Total Monthly Spending Ceiling
            </label>
            <div className="text-xs text-[#9b9ea9] mt-0.5">
              Maximum personal consumption target per cycle
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="relative">
              <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-xs font-mono text-[#9b9ea9]">
                ₹
              </span>
              <input
                id="overall-budget-input"
                type="number"
                inputMode="decimal"
                min="0"
                step="500"
                value={editingOverallBudget}
                onChange={(e) => setEditingOverallBudget(e.target.value)}
                className="w-32 min-h-[44px] bg-[#17181e] border border-[#252730] focus:border-[#a8c7fa] rounded-2xl pl-7 pr-3 text-sm font-mono text-[#e4e5ea] focus:outline-none"
              />
            </div>

            <button
              type="submit"
              className="min-h-[44px] px-4 py-2 rounded-full bg-[#1a2536] hover:bg-[#223147] text-[#d3e3fd] text-xs font-semibold border border-[#2b3f5e] flex items-center gap-1.5 transition-colors active:scale-95"
            >
              {overallSaved ? (
                <>
                  <CheckCircle2 className="h-4 w-4 text-[#a8dab5]" />
                  <span>Saved</span>
                </>
              ) : (
                <>
                  <Save className="h-4 w-4 text-[#a8c7fa]" />
                  <span>Save</span>
                </>
              )}
            </button>
          </div>
        </form>

        {/* Per-Category Ceilings */}
        <div className="space-y-2.5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[#9b9ea9]">
            Per-Category Ceilings (₹ / Month)
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {categories
              .filter((c) => c.type === "expense" || c.type === "both")
              .map((cat) => {
                const currentVal =
                  categoryBudgetInputs[cat.id] ??
                  (cat.monthlyBudget || 0).toString();
                const isSaved = savedCategoryId === cat.id;

                return (
                  <div
                    key={cat.id}
                    className="bg-[#121318] rounded-2xl p-3 flex items-center justify-between gap-2.5 min-w-0"
                  >
                    <label
                      htmlFor={`cat-budget-${cat.id}`}
                      className="flex items-center gap-2 min-w-0 flex-1 cursor-pointer"
                    >
                      <span
                        className="w-3 h-3 rounded-full shrink-0"
                        style={{ backgroundColor: cat.color }}
                        aria-hidden="true"
                      />
                      <span className="text-xs sm:text-sm font-medium text-[#e4e5ea] truncate">
                        {cat.name}
                      </span>
                    </label>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <div className="relative">
                        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-mono text-[#9b9ea9]">
                          ₹
                        </span>
                        <input
                          id={`cat-budget-${cat.id}`}
                          type="number"
                          inputMode="decimal"
                          min="0"
                          step="100"
                          value={currentVal}
                          onChange={(e) =>
                            handleCategoryInputChange(cat.id, e.target.value)
                          }
                          onBlur={() => handleSaveCategoryBudget(cat.id)}
                          className="w-24 min-h-[44px] bg-[#17181e] border border-[#252730] focus:border-[#a8c7fa] rounded-2xl pl-6 pr-2.5 text-xs sm:text-sm font-mono text-[#e4e5ea] focus:outline-none text-right"
                        />
                      </div>

                      <button
                        type="button"
                        onClick={() => handleSaveCategoryBudget(cat.id)}
                        className={`h-11 w-11 rounded-full border flex items-center justify-center transition-colors shrink-0 ${
                          isSaved
                            ? "bg-[#14251b] text-[#a8dab5] border-[#233d2d]"
                            : "bg-[#1e2028] text-[#c4c7d0] hover:text-[#e4e5ea] border-[#252730]"
                        }`}
                        title={`Save ${cat.name} budget`}
                        aria-label={`Save ${cat.name} budget`}
                      >
                        {isSaved ? (
                          <CheckCircle2 className="h-4 w-4" />
                        ) : (
                          <Save className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  </div>
                );
              })}
          </div>
        </div>
      </SurfaceCard>

      {/* 4. Financial Entities & Taxonomy Management */}
      <SurfaceCard className="overflow-hidden">
        <div className="px-4 sm:px-5 pt-4 pb-2.5 border-b border-[#252730]">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-[#a8c7fa]">
            Accounts, Categories, People &amp; Recurring
          </span>
        </div>

        <div className="divide-y divide-[#252730]">
          <button
            type="button"
            onClick={onOpenAccounts}
            className="w-full p-4 sm:px-5 flex items-center justify-between gap-3 hover:bg-[#1e2028]/60 transition-colors text-left"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="h-11 w-11 rounded-2xl bg-[#1e2028] text-[#a8c7fa] flex items-center justify-center shrink-0">
                <Landmark className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-semibold text-[#e4e5ea]">
                  Accounts &amp; Cards
                </div>
                <div className="text-xs text-[#9b9ea9] mt-0.5 truncate">
                  {accounts.length} configured · Bank, credit cards &amp;
                  wallets
                </div>
              </div>
            </div>
            <ChevronRight className="h-5 w-5 text-[#9b9ea9] shrink-0" />
          </button>

          <button
            type="button"
            onClick={onOpenPeople}
            className="w-full p-4 sm:px-5 flex items-center justify-between gap-3 hover:bg-[#1e2028]/60 transition-colors text-left"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="h-11 w-11 rounded-2xl bg-[#2b1f16] text-[#ffb787] flex items-center justify-center shrink-0">
                <Users className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-semibold text-[#e4e5ea]">
                  Friends &amp; Groups
                </div>
                <div className="text-xs text-[#9b9ea9] mt-0.5 truncate">
                  {people.length} friends · {groups.length} groups &amp; UPI
                  handles
                </div>
              </div>
            </div>
            <ChevronRight className="h-5 w-5 text-[#9b9ea9] shrink-0" />
          </button>

          <button
            type="button"
            onClick={onOpenCategories}
            className="w-full p-4 sm:px-5 flex items-center justify-between gap-3 hover:bg-[#1e2028]/60 transition-colors text-left"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="h-11 w-11 rounded-2xl bg-[#14251b] text-[#a8dab5] flex items-center justify-center shrink-0">
                <Tags className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-semibold text-[#e4e5ea]">
                  Categories &amp; Subcategories
                </div>
                <div className="text-xs text-[#9b9ea9] mt-0.5 truncate">
                  {categories.length} categories · {subcategories.length}{" "}
                  subcategories
                </div>
              </div>
            </div>
            <ChevronRight className="h-5 w-5 text-[#9b9ea9] shrink-0" />
          </button>

          <button
            type="button"
            onClick={onOpenRecurring}
            className="w-full p-4 sm:px-5 flex items-center justify-between gap-3 hover:bg-[#1e2028]/60 transition-colors text-left"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="h-11 w-11 rounded-2xl bg-[#251d36] text-[#d0bcff] flex items-center justify-center shrink-0">
                <Repeat className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-semibold text-[#e4e5ea]">
                  Recurring Commitments &amp; EMIs
                </div>
                <div className="text-xs text-[#9b9ea9] mt-0.5 truncate">
                  {recurringCommitments.length} commitments · EMIs, RDs, Rent
                </div>
              </div>
            </div>
            <ChevronRight className="h-5 w-5 text-[#9b9ea9] shrink-0" />
          </button>
        </div>
      </SurfaceCard>

      {/* 5. Backup, Import & Reset */}
      <SurfaceCard className="overflow-hidden">
        <div className="px-4 sm:px-5 pt-4 pb-2.5 border-b border-[#252730]">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-[#a8c7fa]">
            Backup, Import &amp; Reset
          </span>
        </div>

        <div className="divide-y divide-[#252730]">
          <button
            type="button"
            onClick={onOpenBackup}
            className="w-full p-4 sm:px-5 flex items-center justify-between gap-3 hover:bg-[#1e2028]/60 transition-colors text-left"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="h-11 w-11 rounded-2xl bg-[#14251b] text-[#a8dab5] flex items-center justify-center shrink-0">
                <ShieldCheck className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-semibold text-[#e4e5ea]">
                  Encrypted Backup &amp; Restore
                </div>
                <div className="text-xs text-[#9b9ea9] mt-0.5 truncate">
                  AES-GCM 256-bit password-protected JSON export &amp; restore
                </div>
              </div>
            </div>
            <ChevronRight className="h-5 w-5 text-[#9b9ea9] shrink-0" />
          </button>

          <button
            type="button"
            onClick={onOpenCashewImport || onOpenBackup}
            className="w-full p-4 sm:px-5 flex items-center justify-between gap-3 hover:bg-[#1e2028]/60 transition-colors text-left"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="h-11 w-11 rounded-2xl bg-[#14251b] text-[#a8dab5] flex items-center justify-center shrink-0">
                <FileSpreadsheet className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-semibold text-[#e4e5ea]">
                  Import Cashew CSV
                </div>
                <div className="text-xs text-[#9b9ea9] mt-0.5 truncate">
                  Migrate Cashew exports with automatic split &amp; repayment
                  mapping
                </div>
              </div>
            </div>
            <ChevronRight className="h-5 w-5 text-[#9b9ea9] shrink-0" />
          </button>

          <button
            type="button"
            onClick={onResetData}
            className="w-full p-4 sm:px-5 flex items-center justify-between gap-3 hover:bg-[#2d191b]/50 transition-colors text-left"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="h-11 w-11 rounded-2xl bg-[#2d191b] text-[#f2b8b5] flex items-center justify-center shrink-0">
                <RefreshCw className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-semibold text-[#f2b8b5]">
                  Reset App &amp; Clear All Data
                </div>
                <div className="text-xs text-[#9b9ea9] mt-0.5 truncate">
                  Wipes transactions, friends, commitments &amp; resets balances
                </div>
              </div>
            </div>
            <ChevronRight className="h-5 w-5 text-[#9b9ea9] shrink-0" />
          </button>
        </div>
      </SurfaceCard>

      {/* 6. Application Architecture Info */}
      <SurfaceCard variant="low" className="p-4 sm:p-5 space-y-3">
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 rounded-2xl bg-[#1e2028] text-[#a8c7fa] flex items-center justify-center shrink-0">
            <Info className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-[#e4e5ea] m-0">
              FinTrack Local-First PWA
            </h3>
            <span className="text-xs text-[#9b9ea9]">
              Material 3 Expressive · IndexedDB · On-Device
            </span>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
          <div className="bg-[#17181e] p-3 rounded-2xl">
            <div className="text-[#9b9ea9] text-[11px]">Storage Engine</div>
            <div className="text-[#e4e5ea] font-medium mt-0.5">Dexie v4</div>
          </div>
          <div className="bg-[#17181e] p-3 rounded-2xl">
            <div className="text-[#9b9ea9] text-[11px]">Privacy</div>
            <div className="text-[#a8dab5] font-medium mt-0.5">
              100% On-Device
            </div>
          </div>
          <div className="bg-[#17181e] p-3 rounded-2xl col-span-2 sm:col-span-1">
            <div className="text-[#9b9ea9] text-[11px]">App Mode</div>
            <div className="text-[#d3e3fd] font-medium mt-0.5">
              {isAppInstalled ? "Installed Standalone" : "Offline Ready"}
            </div>
          </div>
        </div>
      </SurfaceCard>
    </div>
  );
}
