const POLL_INTERVAL = 20_000;
const REQUEST_TIMEOUT = 8_000;

export function createPlayerPresence({ endpoint, onCount, fetcher = fetch }) {
  let mode = 'idle';
  let session;
  let timer;
  let pending;

  function newSession() {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
  }

  async function poll() {
    const controller = new AbortController();
    pending = controller;
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT);
    const playing = mode === 'playing';
    try {
      const response = await fetcher(endpoint, {
        method: playing ? 'POST' : 'GET',
        body: playing ? (session ??= newSession()) : undefined,
        signal: controller.signal,
        cache: 'no-store',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
      });
      if (!response.ok) throw new Error('Presence request failed');
      const { active } = await response.json();
      if (!Number.isSafeInteger(active) || active < 0) throw new Error('Invalid presence count');
      if (pending === controller && mode === 'menu') onCount(active);
    } catch {
      if (pending === controller && mode === 'menu') onCount(null);
    } finally {
      clearTimeout(timeout);
      if (pending === controller) {
        pending = undefined;
        timer = setTimeout(poll, POLL_INTERVAL);
      }
    }
  }

  return {
    setMode(next) {
      if (mode === next) return;
      mode = next;
      clearTimeout(timer);
      const previous = pending;
      pending = undefined;
      previous?.abort();
      if (mode !== 'idle') void poll();
    },
  };
}
