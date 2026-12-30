import React from 'react';
import {
  ArrowRight,
  Calendar,
  Check,
  Clock,
  Loader2,
  Moon,
  PenLine,
  Play,
  Users,
} from 'lucide-react';
import { TrainingSession } from '../../types';
import {
  canStartSessionOnDate,
  classifySessionDate,
  formatDurationMinutes,
  getSessionDurationMinutes,
} from '../../utils/dates';
import { BodyMapSvg } from '../muscles/BodyMapSvg';

const statusBadgeClass = (status: string) => {
  if (status === 'IN_PROGRESS') return 'bg-warning/12 text-warning border-warning/30';
  if (status === 'DONE') return 'bg-success/10 text-success border-success/25';
  return 'bg-surface-elevated text-on-surface-muted border-outline';
};

const statusCardClass = (status: string) => {
  if (status === 'IN_PROGRESS') return 'bg-surface-card border-warning/40';
  return 'bg-surface-card border-outline';
};

const StatusIcon: React.FC<{ status: string }> = ({ status }) => {
  if (status === 'IN_PROGRESS') {
    return <Play className="h-3 w-3 fill-current animate-pulse" strokeWidth={1.75} />;
  }
  if (status === 'DONE') {
    return <Check className="h-3 w-3" strokeWidth={2.25} />;
  }
  return <Calendar className="h-3 w-3" strokeWidth={1.75} />;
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
      className={`w-full rounded-2xl border p-4 space-y-3.5 cursor-pointer transition hover:border-outline-strong active:scale-[0.99] ${statusCardClass(
        session.status
      )}`}
    >
      {/* Верхній рядок: статус + дата/тривалість */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-1.5 flex-wrap">
          <span
            className={`inline-flex items-center gap-1.5 text-[11px] font-medium px-2.5 py-1 rounded-full border ${statusBadgeClass(
              session.status
            )}`}
          >
            <StatusIcon status={session.status} />
            {statusLabel(session.status)}
          </span>
          {session.trainer_id && (
            <span className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full bg-surface-elevated text-on-surface-muted border border-outline font-medium">
              <Users className="h-3 w-3" strokeWidth={1.5} />
              Тренер
            </span>
          )}
          {needsReview && (
            <span className="text-[11px] px-2 py-0.5 rounded-full bg-surface-elevated text-primary border border-primary/35 font-medium">
              На перевірку
            </span>
          )}
          {session.status === 'PLANNED' && dateKind === 'night_yesterday' && (
            <span className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full bg-surface-elevated text-on-surface-muted border border-outline font-medium">
              <Moon className="h-3 w-3" strokeWidth={1.5} />
              Нічне
            </span>
          )}
        </div>
        {(formattedDate || durMin != null) && (
          <div className="flex items-center gap-2 font-mono text-[11px] font-medium text-on-surface-subtle tabular-nums">
            {formattedDate && <span>{formattedDate}</span>}
            {durMin != null && (
              <span className="inline-flex items-center gap-1">
                <Clock className="h-3 w-3" strokeWidth={1.5} />
                {formatDurationMinutes(durMin)}
              </span>
            )}
          </div>
        )}
      </div>

      {/* Основний двоколонковий блок */}
      <div className="flex items-start gap-3">
        <div className="flex-1 min-w-0 space-y-2">
          <div>
            <h3 className="text-base font-semibold text-on-surface leading-snug break-words">
              {session.title}
            </h3>
            {session.description && (
              <p className="text-xs text-on-surface-muted line-clamp-2 mt-1 leading-relaxed">
                {session.description}
              </p>
            )}
          </div>

          {(exCount > 0 || workSets > 0) && (
            <p className="text-xs text-on-surface-muted font-mono tabular-nums">
              {exCount} вправ
              {workSets > 0 ? ` · ${workSets} роб. підх.` : ''}
            </p>
          )}

          {topMuscles.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {topMuscles.map((m) => (
                <span
                  key={m}
                  className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-surface-elevated text-on-surface-muted border border-outline"
                >
                  {m}
                </span>
              ))}
            </div>
          )}

          {exNames.length > 0 && (
            <div className="space-y-0.5 pt-1">
              {exNames.slice(0, 5).map((name, idx) => (
                <p key={`${name}-${idx}`} className="text-xs text-on-surface-muted truncate">
                  <span className="text-on-surface-dim font-mono tabular-nums mr-1.5">
                    {idx + 1}.
                  </span>
                  {name}
                </p>
              ))}
              {exNames.length > 5 && (
                <p className="text-[11px] text-on-surface-subtle font-mono tabular-nums pl-4">
                  + ще {exNames.length - 5}
                </p>
              )}
            </div>
          )}
        </div>

        {hasHighlights && (
          <div className="w-24 flex-shrink-0 rounded-xl bg-surface border border-outline p-1.5">
            <BodyMapSvg
              highlights={highlights}
              accentColor="#FAFAFA"
              views="both"
              className="w-full h-auto"
            />
          </div>
        )}
      </div>

      {/* Прогрес-бар для активної сесії */}
      {isActive && totalSets > 0 && (
        <div className="space-y-1.5">
          <div className="flex justify-between text-[11px]">
            <span className="text-on-surface-muted font-medium">Виконано підходів</span>
            <span className="text-on-surface font-mono font-semibold tabular-nums">
              {completedSets} / {totalSets} ({progressPct}%)
            </span>
          </div>
          <div className="h-1.5 bg-ring-track rounded-full overflow-hidden">
            <div
              className="h-full bg-warning rounded-full transition-[width] duration-300"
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
            className="w-full py-3 rounded-xl bg-primary hover:opacity-90 text-on-primary font-semibold text-sm transition inline-flex items-center justify-center gap-2"
          >
            <Play className="h-4 w-4 fill-current" strokeWidth={1.75} />
            <span>Продовжити тренування</span>
            <ArrowRight className="h-4 w-4" strokeWidth={1.75} />
          </button>
        ) : canStartHere && onQuickStart ? (
          <div className="flex gap-2">
            <button
              type="button"
              disabled={starting}
              onClick={(e) => onQuickStart(session, e)}
              className="flex-1 py-3 rounded-xl bg-primary hover:opacity-90 text-on-primary font-semibold text-sm transition disabled:opacity-60 inline-flex items-center justify-center gap-2"
            >
              {starting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} />
                  <span>Запуск...</span>
                </>
              ) : dateKind === 'night_yesterday' ? (
                <>
                  <Moon className="h-4 w-4" strokeWidth={1.75} />
                  <span>Почати нічне</span>
                </>
              ) : (
                <>
                  <Play className="h-4 w-4 fill-current" strokeWidth={1.75} />
                  <span>Почати тренування</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onOpen(session.id);
              }}
              className="px-4 py-3 rounded-xl border border-outline bg-surface-elevated hover:border-outline-strong text-on-surface font-medium text-sm transition"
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
            className="w-full py-3 rounded-xl bg-primary hover:opacity-90 text-on-primary font-semibold text-sm transition inline-flex items-center justify-center gap-2"
          >
            <PenLine className="h-4 w-4" strokeWidth={1.75} />
            <span>Записати виконання</span>
          </button>
        ) : isDone ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onOpen(session.id);
            }}
            className="w-full py-2.5 rounded-xl border border-outline bg-surface-elevated hover:border-outline-strong text-on-surface font-medium text-xs transition inline-flex items-center justify-center gap-1.5"
          >
            <span>Переглянути звіт</span>
            <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.5} />
          </button>
        ) : (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onOpen(session.id);
            }}
            className="w-full py-2.5 rounded-xl border border-outline bg-surface-elevated hover:border-outline-strong text-on-surface font-medium text-xs transition inline-flex items-center justify-center gap-1.5"
          >
            <span>Відкрити план</span>
            <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.5} />
          </button>
        )}
      </div>
    </div>
  );
};
