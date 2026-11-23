import type { Session } from './types.ts';
import { validSession } from './types.ts';
export function entryDestination(completed: boolean, session: Session | null, now = Date.now()) {
  return validSession(session, now) ? '/home' : completed ? '/login' : '/welcome';
}
export function parseOnboarding(raw: string | null): boolean {
  if (raw === null) return false;
  const data: unknown = JSON.parse(raw);
  if (!data || typeof data !== 'object' || !('completed' in data) || typeof data.completed !== 'boolean') throw Error('온보딩 정보를 읽을 수 없어요.');
  return data.completed;
}
