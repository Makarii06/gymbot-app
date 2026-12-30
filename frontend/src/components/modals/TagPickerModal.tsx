import React, { useState, useEffect } from 'react';
import { Check, Plus, Search } from 'lucide-react';
import { api } from '../../api';
import { toast } from '../ui/ToastProvider';
import { PopupModal } from './PopupModal';

interface TagPickerModalProps {
  isOpen: boolean;
  onClose: () => void;
  selectedTagIds: number[];
  onConfirm: (tags: any[]) => void;
  zIndex?: number;
}

export const TagPickerModal: React.FC<TagPickerModalProps> = ({
  isOpen,
  onClose,
  selectedTagIds,
  onConfirm,
  zIndex = 350,
}) => {
  const [allTags, setAllTags] = useState<any[]>([]);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [search, setSearch] = useState('');
  const [newTagName, setNewTagName] = useState('');
  const [isCreating, setIsCreating] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  const loadTags = async () => {
    setIsLoading(true);
    try {
      const data = await api.getTags();
      setAllTags(data);
    } catch (e) {
      console.error(e);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      loadTags();
      setSelected(new Set(selectedTagIds));
      setSearch('');
      setNewTagName('');
    }
  }, [isOpen]);

  const filtered = allTags.filter((t) =>
    t.name.includes(search.toLowerCase())
  );

  const toggle = (tagId: number) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(tagId)) next.delete(tagId);
      else next.add(tagId);
      return next;
    });
  };

  const handleCreateTag = async () => {
    const name = newTagName.trim().toLowerCase();
    if (!name || isCreating) return;

    // Перевіримо чи вже є такий тег
    const existing = allTags.find((t) => t.name === name);
    if (existing) {
      setSelected((prev) => new Set([...prev, existing.id]));
      setNewTagName('');
      return;
    }

    setIsCreating(true);
    try {
      const newTag = await api.createTag(name);
      setAllTags((prev) => [...prev, newTag]);
      setSelected((prev) => new Set([...prev, newTag.id]));
      setNewTagName('');
    } catch (e: any) {
      toast.error(`Помилка: ${e.message}`);
    } finally {
      setIsCreating(false);
    }
  };

  const handleConfirm = () => {
    const selectedTags = allTags.filter((t) => selected.has(t.id));
    onConfirm(selectedTags);
    onClose();
  };

  return (
    <PopupModal
      isOpen={isOpen}
      onClose={onClose}
      title="Вибір тегів"
      zIndex={zIndex}
      expandable
    >
      <div className="flex flex-col flex-1 min-h-0 space-y-3">
        {/* Пошук */}
        <div className="relative flex-shrink-0">
          <Search
            className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-on-surface-subtle pointer-events-none"
            strokeWidth={1.5}
          />
          <input
            type="text"
            placeholder="Пошук тегу..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-9 pr-3 py-2.5 bg-surface border border-outline rounded-xl text-sm text-on-surface placeholder:text-on-surface-dim focus:outline-none focus:border-outline-strong transition"
          />
        </div>

        {/* Список тегів */}
        <div className="flex-1 min-h-0 overflow-y-auto space-y-1.5 pr-1">
          {isLoading && (
            <div className="flex justify-center py-4">
              <div className="w-5 h-5 border-2 border-primary border-t-transparent rounded-full animate-spin" />
            </div>
          )}
          {!isLoading && filtered.map((tag) => (
            <label
              key={tag.id}
              className={`flex items-center gap-3 p-2.5 rounded-xl cursor-pointer border transition ${
                selected.has(tag.id)
                  ? 'bg-surface-elevated border-primary/50'
                  : 'bg-surface border-outline hover:border-outline-strong'
              }`}
            >
              <input
                type="checkbox"
                checked={selected.has(tag.id)}
                onChange={() => toggle(tag.id)}
                className="sr-only"
              />
              <div
                className={`w-5 h-5 rounded-md border flex items-center justify-center flex-shrink-0 transition ${
                  selected.has(tag.id)
                    ? 'bg-primary border-primary text-on-primary'
                    : 'border-outline-strong bg-surface-card'
                }`}
              >
                {selected.has(tag.id) && <Check className="h-3 w-3" strokeWidth={2.5} />}
              </div>
              <span className="text-sm text-on-surface flex-1">{tag.name}</span>
              {tag.is_system && (
                <span className="text-[10px] text-on-surface-subtle bg-surface-elevated border border-outline px-2 py-0.5 rounded-full">
                  система
                </span>
              )}
            </label>
          ))}
          {!isLoading && filtered.length === 0 && (
            <p className="text-center text-on-surface-subtle text-sm py-3">
              {search ? `Тег "${search}" не знайдено` : 'Тегів ще немає'}
            </p>
          )}
        </div>

        {/* Створити новий тег */}
        <div className="border-t border-outline pt-3 flex-shrink-0">
          <p className="text-[11px] font-medium text-on-surface-subtle mb-2">
            Новий тег
          </p>
          <div className="flex gap-2">
            <input
              type="text"
              value={newTagName}
              onChange={(e) => setNewTagName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229) {
                  handleCreateTag();
                }
              }}
              placeholder="напр: кардіо"
              className="flex-1 px-3 py-2 bg-surface border border-outline rounded-xl text-sm text-on-surface placeholder:text-on-surface-dim focus:outline-none focus:border-primary transition"
            />
            <button
              type="button"
              onClick={handleCreateTag}
              disabled={!newTagName.trim() || isCreating}
              className="px-3 py-2 bg-surface-elevated hover:border-primary/50 border border-outline-strong disabled:opacity-40 text-on-surface rounded-xl text-xs font-semibold transition inline-flex items-center gap-1"
            >
              {isCreating ? (
                '...'
              ) : (
                <>
                  <Plus className="h-3.5 w-3.5" strokeWidth={2} />
                  <span>Додати</span>
                </>
              )}
            </button>
          </div>
          {newTagName && (
            <p className="text-[11px] text-on-surface-subtle mt-1 ml-1">
              Буде збережено як:{' '}
              <span className="font-mono text-on-surface">
                &quot;{newTagName.trim().toLowerCase()}&quot;
              </span>
            </p>
          )}
        </div>

        {/* Підтвердження */}
        <button
          type="button"
          onClick={handleConfirm}
          className="flex-shrink-0 w-full py-3 rounded-xl font-semibold text-sm bg-primary hover:opacity-90 text-on-primary transition inline-flex items-center justify-center gap-1.5"
        >
          <Check className="h-4 w-4" strokeWidth={2.25} />
          <span>
            Застосувати{' '}
            {selected.size > 0 && (
              <span className="font-mono tabular-nums">({selected.size})</span>
            )}
          </span>
        </button>
      </div>
    </PopupModal>
  );
};
