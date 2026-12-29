import type {
  AiCommandResponse,
  AiMediaGenMode,
  AiModelName,
  AiWorkspaceDraftItem,
  AiWorkspaceResponse,
  BodyMeasurement,
  Exercise,
  ExerciseHistoryResponse,
  ExerciseMedia,
  ExerciseProgressPoint,
  LiveSessionItem,
  MuscleGroup,
  MuscleLoadMode,
  MuscleLoadResponse,
  NextProgramDayResponse,
  ProgramFromDraftPayload,
  ProgramFromDraftResponse,
  SessionExercise,
  SessionExerciseSet,
  SessionFromDraftPayload,
  StatsOverview,
  WorkoutDayFromDraftPayload,
  Tag,
  TrainerRelationship,
  TrainingSession,
  UnreviewedSessionItem,
  User,
  WorkoutDay,
  WorkoutExercise,
  WorkoutProgram,
  WorkoutSetTemplate,
} from './types';
import { getEffectiveInitData } from './utils/devAuth';

const getInitData = (): string => getEffectiveInitData();
const BASE_URL = '/api';

async function request<T = any>(endpoint: string, method = 'GET', body?: any): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  const initData = getInitData();
  if (initData) {
    headers['Authorization'] = `Bearer ${initData}`;
  }

  const config: RequestInit = { method, headers };
  if (body !== undefined) {
    config.body = JSON.stringify(body);
  }

  const response = await fetch(`${BASE_URL}${endpoint}`, config);
  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.detail || `API Error: ${response.status}`);
  }
  if (response.status === 204) return null as T;
  return response.json();
}

async function uploadFile<T = any>(endpoint: string, file: File): Promise<T> {
  const headers: Record<string, string> = {};
  const initData = getInitData();
  if (initData) {
    headers['Authorization'] = `Bearer ${initData}`;
  }

  const formData = new FormData();
  formData.append('file', file);

  const response = await fetch(`${BASE_URL}${endpoint}`, {
    method: 'POST',
    headers,
    body: formData,
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.detail || `Upload Error: ${response.status}`);
  }
  return response.json();
}

export const api = {
  // ГРУПИ М'ЯЗІВ
  getMuscleGroups: () => request<MuscleGroup[]>('/exercises/muscle-groups'),
  seedMuscleGroups: () => request<{ added: string[]; message: string }>('/exercises/muscle-groups/seed', 'POST'),

  // СТАТИСТИКА
  getMuscleLoad: (days: number = 7, studentId?: number, mode: MuscleLoadMode = 'weighted') => {
    const qs = new URLSearchParams({ days: String(days), mode });
    if (studentId) qs.set('student_id', String(studentId));
    return request<MuscleLoadResponse>(`/stats/muscle-load?${qs.toString()}`);
  },
  getStatsOverview: (studentId?: number) =>
    request<StatsOverview>(`/stats/overview${studentId ? `?student_id=${studentId}` : ''}`),
  getPerformedExercises: (studentId?: number) =>
    request<{ id: number; name: string }[]>(
      `/stats/performed-exercises${studentId ? `?student_id=${studentId}` : ''}`
    ),
  getExerciseProgress: (exerciseId: number, studentId?: number) =>
    request<ExerciseProgressPoint[]>(
      `/stats/exercise-progress/${exerciseId}${studentId ? `?student_id=${studentId}` : ''}`
    ),
  getExerciseHistory: (exerciseId: number, studentId?: number) =>
    request<ExerciseHistoryResponse>(
      `/stats/exercise-history/${exerciseId}${studentId ? `?student_id=${studentId}` : ''}`
    ),

  // ТЕГИ
  getTags: () => request<Tag[]>('/tags/'),
  createTag: (name: string) => request<Tag>('/tags/', 'POST', { name }),

  // ВПРАВИ
  getExercises: (muscle_group_id?: number) =>
    request<Exercise[]>(`/exercises/${muscle_group_id ? `?muscle_group_id=${muscle_group_id}` : ''}`),
  createExercise: (data: any) => request<Exercise>('/exercises/', 'POST', data),
  updateExercise: (id: number, data: any) => request<Exercise>(`/exercises/${id}`, 'PUT', data),
  deleteExercise: (id: number) => request<void>(`/exercises/${id}`, 'DELETE'),
  saveExercise: (id: number) => request<Exercise>(`/exercises/${id}/save`, 'POST'),
  updateExerciseNote: (id: number, note: string) =>
    request<{ exercise_id: number; note: string; updated_at: string } | null>(`/exercises/${id}/note`, 'PUT', { note }),

  // МЕДІА ВПРАВИ
  uploadExerciseMedia: (exerciseId: number, file: File) =>
    uploadFile<ExerciseMedia>(`/exercises/${exerciseId}/media`, file),
  deleteExerciseMedia: (exerciseId: number, mediaId: number) =>
    request<void>(`/exercises/${exerciseId}/media/${mediaId}`, 'DELETE'),
  reorderExerciseMedia: (exerciseId: number, order: number[]) =>
    request<void>(`/exercises/${exerciseId}/media/reorder`, 'PUT', order),

  // ТРЕНУВАЛЬНІ ДНІ (ШАБЛОНИ)
  getWorkoutDays: (includePrograms?: boolean) =>
    request<WorkoutDay[]>(`/workout-days/${includePrograms ? '?include_programs=true' : ''}`),
  createWorkoutDay: (data: { title: string; description?: string | null }) =>
    request<WorkoutDay>('/workout-days/', 'POST', data),
  getWorkoutDay: (id: number) => request<WorkoutDay>(`/workout-days/${id}`),
  updateWorkoutDay: (id: number, data: any) => request<WorkoutDay>(`/workout-days/${id}`, 'PUT', data),
  deleteWorkoutDay: (id: number) => request<void>(`/workout-days/${id}`, 'DELETE'),
  copyWorkoutDayFrom: (dayId: number, sourceDayId: number) =>
    request<WorkoutDay>(`/workout-days/${dayId}/copy-from/${sourceDayId}`, 'POST'),

  addExerciseToDay: (dayId: number, data: { exercise_id: number; note?: string; with_initial_set?: boolean }) =>
    request<WorkoutExercise>(`/workout-days/${dayId}/exercises`, 'POST', data),
  removeExerciseFromDay: (dayId: number, weId: number) =>
    request<void>(`/workout-days/${dayId}/exercises/${weId}`, 'DELETE'),
  reorderExercisesInDay: (dayId: number, order: { we_id: number; position: number }[]) =>
    request<void>(`/workout-days/${dayId}/exercises/reorder`, 'PUT', order),
  updateExerciseNoteInDay: (dayId: number, weId: number, note: string | null) =>
    request<WorkoutExercise>(`/workout-days/${dayId}/exercises/${weId}/note`, 'PATCH', { note }),

  addSetToExercise: (weId: number, data: any) =>
    request<WorkoutSetTemplate>(`/workout-days/exercises/${weId}/sets`, 'POST', data),
  updateSet: (setId: number, data: any) =>
    request<WorkoutSetTemplate>(`/workout-days/sets/${setId}`, 'PUT', data),
  deleteSet: (setId: number) => request<void>(`/workout-days/sets/${setId}`, 'DELETE'),

  // ПРОГРАМИ
  getPrograms: () => request<WorkoutProgram[]>('/programs/'),
  createProgram: (data: { title: string; description?: string | null; assigned_student_id?: number | null }) =>
    request<WorkoutProgram>('/programs/', 'POST', data),
  getProgram: (id: number) => request<WorkoutProgram>(`/programs/${id}`),
  updateProgram: (id: number, data: any) => request<WorkoutProgram>(`/programs/${id}`, 'PUT', data),
  cloneProgram: (id: number, data?: { title?: string; assigned_student_id?: number | null }) =>
    request<WorkoutProgram>(`/programs/${id}/clone`, 'POST', data || {}),
  deleteProgram: (id: number) => request<void>(`/programs/${id}`, 'DELETE'),

  getProgramDays: (programId: number) => request<WorkoutDay[]>(`/programs/${programId}/days`),
  getMyNextProgramDay: () => request<NextProgramDayResponse>('/programs/next-day'),
  addNewDayToProgram: (programId: number, data: { title: string; description?: string }) =>
    request<WorkoutDay>(`/programs/${programId}/days`, 'POST', data),
  addGalleryDayToProgram: (programId: number, galleryDayId: number) =>
    request<WorkoutDay>(`/programs/${programId}/days/from-gallery/${galleryDayId}`, 'POST'),
  removeDayFromProgram: (programId: number, dayId: number) =>
    request<void>(`/programs/${programId}/days/${dayId}`, 'DELETE'),

  // ТРЕНУВАЛЬНІ СЕСІЇ
  getSessions: (params?: { date_from?: string; date_to?: string }) => {
    const qs = new URLSearchParams();
    if (params?.date_from) qs.set('date_from', params.date_from);
    if (params?.date_to) qs.set('date_to', params.date_to);
    const q = qs.toString();
    return request<TrainingSession[]>(`/sessions/${q ? '?' + q : ''}`);
  },
  getActiveSession: () => request<TrainingSession | null>('/sessions/active'),
  createSession: (data: any) => request<TrainingSession>('/sessions/', 'POST', data),
  getSession: (id: number) => request<TrainingSession>(`/sessions/${id}`),
  updateSession: (id: number, data: any) => request<TrainingSession>(`/sessions/${id}`, 'PATCH', data),
  deleteSession: (id: number) => request<void>(`/sessions/${id}`, 'DELETE'),
  startSession: (id: number) => request<TrainingSession>(`/sessions/${id}/start`, 'PATCH'),
  finishSession: (
    id: number,
    feedback?: {
      feedback_rating?: number | null;
      feedback_comment?: string | null;
      duration_minutes?: number | null;
    }
  ) => request<TrainingSession>(`/sessions/${id}/finish`, 'PATCH', feedback),
  reviewSession: (id: number) => request<TrainingSession>(`/sessions/${id}/review`, 'POST'),
  duplicateSession: (
    id: number,
    data: {
      planned_date: string;
      source_mode: 'plan' | 'actual';
      notify_student?: boolean;
      client_today?: string;
    }
  ) => request<TrainingSession>(`/sessions/${id}/duplicate`, 'POST', data),
  resumeSession: (id: number) => request<TrainingSession>(`/sessions/${id}/resume`, 'PATCH'),
  saveSessionAsTemplate: (id: number) =>
    request<WorkoutDay>(`/sessions/${id}/save-as-template`, 'POST'),
  copySessionFromDay: (sessionId: number, sourceDayId: number) =>
    request<TrainingSession>(`/sessions/${sessionId}/copy-from/${sourceDayId}`, 'POST'),
  notifyStudentSession: (sessionId: number) =>
    request<{ status: string }>(`/sessions/${sessionId}/notify-student`, 'POST'),
  addExerciseToSession: (sessionId: number, data: any) =>
    request<TrainingSession>(`/sessions/${sessionId}/exercises`, 'POST', data),
  removeExerciseFromSession: (sessionId: number, seId: number) =>
    request<void>(`/sessions/${sessionId}/exercises/${seId}`, 'DELETE'),
  updateSessionExercise: (
    sessionId: number,
    seId: number,
    data: { note?: string | null; exercise_id?: number }
  ) =>
    request<SessionExercise>(`/sessions/${sessionId}/exercises/${seId}`, 'PATCH', data),
  reorderSessionExercises: (sessionId: number, order: { se_id: number; position: number }[]) =>
    request<void>(`/sessions/${sessionId}/exercises/reorder`, 'PUT', order),

  updateSessionSet: (sessionId: number, seId: number, setId: number, data: any) =>
    request<SessionExerciseSet>(`/sessions/${sessionId}/exercises/${seId}/sets/${setId}`, 'PATCH', data),
  addSetToSessionExercise: (sessionId: number, seId: number, data: any) =>
    request<SessionExerciseSet>(`/sessions/${sessionId}/exercises/${seId}/sets`, 'POST', data),
  deleteSessionSet: (sessionId: number, seId: number, setId: number) =>
    request<void>(`/sessions/${sessionId}/exercises/${seId}/sets/${setId}`, 'DELETE'),
  completeAllSessionSets: (sessionId: number) =>
    request<TrainingSession>(`/sessions/${sessionId}/complete-all-sets`, 'POST'),

  // ЗАМІРИ ТІЛА
  getMeasurements: () => request<BodyMeasurement[]>('/measurements/'),
  upsertMeasurement: (data: any) => request<BodyMeasurement>('/measurements/', 'POST', data),
  deleteMeasurement: (id: number) => request<void>(`/measurements/${id}`, 'DELETE'),

  // ТРЕНЕРСТВО
  getMe: () => request<User>('/users/me'),
  becomeTrainer: () => request<User>('/coaching/become-trainer', 'POST'),
  getInviteLink: (force: boolean = false) =>
    request<{ code: string; url: string; expires_at: string }>(`/coaching/invite-link?force_new=${force}`),
  getMyTrainers: () => request<TrainerRelationship[]>('/coaching/trainers'),
  removeTrainer: (id: number) => request<void>(`/coaching/trainers/${id}`, 'DELETE'),
  getMyStudents: () => request<TrainerRelationship[]>('/coaching/students'),
  updateTrainerStudentNote: (studentId: number, note: string | null) =>
    request<{ note: string | null }>(`/coaching/students/${studentId}/note`, 'PATCH', { note }),
  getLiveSessions: () => request<LiveSessionItem[]>('/coaching/live-sessions'),
  getUnreviewedSessions: () => request<UnreviewedSessionItem[]>('/coaching/unreviewed-sessions'),
  getNextProgramDay: (studentId: number) =>
    request<NextProgramDayResponse>(`/coaching/students/${studentId}/next-program-day`),
  removeStudent: (id: number) => request<void>(`/coaching/students/${id}`, 'DELETE'),
  getStudentSessions: (studentId: number, params?: { date_from?: string; date_to?: string }) => {
    const qs = new URLSearchParams();
    if (params?.date_from) qs.set('date_from', params.date_from);
    if (params?.date_to) qs.set('date_to', params.date_to);
    const q = qs.toString();
    return request<TrainingSession[]>(`/coaching/students/${studentId}/sessions${q ? '?' + q : ''}`);
  },

  // ШІ-ПОМІЧНИК (v1.4)
  aiTranscribe: async (audioBlob: Blob, filename = 'voice.webm'): Promise<{ text: string }> => {
    const headers: Record<string, string> = {};
    const initData = getInitData();
    if (initData) {
      headers['Authorization'] = `Bearer ${initData}`;
    }
    const formData = new FormData();
    formData.append('file', audioBlob, filename);
    const response = await fetch(`${BASE_URL}/ai/transcribe`, {
      method: 'POST',
      headers,
      body: formData,
    });
    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      throw new Error(errorData.detail || `Transcribe Error: ${response.status}`);
    }
    return response.json();
  },
  aiCommand: (text: string, today?: string) =>
    request<AiCommandResponse>('/ai/command', 'POST', { text, today }),
  aiWorkspace: (payload: {
    text: string;
    model?: AiModelName;
    today?: string;
    current_drafts?: AiWorkspaceDraftItem[];
  }) => request<AiWorkspaceResponse>('/ai/workspace', 'POST', payload),
  createSessionFromDraft: (data: SessionFromDraftPayload) =>
    request<TrainingSession>('/sessions/from-draft', 'POST', data),
  saveWorkoutDayFromDraft: (data: WorkoutDayFromDraftPayload) =>
    request<WorkoutDay>('/workout-days/from-draft', 'POST', data),
  saveProgramFromDraft: (data: ProgramFromDraftPayload) =>
    request<ProgramFromDraftResponse>('/programs/from-draft', 'POST', data),
  aiGenerateExerciseMedia: async (data: {
    name: string;
    description?: string | null;
    details?: string | null;
    primary_muscles?: string[];
    mode: AiMediaGenMode;
    duration_sec?: number;
  }): Promise<{ blob: Blob; mimeType: string; filename: string }> => {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    const initData = getInitData();
    if (initData) {
      headers['Authorization'] = `Bearer ${initData}`;
    }
    const response = await fetch(`${BASE_URL}/ai/generate-exercise-media`, {
      method: 'POST',
      headers,
      body: JSON.stringify(data),
    });
    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      throw new Error(errorData.detail || `Generate Media Error: ${response.status}`);
    }
    const mimeType = response.headers.get('content-type') || (data.mode === 'video_omni' ? 'video/mp4' : 'image/gif');
    const filename =
      response.headers.get('x-generated-filename') ||
      (data.mode === 'video_omni' ? 'exercise_demo.mp4' : 'exercise_demo.gif');
    const blob = await response.blob();
    return { blob, mimeType, filename };
  },
};
