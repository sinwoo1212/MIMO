import { createContext, useContext, useEffect, useMemo, useSyncExternalStore, type PropsWithChildren } from 'react';
import { useAuth } from '../auth/AuthProvider';
import { kakaoAccessToken } from '../auth/kakaoCredential';
import { newClientId } from '../chat/model';
import { connectKakaoFriend, type KakaoContact, type KakaoFriend } from './kakaoContacts';
import { createKakaoMessages } from './kakaoMessage';
import { createLink, type SavedLink } from './model';
import { storageForKey } from './storage';
import type { ShareDraft } from './linkShare';

function contactStore(userId: string) {
  const storage = storageForKey('mimo-kakao-contacts-' + userId);
  const listeners = new Set<() => void>();
  let snapshot = { contacts: [] as KakaoContact[], ready: false, error: '' };
  let pending: Promise<unknown> = Promise.resolve();
  const publish = (next: typeof snapshot) => {
    snapshot = next;
    listeners.forEach(listener => listener());
  };
  function serial<T>(task: () => Promise<T>): Promise<T> {
    const result = pending.then(task);
    pending = result.catch(() => undefined);
    return result;
  }
  const load = () => serial(async () => {
    try {
      const raw = await storage.read();
      const contacts = raw ? JSON.parse(raw) as KakaoContact[] : [];
      if (!Array.isArray(contacts) || contacts.some(contact => !contact || typeof contact.id !== 'string' || !Array.isArray(contact.sent))) {
        throw new Error('Invalid contact data');
      }
      publish({ contacts, ready: true, error: '' });
    } catch { publish({ ...snapshot, ready: false, error: '카카오톡 프로필을 불러오지 못했어요.' }); }
  });
  function update(change: (contacts: KakaoContact[]) => KakaoContact[]) {
    return serial(async () => {
      if (!snapshot.ready) throw new Error(snapshot.error || '카카오톡 프로필을 불러온 뒤 다시 시도해 주세요.');
      const contacts = change(snapshot.contacts);
      await storage.write(JSON.stringify(contacts));
      publish({ ...snapshot, contacts });
    });
  }
  return {
    load,
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    connect(friend: KakaoFriend) {
      return update(contacts => connectKakaoFriend(contacts, friend, new Date().toISOString()));
    },
    record(friend: KakaoFriend, sent: SavedLink) {
      return update(contacts => connectKakaoFriend(contacts, friend, sent.createdAt).map(contact =>
        contact.id === friend.id ? { ...contact, sent: [sent, ...contact.sent] } : contact));
    },
  };
}

type ContextValue = ReturnType<ReturnType<typeof contactStore>['getSnapshot']> & {
  reload(): Promise<void>;
  list(): Promise<KakaoFriend[]>;
  connect(friend: KakaoFriend): Promise<void>;
  send(contactId: string, draft: Omit<ShareDraft, 'friendId' | 'tag'>): Promise<string | null>;
};
const Context = createContext<ContextValue | null>(null);

export function KakaoContactsProvider({ children }: PropsWithChildren) {
  const { session } = useAuth();
  const userId = session?.userId ?? '';
  const store = useMemo(() => contactStore(userId), [userId]);
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  useEffect(() => { if (userId) void store.load(); }, [store, userId]);
  const value: ContextValue = {
    ...snapshot,
    reload: store.load,
    list: async () => createKakaoMessages(fetch).list(await kakaoAccessToken(userId)),
    connect: store.connect,
    async send(contactId, draft) {
      if (!snapshot.ready || !snapshot.contacts.some(contact => contact.id === contactId)) throw new Error('카카오톡 친구를 다시 선택해 주세요.');
      const link = createLink(draft.url, draft.title, [], newClientId(), new Date().toISOString(), draft.metadata, draft.note);
      const friend = await createKakaoMessages(fetch).send(await kakaoAccessToken(userId), contactId,
        { url: link.url, title: link.title, note: link.note ?? '' }, process.env.EXPO_PUBLIC_KAKAO_LINK_PAGE_URL);
      try { await store.record(friend, link); return link.id; }
      catch { return null; }
    },
  };
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useKakaoContacts() {
  const value = useContext(Context);
  if (!value) throw new Error('KakaoContactsProvider is required');
  return value;
}
