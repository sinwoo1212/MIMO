import { isPreviewPage, isPreviewRedirect, naverPlacePage, previewThumbnail, readLinkPreviewPage, type LinkMetadata } from './linkMetadata.ts';
import { productPage } from './productPreview.ts';

const maxPreviewBytes = 256 * 1024;
type FetchPage = (url: string, options: {
  signal: AbortSignal;
  credentials: 'omit';
  redirect: 'manual';
  headers: Record<string, string>;
}) => Promise<Pick<Response, 'status' | 'ok' | 'headers' | 'body'> & Partial<Pick<Response, 'redirected'>>>;

function youtubeEmbedUrl(value: string) {
  const url = new URL(value);
  const [kind, id] = url.pathname.slice(1).split('/');
  let videoId: string | null | undefined;
  if (url.hostname === 'youtu.be') videoId = kind;
  else if (url.hostname === 'youtube.com' || url.hostname.endsWith('.youtube.com')) {
    if (kind === 'watch') videoId = url.searchParams.get('v');
    else if (kind === 'shorts' || kind === 'live' || kind === 'embed') videoId = id;
  }
  if (!videoId || !/^[\w-]{11}$/.test(videoId)) return undefined;
  const endpoint = new URL('https://www.youtube.com/oembed');
  endpoint.searchParams.set('format', 'json');
  endpoint.searchParams.set('url', `https://www.youtube.com/watch?v=${videoId}`);
  return endpoint.href;
}

async function readPreviewText(body: Response['body'], limit: number, complete?: (text: string) => boolean) {
  const reader = body?.getReader();
  if (!reader) return '';
  const decoder = new TextDecoder();
  let text = '';
  let total = 0;
  try {
    while (total < limit) {
      const { done, value } = await reader.read();
      if (done) break;
      const part = value.subarray(0, limit - total);
      total += part.length;
      text += decoder.decode(part, { stream: true });
      if (complete?.(text)) break;
    }
  } catch (error) {
    if (!text) throw error;
  } finally {
    void reader.cancel().catch(() => undefined);
  }
  return text + decoder.decode();
}

export async function loadLinkPreview(url: string, fetchPage: FetchPage,
  onPage?: (info: { resolvedUrl: string; description?: string; pageType?: string }) => void): Promise<LinkMetadata | undefined> {
  if (!isPreviewPage(url)) return undefined;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3500);
  const request = (page: string, accept: string) => fetchPage(page, {
    signal: controller.signal,
    credentials: 'omit',
    redirect: 'manual',
    headers: { Accept: accept },
  });
  let page = url;
  let metadata: LinkMetadata | undefined;
  const visited = new Set<string>();
  try {
    const embedUrl = youtubeEmbedUrl(url);
    if (embedUrl) {
      const response = await request(embedUrl, 'application/json');
      if (!response.redirected && response.ok && response.headers.get('content-type')?.toLowerCase().startsWith('application/json')) {
        const data = JSON.parse(await readPreviewText(response.body, 16 * 1024)) as { title?: unknown; thumbnail_url?: unknown } | null;
        const title = typeof data?.title === 'string' ? data.title.trim().slice(0, 120) : undefined;
        const thumbnailUrl = previewThumbnail(data?.thumbnail_url);
        if (title || thumbnailUrl) return { title, thumbnailUrl };
      }
    }
    for (let redirects = 0; redirects < 6 && isPreviewPage(page); redirects++) {
      page = naverPlacePage(page) ?? page;
      if (visited.has(page)) break;
      visited.add(page);
      const response = await request(page, 'text/html');
      // Expo Android marks a manual 3xx response as redirected before following any hop.
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        void response.body?.cancel().catch(() => undefined);
        const location = response.headers.get('location');
        if (!location) break;
        const target = new URL(location, page);
        if (!isPreviewRedirect(new URL(page), target)) break;
        page = target.href;
        continue;
      }
      if (response.redirected || !response.ok || !response.headers.get('content-type')?.toLowerCase().startsWith('text/html')) break;
      let earlyPreview: ReturnType<typeof readLinkPreviewPage> | undefined;
      let nextCheck = 512;
      const pageUrl = new URL(page);
      const product = productPage(pageUrl);
      const html = await readPreviewText(response.body, maxPreviewBytes, candidate => {
        if (!product && /<\/head\s*>/i.test(candidate)) return true;
        if (!product && pageUrl.hostname !== 'naver.me') return false;
        if (candidate.length < nextCheck) return false;
        nextCheck = candidate.length * 2;
        const preview = readLinkPreviewPage(candidate, page);
        if (!preview.nextPage && !(product && preview.metadata.title && preview.metadata.thumbnailUrl)) return false;
        earlyPreview = preview;
        return true;
      });
      const preview = earlyPreview ?? readLinkPreviewPage(html, page);
      if (!preview.nextPage && Object.keys(preview.metadata).length) metadata = preview.metadata;
      if (!preview.nextPage) {
        onPage?.({ resolvedUrl: page, description: preview.description, pageType: preview.pageType });
        break;
      }
      page = preview.nextPage;
    }
  } catch {
    // Preview access is optional. The caller still saves the URL and its source.
  } finally {
    clearTimeout(timeout);
    controller.abort();
  }
  return metadata;
}
