# Progress

Updated: 2026-11-26

## Now

**Block 1 — Domain core and transactions** (in progress)

**Next action:** CRUD for accounts (cash only for manual creation, archive instead of delete, foreign account → 404).

> Keep this section current. "Next action" must be one concrete first step, not "continue block 1".

## Overview

| Block | Topic                               | Status         |
| ----- | ----------------------------------- | -------------- |
| 0     | Foundation                          | ✅ Done        |
| 1     | Domain core and transactions        | 🟡 In progress |
| 2     | MCP server (stdio → HTTP + OAuth)   | ⬜             |
| 3     | Monobank sync (synchronous)         | ⬜             |
| 4     | RabbitMQ: backfill, webhook, outbox | ⬜             |
| 5     | Binance Excel/CSV import            | ⬜             |
| 6     | Categorization and transfers        | ⬜             |
| 7     | Reports and Redis                   | ⬜             |
| 8     | Docker, Kubernetes, deploy          | ⬜             |
| 9     | E2E, Vue, polish                    | ⬜             |

Dates are a guide, not a deadline: a block is closed only when it's fully done.

---

## Block 0 — Foundation ✅

- [x] GitHub repo, README, BACKLOG, `docs/decisions/` with ADR template
- [x] NestJS skeleton: strict TS, ESLint + Prettier, `src/modules/*`
- [x] `docker-compose.yml`: Postgres, Redis, RabbitMQ (management UI)
- [x] `ConfigModule` with env validation + `.env.example`
- [x] TypeORM: connection, first migration, run / revert
- [x] Health checks (`@nestjs/terminus`): db, redis, rabbitmq
- [x] Swagger: `/docs`, `/docs-json`, CLI plugin, disabled in production
- [x] Global `ValidationPipe`, unified error format, structured logs
- [x] Jest: scripts `test`, `test:int`, `test:e2e`
- [x] GitHub Actions: lint + unit on every PR, `main` protected

ADR: module structure and configuration → [ ] written

## Block 1 — Domain core and transactions 🟡

- [x] Entities: `User`, `Account`, `Category`, `Transaction`
- [x] `Money` value object
  - [x] Amount columns `numeric` without precision/scale
  - [x] `currencies` table + seed migration + FKs
  - [x] `CurrencyRegistry` (incl. Mono ISO numeric codes)
  - [x] Validation: format, known currency, decimals ≤ `max_scale`
  - [x] Unit tests
- [x] Authentication: login + tokens, global guard, closed by default
- [x] CRUD accounts and manual cash transactions: DTOs, pagination, filters
- [x] Repository pattern: domain services don't use TypeORM directly
- [x] Balance = sum of transactions; save + balance update in one DB transaction
- [x] Transfer between own cash accounts: two records, one DB transaction, rollback on error
- [x] Optimistic locking (`@VersionColumn`) on `Account`
- [ ] Integration tests with Testcontainers: rollback, version conflict, 20 parallel requests
- [x] Seed script with fake demo data (`npm run seed -w server`, user `demo@myledger.local`)
- [ ] _Nice to have, low priority, doesn't block the block:_ practise `vi.spyOn` with unit tests (plus `restoreMocks: true` in vitest config)
  - `AuthService` with a real `JwtService`: spy on `signAsync` and check the refresh payload and `expiresIn: '7d'`; try spying on `argon2.hash` to see why ESM needs `vi.mock`
  - `CurrencyRegistry`: `subtract()` calls `money()` twice; `onModuleInit()` calls `reload()`
  - `CatchEverythingFilter`: `logger.error` is called only for status ≥ 500
  - `RedisHealthService`: `ping` rejects → `down` (`new Redis({ lazyConnect: true })`)

Done when: a broken rollback is caught by a test; 20 parallel updates of one account give the correct balance.

ADR: money storage; optimistic vs pessimistic locking; authentication approach → [ ] written

## Block 2 — MCP server ⬜

Goal: Claude Code can query my ledger (fake seed data) through my own MCP server: first locally over stdio, then remotely over Streamable HTTP with OAuth 2.1. Read-only.

Zone: **Learning**. Claude explains and reviews, I write the code.

Depends on: Block 1 seed script with fake demo data.

### Theory first

- [x] Read the MCP spec (modelcontextprotocol.io): lifecycle (initialize → capabilities → operation → shutdown), JSON-RPC 2.0 messages, tools vs resources vs prompts, stdio vs Streamable HTTP. Write a note in my own words in the ADR
- [x] Read the MCP authorization spec: the MCP server is an OAuth 2.1 **resource server**; protected resource metadata (RFC 9728), authorization server metadata (RFC 8414), dynamic client registration (RFC 7591), PKCE, the `resource` parameter (RFC 8707), token audience checks

### Phase A — local, stdio

- [x] Third entrypoint `mcp` from the same codebase (next to `api` and `worker`), official TypeScript SDK `@modelcontextprotocol/sdk`. It calls domain services and repositories, never controllers or HTTP
- [x] stdio rule: stdout carries only protocol messages; logs go to stderr
- [x] Personal access token (PAT): CLI command creates it for a user, the token is shown once, only a hash is stored; revocable; `last_used_at`
- [x] The MCP process reads the PAT from env (MCP client config), resolves it to a user at startup and refuses to start on an invalid or revoked token. The token is never logged
- [x] Tools (read-only):
  - `list_accounts`: balance as a string + currency; archived accounts excluded by default
  - `list_transactions`: filter by account, `from` / `to` as ISO-8601 moments **with offset**, half-open `[from, to)`, on `operation_date`; pagination with a max page size
  - `get_account_balance`: one account's balance, computed by the server
- [x] Tool input schemas reuse the same validation rules as the HTTP list DTOs (no second, weaker set of rules)
- [x] No `userId` in any tool input; another user's account → "not found", same as 404 in the API
- [x] Tool errors: validation problems are returned as tool errors the model can read and fix (e.g. "date needs an offset"), not as protocol crashes
- [+-] Tool names, descriptions and schemas are written as API design: the model reads them to decide what to call
- [+-] Register with Claude Code (`claude mcp add`), ask about the seed data; inspect traffic with the MCP Inspector
- [-] Tests: tools against a real DB (Testcontainers) through an in-memory MCP client; user A's PAT never sees user B's data; a bare date is rejected; archived account excluded

### Phase B — remote, Streamable HTTP + own OAuth 2.1 authorization server

- [ ] Streamable HTTP transport for the MCP server (single endpoint, e.g. `/mcp`), **stateless**: no `Mcp-Session-Id`; a new server + transport per request, user resolved from the access token on every request
  - Why: read-only, single-round-trip tools need no sampling, elicitation or stream resumption; stateless scales across replicas (k3s) without sticky sessions or a shared session store
  - Revisit when write tools need user confirmation through elicitation (which needs sessions)
- [ ] Minimal OAuth 2.1 authorization server in NestJS: authorization server metadata, dynamic client registration, `/authorize` (login + consent) with authorization code + PKCE (S256 only), `/token` (code exchange, refresh with rotation), redirect URI exact match
- [ ] MCP server as a resource server: protected resource metadata endpoint; `401` with `WWW-Authenticate` pointing to it; validate signature, expiry, issuer and **audience** (token issued for this MCP server only, no token passthrough)
- [ ] Scopes: at least `ledger:read`; write scopes do not exist yet
- [ ] OAuth codes and tokens are stored hashed, short-lived, never logged
- [ ] Origin header check on the HTTP endpoint (DNS rebinding); bind to localhost in dev
- [ ] Test locally through a tunnel (public HTTPS URL to my machine) with Claude Code as the client
- [ ] Tests: full flow code + PKCE → token → tool call; wrong audience → 401; expired token → 401; reused authorization code → rejected; foreign user's data still not visible

Done when: Claude Code answers "what is my cash balance?" and "show my last 10 transactions" from seed data over stdio; a test proves user A's token can never read user B's data; a bare date like `2026-11-01` is rejected with a readable error; the same questions work over remote HTTP after the OAuth flow.

ADR: MCP as a third entrypoint and tool design; MCP auth (PAT for stdio, own OAuth 2.1 AS for remote, why not token passthrough); data policy (fake data only until a new ADR) → [ ] written

## Block 3 — Monobank sync, synchronous ⬜

Goal: transactions from my Mono cards for the last month arrive with one command, without duplicates. Synchronous first, to understand the API; queues come in block 4.

- [ ] Get a personal token at api.monobank.ua; read the official docs (amount format, statement fields, limits)
- [ ] Token storage: AES-256-GCM encryption, key from env; token never in logs (masking in the logger)
- [ ] `MonobankClient` HTTP client (separate module) + handling of `429` and timeouts
- [ ] `client-info` → create / update MONO accounts
- [ ] `statement` for the last 31 days → mapping to the domain `Transaction` (anti-corruption layer: Mono types never leave the module)
- [ ] `UNIQUE(source, external_id)` + `INSERT … ON CONFLICT DO NOTHING`: a repeated sync creates no duplicates; balance updated **only** for rows actually inserted
- [ ] Rate limit 1 request / 60 s: simple in-memory guard for now (Redis in block 7)
- [ ] Unit tests for the mapping on recorded fixture responses; the HTTP client is mocked, the real API is never called in tests
- [ ] Endpoint `POST /sync/monobank` (temporary, manual trigger)
- [ ] Compare my calculated balance with the balance Mono reports

Done when: two syncs in a row give the same number of transactions; the token can't be found with grep in logs or the DB.

ADR: anti-corruption layer for external APIs; how secrets are stored → [ ] written

## Block 4 — RabbitMQ: backfill, webhook, outbox ⬜

Goal: a year of Mono history loads in the background; new transactions arrive by webhook; no event is lost even when the broker is down.

- [ ] Theory before code: exchange / queue / routing key / binding, ack / nack, prefetch — a note in my own words in the ADR
- [ ] Separate `worker` process from the same codebase (second entrypoint, `@nestjs/microservices` or amqplib)
- [ ] Backfill: `POST /sync/monobank/backfill` splits a year into 31-day chunks → one message per chunk
- [ ] Consumer: `prefetch = 1`, ack only after the DB transaction commits
- [ ] `429` → delayed retry (TTL queue or dead-letter exchange), after N attempts → DLQ
- [ ] Webhook `POST /webhooks/monobank`: respond 200 fast, process asynchronously; inbox table against duplicates
- [ ] Webhook verification: check Mono docs for a signature; otherwise a secret in the URL, and treat the payload as a hint to sync
- [ ] Local webhook testing through a tunnel (public HTTPS URL to my machine)
- [ ] Transactional outbox: `TransactionCreated` written to `outbox_event` in the same DB transaction; a relay publishes to RabbitMQ and sets `published_at`
- [ ] Integration tests with Testcontainers: RabbitMQ + Postgres, consumer killed mid-processing, message ends up in DLQ

Done when: `docker compose kill worker` during backfill → after restart everything is loaded without duplicates; `docker compose stop rabbitmq` → the API keeps working, events are published once the broker is back.

ADR: why outbox instead of "save to DB, then publish"; retry and DLQ strategy → [ ] written

## Block 5 — Binance Excel/CSV import ⬜

Goal: an uploaded Binance file is processed in the background; re-importing the same or overlapping file creates no duplicates; errors are visible per row.

- [ ] Export my real Binance files (only the types I use), study the columns; **anonymized** copies → `test/fixtures/`
- [ ] `POST /imports` (multipart) → store the file, `ImportJob(PENDING)`, respond `202 + jobId`; message to the `imports` queue
- [ ] Streaming read: `exceljs` WorkbookReader for .xlsx, a stream parser for .csv, unpacking .zip
- [ ] One parser per file type (Strategy): detect the type by column headers
- [ ] Row validation → `ImportError(row, message)`; invalid rows don't stop the import
- [ ] Write in chunks of 500 rows, each chunk = one DB transaction
- [ ] Deduplication: hash of the row's key fields as `external_id` → the same `UNIQUE` as block 3
- [ ] Crypto amounts stored in the original asset; reports show a separate block in USDT
- [ ] `GET /imports/:id` (status for polling), `GET /imports/:id/errors.xlsx` (error file via `exceljs`)
- [ ] Tests: every fixture file; a broken file → `FAILED` + DLQ; re-import → 0 new rows

Done when: importing two files with overlapping periods gives the correct number of operations; the error file opens in Excel and shows the row number and reason.

ADR: streaming vs loading the whole file; deduplication strategy → [ ] written

## Block 6 — Categorization and transfers ⬜

Goal: every transaction gets a category automatically; a Mono → Binance transfer is not counted as spending.

- [ ] Category list + mapping of merchant category codes (MCC, check Mono docs) to my categories
- [ ] User rules: "description contains Silpo → Groceries", rule priority
- [ ] Rule engine (Strategy / Chain of Responsibility): user rule → MCC → uncategorized
- [ ] Categorization as a consumer of `TransactionCreated` from block 4 (not inside the import code)
- [ ] Rule change → background re-categorization in batches, each batch one DB transaction
- [ ] Manual category choice has priority and is never overwritten by rules
- [ ] Decide: transfer pair as pointers on both rows vs a separate `transfers` table → ADR
- [ ] Transfer matching: outgoing on one account + incoming on another, amount within tolerance, time difference ≤ N hours
- [ ] Mark the pair as `TRANSFER` atomically for both records; manual unlinking
- [ ] Unit tests for the rule engine and matching on edge cases (two similar amounts on one day, fees)

Done when: after import ≥ 90% of my transactions have a category without manual work; a transfer to Binance doesn't appear in spending.

ADR: transfer matching algorithm and its limits; transfer pair model → [ ] written

## Block 7 — Reports and Redis ⬜

Goal: monthly reports come from cache, are fresh after every new transaction, and export to Excel.

- [ ] Reports "spending per category per month" and "income / expenses per month": SQL aggregations, `EXPLAIN ANALYZE`, needed indexes
- [ ] Crypto as a separate block: balances per asset in USDT, no conversion to UAH
- [ ] Async Excel export: job to the queue → file → `GET /reports/:id/file`
- [ ] Redis cache-aside for reports, key = user + period
- [ ] Invalidation: a `TransactionCreated` consumer deletes the cache of the affected month (a date change affects **two** months)
- [ ] Cache stampede protection (lock on recompute, or short TTL + jitter)
- [ ] Monobank rate limiter moves from memory to Redis (correct with two workers)
- [ ] Redis down → API answers from the DB (graceful degradation), with a test
- [ ] MCP report tool (e.g. `spending_by_category` for a month), reusing the report service and its cache

Done when: the second report request doesn't hit Postgres (visible in `redis-cli MONITOR`); a new transaction changes the report immediately; `docker compose stop redis` doesn't break the API.

ADR: what to cache and how to invalidate; why the rate limiter is in Redis → [ ] written

## Block 8 — Docker, Kubernetes, deploy ⬜

Goal: MyLedger runs on a public HTTPS URL; every merge to `main` deploys automatically.

- [ ] Multi-stage Dockerfile for api, worker and mcp, non-root user, build for amd64 + arm64 (`docker buildx`), push to GHCR
- [ ] Disable Husky in the production build (devDependencies aren't installed there)
- [ ] k3d locally: Deployments for api and worker, Services, ConfigMap, Secrets; Redis and RabbitMQ in the cluster
- [ ] Liveness (`/health/live`) and readiness (`/health/ready`) probes; resource requests / limits
- [ ] Kustomize: `base` + overlays `local` and `prod`
- [ ] Migrations in prod: run as a step before deploy (e.g. a Kubernetes Job), compiled `.js` paths
- [ ] Auth in production: refresh token store in the DB (check "The store contract" / "Production checklist" in the NestJS auth docs)
- [ ] Oracle Cloud Always Free: ARM VM, k3s, firewall; prod Postgres on Neon free (`DATABASE_URL` in a Secret)
- [ ] Terraform for the Oracle resources (VM, network), state not in git
- [ ] Ingress (Traefik in k3s) + TLS certificate; Mono webhook pointed at the prod URL
- [ ] Remote MCP server + OAuth authorization server from Block 2 on the prod URL (Deployment, Ingress route, signing key in a Secret)
- [ ] GitHub Actions CD: tests → build → push → `kubectl apply` / rollout; secrets only in GitHub Secrets
- [ ] Checks: `kubectl delete pod` → recovers; rolling update without failed requests; rollback via `git revert`

Done when: a broken test in a PR → nothing deployed; a green merge → new version in prod without manual steps.

ADR: why k3s on Oracle + Neon; how secrets work in CI and the cluster → [ ] written

## Block 9 — E2E, Vue, polish ⬜

Goal: minimal UI, e2e tests for key flows, a README that lets a stranger run the project in under 15 minutes.

- [ ] E2E (supertest) on the golden path: account → Mono sync (mocked) → Binance import → categories → report → Excel
- [ ] Decide where the Vue client stores tokens (access token in memory; refresh token location is the trade-off) → ADR
- [ ] Vue 3 pages: "Accounts", "Transactions" (filters, category change), "Import" (upload + status polling), "Monthly report"
- [ ] `docs/ui-guidelines.md` + design tokens (expense / income / transfer colours)
- [ ] Swagger: descriptions and examples for every endpoint, shared error schema
- [ ] README: what it is, architecture diagram, how to run locally, how to check each technology
- [ ] Run the whole verification checklist from scratch on a clean machine
- [ ] Demo on fake data: a 30–60 s video (parallel requests, killed worker, Redis hit)
- [ ] Re-read all ADRs, add "what I'd do differently"

Done when: someone without context runs the project from the README in under 15 minutes.

ADR: MVP retrospective — what I learned, where I was wrong → [ ] written
