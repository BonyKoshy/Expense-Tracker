import { useState, useMemo } from "react";
import {
  Users,
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle,
  ChevronRight,
  Clock,
  UserPlus,
} from "lucide-react";
import type { Group, Person, Transaction } from "../../types";
import { formatINR, formatDate } from "../../utils/formatters";
import { SurfaceCard } from "../ui/SurfaceCard";
import { EmptyState } from "../ui/EmptyState";
import { StatusBadge } from "../ui/StatusBadge";
import { BottomSheet } from "../ui/BottomSheet";

interface SplitsViewProps {
  groups: Group[];
  people: Person[];
  transactions: Transaction[];
  totalReceivables: number;
  totalPayables?: number;
  onOpenPeople: () => void;
  onLendMoney?: (personId?: string) => void;
  onSimulateSettlement: (
    personId: string,
    personName: string,
    amount: number,
  ) => void;
}

export function SplitsView({
  groups,
  people,
  transactions,
  totalReceivables,
  totalPayables: totalPayablesProp,
  onOpenPeople,
  onLendMoney,
  onSimulateSettlement,
}: SplitsViewProps) {
  const [selectedPersonId, setSelectedPersonId] = useState<string | null>(null);
  const [viewFilter, setViewFilter] = useState<"pending" | "all">("pending");

  const totalPayables = useMemo(() => {
    if (typeof totalPayablesProp === "number") return totalPayablesProp;
    return people.reduce(
      (sum, p) => sum + (p.netBalance < 0 ? Math.abs(p.netBalance) : 0),
      0,
    );
  }, [totalPayablesProp, people]);

  const netSurplus = totalReceivables - totalPayables;

  const selectedPerson = useMemo(() => {
    return people.find((p) => p.id === selectedPersonId) || null;
  }, [people, selectedPersonId]);

  const personTransactions = useMemo(() => {
    if (!selectedPerson) return [];
    return transactions.filter((tx) => {
      if (
        tx.type === "shared_expense" ||
        tx.type === "settlement_received" ||
        tx.type === "settlement_paid" ||
        tx.type === "lent"
      ) {
        return (
          tx.paidByPersonId === selectedPerson.id ||
          tx.splits?.some((s) => s.personId === selectedPerson.id)
        );
      }
      return false;
    });
  }, [transactions, selectedPerson]);

  const pendingItems = useMemo(() => {
    if (!selectedPerson) return [];
    const items: {
      tx: Transaction;
      type: "receivable" | "payable";
      shareAmount: number;
      role: string;
    }[] = [];

    for (const tx of personTransactions) {
      if (tx.type === "lent") {
        const split = tx.splits?.find((s) => s.personId === selectedPerson.id);
        if (split && !split.isSettled && selectedPerson.netBalance > 0) {
          items.push({
            tx,
            type: "receivable",
            shareAmount: split.amount || tx.amount,
            role: "You lent money",
          });
        }
      } else if (tx.type === "shared_expense") {
        if (!tx.paidByPersonId || tx.paidByPersonId === "user") {
          const split = tx.splits?.find(
            (s) => s.personId === selectedPerson.id,
          );
          if (split && !split.isSettled) {
            items.push({
              tx,
              type: "receivable",
              shareAmount: split.amount,
              role: "You swiped the bill",
            });
          }
        } else if (tx.paidByPersonId === selectedPerson.id) {
          const userSplit = tx.splits?.find((s) => s.personId === "user");
          const userShare = userSplit
            ? userSplit.amount
            : tx.personalExpenseAmount || 0;
          if (userSplit && !userSplit.isSettled) {
            items.push({
              tx,
              type: "payable",
              shareAmount: userShare,
              role: `${selectedPerson.name} swiped the bill`,
            });
          }
        }
      }
    }
    return items;
  }, [personTransactions, selectedPerson]);

  const pendingSum = useMemo(() => {
    return pendingItems.reduce((sum, item) => sum + item.shareAmount, 0);
  }, [pendingItems]);

  return (
    <div className="space-y-4 sm:space-y-5 pb-4">
      {/* Top Action Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-[#e4e5ea] m-0">
            Shared Splits &amp; Lending
          </h2>
          <p className="text-xs text-[#9b9ea9] mt-0.5">
            Tap any friend to inspect itemized pending dues
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onLendMoney && (
            <button
              type="button"
              onClick={() => onLendMoney()}
              className="min-h-[44px] px-4 py-2 rounded-full bg-[#2b1f16] hover:bg-[#38291e] text-xs font-semibold text-[#ffb787] border border-[#463122] flex items-center gap-1.5 transition-colors active:scale-95"
            >
              <ArrowUpRight className="h-4 w-4" />
              <span>Lend Money</span>
            </button>
          )}
          <button
            type="button"
            onClick={onOpenPeople}
            className="min-h-[44px] px-4 py-2 rounded-full bg-[#1e2028] hover:bg-[#262934] text-xs font-semibold text-[#e4e5ea] flex items-center gap-1.5 transition-colors active:scale-95"
          >
            <Users className="h-4 w-4 text-[#a8c7fa]" />
            <span>Friends &amp; Groups</span>
          </button>
        </div>
      </div>

      {/* Receivables, You Owe & Surplus Summary Strip (2 cols on narrow phones, 3 cols on sm+) */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
        <SurfaceCard className="p-3.5 sm:p-4">
          <div className="text-[11px] font-medium text-[#9b9ea9]">
            Receivables
          </div>
          <div className="text-base sm:text-xl font-bold font-mono text-[#ffb787] mt-1 truncate">
            {formatINR(totalReceivables)}
          </div>
          <div className="text-[11px] text-[#9b9ea9] mt-0.5">
            Friends owe you
          </div>
        </SurfaceCard>

        <SurfaceCard className="p-3.5 sm:p-4">
          <div className="text-[11px] font-medium text-[#9b9ea9]">You Owe</div>
          <div className="text-base sm:text-xl font-bold font-mono text-[#f2b8b5] mt-1 truncate">
            {formatINR(totalPayables)}
          </div>
          <div className="text-[11px] text-[#9b9ea9] mt-0.5">Payables due</div>
        </SurfaceCard>

        <SurfaceCard className="col-span-2 sm:col-span-1 p-3.5 sm:p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-[#9b9ea9]">
              {netSurplus >= 0 ? "Net Surplus" : "Net Owe"}
            </span>
            <StatusBadge
              tone={netSurplus >= 0 ? "success" : "danger"}
              className="text-[10px]"
            >
              {netSurplus >= 0 ? "Surplus" : "Deficit"}
            </StatusBadge>
          </div>
          <div
            className={`text-base sm:text-xl font-bold font-mono mt-1 truncate ${
              netSurplus >= 0 ? "text-[#a8dab5]" : "text-[#f2b8b5]"
            }`}
          >
            {netSurplus >= 0 ? "+" : "-"}
            {formatINR(Math.abs(netSurplus))}
          </div>
          <div className="text-[11px] text-[#9b9ea9] mt-0.5">
            {netSurplus >= 0 ? "Net receivable" : "Net payable"}
          </div>
        </SurfaceCard>
      </div>

      {/* Groups Section */}
      {groups.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {groups.map((grp) => (
            <SurfaceCard
              key={grp.id}
              variant="low"
              className="p-4 flex items-center justify-between gap-3"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold text-[#e4e5ea] truncate">
                    {grp.name}
                  </span>
                  <StatusBadge tone="primary" className="text-[10px]">
                    Group
                  </StatusBadge>
                </div>
                {grp.description && (
                  <p className="text-xs text-[#9b9ea9] mt-1 truncate">
                    {grp.description}
                  </p>
                )}
                <div className="text-[11px] text-[#c4c7d0] mt-1.5">
                  {grp.memberIds.length} member
                  {grp.memberIds.length === 1 ? "" : "s"}
                </div>
              </div>
            </SurfaceCard>
          ))}
        </div>
      )}

      {/* Friends Ledger */}
      <SurfaceCard className="overflow-hidden">
        <div className="px-4 sm:px-5 py-4 border-b border-[#252730] flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h3 className="text-sm sm:text-base font-semibold text-[#e4e5ea] m-0">
              Friends Ledger ({people.length})
            </h3>
            <p className="text-xs text-[#9b9ea9] mt-0.5">
              Inspect pending dues, lend money, or settle via GPay
            </p>
          </div>
        </div>

        {people.length === 0 ? (
          <div className="p-4">
            <EmptyState
              icon={<UserPlus className="h-6 w-6" />}
              title="No Friends Added Yet"
              description="Add friends and PG groups to track split bills, money lent, and GPay settlements."
              tone="warning"
              action={
                <button
                  type="button"
                  onClick={onOpenPeople}
                  className="min-h-[44px] px-5 py-2.5 rounded-full bg-[#a8c7fa] hover:bg-[#b8d4ff] text-[#062e6f] text-xs font-semibold"
                >
                  Add Friends
                </button>
              }
            />
          </div>
        ) : (
          <div className="divide-y divide-[#252730]">
            {people.map((p) => {
              const owesMe = p.netBalance > 0;
              const isSettled = p.netBalance === 0;

              return (
                <div
                  key={p.id}
                  className="p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-[#1e2028]/50 transition-colors"
                >
                  {/* Semantic Row Trigger Button */}
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedPersonId(p.id);
                      setViewFilter("pending");
                    }}
                    className="flex items-center justify-between gap-3 flex-1 min-w-0 text-left rounded-xl py-1 focus-visible:outline-2"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="h-11 w-11 rounded-2xl bg-[#1a2536] flex items-center justify-center text-lg shrink-0">
                        {p.avatar || "👤"}
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-semibold text-[#e4e5ea] text-sm truncate">
                            {p.name}
                          </span>
                          {p.notes && (
                            <span className="text-[10px] text-[#9b9ea9] px-2 py-0.5 rounded-full bg-[#121318]">
                              {p.notes}
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 text-xs text-[#9b9ea9] mt-0.5">
                          {p.upiId ? (
                            <span className="font-mono text-[#a8c7fa] truncate">
                              {p.upiId}
                            </span>
                          ) : p.phone ? (
                            <span>{p.phone}</span>
                          ) : (
                            <span>Tap to inspect dues</span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <div
                        className={`text-sm font-semibold font-mono ${
                          owesMe
                            ? "text-[#ffb787]"
                            : isSettled
                              ? "text-[#9b9ea9]"
                              : "text-[#f2b8b5]"
                        }`}
                      >
                        {isSettled
                          ? "₹0.00"
                          : owesMe
                            ? `+${formatINR(p.netBalance)}`
                            : `-${formatINR(Math.abs(p.netBalance))}`}
                      </div>
                      <div className="text-[11px] text-[#9b9ea9]">
                        {owesMe
                          ? "Receivable"
                          : isSettled
                            ? "Settled"
                            : "You owe"}
                      </div>
                    </div>
                  </button>

                  {/* Separate Sibling Action Buttons */}
                  <div className="flex items-center justify-end gap-2 shrink-0">
                    {onLendMoney && (
                      <button
                        type="button"
                        onClick={() => onLendMoney(p.id)}
                        className="min-h-[44px] px-3.5 py-2 rounded-full bg-[#1e2028] hover:bg-[#262934] text-[#ffb787] text-xs font-semibold flex items-center gap-1.5 active:scale-95 transition-transform"
                        title={`Lend money to ${p.name}`}
                      >
                        <ArrowUpRight className="h-4 w-4" />
                        <span>Lend</span>
                      </button>
                    )}

                    {owesMe && (
                      <button
                        type="button"
                        onClick={() =>
                          onSimulateSettlement(p.id, p.name, p.netBalance)
                        }
                        className="min-h-[44px] px-4 py-2 rounded-full bg-[#14251b] hover:bg-[#1c3224] text-[#a8dab5] text-xs font-semibold border border-[#233d2d] transition-colors flex items-center gap-1.5 active:scale-95"
                        title={`Settle full balance from ${p.name} via GPay`}
                      >
                        <ArrowDownLeft className="h-4 w-4" />
                        <span>Settle</span>
                      </button>
                    )}

                    <ChevronRight
                      className="h-4 w-4 text-[#9b9ea9] hidden sm:block"
                      aria-hidden="true"
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </SurfaceCard>

      {/* Itemized Pending Due Bottom Sheet */}
      <BottomSheet
        isOpen={Boolean(selectedPerson)}
        onClose={() => setSelectedPersonId(null)}
        title={selectedPerson?.name || "Friend"}
        subtitle="Itemized Pending Dues & History"
        icon={
          <span className="text-lg leading-none">
            {selectedPerson?.avatar || "👤"}
          </span>
        }
        footer={
          <div className="flex items-center justify-between gap-2">
            {selectedPerson && onLendMoney ? (
              <button
                type="button"
                onClick={() => {
                  const id = selectedPerson.id;
                  setSelectedPersonId(null);
                  onLendMoney(id);
                }}
                className="min-h-[44px] px-4 py-2 rounded-full bg-[#2b1f16] hover:bg-[#38291e] text-xs font-semibold text-[#ffb787] border border-[#463122] flex items-center gap-1.5"
              >
                <ArrowUpRight className="h-4 w-4" />
                <span>Lend Money</span>
              </button>
            ) : (
              <div />
            )}
            <button
              type="button"
              onClick={() => setSelectedPersonId(null)}
              className="min-h-[44px] px-5 py-2 rounded-full bg-[#1e2028] hover:bg-[#262934] text-xs font-semibold text-[#e4e5ea]"
            >
              Close
            </button>
          </div>
        }
      >
        {selectedPerson && (
          <div className="space-y-4">
            {/* Net Balance Card */}
            <div className="bg-[#121318] rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[#9b9ea9]">
                  Net Financial Balance
                </span>
                <div className="flex items-baseline gap-2 mt-1">
                  <span
                    className={`text-2xl font-bold font-mono ${
                      selectedPerson.netBalance > 0
                        ? "text-[#ffb787]"
                        : selectedPerson.netBalance < 0
                          ? "text-[#f2b8b5]"
                          : "text-[#a8dab5]"
                    }`}
                  >
                    {formatINR(Math.abs(selectedPerson.netBalance))}
                  </span>
                  <span className="text-xs font-medium text-[#c4c7d0]">
                    {selectedPerson.netBalance > 0
                      ? "Owed to you"
                      : selectedPerson.netBalance < 0
                        ? "You owe"
                        : "Settled"}
                  </span>
                </div>
              </div>

              {selectedPerson.netBalance > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    onSimulateSettlement(
                      selectedPerson.id,
                      selectedPerson.name,
                      selectedPerson.netBalance,
                    );
                    setSelectedPersonId(null);
                  }}
                  className="min-h-[44px] px-4 py-2 rounded-full bg-[#14251b] hover:bg-[#1c3224] text-[#a8dab5] text-xs font-semibold border border-[#233d2d] flex items-center justify-center gap-1.5 shrink-0"
                >
                  <ArrowDownLeft className="h-4 w-4" />
                  <span>Settle {formatINR(selectedPerson.netBalance)}</span>
                </button>
              )}
            </div>

            {/* Filter Switcher */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex rounded-full bg-[#121318] p-1">
                <button
                  type="button"
                  onClick={() => setViewFilter("pending")}
                  className={`min-h-[40px] px-3.5 rounded-full text-xs font-medium transition-colors ${
                    viewFilter === "pending"
                      ? "bg-[#1a2536] text-[#d3e3fd] font-semibold"
                      : "text-[#9b9ea9] hover:text-[#e4e5ea]"
                  }`}
                >
                  Pending ({pendingItems.length})
                </button>
                <button
                  type="button"
                  onClick={() => setViewFilter("all")}
                  className={`min-h-[40px] px-3.5 rounded-full text-xs font-medium transition-colors ${
                    viewFilter === "all"
                      ? "bg-[#1a2536] text-[#d3e3fd] font-semibold"
                      : "text-[#9b9ea9] hover:text-[#e4e5ea]"
                  }`}
                >
                  History ({personTransactions.length})
                </button>
              </div>

              <span className="text-xs font-mono text-[#9b9ea9]">
                {viewFilter === "pending"
                  ? `Sum ${formatINR(pendingSum)}`
                  : `${personTransactions.length} records`}
              </span>
            </div>

            {viewFilter === "pending" ? (
              <div className="space-y-2.5">
                {pendingItems.length === 0 ? (
                  <EmptyState
                    icon={<CheckCircle className="h-6 w-6" />}
                    title="No Pending Dues"
                    description={`All shared bills and loans with ${selectedPerson.name} are cleared.`}
                    tone="success"
                  />
                ) : (
                  pendingItems.map(({ tx, shareAmount, role }) => {
                    const groupName = tx.groupId
                      ? groups.find((g) => g.id === tx.groupId)?.name
                      : null;

                    return (
                      <div
                        key={tx.id}
                        className="p-3.5 rounded-2xl bg-[#121318] flex items-center justify-between gap-3"
                      >
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-semibold text-xs sm:text-sm text-[#e4e5ea]">
                              {tx.title}
                            </span>
                            {groupName && (
                              <StatusBadge
                                tone="primary"
                                className="text-[10px]"
                              >
                                {groupName}
                              </StatusBadge>
                            )}
                            <StatusBadge
                              tone="warning"
                              icon={<Clock className="h-3 w-3" />}
                              className="text-[10px]"
                            >
                              Pending
                            </StatusBadge>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#9b9ea9]">
                            <span>{formatDate(tx.date)}</span>
                            <span>·</span>
                            <span>Total {formatINR(tx.amount)}</span>
                            <span>·</span>
                            <span className="text-[#c4c7d0]">{role}</span>
                          </div>
                        </div>

                        <div className="text-right shrink-0">
                          <div className="text-xs sm:text-sm font-bold font-mono text-[#ffb787]">
                            +{formatINR(shareAmount)}
                          </div>
                          <div className="text-[10px] text-[#9b9ea9]">Due</div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            ) : (
              <div className="space-y-2.5">
                {personTransactions.length === 0 ? (
                  <EmptyState
                    icon={<Users className="h-6 w-6" />}
                    title="No Shared History"
                    description={`No split bills, loans, or settlements logged with ${selectedPerson.name}.`}
                    tone="neutral"
                  />
                ) : (
                  personTransactions.map((tx) => {
                    const isSettlement =
                      tx.type === "settlement_received" ||
                      tx.type === "settlement_paid";
                    const isLent = tx.type === "lent";
                    const isUserPayer =
                      !tx.paidByPersonId || tx.paidByPersonId === "user";
                    const split = tx.splits?.find(
                      (s) => s.personId === selectedPerson.id,
                    );
                    const isSettled = split ? split.isSettled : true;

                    return (
                      <div
                        key={tx.id}
                        className="p-3.5 rounded-2xl bg-[#121318] flex items-center justify-between gap-3"
                      >
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-semibold text-xs sm:text-sm text-[#e4e5ea]">
                              {tx.title}
                            </span>
                            {isSettlement ? (
                              <StatusBadge
                                tone="success"
                                className="text-[10px]"
                              >
                                Settlement
                              </StatusBadge>
                            ) : isLent ? (
                              <StatusBadge
                                tone="warning"
                                className="text-[10px]"
                              >
                                Lent
                              </StatusBadge>
                            ) : (
                              <StatusBadge
                                tone={isSettled ? "success" : "warning"}
                                className="text-[10px]"
                              >
                                {isSettled ? "Settled" : "Pending"}
                              </StatusBadge>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#9b9ea9]">
                            <span>{formatDate(tx.date)}</span>
                            <span>·</span>
                            <span>
                              {isSettlement
                                ? `Repayment ${formatINR(tx.amount)}`
                                : isLent
                                  ? `Lent ${formatINR(tx.amount)}`
                                  : `Bill ${formatINR(tx.amount)} (${
                                      isUserPayer
                                        ? "You paid"
                                        : `${selectedPerson.name} paid`
                                    })`}
                            </span>
                          </div>
                        </div>

                        <div className="text-right shrink-0">
                          <div
                            className={`text-xs sm:text-sm font-bold font-mono ${
                              isSettlement
                                ? "text-[#a8dab5]"
                                : isSettled && !isLent
                                  ? "text-[#9b9ea9]"
                                  : "text-[#ffb787]"
                            }`}
                          >
                            {split
                              ? formatINR(split.amount)
                              : formatINR(tx.amount)}
                          </div>
                          <div className="text-[10px] text-[#9b9ea9]">
                            {isSettlement
                              ? "Settled"
                              : isSettled
                                ? "Cleared"
                                : "Unpaid"}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            )}
          </div>
        )}
      </BottomSheet>
    </div>
  );
}
