import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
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

function App() {
  useMobileKeyboard();
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<'gallery' | 'training' | 'coach' | 'stats' | 'profile'>('training');
  const devMode = isDevAuthEnabled();
  const [devRole, setDevRoleState] = useState<DevRole>(() => getDevRole());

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

      <div className="max-w-md mx-auto pb-20">{renderTabContent()}</div>

      <AiAssistantLauncher key={devRole} />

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
            <span className="text-base">🤝</span>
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
    </div>
  );
}

export default App;
