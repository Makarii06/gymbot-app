import React, { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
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
    <div className="p-4 text-white space-y-4 pb-24">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-bold text-teal-400">📊 Статистика</h1>
      </div>

      {overview && (
        <div className="grid grid-cols-3 gap-2">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3 text-center">
            <p className="text-xl font-bold text-white">{overview.total_sessions}</p>
            <p className="text-[10px] text-gray-500 uppercase tracking-wide mt-0.5">Тренувань</p>
          </div>
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3 text-center">
            <p className="text-xl font-bold text-white">{overview.total_sets}</p>
            <p className="text-[10px] text-gray-500 uppercase tracking-wide mt-0.5">Підходів</p>
          </div>
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3 text-center">
            <p className="text-xl font-bold text-emerald-400">{overview.week_sessions}</p>
            <p className="text-[10px] text-gray-500 uppercase tracking-wide mt-0.5">За тиждень</p>
          </div>
        </div>
      )}

      {/* Період */}
      <div className="flex bg-slate-900 border border-slate-800 p-1 rounded-2xl gap-1">
        {PERIODS.map((p) => (
          <button
            key={p.value}
            onClick={() => setDays(p.value)}
            className={`flex-1 py-2 rounded-xl text-xs font-bold transition ${
              days === p.value ? 'bg-teal-700 text-white' : 'text-gray-500 hover:text-white'
            }`}
          >
            {p.label}
          </button>
        ))}
      </div>

      {/* Перемикач режиму розрахунку */}
      <div className="flex bg-slate-900 border border-slate-800 p-1 rounded-2xl gap-1">
        <button
          onClick={() => setMode('weighted')}
          className={`flex-1 py-1.5 rounded-xl text-[11px] font-semibold transition ${
            mode === 'weighted'
              ? 'bg-teal-500/20 text-teal-300 border border-teal-500/30'
              : 'text-gray-400 border border-transparent hover:text-white'
          }`}
        >
          Із коефіцієнтами
        </button>
        <button
          onClick={() => setMode('primary_only')}
          className={`flex-1 py-1.5 rounded-xl text-[11px] font-semibold transition ${
            mode === 'primary_only'
              ? 'bg-teal-500/20 text-teal-300 border border-teal-500/30'
              : 'text-gray-400 border border-transparent hover:text-white'
          }`}
        >
          Тільки Primary
        </button>
      </div>

      {muscleData && (
        <div className="flex items-center justify-between px-1 text-xs text-gray-500">
          <span>
            За {days} днів:{' '}
            <span className="text-white font-bold">{muscleData.session_count}</span> тр.
          </span>
          <span>
            Робочих підходів:{' '}
            <span className="text-white font-bold">{muscleData.total_working_sets}</span>
          </span>
        </div>
      )}

      {loadingMuscles ? (
        <div className="flex justify-center py-12">
          <div className="w-6 h-6 border-2 border-teal-500 border-t-transparent rounded-full animate-spin" />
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
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-8 text-center space-y-2">
          <p className="text-4xl">🏋️</p>
          <p className="text-sm text-gray-500">Немає даних за цей період</p>
          <p className="text-xs text-gray-600">
            Виконайте тренування та прив&apos;яжіть групи м&apos;язів до вправ
          </p>
        </div>
      )}

      {/* Виконані тренування за обраний проміжок */}
      <div className="space-y-3 pt-2">
        <div className="flex items-center justify-between px-1">
          <h2 className="text-xs font-bold text-gray-400 uppercase tracking-widest">
            Виконані тренування ({doneSessions.length})
          </h2>
          {loadingSessions && (
            <div className="w-4 h-4 border-2 border-teal-500 border-t-transparent rounded-full animate-spin" />
          )}
        </div>

        {!loadingSessions && doneSessions.length === 0 ? (
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 text-center">
            <p className="text-xs text-gray-500">Немає виконаних тренувань за останні {days} днів</p>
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
