export type DevRole = 'athlete' | 'trainer' | 'admin';

const DEV_ROLE_KEY = 'gymbot_dev_role';

export function isDevAuthEnabled(): boolean {
  const tgInitData: string = (window as any).Telegram?.WebApp?.initData || '';
  return import.meta.env.VITE_DEV_AUTH === 'true' && !tgInitData;
}

export function getDevRole(): DevRole {
  const saved = window.localStorage.getItem(DEV_ROLE_KEY);
  if (saved === 'athlete' || saved === 'trainer' || saved === 'admin') {
    return saved;
  }
  return 'athlete';
}

export function setDevRole(role: DevRole): void {
  window.localStorage.setItem(DEV_ROLE_KEY, role);
}

export function getEffectiveInitData(): string {
  const tgInitData: string = (window as any).Telegram?.WebApp?.initData || '';
  if (tgInitData) return tgInitData;
  if (isDevAuthEnabled()) {
    return `dev:${getDevRole()}`;
  }
  return '';
}
