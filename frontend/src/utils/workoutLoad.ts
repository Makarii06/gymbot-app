import type {
  Exercise,
  LeafLoadSummary,
  MuscleGroup,
  MuscleLoadMode,
  MuscleLoadNode,
  SessionExerciseSet,
  WorkoutSetTemplate,
} from '../types';

export const L1_ORDER = ['chest', 'back', 'shoulders', 'arms', 'legs', 'glutes', 'core'];

const ROLE_PRIORITY: Record<string, number> = {
  primary: 3,
  secondary: 2,
  stabilizer: 1,
};

type AnySet = WorkoutSetTemplate | SessionExerciseSet;

export interface ExerciseLike {
  exercise?: Exercise | null;
  sets: AnySet[];
}

export interface WorkoutMuscleLoadResult {
  groups: MuscleLoadNode[];
  activeGroups: MuscleLoadNode[];
  leafLoads: Record<string, LeafLoadSummary>;
  highlights: Record<string, number>;
  maxL1Load: number;
  totalWorkingSets: number;
  totalWarmupSets: number;
  topMuscleNames: string[];
}

function isSessionSet(s: AnySet): s is SessionExerciseSet {
  return 'completed' in s;
}

/**
 * Клієнтський розрахунок навантаження на м'язи за тією самою формулою MAX на робочий підхід,
 * що й у `backend/app/api/stats.py`.
 */
export function computeWorkoutMuscleLoad(
  exercises: ExerciseLike[],
  allGroups: MuscleGroup[],
  options: { mode: MuscleLoadMode; setsScope: 'planned' | 'actual' }
): WorkoutMuscleLoadResult {
  const { mode, setsScope } = options;

  let totalWorkingSets = 0;
  let totalWarmupSets = 0;

  if (allGroups.length === 0) {
    for (const ex of exercises) {
      for (const s of ex.sets || []) {
        if (s.is_warmup) {
          totalWarmupSets += 1;
          continue;
        }
        if (isSessionSet(s)) {
          if (setsScope === 'actual') {
            if (s.completed) totalWorkingSets += 1;
          } else if (!s.is_extra) {
            totalWorkingSets += 1;
          }
        } else {
          totalWorkingSets += 1;
        }
      }
    }
    return {
      groups: [],
      activeGroups: [],
      leafLoads: {},
      highlights: {},
      maxL1Load: 0,
      totalWorkingSets,
      totalWarmupSets,
      topMuscleNames: [],
    };
  }

  const groupsById = new Map<number, MuscleGroup>();
  const childrenByParent = new Map<number | null, MuscleGroup[]>();
  for (const g of allGroups) {
    groupsById.set(g.id, g);
    const key = g.parent_group_id ?? null;
    const list = childrenByParent.get(key) || [];
    list.push(g);
    childrenByParent.set(key, list);
  }

  const subtreeLeafIds = new Map<number, Set<number>>();
  const collectLeaves = (nodeId: number): Set<number> => {
    const cached = subtreeLeafIds.get(nodeId);
    if (cached) return cached;
    const children = childrenByParent.get(nodeId) || [];
    const leaves = new Set<number>();
    if (children.length === 0) {
      leaves.add(nodeId);
    } else {
      for (const ch of children) {
        for (const lid of collectLeaves(ch.id)) leaves.add(lid);
      }
    }
    subtreeLeafIds.set(nodeId, leaves);
    return leaves;
  };
  for (const g of allGroups) collectLeaves(g.id);

  const totals = new Map<number, LeafLoadSummary>();
  for (const g of allGroups) {
    totals.set(g.id, { total: 0, primary: 0, secondary: 0, stabilizer: 0 });
  }

  for (const item of exercises) {
    const sets = item.sets || [];
    let countedSets = 0;
    for (const s of sets) {
      if (s.is_warmup) {
        totalWarmupSets += 1;
        continue;
      }
      if (isSessionSet(s)) {
        if (setsScope === 'actual') {
          if (s.completed) countedSets += 1;
        } else if (!s.is_extra) {
          countedSets += 1;
        }
      } else {
        countedSets += 1;
      }
    }
    totalWorkingSets += countedSets;

    if (countedSets === 0) continue;
    const exMuscles = (item.exercise?.muscles || []).filter((em) =>
      groupsById.has(em.muscle_group_id)
    );
    if (exMuscles.length === 0) continue;

    for (const g of allGroups) {
      const leaves = subtreeLeafIds.get(g.id)!;
      const matched = exMuscles.filter((em) => leaves.has(em.muscle_group_id));
      if (matched.length === 0) continue;

      const t = totals.get(g.id)!;
      if (mode === 'primary_only') {
        if (matched.some((em) => em.role === 'primary')) {
          t.total += countedSets;
          t.primary += countedSets;
        }
      } else {
        let winner = matched[0];
        let winnerW = Number(winner.activation_weight) || 0;
        let winnerP = ROLE_PRIORITY[winner.role] || 0;
        for (let i = 1; i < matched.length; i++) {
          const em = matched[i];
          const w = Number(em.activation_weight) || 0;
          const p = ROLE_PRIORITY[em.role] || 0;
          if (w > winnerW || (w === winnerW && p > winnerP)) {
            winner = em;
            winnerW = w;
            winnerP = p;
          }
        }
        const add = winnerW * countedSets;
        t.total += add;
        if (winner.role === 'primary' || winner.role === 'secondary' || winner.role === 'stabilizer') {
          t[winner.role] += add;
        }
      }
    }
  }

  const round2 = (v: number) => Math.round(v * 100) / 100;
  const roundSummary = (raw: LeafLoadSummary): LeafLoadSummary => ({
    total: round2(raw.total),
    primary: round2(raw.primary),
    secondary: round2(raw.secondary),
    stabilizer: round2(raw.stabilizer),
  });

  const buildNode = (g: MuscleGroup): MuscleLoadNode => {
    const stats = roundSummary(totals.get(g.id)!);
    const children = (childrenByParent.get(g.id) || []).map(buildNode);
    return {
      muscle_group_id: g.id,
      slug: g.slug,
      name: g.name,
      body_region: g.body_region,
      view_side: g.view_side,
      total: stats.total,
      primary: stats.primary,
      secondary: stats.secondary,
      stabilizer: stats.stabilizer,
      children,
    };
  };

  const orderIndex = new Map(L1_ORDER.map((slug, idx) => [slug, idx]));
  const l1Raw = childrenByParent.get(null) || [];
  const l1Sorted = [...l1Raw].sort(
    (a, b) => (orderIndex.get(a.slug) ?? 999) - (orderIndex.get(b.slug) ?? 999)
  );
  const groups = l1Sorted.map(buildNode);
  const activeGroups = groups.filter((g) => g.total > 0);
  const maxL1Load = groups.reduce((acc, g) => Math.max(acc, g.total), 0);

  const leafLoads: Record<string, LeafLoadSummary> = {};
  let maxLeafLoad = 0;
  for (const g of allGroups) {
    if ((childrenByParent.get(g.id) || []).length === 0) {
      const s = roundSummary(totals.get(g.id)!);
      leafLoads[g.slug] = s;
      if (s.total > maxLeafLoad) maxLeafLoad = s.total;
    }
  }

  const highlights: Record<string, number> = {};
  if (maxLeafLoad > 0) {
    for (const [slug, s] of Object.entries(leafLoads)) {
      if (s.total > 0) {
        highlights[slug] = Math.min(1, Math.max(0.22, s.total / maxLeafLoad));
      }
    }
  }

  const topMuscleNames = [...activeGroups]
    .sort((a, b) => b.total - a.total)
    .slice(0, 3)
    .map((g) => g.name);

  return {
    groups,
    activeGroups,
    leafLoads,
    highlights,
    maxL1Load,
    totalWorkingSets,
    totalWarmupSets,
    topMuscleNames,
  };
}

/** Орієнтовна тривалість тренування у хвилинах (округлено до 5 хв). */
export function estimateWorkoutMinutes(exercises: ExerciseLike[], restSec = 90): number {
  let totalSets = 0;
  for (const ex of exercises) {
    totalSets += (ex.sets || []).length;
  }
  if (totalSets === 0) return 0;
  const effectiveRest = Math.max(15, Math.min(300, restSec || 90));
  const totalSec = totalSets * (40 + effectiveRest) + Math.max(0, exercises.length - 1) * 60;
  const mins = Math.round(totalSec / 60 / 5) * 5;
  return Math.max(5, mins);
}
