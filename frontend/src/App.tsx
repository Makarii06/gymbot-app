import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './api';
import { SessionDetailModal } from './components/sessions/SessionDetailModal';
import { ToastViewport } from './components/ui/ToastProvider';
import { CoachingPage } from './pages/CoachingPage';
import { GalleryPage } from './pages/GalleryPage';
import { ProfilePage } from './pages/ProfilePage';
import { StatisticsPage } from './pages/StatisticsPage';
import { TrainingPage } from './pages/TrainingPage';
import { DevRole, getDevRole, isDevAuthEnabled, setDevRole } from './utils/devAuth';
import { useMobileKeyboard } from './hooks/useMobileKeyboard';
import { AiAssistantLauncher } from './components/ai/AiAssistantLauncher';

const DEV_ROLES: { key: DevRole; label: string }[] = [
  { key: 'athlete', label: 'Атлет' },
  { key: 'trainer', label: 'Тренер' },
  { key: 'admin', label: 'Адмін' },
];

const fmt2 = (n: number) => String(Math.max(0, n)).padStart(2, '0');
const formatElapsedShort = (startedAt?: string | null): string => {
  if (!startedAt) return '00:00';
  const startMs = new Date(startedAt.endsWith('Z') ? startedAt : `${startedAt}Z`).getTime();
  const s = Math.max(0, Math.floor((Date.now() - startMs) / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return h > 0 ? `${h}:${fmt2(m)}:${fmt2(sec)}` : `${fmt2(m)}:${fmt2(sec)}`;
};

function App() {
  useMobileKeyboard();
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<'gallery' | 'training' | 'coach' | 'stats' | 'profile'>('training');
  const [globalSessionId, setGlobalSessionId] = useState<number | null>(null);
  const [, setTimerTick] = useState(0);

  const devMode = isDevAuthEnabled();
  const [devRole, setDevRoleState] = useState<DevRole>(() => getDevRole());

  const { data: me } = useQuery({
    queryKey: ['me'],
    queryFn: api.getMe,
  });

  const { data: activeSession } = useQuery({
    queryKey: ['active-session'],
    queryFn: api.getActiveSession,
    refetchInterval: 20000,
  });

  const { data: liveSessions = [] } = useQuery({
    queryKey: ['coaching', 'live-sessions'],
    queryFn: api.getLiveSessions,
    enabled: !!me?.is_trainer,
    refetchInterval: me?.is_trainer ? 20000 : false,
  });

  const { data: unreviewedSessions = [] } = useQuery({
    queryKey: ['coaching', 'unreviewed-sessions'],
    queryFn: api.getUnreviewedSessions,
    enabled: !!me?.is_trainer,
    refetchInterval: me?.is_trainer ? 45000 : false,
  });

  const showMiniBar =
    activeSession != null && activeTab !== 'training' && globalSessionId === null;

  useEffect(() => {
    if (!showMiniBar || !activeSession?.started_at) return;
    const id = window.setInterval(() => setTimerTick((t) => t + 1), 1000);
    return () => window.clearInterval(id);
  }, [showMiniBar, activeSession?.started_at]);

  useEffect(() => {
    const tg = (window as any).Telegram?.WebApp;
    if (tg) {
      tg.ready();
      tg.expand();
      const isMobilePlatform = ['android', 'ios', 'android_x'].includes(
        String(tg.platform || '').toLowerCase()
      );
      if (isMobilePlatform) {
        try {
          tg.requestFullscreen?.();
        } catch {
          /* ignore on older Telegram clients */
        }
        try {
          tg.disableVerticalSwipes?.();
        } catch {
          /* ignore */
        }
      }
      try {
        tg.setHeaderColor?.('#020617');
        tg.setBackgroundColor?.('#020617');
      } catch {
        /* ignore */
      }
    }
  }, []);

  const handleDevRoleSwitch = (role: DevRole) => {
    if (role === devRole) return;
    setDevRole(role);
    setDevRoleState(role);
    setGlobalSessionId(null);
    queryClient.clear();
  };

  const renderTabContent = () => {
    switch (activeTab) {
      case 'gallery':
        return <GalleryPage key={devRole} />;
      case 'training':
        return <TrainingPage key={devRole} />;
      case 'coach':
        return <CoachingPage key={devRole} />;
      case 'stats':
        return <StatisticsPage key={devRole} />;
      case 'profile':
        return <ProfilePage key={devRole} />;
    }
  };

  const hasCoachLive = !!me?.is_trainer && liveSessions.length > 0;
  const hasCoachUnreviewed = !!me?.is_trainer && unreviewedSessions.length > 0;

  return (
    <div className="bg-slate-950 text-slate-100 select-none antialiased min-h-screen tg-safe-top">
      {devMode && (
        <div className="bg-amber-950/90 border-b border-amber-700/50 sticky top-0 z-[95]">
          <div className="max-w-md mx-auto px-3 py-1.5 flex items-center justify-between gap-2">
            <span className="text-[10px] font-bold tracking-wider uppercase text-amber-400">
              DEV
            </span>
            <div className="flex items-center gap-1">
              {DEV_ROLES.map((r) => (
                <button
                  key={r.key}
                  onClick={() => handleDevRoleSwitch(r.key)}
                  className={`px-2.5 py-0.5 rounded-lg text-[11px] font-semibold transition ${
                    devRole === r.key
                      ? 'bg-amber-500 text-slate-950'
                      : 'bg-slate-900/70 text-amber-200/80 hover:text-white'
                  }`}
                >
                  {r.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      <div className={`max-w-md mx-auto ${showMiniBar ? 'pb-36' : 'pb-20'}`}>
        {renderTabContent()}
      </div>

      <AiAssistantLauncher key={devRole} />

      {/* Міні-бар активного тренування */}
      {showMiniBar && activeSession && (
        <div className="fixed bottom-[72px] left-0 right-0 z-[85] px-3 flex justify-center pointer-events-none tg-safe-bottom">
          <button
            type="button"
            onClick={() => setGlobalSessionId(activeSession.id)}
            className="pointer-events-auto w-full max-w-md bg-amber-950/95 border border-amber-600/60 backdrop-blur-md rounded-2xl px-3.5 py-2.5 flex items-center gap-2.5 shadow-2xl hover:border-amber-400 transition active:scale-[0.99]"
          >
            <span className="flex items-center gap-1.5 px-2 py-1 rounded-xl bg-amber-500/20 text-amber-300 font-mono text-xs font-bold flex-shrink-0">
              <span className="animate-pulse">▶</span>
              <span>{formatElapsedShort(activeSession.started_at)}</span>
            </span>
            <div className="flex-1 min-w-0 text-left">
              <p className="text-xs font-bold text-white truncate">{activeSession.title}</p>
              <p className="text-[10px] text-amber-200/75">
                {activeSession.completed_sets_count ?? 0}/{activeSession.total_sets_count ?? 0} підх.
              </p>
            </div>
            <span className="text-amber-300 text-sm font-bold flex-shrink-0">→</span>
          </button>
        </div>
      )}

      <div className="fixed bottom-0 left-0 right-0 bg-slate-950 border-t border-slate-900 shadow-2xl z-[90] tg-safe-bottom">
        <div className="max-w-md mx-auto flex justify-around py-3 text-[10px] font-bold tracking-wide uppercase">
          <button
            onClick={() => setActiveTab('gallery')}
            className={`flex flex-col items-center space-y-1 transition ${
              activeTab === 'gallery' ? 'text-blue-400' : 'text-gray-500'
            }`}
          >
            <span className="text-base">📖</span>
            <span>Галерея</span>
          </button>

          <button
            onClick={() => setActiveTab('coach')}
            className={`flex flex-col items-center space-y-1 transition ${
              activeTab === 'coach' ? 'text-fuchsia-400' : 'text-gray-500'
            }`}
          >
            <span
              className={`text-base transition ${
                hasCoachLive
                  ? 'bg-amber-500/20 ring-1 ring-amber-400/35 animate-pulse rounded-xl px-2 py-0.5'
                  : hasCoachUnreviewed
                  ? 'bg-fuchsia-500/20 ring-1 ring-fuchsia-400/30 animate-pulse rounded-xl px-2 py-0.5'
                  : ''
              }`}
            >
              🤝
            </span>
            <span>Тренер</span>
          </button>

          <button
            onClick={() => setActiveTab('training')}
            className={`flex flex-col items-center space-y-1 transition ${
              activeTab === 'training' ? 'text-amber-400' : 'text-gray-500'
            }`}
          >
            <span className="text-base">🏋️‍♂️</span>
            <span>Тренування</span>
          </button>

          <button
            onClick={() => setActiveTab('stats')}
            className={`flex flex-col items-center space-y-1 transition ${
              activeTab === 'stats' ? 'text-teal-400' : 'text-gray-500'
            }`}
          >
            <span className="text-base">📊</span>
            <span>Статистика</span>
          </button>

          <button
            onClick={() => setActiveTab('profile')}
            className={`flex flex-col items-center space-y-1 transition ${
              activeTab === 'profile' ? 'text-rose-400' : 'text-gray-500'
            }`}
          >
            <span className="text-base">👤</span>
            <span>Профіль</span>
          </button>
        </div>
      </div>

      <SessionDetailModal
        isOpen={!!globalSessionId}
        onClose={() => setGlobalSessionId(null)}
        sessionId={globalSessionId}
        onSwitchSession={(nextId) => setGlobalSessionId(nextId)}
        onUpdate={() => {
          queryClient.invalidateQueries({ queryKey: ['sessions'] });
          queryClient.invalidateQueries({ queryKey: ['active-session'] });
        }}
        zIndex={320}
      />

      <ToastViewport />
    </div>
  );
}

export default App;
