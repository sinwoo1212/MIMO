import type { Chat } from './types.ts';

type Service = { list(signal?: AbortSignal): Promise<Chat[]>; watch(userId: string, changed: () => void): () => void };
export function createChatStore(userId: string | null, service: Service) {
  let state = { chats: [] as Chat[], ready: !userId, refreshing: false, error: '' };
  const listeners = new Set<() => void>();
  let active = false, disposed = false, version = 0;
  let controller: AbortController | null = null;
  let unwatch: (() => void) | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;
  function publish(next: Partial<typeof state>) {
    if (disposed) return;
    state = { ...state, ...next }; listeners.forEach(listener => listener());
  }
  async function refresh() {
    if (!userId || !active || disposed) return;
    const generation = ++version;
    controller?.abort(); const request = new AbortController(); controller = request;
    publish({ refreshing: true });
    try {
      const chats = await service.list(request.signal);
      if (generation === version && !disposed) publish({ chats, error: '', ready: true, refreshing: false });
    } catch (cause) {
      if (generation === version && !disposed && !request.signal.aborted) publish({ ready: true, refreshing: false, error: cause instanceof Error ? cause.message : '채팅을 불러오지 못했어요.' });
    }
  }
  function stop() {
    active = false; ++version; controller?.abort(); unwatch?.(); unwatch = null;
    if (timer) clearInterval(timer); timer = null;
    publish({ refreshing: false });
  }
  return {
    getSnapshot: () => state,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    refresh,
    remove(roomId: string) {
      // A list request started before the leave must not restore the old row.
      ++version; controller?.abort();
      publish({ chats: state.chats.filter(chat => chat.id !== roomId), refreshing: false });
    },
    resume() { disposed = false; },
    setActive(value: boolean) {
      if (active === value || disposed || !userId) return;
      if (!value) { stop(); return; }
      active = true; void refresh();
      unwatch = service.watch(userId, () => { if (active) void refresh(); });
      timer = setInterval(() => { void refresh(); }, 15000);
    },
    dispose() {
      disposed = true; stop(); listeners.clear();
      state = { chats: [], ready: !userId, refreshing: false, error: '' };
    },
  };
}
