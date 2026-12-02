import { normalizeUrl } from './model.ts';
import type { KakaoFriend } from './kakaoContacts.ts';

const friendsUrl = 'https://kapi.kakao.com/v1/api/talk/friends';
const sendUrl = 'https://kapi.kakao.com/v1/api/talk/friends/message/default/send';
export const kakaoAccessExpired = '카카오 인증이 만료됐어요. MY에서 카카오 계정을 다시 연결해 주세요.';

export class KakaoDeliveryUnknown extends Error {
  constructor() { super('카카오톡 전송 결과를 확인하지 못했어요. 다시 보내기 전에 받은 채팅방을 확인해 주세요.'); }
}

export function createKakaoMessages(request: typeof fetch) {
  async function call<T>(url: string, token: string, body?: URLSearchParams): Promise<T> {
    let response: Response;
    try {
      response = await request(url, {
        headers: {
          Authorization: 'Bearer ' + token,
          ...(body ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
        },
        ...(body ? { method: 'POST', body: body.toString() } : {}),
        redirect: 'error',
      });
    } catch {
      if (body) throw new KakaoDeliveryUnknown();
      throw new Error('카카오톡에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.');
    }
    const payload = await response.json().catch(() => null);
    if (!response.ok) {
      if (body && response.status >= 500) throw new KakaoDeliveryUnknown();
      const code = typeof payload?.code === 'number' ? payload.code : undefined;
      const message = response.status === 401 || code === -401 ? kakaoAccessExpired
        : code === -402 ? (body
          ? '카카오톡 메시지 전송에 동의해야 해요. MY에서 카카오 계정을 다시 연결하고 메시지 전송 항목에 동의해 주세요. (-402)'
          : '카카오톡 친구 목록 조회에 동의해야 해요. MY에서 카카오 계정을 다시 연결하고 친구 목록 항목에 동의해 주세요. (-402)')
        : code === -5 ? (body
          ? 'MIMO 앱에 카카오톡 메시지 전송 권한이 없거나 앱 멤버만 이용할 수 있어요. (-5)'
          : '카카오톡 친구 목록 조회 권한을 확인해 주세요. 심사 전이라면 나와 테스트할 친구가 모두 MIMO 앱 멤버여야 해요. (-5)')
        : response.status === 403 ? '카카오톡이 권한 요청을 거절했어요. 카카오디벨로퍼스에서 앱 권한을 확인해 주세요. (403)'
        : response.status === 429 ? '카카오톡 요청 한도에 도달했어요. 잠시 후 다시 시도해 주세요.'
        : '카카오톡에서 요청을 완료하지 못했어요. 친구나 링크의 도메인 설정을 확인해 주세요.';
      throw new Error(message);
    }
    if (!payload) {
      if (body) throw new KakaoDeliveryUnknown();
      throw new Error('카카오톡 응답을 확인하지 못했어요.');
    }
    return payload as T;
  }

  async function list(token: string): Promise<KakaoFriend[]> {
    const found = new Map<string, KakaoFriend>();
    let next: string | null = friendsUrl + '?limit=100';
    const visited = new Set<string>();
    while (next) {
      if (visited.has(next)) throw new Error('카카오톡 친구 목록을 끝까지 읽지 못했어요.');
      visited.add(next);
      const page: { elements?: unknown[]; after_url?: string | null } = await call(next, token);
      if (!Array.isArray(page.elements)) throw new Error('카카오톡 친구 목록을 확인하지 못했어요.');
      for (const element of page.elements) {
        if (!element || typeof element !== 'object') continue;
        const row = element as Record<string, unknown>;
        if (!Number.isSafeInteger(row.id) || Number(row.id) <= 0 || typeof row.uuid !== 'string' || !row.uuid) continue;
        const id = String(row.id);
        found.set(id, {
          id, uuid: row.uuid,
          name: typeof row.profile_nickname === 'string' ? row.profile_nickname.trim() || '카카오톡 친구' : '카카오톡 친구',
          avatarUrl: typeof row.profile_thumbnail_image === 'string' && row.profile_thumbnail_image.startsWith('https://') ? row.profile_thumbnail_image : null,
        });
      }
      next = null;
      if (page.after_url) {
        const url = new URL(page.after_url);
        if (url.origin + url.pathname !== friendsUrl || url.username || url.password) throw new Error('카카오톡 친구 목록 주소를 확인하지 못했어요.');
        next = url.href;
      }
    }
    return [...found.values()];
  }

  return {
    list,
    async send(token: string, friendId: string, draft: { url: string; title: string; note: string }, linkPage?: string) {
      const url = normalizeUrl(draft.url);
      const friend = (await list(token)).find(item => item.id === friendId);
      if (!friend) throw new Error('지금은 카카오톡으로 보낼 수 없는 친구예요. 양쪽 계정 연결과 동의를 확인해 주세요.');
      const destination = linkPage ? new URL(normalizeUrl(linkPage)) : new URL(url);
      if (linkPage) {
        if (destination.protocol !== 'https:') throw new Error('공유 링크 페이지는 HTTPS 주소가 필요해요.');
        destination.searchParams.set('url', url);
      }
      const note = draft.note.trim();
      if (note.length > 100) throw new Error('메모는 100자 이내로 적어 주세요.');
      const title = draft.title.trim().slice(0, note ? 199 - note.length : 200);
      const text = [title, note].filter(Boolean).join('\n') || 'MIMO에서 링크를 공유했어요.';
      const result = await call<{ successful_receiver_uuids?: unknown[] }>(sendUrl, token, new URLSearchParams({
        receiver_uuids: JSON.stringify([friend.uuid]),
        template_object: JSON.stringify({
          object_type: 'text', text, button_title: '링크 열기',
          link: { web_url: destination.href, mobile_web_url: destination.href },
        }),
      }));
      if (!Array.isArray(result.successful_receiver_uuids)) throw new KakaoDeliveryUnknown();
      if (!result.successful_receiver_uuids.includes(friend.uuid)) throw new Error('카카오톡에서 전송 성공을 확인하지 못했어요.');
      return friend;
    },
  };
}
