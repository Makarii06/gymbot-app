import type { Exercise, MuscleGroup, MuscleRole } from '../types';

export const DEFAULT_ROLE_WEIGHTS: Record<MuscleRole, number> = {
  primary: 1.0,
  secondary: 0.5,
  stabilizer: 0.25,
};

export const ROLE_LABELS: Record<MuscleRole, string> = {
  primary: 'Primary',
  secondary: 'Secondary',
  stabilizer: 'Stabilizer',
};

/** Рекурсивно збирає id обраної групи та всіх її нащадків (L1 -> L2 -> L3). */
export function getDescendantIds(rootId: number, allGroups: MuscleGroup[]): Set<number> {
  const childrenByParent = new Map<number, number[]>();
  for (const g of allGroups) {
    if (g.parent_group_id != null) {
      const list = childrenByParent.get(g.parent_group_id) || [];
      list.push(g.id);
      childrenByParent.set(g.parent_group_id, list);
    }
  }
  const result = new Set<number>();
  const stack = [rootId];
  while (stack.length > 0) {
    const cur = stack.pop()!;
    if (result.has(cur)) continue;
    result.add(cur);
    const children = childrenByParent.get(cur);
    if (children) {
      for (const ch of children) stack.push(ch);
    }
  }
  return result;
}

/** Повертає true, якщо вправа зачіпає обрану групу м'язів або будь-якого її нащадка. */
export function matchesMuscleFilter(
  exercise: Exercise,
  selectedMuscle: MuscleGroup | null,
  allGroups: MuscleGroup[]
): boolean {
  if (!selectedMuscle) return true;
  const matchingIds = getDescendantIds(selectedMuscle.id, allGroups);
  return (exercise.muscles || []).some((m) => matchingIds.has(m.muscle_group_id));
}

export function getParentIds(allGroups: MuscleGroup[]): Set<number> {
  const parentIds = new Set<number>();
  for (const g of allGroups) {
    if (g.parent_group_id != null) {
      parentIds.add(g.parent_group_id);
    }
  }
  return parentIds;
}

export function isLeafMuscleGroup(groupId: number, allGroups: MuscleGroup[]): boolean {
  return !getParentIds(allGroups).has(groupId);
}

export function getLeafMuscleGroups(allGroups: MuscleGroup[]): MuscleGroup[] {
  const parentIds = getParentIds(allGroups);
  return allGroups.filter((g) => !parentIds.has(g.id));
}
