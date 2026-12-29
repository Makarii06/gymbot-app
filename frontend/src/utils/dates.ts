import type { TrainingSession } from '../types';

export const NIGHT_WINDOW_END_HOUR = 5;

const parseUtc = (iso: string): Date =>
  new Date(iso.endsWith('Z') || /[+-]\d\d:\d\d$/.test(iso) ? iso : `${iso}Z`);

export function toLocalDateStr(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function getLocalTodayStr(now: Date = new Date()): string {
  return toLocalDateStr(now);
}

export function getLocalYesterdayStr(now: Date = new Date()): string {
  const y = new Date(now);
  y.setDate(y.getDate() - 1);
  return toLocalDateStr(y);
}

/** Нічне вікно: 00:00..04:59 локального часу — дозволяє почати вчорашнє тренування без переносу дати. */
export function isNightWindow(now: Date = new Date()): boolean {
  return now.getHours() < NIGHT_WINDOW_END_HOUR;
}

export type SessionDateKind = 'past' | 'night_yesterday' | 'today' | 'future';

export function classifySessionDate(
  plannedDate: string,
  now: Date = new Date()
): SessionDateKind {
  const todayStr = getLocalTodayStr(now);
  if (plannedDate === todayStr) return 'today';
  if (plannedDate > todayStr) return 'future';
  if (isNightWindow(now) && plannedDate === getLocalYesterdayStr(now)) {
    return 'night_yesterday';
  }
  return 'past';
}

export function canStartSessionOnDate(
  plannedDate: string,
  now: Date = new Date()
): boolean {
  const kind = classifySessionDate(plannedDate, now);
  return kind === 'today' || kind === 'night_yesterday';
}

/** Дозволяємо повертати DONE-сесію в IN_PROGRESS лише якщо вона сьогодні/нічна або завершена < 6 год тому. */
export function canResumeDoneSession(
  session: Pick<TrainingSession, 'status' | 'planned_date' | 'finished_at'>,
  now: Date = new Date()
): boolean {
  if (session.status !== 'DONE') return false;
  const kind = classifySessionDate(session.planned_date, now);
  if (kind === 'today' || kind === 'night_yesterday') return true;
  if (session.finished_at) {
    const finishedMs = parseUtc(session.finished_at).getTime();
    if (Number.isFinite(finishedMs)) {
      const diffMs = now.getTime() - finishedMs;
      if (diffMs >= 0 && diffMs < 6 * 3600 * 1000) return true;
    }
  }
  return false;
}

export function getSessionDurationMinutes(
  startedAt?: string | null,
  finishedAt?: string | null
): number | null {
  if (!startedAt || !finishedAt) return null;
  const startMs = parseUtc(startedAt).getTime();
  const endMs = parseUtc(finishedAt).getTime();
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) return null;
  const mins = Math.round((endMs - startMs) / 60000);
  if (mins <= 0) return null;
  return mins;
}

export function formatDurationMinutes(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  if (m < 60) return `${m} хв`;
  const h = Math.floor(m / 60);
  const rest = m % 60;
  return rest > 0 ? `${h} год ${String(rest).padStart(2, '0')} хв` : `${h} год`;
}
