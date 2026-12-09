import { ActiveSessions, handlePresence } from './protocol.js';

export default {
  fetch(request, env) {
    return handlePresence(request, env);
  },

  scheduled(_controller, env, ctx) {
    ctx.waitUntil(new ActiveSessions(env.PRESENCE_DB).cleanup());
  }
};
