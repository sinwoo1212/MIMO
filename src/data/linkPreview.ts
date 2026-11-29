import { isPreviewPage, naverPlacePage, previewThumbnail, readLinkPreviewPage, type LinkMetadata } from './linkMetadata.ts';

const maxPreviewBytes = 256 * 1024;
type FetchPage = (url: string, options: {
  signal: AbortSignal;
  credentials: 'omit';
  redirect: 'manual';
  headers: Record<string, string>;
}) => Promise<Pick<Response, 'status' | 'ok' | 'headers' | 'body'>>;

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

async function readPreviewText(body: Response['body'], limit: number, stopAt?: RegExp) {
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
      if (stopAt?.test(text)) break;
    }
    return text + decoder.decode();
  } finally {
    void reader.cancel().catch(() => undefined);
  }
}

export async function loadLinkPreview(url: string, fetchPage: FetchPage): Promise<LinkMetadata | undefined> {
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
      if (response.ok && response.headers.get('content-type')?.toLowerCase().startsWith('application/json')) {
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
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const location = response.headers.get('location');
        if (!location) break;
        page = new URL(location, page).href;
        continue;
      }
      if (!response.ok || !response.headers.get('content-type')?.toLowerCase().startsWith('text/html')) break;
      const preview = readLinkPreviewPage(await readPreviewText(response.body, maxPreviewBytes, /<\/head\s*>/i), page);
      metadata = { ...metadata, ...preview.metadata };
      if (!preview.nextPage) break;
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
