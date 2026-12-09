# Stern-To presence

A small Cloudflare Worker and one Durable Object count active anonymous game sessions. The browser game remains on GitHub Pages. This service does not run boat physics or record play history.

## Protocol

Connect using:

```text
wss://<worker-host>/v1/presence?client=<UUID-v4>
```

The game shares one anonymous UUID across its tabs. Every socket starts inactive. A visible, unpaused game sends the following immediately after connection and every 20 seconds:

```json
{"v":1,"type":"presence","active":true}
```

On pause, menu entry, page hiding or departure, send `active:false` and close. Departure messages are best effort: the server expires silent sockets after 60 seconds using a Durable Object alarm. A closed socket is removed immediately when its close event arrives.

The server broadcasts a changed count and replies to valid heartbeats with:

```json
{"v":1,"type":"count","count":3,"updatedAt":1800000000000}
```

The count includes the requesting active session. Multiple active tabs with the same UUID count once. A false or closed tab cannot remove another active tab. These are anonymous browser identities, not verified unique people across devices.

`GET /v1/count` returns the same snapshot without joining. `GET /health` returns service/version health without creating a room connection. HTTP responses are not cached. No endpoint increments the separate cumulative games-played counter.

## Runtime and limits

The room name is fixed at `stern-to:global:v1`; callers cannot select arbitrary rooms. A later version can add an explicit room/mode protocol and boat snapshots without changing the game's hosting.

The Worker accepts WebSocket upgrades only from `https://fourstripes.github.io`, using an exact Origin check. Read-only requests without Origin are allowed for deployment verification. An Origin check controls browser access; it is not player authentication.

Socket metadata is stored in hibernation attachments, so counts survive a Durable Object hibernation cycle. It contains only the anonymous UUID, active state, last heartbeat and burst-limit metadata. No IP address, name, location or historical player record is stored by application code. Worker observability logging is disabled.

Limits bound accidental connection or message storms:

- 256 sockets in the room and four sockets per anonymous browser ID.
- 256 bytes per text message, an exact versioned message shape and no binary messages.
- 12 messages per socket in a 10-second window.
- Silent active and inactive sockets expire after 60 seconds.

The count is derived from live attachments rather than an increment/decrement total. Alarms and reads discard stale records even if a phone disappears without sending a close event. Invalid clients are closed individually; remaining players continue receiving updates.

## Local verification

Run the repository's tests, including the presence Worker tests:

```sh
npm test
```

The Node test harness replaces Cloudflare runtime primitives only. It covers routing, separate players, duplicate tabs, pause/reconnect, expiry, hibernation, malformed messages, rate limits and dropped sends. A local Wrangler smoke test additionally exercises the actual HTTP upgrade and WebSocket transport:

```sh
npx wrangler dev --config workers/presence/wrangler.jsonc
```

Use a WebSocket client that sends the configured Origin header. If testing a browser served at localhost, override `ALLOWED_ORIGIN` for the local process rather than adding localhost to production configuration. Local game pages should use the local Worker endpoint and must not join the production count.

## Deployment

Authenticate Wrangler to the intended Cloudflare account, then deploy this isolated Worker:

```sh
npx wrangler deploy --config workers/presence/wrangler.jsonc
```

The config creates one SQLite-backed Durable Object namespace through the `v1` migration. It does not change an account plan, a DNS record or the game's GitHub Pages deployment. Do not reuse or rewrite a migration tag after it has deployed.

Set the game's presence endpoint to the deployed Worker's `wss://…/v1/presence` URL only after verifying `/health`, `/v1/count` and a separate local transport test. There are no Cloudflare API tokens or account secrets in browser code or committed configuration.

If the service is unavailable, the game should display a connection/unavailable state rather than a made-up zero, and continue its local simulation normally. Disable the client endpoint to roll back presence without changing the cumulative games counter.

## References

- [Cloudflare WebSocket hibernation and attachments](https://developers.cloudflare.com/durable-objects/best-practices/websockets/)
- [Durable Object alarms](https://developers.cloudflare.com/durable-objects/api/alarms/)
- [Durable Object state and socket lifecycle](https://developers.cloudflare.com/durable-objects/api/state/)
