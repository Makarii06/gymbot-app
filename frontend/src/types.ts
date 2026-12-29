export interface User {
  id: number;
  tg_id: number;
  username?: string | null;
  full_name?: string | null;
  is_trainer: boolean;
  is_admin?: boolean;
  created_at?: string | null;
}

export type MuscleRole = 'primary' | 'secondary' | 'stabilizer';
export type BodyRegion = 'upper' | 'lower' | 'core';
export type ViewSide = 'front' | 'back' | 'both';
export type TrackingType = 'reps' | 'duration';
export type MuscleLoadMode = 'weighted' | 'primary_only';

export interface MuscleGroup {
  id: number;
  slug: string;
  name: string;
  body_region: BodyRegion;
  view_side: ViewSide;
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
  role: MuscleRole;
  activation_weight: number | string;
  muscle_group?: MuscleGroup | null;
}

export interface ExerciseMuscleInput {
  muscle_group_id: number;
  role: MuscleRole;
  activation_weight: number;
}

export interface Exercise {
  id: number;
  owner_id?: number | null;
  source_exercise_id?: number | null;
  name: string;
  description?: string | null;
  details?: string | null;
  tracking_type: TrackingType;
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
  assigned_student_id?: number | null;
  assigned_student_name?: string | null;
  source_program_id?: number | null;
  title: string;
  description?: string | null;
  days_count?: number;
  day_titles?: string[];
  exercise_count?: number;
  working_sets_count?: number;
  top_muscles?: string[];
  muscle_highlights?: Record<string, number>;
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
  is_extra?: boolean;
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
  reviewed_at?: string | null;
  student_feedback_rating?: number | null;
  student_feedback_comment?: string | null;
  started_at?: string | null;
  finished_at?: string | null;
  created_at: string;
  exercises?: SessionExercise[];
  exercise_count?: number;
  working_sets_count?: number;
  completed_sets_count?: number;
  total_sets_count?: number;
  exercise_names?: string[];
  top_muscles?: string[];
  muscle_highlights?: Record<string, number>;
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
  trainer_note?: string | null;
  created_at: string;
  has_active_session: boolean;
  active_session_id?: number | null;
  active_session_title?: string | null;
  active_completed_sets?: number;
  active_total_sets?: number;
  unreviewed_count?: number;
  user_info: User;
}

export interface LiveSessionItem {
  session_id: number;
  student_id: number;
  student_name: string;
  title: string;
  started_at?: string | null;
  completed_sets: number;
  total_sets: number;
  current_exercise_name?: string | null;
}

export interface UnreviewedSessionItem {
  session_id: number;
  student_id: number;
  student_name: string;
  title: string;
  planned_date: string;
  finished_at?: string | null;
  completed_sets: number;
  planned_sets: number;
  extra_sets: number;
  avg_rpe_delta?: number | null;
  feedback_rating?: number | null;
  feedback_comment?: string | null;
}

export interface NextProgramDayResponse {
  program_id?: number | null;
  next_day_id?: number | null;
  last_day_id?: number | null;
  last_session_date?: string | null;
}

export interface MuscleLoadItem {
  muscle_group_id: number;
  slug?: string;
  muscle_name: string;
  set_count: number;
  primary?: number;
  secondary?: number;
  stabilizer?: number;
}

export interface LeafLoadSummary {
  total: number;
  primary: number;
  secondary: number;
  stabilizer: number;
}

export interface MuscleLoadNode {
  muscle_group_id: number;
  slug: string;
  name: string;
  body_region: BodyRegion;
  view_side: ViewSide;
  total: number;
  primary: number;
  secondary: number;
  stabilizer: number;
  children: MuscleLoadNode[];
}

export interface MuscleLoadResponse {
  days: number;
  mode: MuscleLoadMode;
  group_by_parent: boolean;
  session_count: number;
  total_working_sets: number;
  max_l1_load: number;
  groups: MuscleLoadNode[];
  leaf_loads: Record<string, LeafLoadSummary>;
  muscle_loads: MuscleLoadItem[];
}

export interface ExerciseHistorySet {
  position: number;
  reps?: number | null;
  weight?: number | null;
  duration_sec?: number | null;
  rpe?: number | null;
  is_warmup: boolean;
}

export interface ExerciseHistorySession {
  session_id: number;
  date: string;
  session_title: string;
  sets: ExerciseHistorySet[];
}

export interface ExerciseHistorySummary {
  total_sessions: number;
  total_working_sets: number;
  max_weight: number;
  estimated_1rm: number;
  best_set_weight: number;
  best_set_reps: number;
  best_session_volume: number;
  max_duration_sec: number;
  total_duration_sec: number;
}

export interface ExerciseHistoryResponse {
  exercise_id: number;
  tracking_type: TrackingType;
  summary: ExerciseHistorySummary;
  history: ExerciseHistorySession[];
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

// ─── ШІ-помічник (v1.4) ────────────────────────────────────

export interface AiExerciseDraftMuscle {
  muscle_group_id: number;
  role: MuscleRole;
  activation_weight: number | string;
  muscle_group?: MuscleGroup | null;
}

export interface AiExerciseDraft {
  name: string;
  description?: string | null;
  details?: string | null;
  tracking_type: TrackingType;
  muscles: AiExerciseDraftMuscle[];
  tag_names: string[];
  tags: Tag[];
  personal_note?: string | null;
}

export interface AiSessionSetDraft {
  planned_reps?: number | null;
  planned_reps_max?: number | null;
  planned_weight?: number | string | null;
  planned_duration_sec?: number | null;
  planned_rpe?: number | string | null;
  is_warmup: boolean;
}

export interface AiSessionExerciseDraft {
  exercise_id?: number | null;
  exercise_ref?: string | null;
  exercise?: Exercise | null;
  new_exercise?: AiExerciseDraft | null;
  note?: string | null;
  sets: AiSessionSetDraft[];
  last_sets: LastSetInfo[];
}

export interface AiSessionDraft {
  title: string;
  description?: string | null;
  planned_date: string;
  rest_duration_seconds: number;
  assign_to_student_id?: number | null;
  assign_to_student_name?: string | null;
  source_workout_day_id?: number | null;
  source_workout_day_ref?: string | null;
  exercises: AiSessionExerciseDraft[];
}

export interface AiCommandResponse {
  action: 'open_exercise_form' | 'open_session_planner' | 'message';
  assistant_message?: string | null;
  exercise_draft?: AiExerciseDraft | null;
  session_draft?: AiSessionDraft | null;
}

export type AiModelName = 'gemini-3.5-flash-lite' | 'gemini-helium';
export type AiMediaGenMode = 'gif_2x2' | 'video_omni';

export interface AiTemplateExerciseDraft {
  exercise_id?: number | null;
  exercise_ref?: string | null;
  exercise?: Exercise | null;
  note?: string | null;
  sets: AiSessionSetDraft[];
}

export interface AiWorkoutDayDraft {
  temp_id?: string | null;
  day_id?: number | null;
  title: string;
  description?: string | null;
  exercises: AiTemplateExerciseDraft[];
}

export interface AiProgramDraft {
  title: string;
  description?: string | null;
  assign_to_student_id?: number | null;
  assign_to_student_name?: string | null;
  days: AiWorkoutDayDraft[];
}

export type AiWorkspaceDraftKind =
  | 'exercise_create'
  | 'exercise_update'
  | 'workout_day_create'
  | 'workout_day_update'
  | 'program_create'
  | 'program_update'
  | 'session_plan';

export interface AiWorkspaceDraftItem {
  temp_id: string;
  kind: AiWorkspaceDraftKind;
  title: string;
  depends_on: string[];
  exercise_id?: number | null;
  workout_day_id?: number | null;
  program_id?: number | null;
  exercise_draft?: AiExerciseDraft | null;
  workout_day_draft?: AiWorkoutDayDraft | null;
  program_draft?: AiProgramDraft | null;
  session_draft?: AiSessionDraft | null;
}

export interface AiWorkspaceResponse {
  answer_text: string;
  model_used: string;
  items: AiWorkspaceDraftItem[];
}

export interface WorkoutDayFromDraftExerciseInput {
  exercise_id: number;
  note?: string | null;
  sets: AiSessionSetDraft[];
}

export interface WorkoutDayFromDraftPayload {
  workout_day_id?: number | null;
  title: string;
  description?: string | null;
  exercises: WorkoutDayFromDraftExerciseInput[];
}

export interface ProgramDayFromDraftInput {
  temp_id?: string | null;
  day_id?: number | null;
  title: string;
  description?: string | null;
  exercises: WorkoutDayFromDraftExerciseInput[];
}

export interface ProgramFromDraftPayload {
  program_id?: number | null;
  title: string;
  description?: string | null;
  assigned_student_id?: number | null;
  days: ProgramDayFromDraftInput[];
}

export interface ProgramFromDraftResponse {
  program: WorkoutProgram;
  day_id_map: Record<string, number>;
}

export interface SessionFromDraftExerciseInput {
  exercise_id?: number | null;
  new_exercise?: {
    name: string;
    description?: string | null;
    details?: string | null;
    tracking_type: TrackingType;
    is_system?: boolean;
    muscles: ExerciseMuscleInput[];
    tag_names: string[];
  } | null;
  note?: string | null;
  sets: AiSessionSetDraft[];
}

export interface SessionFromDraftPayload {
  title: string;
  description?: string | null;
  planned_date: string;
  rest_duration_seconds: number;
  assign_to_student_id?: number | null;
  source_workout_day_id?: number | null;
  notify_student: boolean;
  exercises: SessionFromDraftExerciseInput[];
}
