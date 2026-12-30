import React, { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Plus, Search } from 'lucide-react';
import { api } from '../../api';
import { MuscleGroup } from '../../types';
import { PopupModal } from './PopupModal';

interface MusclePickerModalProps {
  isOpen: boolean;
  onClose: () => void;
  excludeIds?: number[];
  onPick: (muscleGroup: MuscleGroup) => void;
  /** true -> дозволено обирати лише листки ієрархії (31 м'яз) */
  leafOnly?: boolean;
  zIndex?: number;
}

interface TreeNode {
  node: MuscleGroup;
  children: TreeNode[];
  isLeaf: boolean;
}

export const MusclePickerModal: React.FC<MusclePickerModalProps> = ({
  isOpen,
  onClose,
  excludeIds = [],
  onPick,
  leafOnly = false,
  zIndex = 400,
}) => {
  const [search, setSearch] = useState('');

  const { data: groups = [], isLoading } = useQuery({
    queryKey: ['muscle-groups'],
    queryFn: api.getMuscleGroups,
    enabled: isOpen,
  });

  const tree = useMemo(() => {
    const q = search.trim().toLowerCase();
    const excludeSet = new Set(excludeIds);
    const childrenByParent = new Map<number | null, MuscleGroup[]>();

    for (const g of groups) {
      const key = g.parent_group_id ?? null;
      const list = childrenByParent.get(key) || [];
      list.push(g);
      childrenByParent.set(key, list);
    }

    const buildFiltered = (g: MuscleGroup, ancestorMatched: boolean): TreeNode | null => {
      const rawChildren = childrenByParent.get(g.id) || [];
      const isLeaf = rawChildren.length === 0;
      const nameMatched = !q || g.name.toLowerCase().includes(q) || ancestorMatched;

      if (isLeaf) {
        if (excludeSet.has(g.id) || !nameMatched) return null;
        return { node: g, children: [], isLeaf: true };
      }

      const filteredChildren: TreeNode[] = [];
      for (const ch of rawChildren) {
        const sub = buildFiltered(ch, nameMatched);
        if (sub) filteredChildren.push(sub);
      }

      const canPickSelf = !leafOnly && !excludeSet.has(g.id) && nameMatched;
      if (canPickSelf || filteredChildren.length > 0) {
        return { node: g, children: filteredChildren, isLeaf: false };
      }
      return null;
    };

    const roots = childrenByParent.get(null) || [];
    const result: TreeNode[] = [];
    for (const r of roots) {
      const sub = buildFiltered(r, false);
      if (sub) result.push(sub);
    }
    return result;
  }, [groups, excludeIds, search, leafOnly]);

  const excludeSet = useMemo(() => new Set(excludeIds), [excludeIds]);

  const renderNode = (tn: TreeNode, depth: number) => {
    const { node, children, isLeaf } = tn;
    const selectable = (isLeaf || !leafOnly) && !excludeSet.has(node.id);

    if (depth === 0) {
      return (
        <div key={node.id} className="space-y-1.5">
          {selectable ? (
            <button
              type="button"
              onClick={() => {
                onPick(node);
                onClose();
              }}
              className="w-full flex items-center justify-between px-3 py-2.5 bg-surface hover:border-outline-strong border border-outline rounded-xl text-left transition"
            >
              <span className="text-sm font-semibold text-on-surface">{node.name}</span>
              <span className="text-xs text-on-surface-muted font-medium inline-flex items-center gap-1">
                <Plus className="h-3.5 w-3.5" strokeWidth={2} />
                Обрати
              </span>
            </button>
          ) : (
            <p className="px-1 text-[11px] font-semibold text-on-surface-subtle">
              {node.name}
            </p>
          )}
          {children.length > 0 && (
            <div className="pl-3 border-l border-outline ml-2 space-y-1">
              {children.map((ch) => renderNode(ch, depth + 1))}
            </div>
          )}
        </div>
      );
    }

    if (!isLeaf && children.length > 0) {
      return (
        <div key={node.id} className="space-y-1 pt-1">
          {selectable ? (
            <button
              type="button"
              onClick={() => {
                onPick(node);
                onClose();
              }}
              className="w-full flex items-center justify-between px-3 py-2 bg-surface hover:border-outline-strong border border-outline rounded-xl text-left transition"
            >
              <span className="text-xs font-semibold text-on-surface">{node.name}</span>
              <span className="text-xs text-on-surface-muted inline-flex items-center gap-1">
                <Plus className="h-3 w-3" strokeWidth={2} />
                Обрати
              </span>
            </button>
          ) : (
            <p className="px-1 text-[11px] font-medium text-on-surface-subtle">{node.name}</p>
          )}
          <div className="pl-3 border-l border-outline ml-2 space-y-1">
            {children.map((ch) => renderNode(ch, depth + 1))}
          </div>
        </div>
      );
    }

    return (
      <button
        key={node.id}
        type="button"
        onClick={() => {
          onPick(node);
          onClose();
        }}
        className="w-full flex items-center justify-between px-3 py-2 bg-surface hover:border-outline-strong border border-outline rounded-xl text-left transition"
      >
        <span className="text-sm text-on-surface">{node.name}</span>
        <Plus className="h-3.5 w-3.5 text-on-surface-muted flex-shrink-0" strokeWidth={2} />
      </button>
    );
  };

  return (
    <PopupModal
      isOpen={isOpen}
      onClose={onClose}
      title={leafOnly ? "Оберіть м'яз" : "Групи м'язів"}
      zIndex={zIndex}
      expandable
    >
      <div className="flex flex-col flex-1 min-h-0 space-y-3">
        <div className="relative flex-shrink-0">
          <Search
            className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-on-surface-subtle pointer-events-none"
            strokeWidth={1.5}
          />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Пошук м'язів..."
            className="w-full pl-9 pr-3 py-2.5 bg-surface border border-outline rounded-xl text-sm text-on-surface placeholder:text-on-surface-dim focus:outline-none focus:border-outline-strong transition"
          />
        </div>

        {isLoading && (
          <div className="flex justify-center py-4">
            <div className="w-5 h-5 border-2 border-primary border-t-transparent rounded-full animate-spin" />
          </div>
        )}

        {!isLoading && tree.length === 0 && (
          <p className="text-center text-on-surface-subtle text-sm py-3">
            {groups.length === 0 ? "Групи м'язів ще не завантажені" : 'Нічого не знайдено'}
          </p>
        )}

        <div className="flex-1 min-h-0 overflow-y-auto space-y-3 pr-1">
          {tree.map((tn) => renderNode(tn, 0))}
        </div>
      </div>
    </PopupModal>
  );
};
