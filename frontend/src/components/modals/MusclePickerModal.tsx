import React, { useState, useEffect } from 'react';
import { api } from '../../api';
import { PopupModal } from './PopupModal';

interface MusclePickerModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** IDs of muscles already linked to the exercise */
  excludeIds?: number[];
  onPick: (muscleGroup: { id: number; name: string }) => void;
  zIndex?: number;
}

export const MusclePickerModal: React.FC<MusclePickerModalProps> = ({
  isOpen,
  onClose,
  excludeIds = [],
  onPick,
  zIndex = 400,
}) => {
  const [groups, setGroups] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setSearch('');
    setLoading(true);
    api.getMuscleGroups()
      .then(setGroups)
      .catch(console.error)
      .finally(() => setLoading(false));
  }, [isOpen]);

  const filtered = groups.filter(
    (g) =>
      !excludeIds.includes(g.id) &&
      g.name.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <PopupModal
      isOpen={isOpen}
      onClose={onClose}
      title="💪 Додати групу м'язів"
      zIndex={zIndex}
    >
      <div className="space-y-3">
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Пошук..."
          className="w-full px-3 py-2.5 bg-slate-800 border border-slate-700 rounded-xl text-sm text-white placeholder-gray-500 focus:outline-none focus:border-blue-500 transition"
        />

        {loading && (
          <div className="flex justify-center py-4">
            <div className="w-5 h-5 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" />
          </div>
        )}

        {!loading && filtered.length === 0 && (
          <p className="text-center text-gray-500 text-sm py-3">
            {groups.length === 0
              ? 'Групи м\'язів не додані. Спочатку виконайте seed.'
              : 'Нічого не знайдено'}
          </p>
        )}

        <div className="max-h-64 overflow-y-auto space-y-1.5">
          {filtered.map((g) => (
            <button
              key={g.id}
              onClick={() => {
                onPick(g);
                onClose();
              }}
              className="w-full flex items-center gap-3 px-3 py-3 bg-slate-800 hover:bg-slate-700 border border-slate-700 hover:border-slate-600 rounded-xl text-left transition"
            >
              <span className="text-lg">💪</span>
              <span className="text-sm font-semibold text-white">{g.name}</span>
            </button>
          ))}
        </div>
      </div>
    </PopupModal>
  );
};
