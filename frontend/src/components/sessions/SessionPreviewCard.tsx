import React from 'react';
import { TrainingSession } from '../../types';
import {
  canStartSessionOnDate,
  classifySessionDate,
  formatDurationMinutes,
  getSessionDurationMinutes,
} from '../../utils/dates';
import { BodyMapSvg } from '../muscles/BodyMapSvg';

const statusBadgeClass = (status: string) => {
  if (status === 'IN_PROGRESS') return 'bg-amber-500/20 text-amber-300 border-amber-500/35';
  if (status === 'DONE') return 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30';
  return 'bg-blue-500/15 text-blue-300 border-blue-500/30';
};

const statusBg = (status: string) => {
  if (status === 'IN_PROGRESS') return 'bg-amber-950/25 border-amber-700/50';
  if (status === 'DONE') return 'bg-emerald-950/15 border-emerald-800/35';
  return 'bg-slate-900 border-slate-800';
};

const statusIcon = (status: string) => {
  if (status === 'IN_PROGRESS') return '▶';
  if (status === 'DONE') return '✓';
  return '📅';
};

const statusLabel = (status: string) => {
  if (status === 'IN_PROGRESS') return 'Активне';
  if (status === 'DONE') return 'Завершено';
  return 'Заплановано';
};

export interface SessionPreviewCardProps {
  session: TrainingSession;
  isTrainerView?: boolean;
  showDate?: boolean;
  starting?: boolean;
  onOpen: (sessionId: number) => void;
  onQuickStart?: (session: TrainingSession, e: React.MouseEvent) => void;
}

export const SessionPreviewCard: React.FC<SessionPreviewCardProps> = ({
  session,
  isTrainerView = false,
  showDate = false,
  starting = false,
  onOpen,
  onQuickStart,
}) => {
  const dateKind = classifySessionDate(session.planned_date);
  const canStartHere =
    !isTrainerView &&
    !!onQuickStart &&
    session.status === 'PLANNED' &&
    canStartSessionOnDate(session.planned_date);
  const isPastPlanned =
    !isTrainerView && session.status === 'PLANNED' && dateKind === 'past';
  const isDone = session.status === 'DONE';
  const isActive = session.status === 'IN_PROGRESS';

  const exCount = session.exercise_count ?? 0;
  const workSets = session.working_sets_count ?? 0;
  const totalSets = session.total_sets_count ?? 0;
  const completedSets = session.completed_sets_count ?? 0;
  const exNames = session.exercise_names || [];
  const topMuscles = session.top_muscles || [];
  const highlights = session.muscle_highlights || {};
  const hasHighlights = Object.keys(highlights).length > 0;
  const durMin = isDone ? getSessionDurationMinutes(session.started_at, session.finished_at) : null;
  const needsReview = isTrainerView && isDone && session.trainer_id != null && !session.reviewed_at;
  const progressPct = totalSets > 0 ? Math.round((completedSets / totalSets) * 100) : 0;

  const formattedDate = showDate
    ? new Date(session.planned_date + 'T00:00:00').toLocaleDateString('uk-UA', {
        day: 'numeric',
        month: 'short',
      })
    : null;

  return (
    <div
      onClick={() => onOpen(session.id)}
      className={`w-full rounded-3xl border p-4 space-y-3.5 cursor-pointer transition hover:brightness-105 active:scale-[0.99] ${statusBg(
        session.status
      )}`}
    >
      {/* Верхній рядок: статус + дата/тривалість */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-1.5 flex-wrap">
          <span
            className={`inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded-full border ${statusBadgeClass(
              session.status
            )}`}
          >
            <span className={isActive ? 'animate-pulse' : ''}>{statusIcon(session.status)}</span>
            {statusLabel(session.status)}
          </span>
          {session.trainer_id && (
            <span className="text-[10px] px-2 py-0.5 rounded-full bg-fuchsia-500/15 text-fuchsia-300 border border-fuchsia-500/25 font-semibold">
              🤝 Тренер
            </span>
          )}
          {needsReview && (
            <span className="text-[10px] px-2 py-0.5 rounded-full bg-teal-500/20 text-teal-200 border border-teal-500/35 font-semibold">
              На перевірку
            </span>
          )}
          {session.status === 'PLANNED' && dateKind === 'night_yesterday' && (
            <span className="text-[10px] px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-200 border border-indigo-500/30 font-semibold">
              🌙 Нічне
            </span>
          )}
        </div>
        {(formattedDate || durMin != null) && (
          <div className="flex items-center gap-2 text-[11px] font-semibold text-gray-400">
            {formattedDate && <span>{formattedDate}</span>}
            {durMin != null && <span>⏱ {formatDurationMinutes(durMin)}</span>}
          </div>
        )}
      </div>

      {/* Основний двоколонковий блок */}
      <div className="flex items-start gap-3">
        <div className="flex-1 min-w-0 space-y-2">
          <div>
            <h3 className="text-lg font-extrabold text-white leading-snug break-words">
              {session.title}
            </h3>
            {session.description && (
              <p className="text-xs text-gray-400 line-clamp-2 mt-1 leading-relaxed">
                {session.description}
              </p>
            )}
          </div>

          {(exCount > 0 || workSets > 0) && (
            <p className="text-xs text-gray-400 font-medium">
              {exCount} вправ
              {workSets > 0 ? ` · ${workSets} роб. підх.` : ''}
            </p>
          )}

          {topMuscles.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {topMuscles.map((m) => (
                <span
                  key={m}
                  className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-teal-500/15 text-teal-200 border border-teal-500/25"
                >
                  {m}
                </span>
              ))}
            </div>
          )}

          {exNames.length > 0 && (
            <div className="space-y-0.5 pt-1">
              {exNames.slice(0, 5).map((name, idx) => (
                <p key={`${name}-${idx}`} className="text-xs text-gray-300 truncate">
                  <span className="text-gray-500 font-mono mr-1.5">{idx + 1}.</span>
                  {name}
                </p>
              ))}
              {exNames.length > 5 && (
                <p className="text-[11px] text-gray-500 pl-4">+ ще {exNames.length - 5}</p>
              )}
            </div>
          )}
        </div>

        {hasHighlights && (
          <div className="w-24 flex-shrink-0 rounded-2xl bg-slate-950/60 border border-slate-800/80 p-1.5">
            <BodyMapSvg
              highlights={highlights}
              accentColor="#14b8a6"
              views="both"
              className="w-full h-auto"
            />
          </div>
        )}
      </div>

      {/* Прогрес-бар для активної сесії */}
      {isActive && totalSets > 0 && (
        <div className="space-y-1">
          <div className="flex justify-between text-[11px]">
            <span className="text-amber-200/90 font-medium">Виконано підходів</span>
            <span className="text-white font-bold">
              {completedSets} / {totalSets} ({progressPct}%)
            </span>
          </div>
          <div className="h-2 bg-slate-800 rounded-full overflow-hidden">
            <div
              className="h-full bg-amber-500 rounded-full transition-all duration-500"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>
      )}

      {/* Нижня контекстна дія */}
      <div className="pt-1">
        {isActive ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onOpen(session.id);
            }}
            className="w-full py-3 rounded-2xl bg-amber-600 hover:bg-amber-500 text-white font-bold text-sm transition"
          >
            ▶ Продовжити тренування →
          </button>
        ) : canStartHere && onQuickStart ? (
          <div className="flex gap-2">
            <button
              type="button"
              disabled={starting}
              onClick={(e) => onQuickStart(session, e)}
              className="flex-1 py-3 rounded-2xl bg-amber-600 hover:bg-amber-500 text-white font-bold text-sm transition disabled:opacity-60"
            >
              {starting
                ? '⏳ Запуск...'
                : dateKind === 'night_yesterday'
                ? '🌙 Почати нічне'
                : '▶ Почати тренування'}
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onOpen(session.id);
              }}
              className="px-4 py-3 rounded-2xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-gray-200 font-bold text-sm transition"
            >
              Переглянути
            </button>
          </div>
        ) : isPastPlanned ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onOpen(session.id);
            }}
            className="w-full py-3 rounded-2xl bg-emerald-600/90 hover:bg-emerald-500 text-white font-bold text-sm transition"
          >
            📝 Записати виконання
          </button>
        ) : isDone ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onOpen(session.id);
            }}
            className="w-full py-2.5 rounded-2xl bg-slate-900 hover:bg-slate-800 border border-emerald-800/40 text-emerald-300 font-bold text-xs transition"
          >
            Переглянути звіт →
          </button>
        ) : (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onOpen(session.id);
            }}
            className="w-full py-2.5 rounded-2xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-blue-300 font-bold text-xs transition"
          >
            Відкрити план →
          </button>
        )}
      </div>
    </div>
  );
};
