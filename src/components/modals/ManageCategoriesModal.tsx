import { useState, useId } from "react";
import { Tags, FolderPlus, Tag, AlertCircle } from "lucide-react";
import type { Category, Subcategory, CategoryType } from "@/types";
import { db } from "@/db";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { StatusBadge } from "@/components/ui/StatusBadge";

interface ManageCategoriesModalProps {
  isOpen: boolean;
  onClose: () => void;
  categories: Category[];
  subcategories: Subcategory[];
  onSuccess?: (msg: string) => void;
}

export function ManageCategoriesModal({
  isOpen,
  onClose,
  categories,
  subcategories,
  onSuccess,
}: ManageCategoriesModalProps) {
  const [catName, setCatName] = useState("");
  const [catType, setCatType] = useState<CategoryType>("expense");
  const [catColor, setCatColor] = useState("#a8c7fa");

  const [selectedParentCatId, setSelectedParentCatId] = useState("");
  const [subName, setSubName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const idPrefix = useId();
  const effectiveParentCatId = selectedParentCatId || categories[0]?.id || "";

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const trimmed = catName.trim();
    if (!trimmed) {
      setError("Category name is required.");
      return;
    }
    if (categories.some((c) => c.name.toLowerCase() === trimmed.toLowerCase())) {
      setError(`Category "${trimmed}" already exists.`);
      return;
    }

    try {
      const newCat: Category = {
        id: `cat_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        name: trimmed,
        type: catType,
        icon: "Tag",
        color: catColor,
        isDefault: false,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      await db.categories.add(newCat);
      setCatName("");
      if (onSuccess) onSuccess(`Category "${newCat.name}" added.`);
    } catch (err: unknown) {
      console.error(err);
      setError(err instanceof Error ? err.message : "Failed to add category");
    }
  };

  const handleAddSubcategory = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const trimmed = subName.trim();
    if (!trimmed) {
      setError("Subcategory name is required.");
      return;
    }
    if (!effectiveParentCatId) {
      setError("Please select a parent category.");
      return;
    }
    if (
      subcategories.some(
        (s) =>
          s.categoryId === effectiveParentCatId &&
          s.name.toLowerCase() === trimmed.toLowerCase(),
      )
    ) {
      setError(`Subcategory "${trimmed}" already exists in this category.`);
      return;
    }

    try {
      const newSub: Subcategory = {
        id: `sub_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        categoryId: effectiveParentCatId,
        name: subName.trim(),
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      await db.subcategories.add(newSub);
      setSubName("");
      if (onSuccess) onSuccess(`Subcategory "${newSub.name}" created.`);
    } catch (err: unknown) {
      console.error(err);
      setError(
        err instanceof Error ? err.message : "Failed to add subcategory",
      );
    }
  };

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={onClose}
      title="Categories & Tags"
      subtitle="Expense and income category structure"
      icon={<Tags className="h-5 w-5" />}
      maxWidthClass="max-w-2xl"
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

      {/* Add Category Form */}
      <form
        onSubmit={handleAddCategory}
        className="bg-[#121318] rounded-[24px] p-4 space-y-3"
      >
        <span className="text-xs font-semibold text-[#a8c7fa] block">
          Add Category
        </span>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label
              htmlFor={`${idPrefix}-cat-name`}
              className="text-xs font-medium text-[#c4c7d0] block mb-1.5"
            >
              Name
            </label>
            <input
              id={`${idPrefix}-cat-name`}
              type="text"
              required
              placeholder="Category name"
              value={catName}
              onChange={(e) => setCatName(e.target.value)}
              className="w-full min-h-[46px] bg-[#17181e] border border-[#252730] focus:border-[#a8c7fa] rounded-2xl px-4 text-sm text-[#e4e5ea] placeholder-[#9b9ea9] focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor={`${idPrefix}-cat-type`}
              className="text-xs font-medium text-[#c4c7d0] block mb-1.5"
            >
              Type
            </label>
            <select
              id={`${idPrefix}-cat-type`}
              value={catType}
              onChange={(e) => setCatType(e.target.value as CategoryType)}
              className="w-full min-h-[46px] bg-[#17181e] border border-[#252730] focus:border-[#a8c7fa] rounded-2xl px-4 text-sm text-[#e4e5ea] focus:outline-none"
            >
              <option value="expense">Expense</option>
              <option value="income">Income</option>
              <option value="both">Both</option>
            </select>
          </div>

          <div>
            <label
              htmlFor={`${idPrefix}-cat-color`}
              className="text-xs font-medium text-[#c4c7d0] block mb-1.5"
            >
              Color
            </label>
            <div className="flex items-center gap-3 min-h-[46px]">
              <input
                id={`${idPrefix}-cat-color`}
                type="color"
                value={catColor}
                onChange={(e) => setCatColor(e.target.value)}
                className="h-11 w-14 rounded-xl border border-[#252730] bg-transparent cursor-pointer"
              />
              <span className="text-xs font-mono text-[#9b9ea9]">
                {catColor}
              </span>
            </div>
          </div>
        </div>

        <div className="pt-1 flex justify-end">
          <button
            type="submit"
            className="min-h-[44px] px-5 py-2 rounded-full bg-[#a8c7fa] hover:bg-[#b8d4ff] text-[#062e6f] text-xs font-semibold flex items-center gap-2 transition-colors active:scale-95"
          >
            <FolderPlus className="h-4 w-4" />
            <span>Save Category</span>
          </button>
        </div>
      </form>

      {/* Add Subcategory Form */}
      <form
        onSubmit={handleAddSubcategory}
        className="bg-[#121318] rounded-[24px] p-4 space-y-3"
      >
        <span className="text-xs font-semibold text-[#a8c7fa] block">
          Add Subcategory
        </span>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label
              htmlFor={`${idPrefix}-parent-cat`}
              className="text-xs font-medium text-[#c4c7d0] block mb-1.5"
            >
              Parent Category
            </label>
            <select
              id={`${idPrefix}-parent-cat`}
              value={effectiveParentCatId}
              onChange={(e) => setSelectedParentCatId(e.target.value)}
              className="w-full min-h-[46px] bg-[#17181e] border border-[#252730] focus:border-[#a8c7fa] rounded-2xl px-4 text-sm text-[#e4e5ea] focus:outline-none"
            >
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.type})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor={`${idPrefix}-sub-name`}
              className="text-xs font-medium text-[#c4c7d0] block mb-1.5"
            >
              Subcategory Name
            </label>
            <input
              id={`${idPrefix}-sub-name`}
              type="text"
              required
              placeholder="Subcategory name"
              value={subName}
              onChange={(e) => setSubName(e.target.value)}
              className="w-full min-h-[46px] bg-[#17181e] border border-[#252730] focus:border-[#a8c7fa] rounded-2xl px-4 text-sm text-[#e4e5ea] placeholder-[#9b9ea9] focus:outline-none"
            />
          </div>
        </div>

        <div className="pt-1 flex justify-end">
          <button
            type="submit"
            className="min-h-[44px] px-5 py-2 rounded-full bg-[#a8c7fa] hover:bg-[#b8d4ff] text-[#062e6f] text-xs font-semibold flex items-center gap-2 transition-colors active:scale-95"
          >
            <Tag className="h-4 w-4" />
            <span>Save Subcategory</span>
          </button>
        </div>
      </form>

      {/* Categories List */}
      <div className="space-y-2">
        {categories.map((c) => {
          const subs = subcategories.filter((s) => s.categoryId === c.id);
          return (
            <div key={c.id} className="p-3.5 rounded-2xl bg-[#121318]">
              <div className="flex items-center gap-2.5">
                <span
                  className="h-3 w-3 rounded-full shrink-0"
                  style={{ backgroundColor: c.color }}
                  aria-hidden="true"
                />
                <span className="text-sm font-semibold text-[#e4e5ea] truncate">
                  {c.name}
                </span>
                <StatusBadge
                  tone="neutral"
                  className="text-[10px] font-mono uppercase ml-auto"
                >
                  {c.type}
                </StatusBadge>
              </div>

              {subs.length > 0 && (
                <div className="mt-2.5 flex flex-wrap gap-1.5 pl-5">
                  {subs.map((s) => (
                    <span
                      key={s.id}
                      className="text-[11px] px-2.5 py-0.5 rounded-full bg-[#1e2028] text-[#c4c7d0]"
                    >
                      {s.name}
                    </span>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </BottomSheet>
  );
}
