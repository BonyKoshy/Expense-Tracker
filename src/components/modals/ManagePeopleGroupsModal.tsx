import { useState, useId } from "react";
import { Plus, Users, UserPlus, Edit2, Trash2, AlertCircle } from "lucide-react";
import type { Person, Group } from "@/types";
import { db, safeDeletePerson } from "@/db";
import { formatINR } from "@/utils/formatters";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { StatusBadge } from "@/components/ui/StatusBadge";

interface ManagePeopleGroupsModalProps {
  isOpen: boolean;
  onClose: () => void;
  people: Person[];
  groups: Group[];
  onSuccess?: (msg: string) => void;
}

export function ManagePeopleGroupsModal({
  isOpen,
  onClose,
  people,
  groups,
  onSuccess,
}: ManagePeopleGroupsModalProps) {
  const [activeSubTab, setActiveSubTab] = useState<"people" | "groups">(
    "people",
  );

  // Person form state
  const [editingPersonId, setEditingPersonId] = useState<string | null>(null);
  const [personName, setPersonName] = useState("");
  const [personPhone, setPersonPhone] = useState("");
  const [personUpi, setPersonUpi] = useState("");
  const [personAvatar, setPersonAvatar] = useState("👤");
  const [personNotes, setPersonNotes] = useState("");

  // Group form state
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [groupName, setGroupName] = useState("");
  const [groupDesc, setGroupDesc] = useState("");
  const [groupMemberIds, setGroupMemberIds] = useState<string[]>([]);

  const [error, setError] = useState<string | null>(null);
  const idPrefix = useId();

  const startEditPerson = (p: Person) => {
    setEditingPersonId(p.id);
    setPersonName(p.name);
    setPersonPhone(p.phone || "");
    setPersonUpi(p.upiId || "");
    setPersonAvatar(p.avatar || "👤");
    setPersonNotes(p.notes || "");
  };

  const resetPersonForm = () => {
    setEditingPersonId(null);
    setPersonName("");
    setPersonPhone("");
    setPersonUpi("");
    setPersonAvatar("👤");
    setPersonNotes("");
    setError(null);
  };

  const startEditGroup = (g: Group) => {
    setEditingGroupId(g.id);
    setGroupName(g.name);
    setGroupDesc(g.description || "");
    setGroupMemberIds(g.memberIds || []);
  };

  const resetGroupForm = () => {
    setEditingGroupId(null);
    setGroupName("");
    setGroupDesc("");
    setGroupMemberIds([]);
    setError(null);
  };

  const handleSavePerson = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!personName.trim()) {
      setError("Friend name is required.");
      return;
    }

    try {
      if (editingPersonId) {
        await db.people.update(editingPersonId, {
          name: personName.trim(),
          phone: personPhone.trim() || undefined,
          upiId: personUpi.trim() || undefined,
          avatar: personAvatar,
          notes: personNotes.trim() || undefined,
          updatedAt: new Date().toISOString(),
        });
        if (onSuccess) onSuccess(`Updated profile for ${personName}.`);
      } else {
        const newPerson: Person = {
          id: `person_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
          name: personName.trim(),
          phone: personPhone.trim() || undefined,
          upiId: personUpi.trim() || undefined,
          netBalance: 0,
          avatar: personAvatar,
          notes: personNotes.trim() || undefined,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        await db.people.add(newPerson);
        if (onSuccess) onSuccess(`Added friend "${personName}".`);
      }
      resetPersonForm();
    } catch (err: unknown) {
      console.error(err);
      setError(err instanceof Error ? err.message : "Failed to save person");
    }
  };

  const handleSaveGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!groupName.trim()) {
      setError("Group name is required.");
      return;
    }

    try {
      if (editingGroupId) {
        await db.groups.update(editingGroupId, {
          name: groupName.trim(),
          description: groupDesc.trim() || undefined,
          memberIds: groupMemberIds,
          updatedAt: new Date().toISOString(),
        });
        if (onSuccess) onSuccess(`Group "${groupName}" updated.`);
      } else {
        const newGroup: Group = {
          id: `group_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
          name: groupName.trim(),
          description: groupDesc.trim() || undefined,
          memberIds: groupMemberIds,
          defaultSplitType: "equal",
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        await db.groups.add(newGroup);
        if (onSuccess) onSuccess(`Created group "${groupName}".`);
      }
      resetGroupForm();
    } catch (err: unknown) {
      console.error(err);
      setError(err instanceof Error ? err.message : "Failed to save group");
    }
  };

  const handleDeletePerson = async (p: Person) => {
    setError(null);
    try {
      if (Math.abs(p.netBalance || 0) > 0.001) {
        setError(
          `Cannot delete "${p.name}" because they have an active unsettled balance of ${formatINR(
            Math.abs(p.netBalance),
          )}. Please settle all balances before removing this friend.`,
        );
        return;
      }
      if (
        window.confirm(`Are you sure you want to delete friend "${p.name}"?`)
      ) {
        await safeDeletePerson(db, p.id);
        if (editingPersonId === p.id) resetPersonForm();
        if (onSuccess) onSuccess(`Friend "${p.name}" removed.`);
      }
    } catch (err: unknown) {
      console.error(err);
      setError(err instanceof Error ? err.message : "Failed to delete person");
    }
  };

  const handleDeleteGroup = async (g: Group) => {
    setError(null);
    try {
      if (
        window.confirm(`Are you sure you want to delete group "${g.name}"?`)
      ) {
        await db.transaction("rw", [db.groups, db.people], async () => {
          const allPeople = await db.people.toArray();
          for (const person of allPeople) {
            if (person.groupIds?.includes(g.id)) {
              await db.people.update(person.id, {
                groupIds: person.groupIds.filter((gid) => gid !== g.id),
                updatedAt: new Date().toISOString(),
              });
            }
          }
          await db.groups.delete(g.id);
        });
        if (editingGroupId === g.id) resetGroupForm();
        if (onSuccess) onSuccess(`Group "${g.name}" removed.`);
      }
    } catch (err: unknown) {
      console.error(err);
      setError(err instanceof Error ? err.message : "Failed to delete group");
    }
  };

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={onClose}
      title="Friends & Groups"
      subtitle="UPI handles, balances, and split groups"
      icon={<Users className="h-5 w-5" />}
      maxWidthClass="max-w-2xl"
      subHeader={
        <div
          className="px-4 sm:px-5 pt-2.5 pb-2.5 border-b border-[#252730] flex gap-2 shrink-0"
          role="tablist"
          aria-label="Friends or Groups"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeSubTab === "people"}
            onClick={() => setActiveSubTab("people")}
            className={`min-h-[40px] px-4 text-xs font-semibold rounded-full transition-colors ${
              activeSubTab === "people"
                ? "bg-[#1a2536] text-[#d3e3fd]"
                : "bg-[#1e2028] text-[#9b9ea9] hover:text-[#e4e5ea]"
            }`}
          >
            Friends ({people.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeSubTab === "groups"}
            onClick={() => setActiveSubTab("groups")}
            className={`min-h-[40px] px-4 text-xs font-semibold rounded-full transition-colors ${
              activeSubTab === "groups"
                ? "bg-[#1a2536] text-[#d3e3fd]"
                : "bg-[#1e2028] text-[#9b9ea9] hover:text-[#e4e5ea]"
            }`}
          >
            Groups ({groups.length})
          </button>
        </div>
      }
    >
      {error && (
        <div
          role="alert"
          className="p-3 rounded-2xl bg-[#2d191b] border border-[#52272c] text-[#f2b8b5] text-xs flex items-center gap-2"
        >
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {activeSubTab === "people" && (
        <>
          <form
            onSubmit={handleSavePerson}
            className="bg-[#121318] rounded-[24px] p-4 space-y-3"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#a8c7fa]">
                {editingPersonId ? "Edit Friend" : "Add New Friend"}
              </span>
              {editingPersonId && (
                <button
                  type="button"
                  onClick={resetPersonForm}
                  className="min-h-[36px] px-2 text-xs text-[#9b9ea9] hover:text-[#e4e5ea]"
                >
                  Cancel Edit
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor={`${idPrefix}-pname`}
                  className="text-xs font-medium text-[#c4c7d0] block mb-1.5"
                >
                  Friend Name
                </label>
                <input
                  id={`${idPrefix}-pname`}
                  type="text"
                  required
                  placeholder="Name"
                  value={personName}
                  onChange={(e) => setPersonName(e.target.value)}
                  className="w-full min-h-[46px] bg-[#17181e] border border-[#252730] focus:border-[#a8c7fa] rounded-2xl px-4 text-sm text-[#e4e5ea] placeholder-[#9b9ea9] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor={`${idPrefix}-pavatar`}
                  className="text-xs font-medium text-[#c4c7d0] block mb-1.5"
                >
                  Avatar Icon
                </label>
                <select
                  id={`${idPrefix}-pavatar`}
                  value={personAvatar}
                  onChange={(e) => setPersonAvatar(e.target.value)}
                  className="w-full min-h-[46px] bg-[#17181e] border border-[#252730] focus:border-[#a8c7fa] rounded-2xl px-4 text-sm text-[#e4e5ea] focus:outline-none"
                >
                  <option value="👤">👤 Person</option>
                  <option value="👨‍💼">👨‍💼 Office</option>
                  <option value="👩‍💻">👩‍💻 Tech / Flat</option>
                  <option value="👨‍🎓">👨‍🎓 Roommate</option>
                  <option value="🤝">🤝 Friend</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor={`${idPrefix}-pupi`}
                  className="text-xs font-medium text-[#c4c7d0] block mb-1.5"
                >
                  UPI ID (for GPay)
                </label>
                <input
                  id={`${idPrefix}-pupi`}
                  type="text"
                  placeholder="name@upi"
                  value={personUpi}
                  onChange={(e) => setPersonUpi(e.target.value)}
                  className="w-full min-h-[46px] bg-[#17181e] border border-[#252730] focus:border-[#a8c7fa] rounded-2xl px-4 text-sm text-[#e4e5ea] font-mono placeholder-[#9b9ea9] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor={`${idPrefix}-pphone`}
                  className="text-xs font-medium text-[#c4c7d0] block mb-1.5"
                >
                  Phone Number
                </label>
                <input
                  id={`${idPrefix}-pphone`}
                  type="tel"
                  placeholder="+91..."
                  value={personPhone}
                  onChange={(e) => setPersonPhone(e.target.value)}
                  className="w-full min-h-[46px] bg-[#17181e] border border-[#252730] focus:border-[#a8c7fa] rounded-2xl px-4 text-sm text-[#e4e5ea] placeholder-[#9b9ea9] focus:outline-none"
                />
              </div>

              <div className="sm:col-span-2">
                <label
                  htmlFor={`${idPrefix}-pnotes`}
                  className="text-xs font-medium text-[#c4c7d0] block mb-1.5"
                >
                  Notes
                </label>
                <input
                  id={`${idPrefix}-pnotes`}
                  type="text"
                  placeholder="PG room, office..."
                  value={personNotes}
                  onChange={(e) => setPersonNotes(e.target.value)}
                  className="w-full min-h-[46px] bg-[#17181e] border border-[#252730] focus:border-[#a8c7fa] rounded-2xl px-4 text-sm text-[#e4e5ea] placeholder-[#9b9ea9] focus:outline-none"
                />
              </div>
            </div>

            <div className="pt-1 flex justify-end">
              <button
                type="submit"
                className="min-h-[44px] px-5 py-2 rounded-full bg-[#a8c7fa] hover:bg-[#b8d4ff] text-[#062e6f] text-xs font-semibold flex items-center gap-2 transition-colors active:scale-95"
              >
                <UserPlus className="h-4 w-4" />
                <span>{editingPersonId ? "Update Friend" : "Add Friend"}</span>
              </button>
            </div>
          </form>

          <div className="space-y-2">
            {people.map((p) => (
              <div
                key={p.id}
                className="p-3 rounded-2xl bg-[#121318] flex items-center justify-between gap-2 hover:bg-[#1e2028]/50 transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="h-10 w-10 rounded-2xl bg-[#1e2028] flex items-center justify-center text-lg shrink-0">
                    {p.avatar || "👤"}
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-semibold text-[#e4e5ea] truncate">
                        {p.name}
                      </span>
                      {p.upiId && (
                        <span className="text-[11px] font-mono text-[#a8c7fa] truncate">
                          {p.upiId}
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-[#9b9ea9] mt-0.5">
                      <span
                        className={`font-mono ${
                          p.netBalance > 0
                            ? "text-[#ffb787] font-semibold"
                            : p.netBalance < 0
                              ? "text-[#f2b8b5] font-semibold"
                              : "text-[#9b9ea9]"
                        }`}
                      >
                        {p.netBalance > 0
                          ? `Owes you ${formatINR(p.netBalance)}`
                          : p.netBalance < 0
                            ? `You owe ${formatINR(Math.abs(p.netBalance))}`
                            : "Settled (₹0)"}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center shrink-0">
                  <button
                    type="button"
                    onClick={() => startEditPerson(p)}
                    className="h-11 w-11 rounded-full flex items-center justify-center text-[#9b9ea9] hover:text-[#e4e5ea] hover:bg-[#1e2028]"
                    title={`Edit ${p.name}`}
                    aria-label={`Edit ${p.name}`}
                  >
                    <Edit2 className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeletePerson(p)}
                    className="h-11 w-11 rounded-full flex items-center justify-center text-[#9b9ea9] hover:text-[#f2b8b5] hover:bg-[#2d191b]"
                    title={`Delete ${p.name}`}
                    aria-label={`Delete ${p.name}`}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      {activeSubTab === "groups" && (
        <>
          <form
            onSubmit={handleSaveGroup}
            className="bg-[#121318] rounded-[24px] p-4 space-y-3"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#a8c7fa]">
                {editingGroupId ? "Edit Group" : "Create Split Group"}
              </span>
              {editingGroupId && (
                <button
                  type="button"
                  onClick={resetGroupForm}
                  className="min-h-[36px] px-2 text-xs text-[#9b9ea9] hover:text-[#e4e5ea]"
                >
                  Cancel Edit
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor={`${idPrefix}-gname`}
                  className="text-xs font-medium text-[#c4c7d0] block mb-1.5"
                >
                  Group Name
                </label>
                <input
                  id={`${idPrefix}-gname`}
                  type="text"
                  required
                  placeholder="PG 514, Goa Trip..."
                  value={groupName}
                  onChange={(e) => setGroupName(e.target.value)}
                  className="w-full min-h-[46px] bg-[#17181e] border border-[#252730] focus:border-[#a8c7fa] rounded-2xl px-4 text-sm text-[#e4e5ea] placeholder-[#9b9ea9] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor={`${idPrefix}-gdesc`}
                  className="text-xs font-medium text-[#c4c7d0] block mb-1.5"
                >
                  Description
                </label>
                <input
                  id={`${idPrefix}-gdesc`}
                  type="text"
                  placeholder="Optional description"
                  value={groupDesc}
                  onChange={(e) => setGroupDesc(e.target.value)}
                  className="w-full min-h-[46px] bg-[#17181e] border border-[#252730] focus:border-[#a8c7fa] rounded-2xl px-4 text-sm text-[#e4e5ea] placeholder-[#9b9ea9] focus:outline-none"
                />
              </div>
            </div>

            <div>
              <span className="text-xs font-medium text-[#c4c7d0] block mb-2">
                Select Members
              </span>
              <div className="flex flex-wrap gap-1.5">
                {people.map((p) => {
                  const isIncluded = groupMemberIds.includes(p.id);
                  return (
                    <button
                      key={p.id}
                      type="button"
                      aria-pressed={isIncluded}
                      onClick={() => {
                        if (isIncluded) {
                          setGroupMemberIds(
                            groupMemberIds.filter((id) => id !== p.id),
                          );
                        } else {
                          setGroupMemberIds([...groupMemberIds, p.id]);
                        }
                      }}
                      className={`min-h-[40px] px-3 py-1.5 rounded-full text-xs font-medium transition-colors flex items-center gap-1.5 ${
                        isIncluded
                          ? "bg-[#1a2536] text-[#d3e3fd] border border-[#2b3f5e]"
                          : "bg-[#17181e] text-[#9b9ea9] hover:text-[#e4e5ea] border border-[#252730]"
                      }`}
                    >
                      <span>{p.avatar || "👤"}</span>
                      <span>{p.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="pt-1 flex justify-end">
              <button
                type="submit"
                className="min-h-[44px] px-5 py-2 rounded-full bg-[#a8c7fa] hover:bg-[#b8d4ff] text-[#062e6f] text-xs font-semibold flex items-center gap-1.5 transition-colors active:scale-95"
              >
                <Plus className="h-4 w-4" />
                <span>{editingGroupId ? "Update Group" : "Save Group"}</span>
              </button>
            </div>
          </form>

          <div className="space-y-2">
            {groups.map((g) => (
              <div
                key={g.id}
                className="p-3 rounded-2xl bg-[#121318] flex items-center justify-between gap-2 hover:bg-[#1e2028]/50 transition-colors"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-[#e4e5ea] truncate">
                      {g.name}
                    </span>
                    <StatusBadge tone="neutral" className="text-[10px] font-mono">
                      {g.memberIds.length} members
                    </StatusBadge>
                  </div>
                  {g.description && (
                    <p className="text-xs text-[#9b9ea9] mt-0.5 truncate">
                      {g.description}
                    </p>
                  )}
                </div>

                <div className="flex items-center shrink-0">
                  <button
                    type="button"
                    onClick={() => startEditGroup(g)}
                    className="h-11 w-11 rounded-full flex items-center justify-center text-[#9b9ea9] hover:text-[#e4e5ea] hover:bg-[#1e2028]"
                    title={`Edit ${g.name}`}
                    aria-label={`Edit ${g.name}`}
                  >
                    <Edit2 className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteGroup(g)}
                    className="h-11 w-11 rounded-full flex items-center justify-center text-[#9b9ea9] hover:text-[#f2b8b5] hover:bg-[#2d191b]"
                    title={`Delete ${g.name}`}
                    aria-label={`Delete ${g.name}`}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </BottomSheet>
  );
}
