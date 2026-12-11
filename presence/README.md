# Stern-To presence

The Worker serves `/active` to `https://fourstripes.github.io`. A GET
returns the current count, and a text/plain POST refreshes a playing
tab using its 32-character lowercase hexadecimal session ID. Both
return a JSON object with an integer `active` count.

D1 stores the session ID and its latest timestamp. A session stops
counting 65 seconds after its last heartbeat. Heartbeats clean up
expired rows, and the scheduled Worker also cleans up every minute.
The game sends a heartbeat every 20 seconds during visible play.

Run the offline endpoint and D1-shaped SQLite tests from the repository root:

```sh
node --test tests/presence*.test.mjs
```

## Dashboard setup

1. Create the D1 database `stern-to-presence` and run the contents of
   [schema.sql](schema.sql) in its SQL console.
2. Run `SELECT name FROM sqlite_master WHERE name IN ('sessions', 'sessions_last_seen');`.
   Verify both names appear.
3. Bind this database to the Worker as `PRESENCE_DB`. Set the Worker's
   cron schedule to `* * * * *` for scheduled cleanup.
4. Set the `stern-to-presence` meta tag in `index.html` to the deployed
   Worker URL with `/active` appended.

For Wrangler deployment, the D1 binding is configured in
`presence/wrangler.jsonc`. Initialize the remote schema before
deploying.

```sh
npx wrangler d1 execute stern-to-presence --remote --file presence/schema.sql --config presence/wrangler.jsonc
npx wrangler deploy --config presence/wrangler.jsonc
```

## Shared harbour

The HarbourRoom Durable Object serves WebSocket upgrades on `/harbour-v1`
from the production game origin. It relays the active yacht preset, in-game
position in metres and heading. Connections are anonymous and their positions
expire on disconnect or after 4.5 seconds without an update. This service
makes no changes to the existing D1 player count.

The configured Wrangler deployment creates the HarbourRoom binding and SQLite
migration. Once the endpoint has been tested between two clients, enable the
browser client by setting a `stern-to-shared-harbour` meta tag in
`index.html` to the Worker origin.
