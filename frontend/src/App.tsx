import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BarChart3, ChevronRight, Dumbbell, LayoutGrid, Play, User, Users } from 'lucide-react';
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
        tg.setHeaderColor?.('#09090B');
        tg.setBackgroundColor?.('#09090B');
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
    <div className="bg-surface text-on-surface select-none antialiased min-h-screen tg-safe-top">
      {devMode && (
        <div className="bg-surface-card/95 border-b border-outline backdrop-blur-md sticky top-0 z-[95]">
          <div className="max-w-md mx-auto px-3 py-1.5 flex items-center justify-between gap-2">
            <span className="font-mono text-[10px] font-semibold tracking-wider uppercase text-warning">
              DEV
            </span>
            <div className="flex items-center gap-1">
              {DEV_ROLES.map((r) => (
                <button
                  key={r.key}
                  onClick={() => handleDevRoleSwitch(r.key)}
                  className={`px-2.5 py-0.5 rounded-lg text-[11px] font-medium transition ${
                    devRole === r.key
                      ? 'bg-primary text-on-primary'
                      : 'bg-surface-elevated text-on-surface-muted hover:text-on-surface'
                  }`}
                >
                  {r.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      <div className={`max-w-md mx-auto ${showMiniBar ? 'pb-36' : 'pb-24'}`}>
        {renderTabContent()}
      </div>

      <AiAssistantLauncher key={devRole} />

      {/* Міні-бар активного тренування */}
      {showMiniBar && activeSession && (
        <div className="fixed bottom-[72px] left-0 right-0 z-[85] px-4 flex justify-center pointer-events-none tg-safe-bottom">
          <button
            type="button"
            onClick={() => setGlobalSessionId(activeSession.id)}
            className="pointer-events-auto w-full max-w-md bg-surface-card/95 border border-outline-strong backdrop-blur-md rounded-2xl px-3.5 py-2.5 flex items-center gap-2.5 shadow-2xl hover:border-primary/40 transition active:scale-[0.99]"
          >
            <span className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-warning/12 border border-warning/30 text-warning font-mono text-xs font-medium tabular-nums flex-shrink-0">
              <Play className="h-3 w-3 fill-current animate-pulse" strokeWidth={1.75} />
              <span>{formatElapsedShort(activeSession.started_at)}</span>
            </span>
            <div className="flex-1 min-w-0 text-left">
              <p className="text-xs font-semibold text-on-surface truncate">{activeSession.title}</p>
              <p className="text-[11px] text-on-surface-muted font-mono tabular-nums">
                {activeSession.completed_sets_count ?? 0}/{activeSession.total_sets_count ?? 0} підх.
              </p>
            </div>
            <ChevronRight className="h-4 w-4 text-on-surface-muted flex-shrink-0" strokeWidth={1.5} />
          </button>
        </div>
      )}

      <nav
        aria-label="Головна навігація"
        className="fixed bottom-0 left-0 right-0 bg-surface/95 backdrop-blur-md border-t border-outline z-[90] tg-safe-bottom"
      >
        <div className="max-w-md mx-auto grid grid-cols-5 px-1 pt-2 pb-2.5">
          <button
            type="button"
            onClick={() => setActiveTab('gallery')}
            aria-current={activeTab === 'gallery' ? 'page' : undefined}
            className={`flex flex-col items-center gap-1 py-0.5 transition ${
              activeTab === 'gallery'
                ? 'text-primary'
                : 'text-on-surface-subtle hover:text-on-surface-muted'
            }`}
          >
            <LayoutGrid className="h-5 w-5" strokeWidth={activeTab === 'gallery' ? 1.75 : 1.5} />
            <span className={`text-[11px] leading-tight ${activeTab === 'gallery' ? 'font-semibold' : 'font-medium'}`}>
              Галерея
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('coach')}
            aria-current={activeTab === 'coach' ? 'page' : undefined}
            className={`flex flex-col items-center gap-1 py-0.5 transition ${
              activeTab === 'coach'
                ? 'text-primary'
                : 'text-on-surface-subtle hover:text-on-surface-muted'
            }`}
          >
            <span className="relative inline-flex">
              <Users className="h-5 w-5" strokeWidth={activeTab === 'coach' ? 1.75 : 1.5} />
              {(hasCoachLive || hasCoachUnreviewed) && (
                <span
                  className={`absolute -top-0.5 -right-1 h-2 w-2 rounded-full ring-2 ring-surface ${
                    hasCoachLive ? 'bg-warning animate-pulse' : 'bg-primary'
                  }`}
                  aria-hidden="true"
                />
              )}
            </span>
            <span className={`text-[11px] leading-tight ${activeTab === 'coach' ? 'font-semibold' : 'font-medium'}`}>
              Тренер
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('training')}
            aria-current={activeTab === 'training' ? 'page' : undefined}
            className={`flex flex-col items-center gap-1 py-0.5 transition ${
              activeTab === 'training'
                ? 'text-primary'
                : 'text-on-surface-subtle hover:text-on-surface-muted'
            }`}
          >
            <Dumbbell className="h-5 w-5" strokeWidth={activeTab === 'training' ? 1.75 : 1.5} />
            <span className={`text-[11px] leading-tight ${activeTab === 'training' ? 'font-semibold' : 'font-medium'}`}>
              Тренування
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('stats')}
            aria-current={activeTab === 'stats' ? 'page' : undefined}
            className={`flex flex-col items-center gap-1 py-0.5 transition ${
              activeTab === 'stats'
                ? 'text-primary'
                : 'text-on-surface-subtle hover:text-on-surface-muted'
            }`}
          >
            <BarChart3 className="h-5 w-5" strokeWidth={activeTab === 'stats' ? 1.75 : 1.5} />
            <span className={`text-[11px] leading-tight ${activeTab === 'stats' ? 'font-semibold' : 'font-medium'}`}>
              Статистика
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('profile')}
            aria-current={activeTab === 'profile' ? 'page' : undefined}
            className={`flex flex-col items-center gap-1 py-0.5 transition ${
              activeTab === 'profile'
                ? 'text-primary'
                : 'text-on-surface-subtle hover:text-on-surface-muted'
            }`}
          >
            <User className="h-5 w-5" strokeWidth={activeTab === 'profile' ? 1.75 : 1.5} />
            <span className={`text-[11px] leading-tight ${activeTab === 'profile' ? 'font-semibold' : 'font-medium'}`}>
              Профіль
            </span>
          </button>
        </div>
      </nav>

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
