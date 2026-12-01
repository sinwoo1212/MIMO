export type ScreenshotAnalysis = { title: string; description: string; keywords: string[]; text: string };
export type Screenshot = ScreenshotAnalysis & { path: string };
export const screenshotBucket = 'mimo-screenshots';
export function validScreenshot(value: unknown): value is Screenshot {
  if (!value || typeof value !== 'object') return false;
  const s = value as Screenshot;
  return typeof s.path === 'string' && /^[\da-f-]{36}\/[\da-f-]{36}\.(png|jpg|webp)$/i.test(s.path) && validAnalysis(s);
}
export function validAnalysis(value: unknown): value is ScreenshotAnalysis {
  if (!value || typeof value !== 'object') return false;
  const s = value as ScreenshotAnalysis;
  return typeof s.title === 'string' && s.title.trim().length > 0 && s.title.length <= 120 &&
    typeof s.description === 'string' && s.description.length <= 1000 && typeof s.text === 'string' && s.text.length <= 12000 &&
    Array.isArray(s.keywords) && s.keywords.length <= 30 && s.keywords.every(k => typeof k === 'string' && k.length > 0 && k.length <= 80);
}
// A stable identity, never a public image URL or expiring signed URL.
export function screenshotUrl(path: string) { return `https://mimo.internal/screenshots/${path}`; }
export function screenshotThumbnail(path: string) { return `mimo-image:${path}`; }
export function screenshotMemory(s: Screenshot, id: string, createdAt: string) {
  if (!validScreenshot(s)) throw new Error('스크린샷 정보를 확인해 주세요.');
  return { id, createdAt, url: screenshotUrl(s.path), title: s.title.trim(), source: '스크린샷', note: s.description,
    thumbnailUrl: screenshotThumbnail(s.path), screenshot: s };
}

/** Keep the existing local search; tolerate common Korean request words/particles. */
export function screenshotMatches(s: Screenshot, query: string, extra = '') {
  const normalize = (value: string) => value.normalize('NFKC').toLocaleLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ');
  const stop = new Set(['전에', '저장한', '저장했던', '공유한', '받은', '스크린샷', '이미지', '사진', '기억', '찾아줘', '찾아주세요', '보여줘', '보여주세요', '관련', '있는', '그', '좀', '내가']);
  const terms = normalize(query).split(/\s+/u).filter(Boolean).filter(t => !stop.has(t));
  const searchable = normalize([s.title, s.description, s.text, ...s.keywords, extra].join(' '));
  return terms.every(term => searchable.includes(term) || searchable.includes(term.replace(/(?:에서|으로|이랑|을|를|은|는|이|가|에|와|과)$/u, '')));
}

export function screenshotPath(owner: string, id: string, mime: string) {
  const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
  const ext = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }[mime];
  if (!ext) throw new Error('PNG, JPEG, WebP 이미지를 선택해 주세요.');
  if (!uuid.test(owner) || !uuid.test(id)) throw new Error('이미지 저장 경로를 확인해 주세요.');
  return owner + '/' + id + '.' + ext;
}
