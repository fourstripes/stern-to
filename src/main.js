const app = document.getElementById('app');
const status = document.getElementById('startup');
const title = document.getElementById('startupTitle');
const message = document.getElementById('startupMessage');
const retry = document.getElementById('startupRetry');
const playerBadge = document.getElementById('activePlayers');
const playerCount = document.getElementById('activePlayersCount');
let presence = null, gameActive = false;

function activityChanged(active) {
  gameActive = !!active;
  presence?.setActive(gameActive);
  if (!gameActive) updatePresence({ status: 'offline', count: null });
}

function updatePresence({ status, count }) {
  const live = gameActive && status === 'online' && Number.isSafeInteger(count);
  playerCount.textContent = live ? String(count) : '—';
  playerBadge.dataset.state = live ? 'online' : gameActive ? status : 'idle';
  const label = live
    ? `${count} ${count === 1 ? 'player' : 'players'} playing across Stern-To, including you`
    : !gameActive ? 'Active players: resume playing to connect'
    : status === 'connecting' ? 'Active players: connecting'
    : 'Active player count temporarily offline; reconnecting';
  playerBadge.setAttribute('aria-label', label);
  playerBadge.title = label;
}

async function startPresence() {
  // Preview games must never join the public count. Presence failure cannot block play.
  if (location.origin !== 'https://fourstripes.github.io' ||
      !/^\/stern-to\/(?:index\.html)?$/.test(location.pathname)) return;
  try {
    const [{ createPresenceClient }, { PRESENCE_URL }] = await Promise.all([
      import('./presence.js?v=20261209-presence'),
      import('./presence-config.js?v=20261209-presence')
    ]);
    if (!PRESENCE_URL) return;
    presence = createPresenceClient({ url: PRESENCE_URL, onChange: updatePresence });
    playerBadge.hidden = false;
    presence.setActive(gameActive);
  } catch {
    playerBadge.hidden = true;
  }
}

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
  activityChanged(false);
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
void startPresence();

try {
  const { startGame } = await import('./game.js?v=20261209-presence');
  startGame({
    loadGowModel: async () => (await import('./gow-preview.js?v=20261208-gow-mast-scale')).loadGowPreview(),
    onReady: ready,
    onActivityChange: activityChanged,
    onError: failed,
    onContextLost: () => {
      activityChanged(false);
      showStatus(
        'Graphics interrupted',
        'The game is paused while graphics recover. Reload if this message remains.',
        true
      );
    },
    onContextRestored: ready
  });
} catch (error) {
  failed(error);
}
