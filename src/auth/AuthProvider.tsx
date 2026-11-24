import { createContext, useCallback, useContext, useEffect, useRef, useState, type PropsWithChildren } from 'react';
import { AppState } from 'react-native';
import { authService, validSession, type AuthService, type Session } from './service';
import { parseOnboarding } from './entry';
import { entryStorage } from './entryStorage';

type AuthContextValue = {
  ready: boolean; error: string; completed: boolean; session: Session | null;
  introPlayed: boolean; markIntroPlayed(): void; retry(): void;
  completeOnboarding(): Promise<void>; acceptSession(value: Session): void; service: AuthService;
  signOut(): Promise<void>;
};
const Context = createContext<AuthContextValue | null>(null);
export function AuthProvider({ children, service = authService }: PropsWithChildren<{ service?: AuthService }>) {
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const [completed, setCompleted] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [introPlayed, setIntroPlayed] = useState(false);
  const request = useRef(0);
  const retry = useCallback(() => {
    const id = ++request.current;
    setError('');
    Promise.all([entryStorage.read(), service.restoreSession()]).then(([raw, restored]) => {
      const flag = parseOnboarding(raw);
      if (id !== request.current) return;
      setCompleted(flag); setSession(validSession(restored) ? restored : null); setReady(true);
    }).catch((cause: unknown) => {
      if (id !== request.current) return;
      if (__DEV__) console.error('[mimo:entry] initialization failed', cause instanceof Error ? `${cause.name}: ${cause.message}` : 'Unknown entry error');
      setError('시작 정보를 불러오지 못했어요. 다시 시도해주세요.');
    });
  }, [service]);
  useEffect(() => { retry(); return () => { request.current++; }; }, [retry]);
  useEffect(() => {
    // Supabase can emit SIGNED_IN while loading a cached session.
    // Start listening after the initial server verification.
    if (!ready) return;
    return service.subscribe?.(value => setSession(validSession(value) ? value : null));
  }, [ready, service]);
  useEffect(() => {
    if (!ready) return;
    service.setForeground?.(AppState.currentState === 'active');
    const listener = AppState.addEventListener('change', state => service.setForeground?.(state === 'active'));
    return () => { listener.remove(); service.setForeground?.(false); };
  }, [ready, service]);
  useEffect(() => {
    if (!session) return;
    const invalidate = () => {
      if (!validSession(session)) setSession(current => current === session ? null : current);
    };
    let timeout: ReturnType<typeof setTimeout>;
    const schedule = () => {
      timeout = setTimeout(() => {
        if (validSession(session)) schedule(); else invalidate();
      }, Math.min(Math.max(session.expiresAt - Date.now(), 0), 2147483647));
    };
    schedule();
    const listener = AppState.addEventListener('change', state => { if (state === 'active') invalidate(); });
    return () => { clearTimeout(timeout); listener.remove(); };
  }, [session]);
  return <Context.Provider value={{ ready, error, completed, session, introPlayed, service, retry,
    markIntroPlayed() { setIntroPlayed(true); },
    async completeOnboarding() { await entryStorage.write(); setCompleted(true); },
    async signOut() { if (!service.signOut) throw new Error('로그아웃 기능이 연결되지 않았어요.'); await service.signOut(); setSession(null); },
    acceptSession(value) { if (!validSession(value)) throw Error('유효한 인증 세션이 아니에요. 다시 로그인해주세요.'); setSession(value); },
  }}>{children}</Context.Provider>;
}
export function useAuth() { const value = useContext(Context); if (!value) throw Error('AuthProvider is missing'); return value; }
