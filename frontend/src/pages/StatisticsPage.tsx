import React, { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Dumbbell } from 'lucide-react';
import { api } from '../api';
import { MuscleDetailPanel } from '../components/muscles/MuscleDetailPanel';
import { SessionDetailModal } from '../components/sessions/SessionDetailModal';
import { SessionPreviewCard } from '../components/sessions/SessionPreviewCard';
import { RadialRingsChart } from '../components/stats/RadialRingsChart';
import type { MuscleLoadMode } from '../types';
import { getLocalTodayStr, toLocalDateStr } from '../utils/dates';

const PERIODS = [
  { label: '7 днів', value: 7 },
  { label: '14 днів', value: 14 },
  { label: '30 днів', value: 30 },
];

export const StatisticsPage: React.FC<{ studentId?: number }> = ({ studentId }) => {
  const queryClient = useQueryClient();
  const [days, setDays] = useState(7);
  const [mode, setMode] = useState<MuscleLoadMode>('weighted');
  const [selectedL1Slug, setSelectedL1Slug] = useState<string>('');
  const [openSessionId, setOpenSessionId] = useState<number | null>(null);

  const { dateFrom, dateTo } = useMemo(() => {
    const end = new Date();
    end.setHours(0, 0, 0, 0);
    const start = new Date(end);
    start.setDate(start.getDate() - days);
    return {
      dateFrom: toLocalDateStr(start),
      dateTo: getLocalTodayStr(end),
    };
  }, [days]);

  const { data: overview } = useQuery({
    queryKey: ['stats', 'overview', studentId ?? 'me'],
    queryFn: () => api.getStatsOverview(studentId),
  });

  const { data: muscleData, isLoading: loadingMuscles } = useQuery({
    queryKey: ['stats', 'muscle-load', days, studentId ?? 'me', mode],
    queryFn: () => api.getMuscleLoad(days, studentId, mode),
  });

  const { data: periodSessions = [], isLoading: loadingSessions } = useQuery({
    queryKey: ['sessions', studentId ?? 'me', 'stats', dateFrom, dateTo],
    queryFn: () => {
      const params = { date_from: dateFrom, date_to: dateTo };
      return studentId ? api.getStudentSessions(studentId, params) : api.getSessions(params);
    },
  });

  const doneSessions = useMemo(() => {
    return periodSessions
      .filter((s) => s.status === 'DONE')
      .sort((a, b) => {
        if (a.planned_date !== b.planned_date) {
          return a.planned_date < b.planned_date ? 1 : -1;
        }
        return b.id - a.id;
      });
  }, [periodSessions]);

  const l1Groups = muscleData?.groups || [];

  const activeL1Group = useMemo(() => {
    if (l1Groups.length === 0) return null;
    if (selectedL1Slug) {
      const found = l1Groups.find((g) => g.slug === selectedL1Slug);
      if (found) return found;
    }
    const sorted = [...l1Groups].sort((a, b) => b.total - a.total);
    return sorted[0]?.total > 0 ? sorted[0] : l1Groups[0];
  }, [l1Groups, selectedL1Slug]);

  return (
    <div className="p-4 text-on-surface space-y-4 pb-24">
      <div className="flex items-center justify-between">
        <h1 className="text-headline-lg-mobile font-semibold text-on-surface">Статистика</h1>
      </div>

      {overview && (
        <div className="grid grid-cols-3 gap-2">
          <div className="bg-surface-card border border-outline rounded-xl p-3 text-center">
            <p className="font-mono text-kpi-lg text-on-surface tabular-nums">
              {overview.total_sessions}
            </p>
            <p className="text-label-xs text-on-surface-subtle mt-1">Тренувань</p>
          </div>
          <div className="bg-surface-card border border-outline rounded-xl p-3 text-center">
            <p className="font-mono text-kpi-lg text-on-surface tabular-nums">
              {overview.total_sets}
            </p>
            <p className="text-label-xs text-on-surface-subtle mt-1">Підходів</p>
          </div>
          <div className="bg-surface-card border border-outline rounded-xl p-3 text-center">
            <p className="font-mono text-kpi-lg text-primary tabular-nums">
              {overview.week_sessions}
            </p>
            <p className="text-label-xs text-on-surface-subtle mt-1">За тиждень</p>
          </div>
        </div>
      )}

      {/* Період */}
      <div className="flex bg-surface-card border border-outline p-1 rounded-xl gap-1">
        {PERIODS.map((p) => (
          <button
            key={p.value}
            type="button"
            onClick={() => setDays(p.value)}
            className={`flex-1 py-2 rounded-lg font-mono text-label-sm tabular-nums transition ${
              days === p.value
                ? 'bg-primary text-on-primary font-semibold'
                : 'text-on-surface-subtle hover:text-on-surface'
            }`}
          >
            {p.label}
          </button>
        ))}
      </div>

      {/* Перемикач режиму розрахунку */}
      <div className="flex bg-surface-card border border-outline p-1 rounded-xl gap-1">
        <button
          type="button"
          onClick={() => setMode('weighted')}
          className={`flex-1 py-1.5 rounded-lg text-label-sm transition ${
            mode === 'weighted'
              ? 'bg-primary text-on-primary font-semibold'
              : 'text-on-surface-subtle hover:text-on-surface'
          }`}
        >
          Із коефіцієнтами
        </button>
        <button
          type="button"
          onClick={() => setMode('primary_only')}
          className={`flex-1 py-1.5 rounded-lg text-label-sm transition ${
            mode === 'primary_only'
              ? 'bg-primary text-on-primary font-semibold'
              : 'text-on-surface-subtle hover:text-on-surface'
          }`}
        >
          Тільки Primary
        </button>
      </div>

      {muscleData && (
        <div className="flex items-center justify-between px-1 text-xs text-on-surface-subtle">
          <span>
            За <span className="font-mono tabular-nums">{days}</span> днів:{' '}
            <span className="text-on-surface font-mono font-semibold tabular-nums">
              {muscleData.session_count}
            </span>{' '}
            тр.
          </span>
          <span>
            Робочих підходів:{' '}
            <span className="text-on-surface font-mono font-semibold tabular-nums">
              {muscleData.total_working_sets}
            </span>
          </span>
        </div>
      )}

      {loadingMuscles ? (
        <div className="flex justify-center py-12">
          <div className="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin" />
        </div>
      ) : l1Groups.length > 0 && activeL1Group ? (
        <>
          <RadialRingsChart
            groups={l1Groups}
            leafLoads={muscleData?.leaf_loads || {}}
            maxL1Load={muscleData?.max_l1_load || 0}
            selectedSlug={activeL1Group.slug}
            onSelectGroup={setSelectedL1Slug}
          />

          <MuscleDetailPanel
            group={activeL1Group}
            maxL1Load={muscleData?.max_l1_load || 0}
            mode={mode}
          />
        </>
      ) : (
        <div className="bg-surface-card border border-outline rounded-2xl p-8 text-center space-y-3">
          <div className="h-14 w-14 rounded-full border border-outline bg-surface-elevated flex items-center justify-center mx-auto">
            <Dumbbell className="h-6 w-6 text-on-surface-muted" strokeWidth={1.5} />
          </div>
          <div className="space-y-1">
            <p className="text-sm text-on-surface font-medium">Немає даних за цей період</p>
            <p className="text-xs text-on-surface-subtle">
              Виконайте тренування та прив&apos;яжіть групи м&apos;язів до вправ
            </p>
          </div>
        </div>
      )}

      {/* Виконані тренування за обраний проміжок */}
      <div className="space-y-3 pt-2">
        <div className="flex items-center justify-between px-1">
          <h2 className="text-title-sm text-on-surface">
            Виконані тренування{' '}
            <span className="font-mono text-on-surface-subtle font-normal tabular-nums">
              ({doneSessions.length})
            </span>
          </h2>
          {loadingSessions && (
            <div className="w-4 h-4 border-2 border-primary border-t-transparent rounded-full animate-spin" />
          )}
        </div>

        {!loadingSessions && doneSessions.length === 0 ? (
          <div className="bg-surface-card border border-outline rounded-2xl p-6 text-center">
            <p className="text-xs text-on-surface-subtle">
              Немає виконаних тренувань за останні{' '}
              <span className="font-mono tabular-nums">{days}</span> днів
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {doneSessions.map((session) => (
              <SessionPreviewCard
                key={session.id}
                session={session}
                isTrainerView={!!studentId}
                showDate
                onOpen={setOpenSessionId}
              />
            ))}
          </div>
        )}
      </div>

      <SessionDetailModal
        isOpen={!!openSessionId}
        onClose={() => setOpenSessionId(null)}
        sessionId={openSessionId}
        onSwitchSession={(nextId) => setOpenSessionId(nextId)}
        onUpdate={() => {
          queryClient.invalidateQueries({ queryKey: ['stats'] });
          queryClient.invalidateQueries({ queryKey: ['sessions'] });
        }}
      />
    </div>
  );
};
