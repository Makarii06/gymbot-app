import React, { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../api';
import { MuscleGroup } from '../../types';
import { PopupModal } from './PopupModal';

interface MusclePickerModalProps {
  isOpen: boolean;
  onClose: () => void;
  excludeIds?: number[];
  onPick: (muscleGroup: MuscleGroup) => void;
  zIndex?: number;
}

export const MusclePickerModal: React.FC<MusclePickerModalProps> = ({
  isOpen,
  onClose,
  excludeIds = [],
  onPick,
  zIndex = 400,
}) => {
  const [search, setSearch] = useState('');

  const { data: groups = [], isLoading } = useQuery({
    queryKey: ['muscle-groups'],
    queryFn: api.getMuscleGroups,
    enabled: isOpen,
  });

  const sections = useMemo(() => {
    const q = search.trim().toLowerCase();
    const visible = groups.filter(
      (g) => !excludeIds.includes(g.id) && (!q || g.name.toLowerCase().includes(q))
    );
    const roots = groups.filter((g) => g.parent_group_id == null);
    const byParent = new Map<number, MuscleGroup[]>();

    for (const g of visible) {
      if (g.parent_group_id) {
        const list = byParent.get(g.parent_group_id) || [];
        list.push(g);
        byParent.set(g.parent_group_id, list);
      }
    }

    const result: Array<{ root: MuscleGroup; rootAvailable: boolean; children: MuscleGroup[] }> = [];
    for (const root of roots) {
      const rootAvailable = visible.some((v) => v.id === root.id);
      const children = byParent.get(root.id) || [];
      if (rootAvailable || children.length > 0) {
        result.push({ root, rootAvailable, children });
      }
    }

    // Якщо є групи без відомого батька
    const orphans = visible.filter(
      (g) => g.parent_group_id != null && !roots.some((r) => r.id === g.parent_group_id)
    );
    for (const orph of orphans) {
      result.push({ root: orph, rootAvailable: true, children: [] });
    }
    return result;
  }, [groups, excludeIds, search]);

  return (
    <PopupModal
      isOpen={isOpen}
      onClose={onClose}
      title="💪 Групи м'язів"
      zIndex={zIndex}
    >
      <div className="space-y-3">
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Пошук м'язів..."
          className="w-full px-3 py-2.5 bg-slate-900 border border-slate-800 rounded-xl text-sm text-white placeholder-gray-500 focus:outline-none focus:border-blue-500 transition"
        />

        {isLoading && (
          <div className="flex justify-center py-4">
            <div className="w-5 h-5 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" />
          </div>
        )}

        {!isLoading && sections.length === 0 && (
          <p className="text-center text-gray-500 text-sm py-3">
            {groups.length === 0 ? 'Групи м\'язів ще не завантажені' : 'Нічого не знайдено'}
          </p>
        )}

        <div className="max-h-72 overflow-y-auto space-y-3 pr-1">
          {sections.map(({ root, rootAvailable, children }) => (
            <div key={root.id} className="space-y-1.5">
              {rootAvailable ? (
                <button
                  onClick={() => {
                    onPick(root);
                    onClose();
                  }}
                  className="w-full flex items-center justify-between px-3 py-2.5 bg-slate-900 hover:bg-slate-800 border border-slate-800 rounded-xl text-left transition"
                >
                  <span className="text-sm font-bold text-white capitalize">{root.name}</span>
                  <span className="text-xs text-blue-400 font-semibold">+ Обрати</span>
                </button>
              ) : (
                <p className="px-1 text-[11px] font-bold uppercase tracking-wider text-gray-500">
                  {root.name}
                </p>
              )}

              {children.length > 0 && (
                <div className="pl-3 border-l border-slate-800 ml-2 space-y-1">
                  {children.map((child) => (
                    <button
                      key={child.id}
                      onClick={() => {
                        onPick(child);
                        onClose();
                      }}
                      className="w-full flex items-center justify-between px-3 py-2 bg-slate-900/60 hover:bg-slate-800 border border-slate-800/80 rounded-xl text-left transition"
                    >
                      <span className="text-sm text-gray-200 capitalize">{child.name}</span>
                      <span className="text-xs text-emerald-400">+</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </PopupModal>
  );
};
