import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type PropsWithChildren } from 'react';
import { createLink, emptyData, refreshSavedNaverPreview, type AppData, type Conversation, type Discovery, type Friend, type Notice, type SharedLink } from './model';
import { createRepository } from './repository';
import { storage } from './storage';
import { useFriends } from '../friends/FriendProvider';
import { useChats } from '../chat/ChatProvider';
import type { LinkMetadata } from './linkMetadata';
import { mergeSharedLink, type ShareDraft } from './linkShare';
import type { ShareTag } from './linkTags';

type Context = {
  data: AppData; ready: boolean; loadError: string; retry(): void;
  friends: Friend[]; discoveries: Discovery[]; sharedLinks: SharedLink[]; conversations: Conversation[]; notices: Notice[];
  saveLink(url: string, title: string, metadata?: LinkMetadata, note?: string): Promise<void>;
  saveSharedLink(draft: ShareDraft & { tag: ShareTag }): Promise<void>;
  setName(name: string): Promise<void>;
  setConfirmExternalLinks(value: boolean): Promise<void>;
};
const AppContext = createContext<Context | null>(null);
export function AppProvider({ children }: PropsWithChildren) {
  const social = useFriends();
  const chat = useChats();
  const repository = useRef(createRepository(storage)).current;
  const [data, setData] = useState(emptyData);
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState('');
  const retry = useCallback(() => {
    setLoadError('');
    repository.load().then(next => { setData(next); setReady(true); }).catch((cause: unknown) => {
      if (__DEV__) console.error('[mimo:storage] initialization failed', cause instanceof Error ? `${cause.name}: ${cause.message}` : 'Unknown storage error');
      setLoadError('저장된 데이터를 불러오지 못했어요. 기존 데이터를 보호하기 위해 저장을 잠시 멈췄어요.');
    });
  }, [repository]);
  useEffect(retry, [retry]);
  const value = useMemo<Context>(() => ({
    data, ready, loadError, retry,
    // These collections require server-backed data; a local save never adds to them.
    friends: social.friends, discoveries: [], sharedLinks: [], conversations: chat.chats.map(room => ({ id: room.id, title: room.peer.name })), notices: social.notices,
    async saveLink(url, title, metadata, note) {
      const now = new Date().toISOString();
      const id = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      setData(await repository.update(current => {
        const existing = current.links.find(link => link.url === url);
        const refreshed = existing && refreshSavedNaverPreview(existing, title, metadata);
        if (refreshed && refreshed !== existing) {
          return { ...current, links: current.links.map(link => link === existing ? refreshed : link) };
        }
        return { ...current, links: [createLink(url, title, current.links, id, now, metadata, note), ...current.links] };
      }));
    },
    async saveSharedLink({ url, title, metadata, note, tag }) {
      setData(await repository.update(current => {
        const existing = current.links.find(link => link.url === url);
        if (existing) {
          const updated = mergeSharedLink(refreshSavedNaverPreview(existing, title, metadata), tag, note);
          return { ...current, links: current.links.map(link => link === existing ? updated : link) };
        }
        const link = createLink(url, title, current.links, `${Date.now()}-${Math.random().toString(36).slice(2)}`, new Date().toISOString(), metadata, note);
        return { ...current, links: [{ ...link, tags: [tag] }, ...current.links] };
      }));
    },
    async setName(name) {
      setData(await repository.update(current => ({ ...current, profile: { displayName: name.trim() } })));
    },
    async setConfirmExternalLinks(confirmExternalLinks) {
      setData(await repository.update(current => ({ ...current, settings: { confirmExternalLinks } })));
    },
  }), [data, ready, loadError, retry, repository, social.friends, social.notices, chat.chats]);
  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}
export function useApp() {
  const value = useContext(AppContext);
  if (!value) throw new Error('AppProvider is missing');
  return value;
}
