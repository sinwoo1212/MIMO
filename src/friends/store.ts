import type { SocialService, SocialState } from './types.ts';

type Clock = { every(callback: () => void, ms: number): unknown; cancel(timer: unknown): void };
const clock: Clock = {
  every: (callback, ms) => setInterval(callback, ms),
  cancel: timer => clearInterval(timer as ReturnType<typeof setInterval>),
};

/** One account owns a store. No social data is persisted on the device. */
export function createSocialStore(userId: string | null, service: SocialService, timers: Clock = clock) {
  let state: SocialState = { friends: [], notices: [], ready: !userId, refreshing: false, error: '', revision: 0 };
  const listeners = new Set<() => void>();
  const mutations = new Map<string, Promise<void>>();
  const controllers = new Set<AbortController>();
  let disposed = false, active = false, generation = 0, lifetime = 0;
  let loadController: AbortController | null = null;
  let unwatch: (() => void) | null = null;
  let timer: unknown;

  function publish(next: Partial<SocialState>) {
    if (disposed) return;
    state = { ...state, ...next };
    listeners.forEach(listener => listener());
  }
  async function refresh() {
    if (disposed || !userId) return;
    const current = ++generation;
    loadController?.abort();
    const controller = new AbortController();
    loadController = controller;
    publish({ refreshing: true });
    try {
      const data = await service.load(controller.signal);
      if (!disposed && current === generation) publish({ ...data, ready: true, refreshing: false, error: '', revision: state.revision + 1 });
    } catch (cause) {
      if (!disposed && current === generation && !controller.signal.aborted) publish({
        ready: true, refreshing: false, error: cause instanceof Error ? cause.message : '친구와 알림을 불러오지 못했어요.',
      });
    }
  }
  function mutate(key: string, action: (signal: AbortSignal) => Promise<void>, confirmed?: () => void) {
    if (disposed || !userId) return Promise.reject(new Error('로그인 후 다시 시도해주세요.'));
    const pending = mutations.get(key);
    if (pending) return pending;
    const controller = new AbortController();
    controllers.add(controller);
    const started = lifetime;
    const operation = (async () => {
      await action(controller.signal);
      if (disposed || lifetime !== started) return;
      // Invalidate any pre-mutation snapshot, even if its transport ignores abort.
      ++generation; loadController?.abort();
      confirmed?.();
      publish({ revision: state.revision + 1 });
      await refresh();
    })().finally(() => { controllers.delete(controller); if (mutations.get(key) === operation) mutations.delete(key); });
    mutations.set(key, operation);
    return operation;
  }
  function deactivate() {
    active = false;
    if (timer !== undefined) timers.cancel(timer);
    timer = undefined;
    unwatch?.(); unwatch = null;
    ++generation; loadController?.abort();
    publish({ refreshing: false });
  }
  return {
    getSnapshot: () => state,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    refresh,
    resume() { disposed = false; },
    sendRequest(targetId: string) { return mutate(`send:${targetId}`, signal => service.sendRequest(targetId, signal)); },
    acceptRequest(requestId: string) {
      return mutate(`accept:${requestId}`, signal => service.acceptRequest(requestId, signal), () => {
        publish({ notices: state.notices.map(notice => notice.id === requestId ? { ...notice, status: 'accepted' } : notice) });
      });
    },
    setActive(value: boolean) {
      if (disposed || !userId || active === value) return;
      if (!value) { deactivate(); return; }
      active = true;
      void refresh();
      // Polling is retained even if publication/subscription is unavailable.
      timer = timers.every(() => { void refresh(); }, 15000);
      try { unwatch = service.watch(userId, () => { if (active) void refresh(); }); } catch { /* polling remains active */ }
    },
    dispose() {
      disposed = true; ++lifetime; deactivate();
      controllers.forEach(controller => controller.abort()); controllers.clear();
      mutations.clear();
      listeners.clear();
      state = { friends: [], notices: [], ready: !userId, refreshing: false, error: '', revision: 0 };
    },
  };
}
