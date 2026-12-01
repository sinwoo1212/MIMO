import { createContext, useContext, useEffect, useMemo, useSyncExternalStore, type PropsWithChildren } from 'react';
import { AppState } from 'react-native';
import { useAuth } from '../auth/AuthProvider';
import { supabase } from '../auth/supabaseClient';
import { useFriends } from '../friends/FriendProvider';
import { createChatService } from './service';
import { createChatStore } from './store';
import type { Chat } from './types';

export const chatService = createChatService(supabase);
type ChatState = { chats: Chat[]; ready: boolean; error: string; refreshing: boolean; refresh(): Promise<void>; leave(roomId: string, group?: boolean): Promise<void> };
const Context = createContext<ChatState | null>(null);
export function ChatProvider({ children }: PropsWithChildren) {
  const { session } = useAuth();
  const social = useFriends();
  const store = useMemo(() => createChatStore(session?.userId ?? null, chatService), [session?.userId]);
  const state = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  useEffect(() => {
    store.resume();
    store.setActive(AppState.currentState !== 'background' && AppState.currentState !== 'inactive');
    const listener = AppState.addEventListener('change', next => store.setActive(next === 'active'));
    return () => { listener.remove(); store.dispose(); };
  }, [store]);
  useEffect(() => { void store.refresh(); }, [social.revision, store]);
  return <Context.Provider value={{ ...state, refresh: store.refresh, leave: async (roomId, group) => {
    await chatService.leave(roomId, group);
    store.remove(roomId);
  } }}>{children}</Context.Provider>;
}
export function useChats() {
  const value = useContext(Context);
  if (!value) throw new Error('ChatProvider is missing');
  return value;
}
