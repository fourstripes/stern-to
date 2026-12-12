const app = document.getElementById('app');
const status = document.getElementById('startup');
const title = document.getElementById('startupTitle');
const message = document.getElementById('startupMessage');
const retry = document.getElementById('startupRetry');

function showStatus(heading, detail, canRetry = false) {
  app.inert = true;
  app.setAttribute('aria-busy', 'true');
  title.textContent = heading;
  message.textContent = detail;
  retry.hidden = !canRetry;
  status.hidden = false;
  status.setAttribute('role', canRetry ? 'alert' : 'status');
  if (canRetry) retry.focus();
}

function ready() {
  app.inert = false;
  app.removeAttribute('aria-busy');
  status.hidden = true;
}

function failed(error) {
  console.error('Stern-To could not start or continue:', error);
  const graphics = /webgl|context|graphics|shader/i.test(String(error?.message || error));
  showStatus(
    graphics ? '3D graphics unavailable' : 'The game could not load',
    graphics
      ? 'Stern-To needs WebGL 2. Check that graphics acceleration is enabled, or try a current browser on another device.'
      : 'Check your connection and reload the game. Your saved preferences will be kept.',
    true
  );
}

retry.addEventListener('click', () => location.reload());

let presence;
let sharedHarbour;
let loadingHarbour;
let harbourRequest = 0;
let presenceMode = 'idle';
const presenceEndpoint = document.querySelector('meta[name="stern-to-presence"]')?.content;
const sharedHarbourEndpoint = document.querySelector('meta[name="stern-to-shared-harbour"]')?.content;
async function claimYacht(ship, getPose, onPeers, onLost) {
  const request = ++harbourRequest;
  try {
    loadingHarbour ??= import('./shared-harbour-client.js?v=20261211-14').then(({ createSharedHarbourClient }) => {
      sharedHarbour = createSharedHarbourClient({ endpoint: sharedHarbourEndpoint, getPose, onPeers, onLost });
      return sharedHarbour;
    });
    const client = await loadingHarbour;
    if (request === harbourRequest && !document.hidden) return client.start(ship);
  } catch {
    loadingHarbour = undefined;
  }
  return 'unavailable';
}
if (presenceEndpoint && location.origin === 'https://fourstripes.github.io' &&
    /^\/stern-to\/(?:index\.html)?$/.test(location.pathname)) {
  const badge = document.getElementById('activePlayers');
  const value = document.getElementById('activePlayersValue');
  value.textContent = 'Checking…';
  badge.hidden = false;
  import('./presence.js?v=20261209-active-players').then(({ createPlayerPresence }) => {
    presence = createPlayerPresence({
      endpoint: presenceEndpoint,
      onCount(active) {
        const count = active === null ? 'Unavailable' : active.toLocaleString('en-AU');
        if (value.textContent !== count) value.textContent = count;
        badge.hidden = false;
      },
    });
    presence.setMode(presenceMode);
  }).catch(() => { value.textContent = 'Unavailable'; });
}

try {
  const { startGame } = await import('./game.js?v=20261212-fort-lauderdale-docks');
  startGame({
    loadGowModel: async () => (await import('./gow-preview.js?v=20261212-perf')).loadGowPreview(),
    loadZiggyModel: async () => (await import('./ziggy-model.js?v=20261212-perf')).loadZiggyModel(),
    loadLuminanceModel: async () => (await import('./luminance-model.js?v=20261212-perf')).loadLuminanceModel(),
    onPresenceMode(mode) {
      presenceMode = mode;
      presence?.setMode(mode);
    },
    claimSharedYacht: sharedHarbourEndpoint ? claimYacht : undefined,
    onSharedHarbourMode(active) {
      if (active) return;
      harbourRequest++;
      sharedHarbour?.stop();
    },
    onReady: ready,
    onError: failed,
    onContextLost: () => showStatus(
      'Graphics interrupted',
      'The game is paused while graphics recover. Reload if this message remains.',
      true
    ),
    onContextRestored: ready
  });
} catch (error) {
  failed(error);
}
