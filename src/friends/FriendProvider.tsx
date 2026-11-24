import { createContext, useContext, useEffect, useMemo, useSyncExternalStore, type PropsWithChildren } from 'react';
import { AppState } from 'react-native';
import { useAuth } from '../auth/AuthProvider';
import { supabase } from '../auth/supabaseClient';
import { createFriendService } from './service';
import { createSocialStore } from './store';
import type { SocialState } from './types';

type ContextValue = SocialState & {
  refresh(): Promise<void>; sendRequest(targetId: string): Promise<void>; acceptRequest(requestId: string): Promise<void>;
};
const Context = createContext<ContextValue | null>(null);
const service = createFriendService(supabase);

function AccountFriends({ userId, children }: PropsWithChildren<{ userId: string | null }>) {
  const store = useMemo(() => createSocialStore(userId, service), [userId]);
  const state = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  useEffect(() => {
    store.resume();
    store.setActive(AppState.currentState !== 'background' && AppState.currentState !== 'inactive');
    const listener = AppState.addEventListener('change', next => store.setActive(next === 'active'));
    return () => { listener.remove(); store.dispose(); };
  }, [store]);
  return <Context.Provider value={{ ...state, refresh: store.refresh, sendRequest: store.sendRequest, acceptRequest: store.acceptRequest }}>{children}</Context.Provider>;
}

export function FriendProvider({ children }: PropsWithChildren) {
  const { session } = useAuth();
  // A new store supplies an empty snapshot during the account-change render.
  // Keep the startup tree mounted so login does not replay onboarding/splash.
  return <AccountFriends userId={session?.userId ?? null}>{children}</AccountFriends>;
}
export function useFriends() {
  const value = useContext(Context);
  if (!value) throw new Error('FriendProvider is missing');
  return value;
}
