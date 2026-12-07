import { isNaverFallbackTitle, isNaverPreviewPage, linkSource, previewThumbnail, type LinkMetadata } from './linkMetadata.ts';
import { validScreenshot, screenshotMemory, screenshotUrl, type Screenshot } from './screenshot.ts';
import { isShareTag, type ShareTag } from './linkTags.ts';
import { productSource, productTitle } from './productPreview.ts';

export type SavedLink = { id: string; url: string; title: string; source: string; createdAt: string; thumbnailUrl?: string; note?: string; tags?: ShareTag[]; screenshot?: Screenshot; savedBy?: string };

// Older local screenshot records only identify the account in the Storage path.
export function visibleToAccount(link: SavedLink, userId?: string) {
  const owner = link.savedBy ?? link.screenshot?.path.split('/')[0];
  return owner === undefined || owner === userId;
}
export type Profile = { displayName: string };
export type AppData = {
  version: 1;
  links: SavedLink[];
  profile: Profile;
  settings: { confirmExternalLinks: boolean };
};
export type { FriendProfile as Friend, FriendNotice as Notice } from '../friends/types';
export type Conversation = { id: string; title: string };

export function emptyData(): AppData {
  return { version: 1, links: [], profile: { displayName: '' }, settings: { confirmExternalLinks: true } };
}

export function normalizeUrl(input: string): string {
  let parsed: URL;
  try { parsed = new URL(input.trim()); } catch { throw new Error('https:// 또는 http://로 시작하는 올바른 링크를 입력해주세요.'); }
  if (!['https:', 'http:'].includes(parsed.protocol) || !parsed.hostname.includes('.') || parsed.username || parsed.password) {
    throw new Error('https:// 또는 http://로 시작하는 공개 웹 링크를 입력해주세요.');
  }
  return parsed.href;
}

export function createLink(input: string, title: string, existing: SavedLink[], id: string, now: string, metadata?: LinkMetadata, note = ''): SavedLink {
  const url = normalizeUrl(input);
  if (existing.some(link => link.url === url)) throw new Error('이미 저장한 링크예요.');
  const parsed = new URL(url);
  const fallback = linkSource(parsed);
  const thumbnailUrl = previewThumbnail(metadata?.thumbnailUrl);
  const savedNote = note.trim();
  return {
    id, url, title: title.trim() || metadata?.title?.trim() || fallback, source: fallback, createdAt: now,
    ...(thumbnailUrl ? { thumbnailUrl } : {}),
    ...(savedNote ? { note: savedNote } : {}),
  };
}

export function refreshSavedNaverPreview(existing: SavedLink, title: string, metadata?: LinkMetadata): SavedLink {
  if (!isNaverPreviewPage(existing.url)) return existing;
  const name = isNaverFallbackTitle(existing.url, existing.title)
    ? [title, metadata?.title].map(value => value?.trim()).find(value => value && !isNaverFallbackTitle(existing.url, value))
    : undefined;
  const thumbnailUrl = previewThumbnail(metadata?.thumbnailUrl);
  if (!name && (!thumbnailUrl || thumbnailUrl === existing.thumbnailUrl)) return existing;
  return { ...existing, title: name ?? existing.title, ...(thumbnailUrl ? { thumbnailUrl } : {}) };
}

export function refreshSavedLinkPreview(existing: SavedLink, title: string, metadata?: LinkMetadata): SavedLink {
  const url = new URL(existing.url);
  if (!productSource(url) && url.hostname !== 'naver.me') return refreshSavedNaverPreview(existing, title, metadata);
  const fallbackTitle = !productTitle(existing.title, url) || isNaverFallbackTitle(existing.url, existing.title);
  const name = fallbackTitle ? productTitle(title, url) ?? productTitle(metadata?.title, url) : undefined;
  const image = previewThumbnail(existing.thumbnailUrl) ? undefined : previewThumbnail(metadata?.thumbnailUrl);
  if (!name && !image) return existing;
  return { ...existing, ...(name ? { title: name } : {}), ...(image ? { thumbnailUrl: image } : {}) };
}

export function searchLinks(links: SavedLink[], query: string): SavedLink[] {
  const term = query.trim().toLocaleLowerCase();
  return links.filter(link => `${link.title} ${link.source} ${link.url}`.toLocaleLowerCase().includes(term));
}

export function parseData(raw: string | null): AppData {
  if (raw === null) return emptyData();
  const d: unknown = JSON.parse(raw);
  if (!d || typeof d !== 'object') throw new Error('저장된 데이터를 읽을 수 없어요.');
  const data = d as AppData;
  if (data.version !== 1 || !Array.isArray(data.links) ||
      typeof data.profile?.displayName !== 'string' || typeof data.settings?.confirmExternalLinks !== 'boolean') {
    throw new Error('저장된 데이터 형식을 확인해주세요.');
  }
  const ids = new Set<string>();
  const links = data.links.map(link => {
    if (!link || typeof link.id !== 'string' || !link.id || ids.has(link.id) || typeof link.title !== 'string' ||
        typeof link.url !== 'string' || typeof link.createdAt !== 'string' || !Number.isFinite(Date.parse(link.createdAt)) ||
        (link.note !== undefined && typeof link.note !== 'string') || (link.savedBy !== undefined && typeof link.savedBy !== 'string') ||
        (link.tags !== undefined && (!Array.isArray(link.tags) || !link.tags.every(isShareTag)))) {
      throw new Error('저장된 링크를 읽을 수 없어요.');
    }
    ids.add(link.id);
    if (link.screenshot !== undefined) {
      if (!validScreenshot(link.screenshot) || link.url !== screenshotUrl(link.screenshot.path)) throw new Error('스크린샷 정보를 읽을 수 없어요.');
      return { ...link, ...screenshotMemory(link.screenshot, link.id, link.createdAt) };
    }
    const url = normalizeUrl(link.url);
    const { thumbnailUrl, ...stored } = link;
    const image = previewThumbnail(thumbnailUrl);
    return { ...stored, source: linkSource(new URL(url)), ...(image ? { thumbnailUrl: image } : {}) };
  });
  return { ...data, links };
}
