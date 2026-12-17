import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type PropsWithChildren } from 'react';
import { createLink, emptyData, refreshSavedLinkPreview, visibleToAccount, type AppData, type Conversation, type Friend, type Notice } from './model';
import { useAuth } from '../auth/AuthProvider';
import { createRepository } from './repository';
import { storage } from './storage';
import { useFriends } from '../friends/FriendProvider';
import { useChats } from '../chat/ChatProvider';
import { chatTitle } from '../chat/model';
import type { LinkMetadata } from './linkMetadata';
import { mergeSharedLink, type ShareDraft } from './linkShare';
import { screenshotMemory, type Screenshot } from './screenshot';
import type { ShareTag } from './linkTags';
import { parseMapLink } from './mapLinks';
import { useMapPlaceSync } from './useMapPlaceSync';

type Context = {
  data: AppData; ready: boolean; loadError: string; retry(): void;
  mapSync: ReturnType<typeof useMapPlaceSync>;
  friends: Friend[]; conversations: Conversation[]; notices: Notice[];
  saveLink(url: string, title: string, metadata?: LinkMetadata, note?: string, tag?: ShareTag): Promise<void>;
  saveSharedLink(draft: ShareDraft & { tag: ShareTag }): Promise<void>;
  saveScreenshot(screenshot: Screenshot, tag?: ShareTag): Promise<void>;
  importSavedMapMemory(id: string): Promise<void>;
  setName(name: string): Promise<void>;
  setConfirmExternalLinks(value: boolean): Promise<void>;
};
const AppContext = createContext<Context | null>(null);
export function AppProvider({ children }: PropsWithChildren) {
  const userId = useAuth().session?.userId;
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
  const mapSync = useMapPlaceSync(userId, ready, data.links, chat.chats);
  const value = useMemo<Context>(() => ({
    data: { ...data, links: data.links.filter(link => visibleToAccount(link, userId)) }, ready, loadError, retry, mapSync,
    friends: social.friends, conversations: chat.chats.map(room => ({ id: room.id, title: chatTitle(room) })), notices: social.notices,
    async saveLink(url, title, metadata, note, tag) {
      const now = new Date().toISOString();
      const id = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      const owner = userId && parseMapLink(url) ? userId : undefined;
      setData(await repository.update(current => {
        const visible = current.links.filter(link => visibleToAccount(link, userId));
        const existing = visible.find(link => link.url === url);
        const refreshed = existing && refreshSavedLinkPreview(existing, title, metadata);
        if (refreshed && (refreshed !== existing || (owner && !refreshed.savedBy) || !!tag)) {
          const updated = tag ? mergeSharedLink(refreshed, tag, note ?? refreshed.note ?? '') : refreshed;
          return { ...current, links: current.links.map(link => link === existing ? { ...updated, ...(owner && { savedBy: owner }) } : link) };
        }
        const link = { ...createLink(url, title, visible, id, now, metadata, note), ...(owner && { savedBy: owner }) };
        return { ...current, links: [tag ? { ...link, tags: [tag] } : link, ...current.links] };
      }));
    },
    async saveSharedLink({ url, title, metadata, note, tag }) {
      const owner = userId && parseMapLink(url) ? userId : undefined;
      setData(await repository.update(current => {
        const visible = current.links.filter(link => visibleToAccount(link, userId));
        const existing = visible.find(link => link.url === url);
        if (existing) {
          const updated = mergeSharedLink(refreshSavedLinkPreview(existing, title, metadata), tag, note);
          return { ...current, links: current.links.map(link => link === existing ? { ...updated, ...(owner && { savedBy: owner }) } : link) };
        }
        const link = createLink(url, title, visible, `${Date.now()}-${Math.random().toString(36).slice(2)}`, new Date().toISOString(), metadata, note);
        return { ...current, links: [{ ...link, tags: [tag], ...(owner && { savedBy: owner }) }, ...current.links] };
      }));
    },
    async importSavedMapMemory(id) {
      if (!userId) throw new Error('로그인 후 다시 시도해 주세요.');
      setData(await repository.update(current => {
        const memory = current.links.find(link => link.id === id);
        if (!memory || memory.savedBy || !parseMapLink(memory.url)) return current;
        return { ...current, links: current.links.map(link => link === memory ? { ...link, savedBy: userId } : link) };
      }));
    },
    async saveScreenshot(screenshot, tag) {
      if (!userId) throw new Error('로그인 후 다시 시도해 주세요.');
      const memory = { ...screenshotMemory(screenshot, userId + ':' + screenshot.path, new Date().toISOString()), savedBy: userId, ...(tag ? { tags: [tag] } : {}) };
      setData(await repository.update(current => {
        const old = current.links.find(link => link.url === memory.url && visibleToAccount(link, userId));
        return { ...current, links: old ? current.links.map(link => link === old ? { ...old, ...memory, id: old.id, createdAt: old.createdAt } : link) : [memory, ...current.links] };
      }));
    },
    async setName(name) {
      setData(await repository.update(current => ({ ...current, profile: { displayName: name.trim() } })));
    },
    async setConfirmExternalLinks(confirmExternalLinks) {
      setData(await repository.update(current => ({ ...current, settings: { confirmExternalLinks } })));
    },
  }), [data, ready, loadError, retry, repository, social.friends, social.notices, chat.chats, userId, mapSync]);
  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}
export function useApp() {
  const value = useContext(AppContext);
  if (!value) throw new Error('AppProvider is missing');
  return value;
}
