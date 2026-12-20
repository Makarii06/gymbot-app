import { Exercise, MuscleGroup } from '../types';

/** Повертає true, якщо вправа зачіпає обрану групу м'язів або будь-яку її підгрупу. */
export function matchesMuscleFilter(
  exercise: Exercise,
  selectedMuscle: MuscleGroup | null,
  allGroups: MuscleGroup[]
): boolean {
  if (!selectedMuscle) return true;
  const matchingIds = new Set<number>([selectedMuscle.id]);
  for (const g of allGroups) {
    if (g.parent_group_id === selectedMuscle.id) {
      matchingIds.add(g.id);
    }
  }
  return (exercise.muscles || []).some((m) => matchingIds.has(m.muscle_group_id));
}
