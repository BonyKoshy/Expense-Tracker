import { useState, useRef, useEffect, useId } from "react";
import {
  Download,
  Upload,
  Lock,
  FileJson,
  ShieldCheck,
  CheckCircle,
  AlertCircle,
  FileSpreadsheet,
  ArrowRight,
} from "lucide-react";
import {
  exportEncryptedBackup,
  exportPlainBackup,
  restoreBackup,
} from "@/utils/cryptoBackup";
import {
  importCashewCSV,
  previewCashewCSV,
  type CashewPreviewSummary,
} from "@/services/cashewImporter";
import { formatINR } from "@/utils/formatters";
import { BottomSheet } from "@/components/ui/BottomSheet";

interface BackupRestoreModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: (msg: string) => void;
  initialTab?: "backup" | "restore" | "cashew";
}

export function BackupRestoreModal({
  isOpen,
  onClose,
  onSuccess,
  initialTab = "backup",
}: BackupRestoreModalProps) {
  const [activeTab, setActiveTab] = useState<"backup" | "restore" | "cashew">(
    initialTab,
  );
  const [encryptPassword, setEncryptPassword] = useState("");
  const [decryptPassword, setDecryptPassword] = useState("");
  const [isProcessing, setIsProcessing] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [cashewPreview, setCashewPreview] =
    useState<CashewPreviewSummary | null>(null);
  const [cashewRawText, setCashewRawText] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cashewFileInputRef = useRef<HTMLInputElement>(null);
  const idPrefix = useId();

  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab);
      setStatusMessage(null);
      setErrorMessage(null);
      setCashewPreview(null);
      setCashewRawText(null);
    }
  }, [isOpen, initialTab]);

  const downloadFile = (content: string, fileName: string) => {
    const blob = new Blob([content], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleExportEncrypted = async () => {
    setErrorMessage(null);
    if (!encryptPassword || encryptPassword.length < 6) {
      setErrorMessage("Password must be at least 6 characters.");
      return;
    }

    setIsProcessing(true);
    try {
      const encryptedJson = await exportEncryptedBackup(encryptPassword);
      const dateStr = new Date().toISOString().slice(0, 10);
      downloadFile(encryptedJson, `fintrack-backup-encrypted-${dateStr}.json`);
      setStatusMessage("Encrypted backup downloaded.");
      setEncryptPassword("");
      setTimeout(() => setStatusMessage(null), 4000);
    } catch (err: unknown) {
      console.error(err);
      setErrorMessage(err instanceof Error ? err.message : "Encryption failed");
    } finally {
      setIsProcessing(false);
    }
  };

  const handleExportPlain = async () => {
    setErrorMessage(null);
    setIsProcessing(true);
    try {
      const plainJson = await exportPlainBackup();
      const dateStr = new Date().toISOString().slice(0, 10);
      downloadFile(plainJson, `fintrack-backup-plain-${dateStr}.json`);
      setStatusMessage("Plain JSON backup downloaded.");
      setTimeout(() => setStatusMessage(null), 4000);
    } catch (err: unknown) {
      console.error(err);
      setErrorMessage(err instanceof Error ? err.message : "Export failed");
    } finally {
      setIsProcessing(false);
    }
  };

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setErrorMessage(null);
    setIsProcessing(true);

    try {
      const text = await file.text();
      const parsed = JSON.parse(text);

      if (parsed.encrypted === true && !decryptPassword) {
        setErrorMessage(
          "Encrypted backup file. Please enter your password above before selecting the file.",
        );
        setIsProcessing(false);
        return;
      }

      await restoreBackup(text, decryptPassword || undefined);
      setStatusMessage("Database restored successfully.");
      if (onSuccess) {
        onSuccess("Database restored successfully from backup.");
      }
      setTimeout(() => setStatusMessage(null), 4000);
    } catch (err: unknown) {
      console.error(err);
      setErrorMessage(
        err instanceof Error ? err.message : "Failed to restore backup",
      );
    } finally {
      setIsProcessing(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  };

  const handleCashewCSVSelect = async (
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setErrorMessage(null);
    setIsProcessing(true);

    try {
      const text = await file.text();
      const preview = await previewCashewCSV(text);
      if (preview.totalRows === 0) {
        setErrorMessage("No valid transaction rows found in this CSV file.");
        return;
      }
      setCashewRawText(text);
      setCashewPreview(preview);
    } catch (err: unknown) {
      console.error(err);
      setErrorMessage(
        err instanceof Error ? err.message : "Failed to parse Cashew CSV",
      );
    } finally {
      setIsProcessing(false);
      if (cashewFileInputRef.current) {
        cashewFileInputRef.current.value = "";
      }
    }
  };

  const handleConfirmCashewImport = async () => {
    if (!cashewRawText) return;
    setErrorMessage(null);
    setIsProcessing(true);

    try {
      const res = await importCashewCSV(cashewRawText);
      const msg = `Successfully imported ${res.transactionsAdded} transactions (${res.duplicatesSkipped} duplicates skipped), ${res.accountsAdded} accounts, and ${res.peopleAdded} friends!`;
      setStatusMessage(msg);
      setCashewPreview(null);
      setCashewRawText(null);
      if (onSuccess) {
        onSuccess(msg);
      }
      setTimeout(() => setStatusMessage(null), 5000);
    } catch (err: unknown) {
      console.error(err);
      setErrorMessage(
        err instanceof Error ? err.message : "Failed to import Cashew CSV",
      );
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={onClose}
      title="Backup, Restore & Import"
      subtitle="On-device encryption & Cashew CSV migration"
      icon={<ShieldCheck className="h-5 w-5" />}
      subHeader={
        <div className="px-4 sm:px-5 pt-2.5 pb-2 border-b border-[#252730] shrink-0">
          <div
            className="flex p-1 bg-[#121318] rounded-full"
            role="tablist"
            aria-label="Backup options"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "backup"}
              onClick={() => setActiveTab("backup")}
              className={`flex-1 min-h-[40px] px-2 rounded-full text-xs font-semibold transition-colors ${
                activeTab === "backup"
                  ? "bg-[#a8c7fa] text-[#062e6f]"
                  : "text-[#9b9ea9] hover:text-[#e4e5ea]"
              }`}
            >
              Export
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "restore"}
              onClick={() => setActiveTab("restore")}
              className={`flex-1 min-h-[40px] px-2 rounded-full text-xs font-semibold transition-colors ${
                activeTab === "restore"
                  ? "bg-[#a8c7fa] text-[#062e6f]"
                  : "text-[#9b9ea9] hover:text-[#e4e5ea]"
              }`}
            >
              Restore
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "cashew"}
              onClick={() => setActiveTab("cashew")}
              className={`flex-1 min-h-[40px] px-2 rounded-full text-xs font-semibold transition-colors flex items-center justify-center gap-1 ${
                activeTab === "cashew"
                  ? "bg-[#a8dab5] text-[#07381e]"
                  : "text-[#9b9ea9] hover:text-[#a8dab5]"
              }`}
            >
              <FileSpreadsheet className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">Cashew CSV</span>
            </button>
          </div>
        </div>
      }
    >
      {statusMessage && (
        <div
          role="status"
          className="p-3 rounded-2xl bg-[#14251b] border border-[#233d2d] text-[#a8dab5] text-xs flex items-center gap-2"
        >
          <CheckCircle className="h-4 w-4 shrink-0" />
          <span>{statusMessage}</span>
        </div>
      )}

      {errorMessage && (
        <div
          role="alert"
          className="p-3 rounded-2xl bg-[#2d191b] border border-[#52272c] text-[#f2b8b5] text-xs flex items-center gap-2"
        >
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* TAB 1: EXPORT */}
      {activeTab === "backup" && (
        <div className="space-y-4">
          <div className="bg-[#121318] rounded-[24px] p-4 space-y-3">
            <div className="flex items-center gap-2">
              <Lock className="h-4 w-4 text-[#a8c7fa]" />
              <label
                htmlFor={`${idPrefix}-enc-pw`}
                className="text-xs font-semibold text-[#e4e5ea]"
              >
                Password-Protected Backup
              </label>
            </div>
            <p className="text-xs text-[#9b9ea9] leading-relaxed">
              PBKDF2 + AES-GCM 256-bit envelope protecting accounts, expenses,
              and friend split balances.
            </p>

            <div className="flex flex-col sm:flex-row gap-2.5">
              <input
                id={`${idPrefix}-enc-pw`}
                type="password"
                placeholder="Password (min 6 chars)"
                value={encryptPassword}
                onChange={(e) => setEncryptPassword(e.target.value)}
                className="flex-1 min-h-[46px] bg-[#17181e] border border-[#252730] focus:border-[#a8c7fa] rounded-2xl px-4 text-sm text-[#e4e5ea] placeholder-[#9b9ea9] focus:outline-none"
              />
              <button
                type="button"
                onClick={handleExportEncrypted}
                disabled={isProcessing}
                className="min-h-[46px] px-6 rounded-full bg-[#a8c7fa] hover:bg-[#b8d4ff] text-[#062e6f] text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-colors active:scale-95"
              >
                <Download className="h-4 w-4" />
                <span>Export</span>
              </button>
            </div>
          </div>

          <div className="bg-[#121318] rounded-[24px] p-4 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <FileJson className="h-4 w-4 text-[#9b9ea9]" />
                <span className="text-xs font-semibold text-[#e4e5ea]">
                  Plain JSON Export
                </span>
              </div>
              <button
                type="button"
                onClick={handleExportPlain}
                disabled={isProcessing}
                className="min-h-[44px] px-4 rounded-full bg-[#1e2028] hover:bg-[#262934] text-[#e4e5ea] text-xs font-medium flex items-center gap-1.5 transition-colors active:scale-95"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Download</span>
              </button>
            </div>
            <p className="text-xs text-[#9b9ea9]">
              Unencrypted JSON for spreadsheet auditing and manual inspection.
            </p>
          </div>
        </div>
      )}

      {/* TAB 2: RESTORE */}
      {activeTab === "restore" && (
        <div className="bg-[#121318] rounded-[24px] p-4 space-y-3">
          <div className="flex items-center gap-2">
            <Upload className="h-4 w-4 text-[#a8c7fa]" />
            <label
              htmlFor={`${idPrefix}-dec-pw`}
              className="text-xs font-semibold text-[#e4e5ea]"
            >
              Restore Database from JSON
            </label>
          </div>

          <input
            id={`${idPrefix}-dec-pw`}
            type="password"
            placeholder="Password (if encrypted)"
            value={decryptPassword}
            onChange={(e) => setDecryptPassword(e.target.value)}
            className="w-full min-h-[46px] bg-[#17181e] border border-[#252730] focus:border-[#a8c7fa] rounded-2xl px-4 text-sm text-[#e4e5ea] placeholder-[#9b9ea9] focus:outline-none"
          />

          <input
            type="file"
            ref={fileInputRef}
            accept=".json"
            onChange={handleFileSelect}
            className="hidden"
            id="backup-file-input"
          />

          <label
            htmlFor="backup-file-input"
            className="w-full min-h-[88px] p-4 rounded-2xl border border-dashed border-[#252730] hover:border-[#a8c7fa] bg-[#17181e] transition-colors cursor-pointer flex flex-col items-center justify-center gap-1 text-center text-xs text-[#c4c7d0]"
          >
            <Upload className="h-5 w-5 text-[#a8c7fa]" />
            <span className="font-semibold text-[#e4e5ea]">
              Tap to select backup .json file
            </span>
            <span className="text-[11px] text-[#9b9ea9]">
              Restores all accounts, splits, and history
            </span>
          </label>
        </div>
      )}

      {/* TAB 3: CASHEW CSV MIGRATION */}
      {activeTab === "cashew" && (
        <div className="space-y-4">
          {!cashewPreview ? (
            <div className="bg-[#121318] rounded-[24px] p-4 space-y-3">
              <div className="flex items-center gap-2">
                <FileSpreadsheet className="h-4 w-4 text-[#a8dab5]" />
                <span className="text-xs font-semibold text-[#e4e5ea]">
                  Import Cashew Export CSV
                </span>
              </div>
              <p className="text-xs text-[#9b9ea9] leading-relaxed">
                Parses your Cashew CSV export, discovers accounts, categories,
                and group splits, and converts repayments into pure asset
                transfers.
              </p>

              <div className="p-3 rounded-2xl bg-[#17181e] space-y-1.5 text-[11px] text-[#c4c7d0]">
                <div className="flex items-center gap-1.5 text-[#a8dab5] font-semibold">
                  <ArrowRight className="h-3.5 w-3.5" />
                  <span>Automatic Split Mapping:</span>
                </div>
                <ul className="list-disc list-inside space-y-1 text-[#9b9ea9] pl-1">
                  <li>
                    <strong className="text-[#e4e5ea]">Shared bills:</strong>{" "}
                    Only your share counts as expense; friends become
                    receivables.
                  </li>
                  <li>
                    <strong className="text-[#e4e5ea]">
                      GPay repayments:
                    </strong>{" "}
                    Treated as asset transfers, not false income.
                  </li>
                  <li>
                    <strong className="text-[#e4e5ea]">Loans &amp; Lent:</strong>{" "}
                    Booked as friend receivables.
                  </li>
                </ul>
              </div>

              <input
                type="file"
                ref={cashewFileInputRef}
                accept=".csv"
                onChange={handleCashewCSVSelect}
                className="hidden"
                id="cashew-file-input"
              />

              <label
                htmlFor="cashew-file-input"
                className="w-full min-h-[88px] p-4 rounded-2xl border border-dashed border-[#233d2d] hover:border-[#a8dab5] bg-[#17181e] transition-colors cursor-pointer flex flex-col items-center justify-center gap-1 text-center text-xs text-[#c4c7d0]"
              >
                <FileSpreadsheet className="h-6 w-6 text-[#a8dab5]" />
                <span className="font-semibold text-[#e4e5ea]">
                  Tap to select cashew-*.csv
                </span>
                <span className="text-[11px] text-[#9b9ea9]">
                  Supports exports from Cashew Android / iOS
                </span>
              </label>
            </div>
          ) : (
            <div className="bg-[#121318] rounded-[24px] p-4 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <CheckCircle className="h-4 w-4 text-[#a8dab5]" />
                  <span className="text-xs font-semibold text-[#e4e5ea]">
                    Cashew CSV Preview
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setCashewPreview(null);
                    setCashewRawText(null);
                  }}
                  className="min-h-[36px] text-xs text-[#a8c7fa] hover:underline"
                >
                  Change File
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="p-3 rounded-2xl bg-[#17181e]">
                  <span className="text-[#9b9ea9] block text-[10px]">
                    TOTAL ROWS
                  </span>
                  <span className="text-base font-bold font-mono text-[#e4e5ea]">
                    {cashewPreview.totalRows}
                  </span>
                </div>
                <div className="p-3 rounded-2xl bg-[#17181e]">
                  <span className="text-[#a8dab5] block text-[10px]">
                    NEW TO IMPORT
                  </span>
                  <span className="text-base font-bold font-mono text-[#a8dab5]">
                    {Math.max(
                      0,
                      cashewPreview.validRows - cashewPreview.duplicateRows,
                    )}
                  </span>
                </div>
                <div className="p-3 rounded-2xl bg-[#17181e]">
                  <span className="text-[#f2b8b5] block text-[10px]">
                    DUPLICATES
                  </span>
                  <span className="text-base font-bold font-mono text-[#f2b8b5]">
                    {cashewPreview.duplicateRows}
                  </span>
                </div>
                <div className="p-3 rounded-2xl bg-[#17181e]">
                  <span className="text-[#9b9ea9] block text-[10px]">
                    VOLUME
                  </span>
                  <span className="text-xs font-semibold text-[#e4e5ea] font-mono">
                    {formatINR(cashewPreview.totalVolume)}
                  </span>
                </div>
              </div>

              {cashewPreview.dateRange && (
                <div className="p-2.5 rounded-2xl bg-[#17181e] text-[11px] text-[#9b9ea9] flex items-center justify-between">
                  <span>Date Span:</span>
                  <span className="font-mono text-[#e4e5ea]">
                    {cashewPreview.dateRange.start.slice(0, 10)} →{" "}
                    {cashewPreview.dateRange.end.slice(0, 10)}
                  </span>
                </div>
              )}

              <div className="space-y-1 text-[11px] text-[#c4c7d0]">
                {cashewPreview.newAccounts.length > 0 && (
                  <div>
                    <span className="text-[#9b9ea9]">New accounts: </span>
                    {cashewPreview.newAccounts.join(", ")}
                  </div>
                )}
                {cashewPreview.newCategories.length > 0 && (
                  <div>
                    <span className="text-[#9b9ea9]">New categories: </span>
                    {cashewPreview.newCategories.join(", ")}
                  </div>
                )}
                {cashewPreview.newPeople.length > 0 && (
                  <div>
                    <span className="text-[#9b9ea9]">New friends: </span>
                    {cashewPreview.newPeople.join(", ")}
                  </div>
                )}
              </div>

              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setCashewPreview(null);
                    setCashewRawText(null);
                  }}
                  className="flex-1 min-h-[44px] rounded-full bg-[#1e2028] hover:bg-[#262934] text-xs font-semibold text-[#c4c7d0]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={
                    isProcessing ||
                    cashewPreview.validRows - cashewPreview.duplicateRows <= 0
                  }
                  onClick={handleConfirmCashewImport}
                  className="flex-1 min-h-[44px] rounded-full bg-[#a8dab5] hover:bg-[#b8e8c5] disabled:opacity-50 text-[#07381e] text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
                >
                  <CheckCircle className="h-4 w-4" />
                  <span>
                    Import (
                    {Math.max(
                      0,
                      cashewPreview.validRows - cashewPreview.duplicateRows,
                    )}
                    )
                  </span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </BottomSheet>
  );
}
