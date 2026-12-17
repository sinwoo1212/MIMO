import type { Coordinates } from './nearby.ts';

type Position = { coords: Coordinates & { accuracy?: number | null }; timestamp: number };
type Subscription = { remove(): void };
export type PositionApi = {
  Accuracy: { Balanced: number; High: number };
  getLastKnownPositionAsync(options: { maxAge: number; requiredAccuracy: number }): Promise<Position | null>;
  watchPositionAsync(options: { accuracy: number; mayShowUserSettingsDialog: boolean; timeInterval: number; distanceInterval: number },
    callback: (position: Position) => void, onError?: (message: string) => void): Promise<Subscription>;
};

const recentAge = 60_000;
const maxAccuracy = 1_000;
function valid(position: Position | null | undefined, now = Date.now()) {
  if (!position) return false;
  const { latitude, longitude, accuracy } = position.coords;
  return Number.isFinite(latitude) && Math.abs(latitude) <= 90
    && Number.isFinite(longitude) && Math.abs(longitude) <= 180
    && Number.isFinite(position.timestamp) && position.timestamp <= now + 5_000
    && now - position.timestamp <= recentAge
    && typeof accuracy === 'number' && accuracy >= 0 && accuracy <= maxAccuracy;
}

/** Read one foreground fix, then immediately remove the native subscription.
 * Android emulators often deliver injected GPS fixes only to high-accuracy requests.
 * Never fabricate a position or use an old/low-accuracy last-known location.
 */
export function readCurrentPosition(api: PositionApi, signal: AbortSignal, android = false, timeoutMs = 25_000): Promise<Position> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) { reject(new Error('Location cancelled')); return; }
    let settled = false;
    let subscription: Subscription | undefined;
    let fallback: Position | undefined;
    let failure: Error | undefined;
    const finish = (position?: Position, error?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
      subscription?.remove();
      if (position) resolve(position);
      else reject(error ?? new Error('Location timeout'));
    };
    const abort = () => finish(undefined, new Error('Location cancelled'));
    const timer = setTimeout(() => {
      if (fallback && valid(fallback)) finish(fallback);
      else finish(undefined, failure ?? new Error('Location timeout'));
    }, timeoutMs);
    signal.addEventListener('abort', abort, { once: true });

    // A recent last-known fix is a fallback, not a substitute for a new GPS fix.
    void api.getLastKnownPositionAsync({ maxAge: recentAge, requiredAccuracy: maxAccuracy })
      .then(position => { if (!settled && position && valid(position)) fallback = position; })
      .catch(() => undefined);

    void api.watchPositionAsync({
      accuracy: android ? api.Accuracy.High : api.Accuracy.Balanced,
      mayShowUserSettingsDialog: false,
      timeInterval: 1000,
      distanceInterval: 0,
    }, position => {
      if (valid(position)) finish(position);
    }, () => { failure = new Error('Location unavailable'); })
      .then(value => {
        if (settled) value.remove();
        else subscription = value;
      })
      .catch(() => { failure = new Error('Location unavailable'); });
  });
}
