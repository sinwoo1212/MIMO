export type NearbyIssue = 'location_timeout' | 'location_unavailable' | 'schema' | 'authorization' | 'network' | 'provider' | 'quota' | 'unknown';

/** Only expose fixed diagnostic categories, never raw URLs, location or tokens. */
export function nearbyIssue(error: unknown, stage: 'location' | 'query' | 'sync' | 'taste'): NearbyIssue {
  const value = error && typeof error === 'object' ? error as { code?: unknown; message?: unknown; status?: unknown; context?: { status?: unknown } } : {};
  const code = String(value.code ?? '');
  const message = String(value.message ?? '');
  const status = Number(value.status ?? value.context?.status);
  if (stage === 'location') return message === 'Location timeout' ? 'location_timeout' : 'location_unavailable';
  if (['PGRST202','PGRST204','PGRST205','42P01','42703','42883'].includes(code)) return 'schema';
  if (status === 401 || status === 403 || code === '42501' || message === 'Account changed') return 'authorization';
  if (status === 429) return 'quota';
  if (stage === 'taste' || stage === 'sync') {
    if (status === 404) return 'schema';
    if (status >= 500) return 'provider';
  }
  if (/network|fetch|timeout|internet/i.test(message)) return 'network';
  return 'unknown';
}

export function logNearbyIssue(stage: 'location' | 'query' | 'sync' | 'taste', issue: NearbyIssue) {
  if (typeof __DEV__ !== 'undefined' && __DEV__) console.warn('[mimo:nearby]', { stage, issue });
}

export function nearbyIssueMessage(issue: NearbyIssue | undefined) {
  switch (issue) {
    case 'location_timeout': return '현재 위치를 확인하지 못했어요. 위치 서비스 또는 에뮬레이터 위치를 확인해 주세요.';
    case 'location_unavailable': return '기기의 위치 서비스와 앱의 위치 권한을 확인해 주세요.';
    case 'schema': return '추천 서버 설정이 아직 적용되지 않았어요. 잠시 후 다시 시도해 주세요.';
    case 'authorization': return '로그인 상태를 확인한 뒤 다시 시도해 주세요.';
    case 'network': return '인터넷 연결을 확인해 주세요.';
    case 'provider': return '장소 정보 서버에 연결할 수 없어요. 잠시 후 다시 시도해 주세요.';
    case 'quota': return '추천 요청이 잠시 제한되었어요. 나중에 다시 시도해 주세요.';
    default: return undefined;
  }
}
