export type Session = { userId: string; expiresAt: number; username?: string; nickname?: string; kakaoLinked?: boolean };
export type Credentials = { username: string; password: string };
export type Registration = Credentials & { nickname: string };
export type SignupResult = { kind: 'authenticated'; session: Session } | { kind: 'verification-required'; email: string };
export interface AuthService {
  restoreSession(): Promise<Session | null>;
  signIn(credentials: Credentials): Promise<Session>;
  signUp(registration: Registration): Promise<SignupResult>;
  startKakao(): Promise<Session>;
  findUsername(): Promise<void>;
  resetPassword(username: string): Promise<void>;
  signOut?(): Promise<void>;
  updateNickname?(nickname: string): Promise<void>;
  beginKakaoLink?(userId: string, attempt: string, redirectTo: string): Promise<string>;
  completeKakaoLink?(userId: string, attempt: string, code?: string, callbackError?: string): Promise<Session>;
  disconnectKakao?(userId: string): Promise<Session>;
  subscribe?(listener: (session: Session | null) => void): () => void;
  setForeground?(active: boolean): void;
}
export const NOT_CONNECTED = '아직 연결되지 않은 기능이에요. 인증 서비스 연결 후 이용할 수 있어요.';
async function unavailable(): Promise<never> { throw new Error(NOT_CONNECTED); }
export const unconfiguredAuthService: AuthService = {
  async restoreSession() { return null; },
  signIn: unavailable, signUp: unavailable, startKakao: unavailable,
  findUsername: unavailable, resetPassword: unavailable,
};
export function validSession(session: Session | null, now = Date.now()): session is Session {
  return !!session && typeof session.userId === 'string' && session.userId.length > 0 && Number.isFinite(session.expiresAt) && session.expiresAt > now;
}
