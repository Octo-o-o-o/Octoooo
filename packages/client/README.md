# @anyvia/client

Device-only client and atomic full-sync cache. Build with `pnpm --filter @anyvia/client build`; typecheck with `pnpm --filter @anyvia/client typecheck`. The package has no DOM, storage, owner credential, SQLite or Gateway dependency. Inject `fetch` when needed. The caller owns credential persistence and must call `bind(null)` on revocation.

`SyncCache` is a full-replica cache, not the page-only or projection client. It commits a complete snapshot atomically and invalidates on inconsistent generations. Requests with side effects are never automatically retried. This private local candidate does not yet promise validation for every HTTP response shape; see the foundation execution record for the remaining SDK migration.

Use package exports, never repository `src` paths. Public redistribution rights remain pending; see `docs/license-candidate.md` in the source distribution.
