export interface User {
  id: number;
  tg_id: number;
  username?: string | null;
  full_name?: string | null;
  is_trainer: boolean;
  is_admin?: boolean;
  created_at?: string | null;
}

export interface MuscleGroup {
  id: number;
  name: string;
  parent_group_id?: number | null;
}

export interface Tag {
  id: number;
  name: string;
  is_system: boolean;
}

export interface ExerciseMedia {
  id: number;
  exercise_id: number;
  url: string;
  media_type: 'image' | 'video' | string;
  position: number;
}

export interface ExerciseMuscle {
  muscle_group_id: number;
  muscle_group?: MuscleGroup | null;
}

export interface Exercise {
  id: number;
  owner_id?: number | null;
  source_exercise_id?: number | null;
  name: string;
  description?: string | null;
  is_system: boolean;
  archived_at?: string | null;
  created_at: string;
  tags: Tag[];
  muscles: ExerciseMuscle[];
  media: ExerciseMedia[];
  personal_note?: string | null;
  already_saved?: boolean;
}

export interface WorkoutSetTemplate {
  id: number;
  workout_exercise_id: number;
  position: number;
  target_reps?: number | null;
  target_reps_max?: number | null;
  target_weight?: number | string | null;
  target_duration_sec?: number | null;
  target_rpe?: number | string | null;
  is_warmup: boolean;
}

export interface WorkoutExercise {
  id: number;
  workout_day_id: number;
  exercise_id: number;
  position: number;
  note?: string | null;
  sets: WorkoutSetTemplate[];
  exercise?: Exercise | null;
}

export interface WorkoutDay {
  id: number;
  owner_id: number;
  program_id?: number | null;
  position?: number | null;
  source_workout_day_id?: number | null;
  title: string;
  description?: string | null;
  created_at: string;
  exercises?: WorkoutExercise[];
}

export interface WorkoutProgram {
  id: number;
  owner_id: number;
  source_program_id?: number | null;
  title: string;
  description?: string | null;
  created_at: string;
}

export interface SessionExerciseSet {
  id: number;
  session_exercise_id: number;
  position: number;
  planned_reps?: number | null;
  planned_reps_max?: number | null;
  planned_weight?: number | string | null;
  planned_duration_sec?: number | null;
  planned_rpe?: number | string | null;
  actual_reps?: number | null;
  actual_weight?: number | string | null;
  actual_duration_sec?: number | null;
  actual_rpe?: number | string | null;
  completed: boolean;
  is_warmup: boolean;
}

export interface LastSetInfo {
  reps?: number | null;
  weight?: number | null;
  duration_sec?: number | null;
  rpe?: number | null;
  is_warmup: boolean;
  date: string;
}

export interface SessionExercise {
  id: number;
  session_id: number;
  exercise_id: number;
  position: number;
  note?: string | null;
  sets: SessionExerciseSet[];
  exercise?: Exercise | null;
  last_sets?: LastSetInfo[];
}

export interface TrainingSession {
  id: number;
  owner_id: number;
  trainer_id?: number | null;
  source_workout_day_id?: number | null;
  title: string;
  description?: string | null;
  status: 'PLANNED' | 'IN_PROGRESS' | 'DONE' | string;
  planned_date: string;
  rest_duration_seconds?: number | null;
  is_editable_by_student: boolean;
  started_at?: string | null;
  finished_at?: string | null;
  created_at: string;
  exercises?: SessionExercise[];
}

export interface BodyMeasurement {
  id: number;
  user_id: number;
  measurement_date: string;
  weight_kg?: number | string | null;
  body_fat_percent?: number | string | null;
  chest_cm?: number | string | null;
  waist_cm?: number | string | null;
  hips_cm?: number | string | null;
  arm_cm?: number | string | null;
  thigh_cm?: number | string | null;
  calf_cm?: number | string | null;
  created_at: string;
}

export interface TrainerRelationship {
  id: number;
  trainer_id: number;
  student_id: number;
  status: string;
  can_view_history_after?: string | null;
  created_at: string;
  has_active_session: boolean;
  user_info: User;
}

export interface MuscleLoadItem {
  muscle_group_id: number;
  muscle_name: string;
  set_count: number;
}

export interface MuscleLoadResponse {
  days: number;
  group_by_parent: boolean;
  session_count: number;
  muscle_loads: MuscleLoadItem[];
}

export interface StatsOverview {
  total_sessions: number;
  total_sets: number;
  week_sessions: number;
}

export interface ExerciseProgressPoint {
  date: string;
  session_title: string;
  max_weight: number;
  total_volume: number;
  best_reps: number;
  max_duration_sec: number;
  set_count: number;
}
