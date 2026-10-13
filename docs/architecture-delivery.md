# Local Gateway, Web and client delivery

This is a local candidate distribution, not a public release. Run `pnpm build:delivery` from the repository. It prints a new `artifacts/architecture-delivery-*` directory containing `gateway`, `web`, `client`, `connector` and a SHA256 manifest. No existing delivery is overwritten. `pnpm test:delivery` actually copies these directories outside the checkout and runs a synthetic source plus a second-origin browser. `gateway` includes runtime JS, schemas, inventory, native SQLite and required native-loader dependencies; it needs only compatible Node, not tsx, a source checkout or the build cwd. Native binary ABI/OS/CPU must match the manifest.

Run gateway-only from any cwd:

```sh
OCTO_SOURCE_TOKEN='<distinct strong local source secret>' \
OCTO_OWNER_TOKEN='<distinct strong local owner secret>' \
OCTO_DB_PATH='/absolute/private/state.sqlite' \
OCTO_EVENT_LOG='/absolute/private/events.jsonl' \
OCTO_SESSION_SCAN=false \
OCTO_WEB_ORIGINS='https://your-static-web.example' \
node /absolute/delivery/gateway/start.mjs
```

Choose private runtime paths and actual strong distinct secrets; the example placeholders are not credentials. The launcher does not read `.env` or change HOME. The independent launcher defaults session scanning off. Session scanning must be explicitly configured for the intended host; synthetic validation disables it. The old `pnpm start` retains same-origin static hosting. Set `OCTO_SERVE_WEB=false` for API-only mode through the existing launcher. `OCTO_WEB_ORIGINS` accepts exact HTTPS origins or loopback HTTP development origins only; there is no wildcard or cookie credential mode. Reverse proxies must preserve the actual public Host and TLS scheme; do not disable Origin checks to repair proxy configuration.

For local static development, run `ANYVIA_GATEWAY_ORIGIN=http://127.0.0.1:<gateway-port> PORT=<static-port> node /absolute/delivery/web/serve.mjs` and allow that exact static origin on the gateway. The provided development server binds loopback. For production static hosting, inject a public `<meta name="anyvia-gateway" content="https://gateway.example">` into the HTML; never inject owner/source/callback secrets. TLS remains the hosting operator's responsibility; no deployment is included.

The default `/` page is device-only. `/owner` is the explicit management entry and alone reads the owner session credential. Prefer separate trusted admin and device hosting origins to isolate browser storage; paths on one origin are not an XSS security boundary. The TS SDK cannot call owner or source APIs. Device pairing and authorization remain server-authoritative; changing a Web URL cannot grant access. The Mac notification tool remains a trusted-host component requiring a shared callback secret, and is not included as a device-only independent app.

The Web task panel selects an already bound, authorized native session, submits a stable request ID, shows this device's queue/receipt, and queries again after refresh or reconnect. A lost HTTP receipt never creates another request ID automatically. Full cross-device conversation sharing remains an optional separate grant decision. The existing reply-to-test-inbox feature is not Agent approval.

Rollback: stop the unique gateway worker; back up the entire SQLite DB using the existing `pnpm backup` workflow plus its JSONL and matching configuration. Keep `attention_intents`, the current `agent_attention_*` tables and all queued/unknown input rows. The current worker adopts legacy pending intents while preserving their Activity/event references; sending/uncertain delivery is not replayed. Old code may read the DB but does not recover new pending intents; retain them and restore a compatible worker to drain. Do not downgrade by deleting the table or replaying uncertain external notifications. JSONL reconciles from SQLite; it is not the primary commit authority. Upgrade tests use temporary old databases only.

Legacy attention delivery states describe an attempt: sending/uncertain remains uncertain on migration; completed maps to published. The current AgentAttention outbox retries pending publication with the same durable Activity/event (at-least-once); published means the publication callback returned, not that every channel was delivered. Per-device/push/ntfy delivery records retain channel-specific status. Failures of local SQLite creation roll back Activity, event and intent linkage together.

Keep old artifacts, dependency notices and ignored backups. Local build manifests mark dirty source and unsigned local gateway/Web output; they do not certify product signing, installation, actual Agent operations, physical devices, remote CI or sustained use. Product source/consumer modes are indexed in the development guide and canonical platform matrix.
