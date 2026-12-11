import { ActiveSessions, handlePresence } from './protocol.js';
import { HARBOUR_PATH } from '../src/shared-harbour-protocol.js';
import { handleHarbourUpgrade } from './harbour-room.js';
export { HarbourRoom } from './harbour-room.js';

export default {
  fetch(request, env) {
    if (new URL(request.url).pathname === HARBOUR_PATH) return handleHarbourUpgrade(request, env);
    return handlePresence(request, env);
  },

  scheduled(_controller, env, ctx) {
    ctx.waitUntil(new ActiveSessions(env.PRESENCE_DB).cleanup());
  }
};
