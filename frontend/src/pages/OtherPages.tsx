import React, { useState, useEffect } from 'react';
import { api } from '../api';

export const TrainingSessionPage: React.FC = () => (
  <div className="p-4 text-white space-y-4">
    <h1 className="text-xl font-bold text-amber-400">🏋️‍♂️ Живі тренувания</h1>
    <div className="p-4 bg-slate-800/40 border border-slate-800 rounded-2xl text-center">
      <p className="text-xs text-gray-400">Тут відображатиметься календар тижня, плановані сесії та кнопка запуску тренування.</p>
    </div>
  </div>
);

export const CoachPanelPage: React.FC = () => (
  <div className="p-4 text-white space-y-4">
    <h1 className="text-xl font-bold text-fuchsia-400">🤝 Тренерство</h1>
    <div className="flex bg-slate-950 p-1 rounded-lg text-xs font-semibold">
      <div className="flex-1 py-1.5 text-center bg-slate-800 text-white rounded-md">Учні</div>
      <div className="flex-1 py-1.5 text-center text-gray-500">Тренери</div>
    </div>
  </div>
);

// ─── StatisticsPage ───────────────────────────────────────

const PERIODS = [
  { label: '7 днів', value: 7 },
  { label: '14 днів', value: 14 },
  { label: '30 днів', value: 30 },
];

const MUSCLE_COLORS: Record<string, string> = {
  'груди':         'bg-rose-500',
  'спина':         'bg-blue-500',
  'плечі':         'bg-violet-500',
  'біцепс':        'bg-amber-500',
  'трицепс':       'bg-orange-500',
  'передпліччя':   'bg-yellow-500',
  'квадрицепс':    'bg-emerald-500',
  'ікри':          'bg-teal-500',
  'сідниці':       'bg-pink-500',
  'біцепс стегна': 'bg-cyan-500',
  'прес':          'bg-indigo-500',
};

const getMuscleColor = (name: string) =>
  MUSCLE_COLORS[name.toLowerCase()] || 'bg-slate-500';

export const StatisticsPage: React.FC = () => {
  const [days, setDays] = useState(7);
  const [muscleData, setMuscleData] = useState<any | null>(null);
  const [overview, setOverview] = useState<any | null>(null);
  const [loading, setLoading] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [seedMsg, setSeedMsg] = useState('');

  const load = async (d: number) => {
    setLoading(true);
    try {
      const [md, ov] = await Promise.all([
        api.getMuscleLoad(d),
        api.getStatsOverview(),
      ]);
      setMuscleData(md);
      setOverview(ov);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(days); }, [days]);

  const handleSeed = async () => {
    setSeeding(true);
    try {
      const res: any = await api.seedMuscleGroups();
      setSeedMsg(res.added?.length ? `Додано: ${res.added.join(', ')}` : 'Вже є всі групи');
      setTimeout(() => setSeedMsg(''), 4000);
      await load(days);
    } catch (e: any) {
      alert(`Помилка: ${e.message}`);
    } finally {
      setSeeding(false);
    }
  };

  const maxLoad = muscleData?.muscle_loads?.length
    ? Math.max(...muscleData.muscle_loads.map((m: any) => m.total_load))
    : 1;

  return (
    <div className="p-4 text-white space-y-4 pb-24">
      {/* Header */}
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-bold text-teal-400">📊 Статистика</h1>
        <button
          onClick={handleSeed}
          disabled={seeding}
          className="text-xs px-3 py-1.5 rounded-xl border border-slate-700 text-gray-500 hover:border-slate-500 hover:text-white font-bold transition"
        >
          {seeding ? '⏳' : '+ Групи м\'язів'}
        </button>
      </div>

      {/* Seed message */}
      {seedMsg && (
        <div className="px-3 py-2 bg-emerald-900/30 border border-emerald-700/50 rounded-xl text-xs text-emerald-400">
          ✓ {seedMsg}
        </div>
      )}

      {/* Overview cards */}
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

      {/* Period selector */}
      <div className="flex bg-slate-900 border border-slate-800 p-1 rounded-2xl gap-1">
        {PERIODS.map((p) => (
          <button
            key={p.value}
            onClick={() => setDays(p.value)}
            className={`flex-1 py-2 rounded-xl text-xs font-bold transition ${
              days === p.value
                ? 'bg-teal-700 text-white'
                : 'text-gray-500 hover:text-white'
            }`}
          >
            {p.label}
          </button>
        ))}
      </div>

      {/* Session count */}
      {muscleData && (
        <p className="text-xs text-gray-500 text-center">
          За {days} днів:{' '}
          <span className="text-white font-bold">{muscleData.session_count}</span>{' '}
          {muscleData.session_count === 1 ? 'тренування' :
           muscleData.session_count < 5 ? 'тренування' : 'тренувань'}
        </p>
      )}

      {/* Muscle load bars */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
        <p className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-3">
          Навантаження на м'язи
        </p>

        {loading && (
          <div className="flex justify-center py-8">
            <div className="w-6 h-6 border-2 border-teal-500 border-t-transparent rounded-full animate-spin" />
          </div>
        )}

        {!loading && (!muscleData?.muscle_loads?.length) && (
          <div className="text-center py-8 space-y-2">
            <p className="text-4xl">🏋️</p>
            <p className="text-sm text-gray-500">Немає даних за цей период</p>
            <p className="text-xs text-gray-600">
              Виконайте тренування та додайте групи м'язів до вправ
            </p>
          </div>
        )}

        {!loading && muscleData?.muscle_loads?.length > 0 && (
          <div className="space-y-3.5">
            {muscleData.muscle_loads.map((item: any) => {
              const pct = maxLoad > 0 ? (item.total_load / maxLoad) * 100 : 0;
              const color = getMuscleColor(item.muscle_name);
              return (
                <div key={item.muscle_group_id}>
                  <div className="flex justify-between items-center mb-1">
                    <span className="text-sm font-semibold text-white capitalize">
                      {item.muscle_name}
                    </span>
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] text-gray-500">
                        {item.set_count} підх.
                      </span>
                      <span className="text-xs font-bold text-gray-300 w-8 text-right">
                        {item.total_load.toFixed(1)}
                      </span>
                    </div>
                  </div>
                  <div className="h-2.5 bg-slate-800 rounded-full overflow-hidden">
                    <div
                      className={`h-full ${color} rounded-full transition-all duration-700`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Hint */}
      <p className="text-[10px] text-gray-600 leading-relaxed px-1">
        * Сума коефіцієнтів за кожен нерозминочний виконаний підхід. 
        Коефіцієнти задаються в налаштуваннях вправи (Галерея).
      </p>
    </div>
  );
};

export const ProfilePage: React.FC = () => (
  <div className="p-4 text-white space-y-4">
    <h1 className="text-xl font-bold text-rose-400">👤 Профіль</h1>
    <div className="p-4 bg-slate-800 rounded-xl space-y-2 text-sm">
      <div className="flex justify-between border-b border-slate-700 pb-2">
        <span>Telegram ID</span><span className="text-gray-400">@username</span>
      </div>
      <div className="flex justify-between">
        <span>Статус</span><span className="text-amber-400">Атлет</span>
      </div>
    </div>
  </div>
);