import { useState, useId } from "react";
import { User } from "lucide-react";
import { BottomSheet } from "@/components/ui/BottomSheet";

interface UserNameModalProps {
  isOpen: boolean;
  initialName: string;
  onClose: () => void;
  onSave: (newName: string) => void;
}

export function UserNameModal({
  isOpen,
  initialName,
  onClose,
  onSave,
}: UserNameModalProps) {
  const [nameInput, setNameInput] = useState(initialName);
  const inputId = useId();
  const hasStoredName = Boolean(localStorage.getItem("fintrack_user_name"));

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = nameInput.trim() || "Bony";
    onSave(cleanName);
  };

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={onClose}
      title="Welcome to FinTrack"
      subtitle="Personalise your on-device profile"
      icon={<User className="h-5 w-5" />}
      maxWidthClass="max-w-sm"
      disableBackdropClose={!hasStoredName}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label
            htmlFor={inputId}
            className="block text-xs font-medium text-[#c4c7d0] mb-1.5"
          >
            Your Name
          </label>
          <input
            id={inputId}
            type="text"
            autoFocus
            value={nameInput}
            onChange={(e) => setNameInput(e.target.value)}
            placeholder="Your name"
            className="w-full min-h-[48px] bg-[#121318] border border-[#252730] focus:border-[#a8c7fa] rounded-2xl px-4 text-base text-[#e4e5ea] placeholder-[#9b9ea9] focus:outline-none"
          />
        </div>

        <div className="flex items-center gap-2.5 pt-1">
          {hasStoredName && (
            <button
              type="button"
              onClick={onClose}
              className="flex-1 min-h-[46px] rounded-full bg-[#1e2028] hover:bg-[#262934] text-[#e4e5ea] font-medium text-sm transition-colors active:scale-95"
            >
              Cancel
            </button>
          )}
          <button
            type="submit"
            className="flex-1 min-h-[46px] rounded-full bg-[#a8c7fa] hover:bg-[#b8d4ff] text-[#062e6f] font-semibold text-sm transition-colors active:scale-95"
          >
            Continue
          </button>
        </div>
      </form>
    </BottomSheet>
  );
}
