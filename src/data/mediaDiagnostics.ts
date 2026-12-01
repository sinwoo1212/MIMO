export function trace(stage: string) {
  if (typeof __DEV__ !== 'undefined' && __DEV__) console.info('[mimo:media]', stage);
}
// Raw provider messages may contain user content, file paths or credentials.
export function failure(stage: string, e: { status?: unknown; statusCode?: unknown; code?: unknown; message?: unknown }) {
  const status = Number(e.status ?? e.statusCode) || undefined;
  const raw = String(e.code ?? e.statusCode ?? '');
  const code = /^[A-Za-z0-9_]{1,40}$/.test(raw) ? raw : undefined;
  const msg = String(e.message ?? '');
  const known = ['Analysis is not configured','Invalid analysis','Unauthorized','Image access denied','Unsupported image','Bucket not found','Invalid path','Analysis failed'];
  const reason = known.includes(msg) ? msg : /row.level security|permission denied/i.test(msg) ? '권한 정책 거부' : /network|fetch/i.test(msg) ? '연결 실패' : '요청 실패';
  if (typeof __DEV__ !== 'undefined' && __DEV__) console.warn('[mimo:media]', {stage, status, code, reason});
  return new Error([stage, reason, status, code].filter(Boolean).join(' · '));
}
