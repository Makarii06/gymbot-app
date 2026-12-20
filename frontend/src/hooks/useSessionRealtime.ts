import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { getEffectiveInitData } from '../utils/devAuth';

export function useSessionRealtime(sessionId: number | null, enabled: boolean = true) {
  const queryClient = useQueryClient();
  const [isConnected, setIsConnected] = useState(false);
  const retryRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!sessionId || !enabled) {
      setIsConnected(false);
      return;
    }

    const initData: string = getEffectiveInitData();
    if (!initData) return;

    let closedByEffect = false;
    let ws: WebSocket | null = null;
    let pingTimer: ReturnType<typeof setInterval> | null = null;

    const connect = () => {
      if (closedByEffect) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${proto}//${window.location.host}/api/ws/sessions/${sessionId}`;

      ws = new WebSocket(url);

      ws.onopen = () => {
        ws?.send(JSON.stringify({ type: 'auth', init_data: initData }));
        pingTimer = setInterval(() => {
          if (ws && ws.readyState === WebSocket.OPEN) {
            ws.send('ping');
          }
        }, 25000);
      };

      ws.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);
          if (data?.type === 'connected') {
            setIsConnected(true);
            return;
          }
          if (data?.type) {
            queryClient.invalidateQueries({ queryKey: ['session', sessionId] });
            queryClient.invalidateQueries({ queryKey: ['sessions'] });
          }
        } catch {
          /* ignore */
        }
      };

      ws.onclose = () => {
        setIsConnected(false);
        if (pingTimer) clearInterval(pingTimer);
        if (!closedByEffect) {
          retryRef.current = setTimeout(connect, 3000);
        }
      };

      ws.onerror = () => {
        ws?.close();
      };
    };

    connect();

    return () => {
      closedByEffect = true;
      setIsConnected(false);
      if (pingTimer) clearInterval(pingTimer);
      if (retryRef.current) clearTimeout(retryRef.current);
      ws?.close();
    };
  }, [sessionId, enabled, queryClient]);

  return { isConnected };
}
