# ADR-0011: MCP as a third entrypoint — `serveStdio` + stateless `createMcpHandler`

- **Status:** accepted
- **Date:** 2026-12-11
- **Block:** 2

## Context

I want an AI client (Claude Code) to answer questions about my ledger ("what is my cash balance?") through MCP. The MCP server must reuse the domain services (`AccountService`, `TransactionService`) with all their rules (ownership filter, money as strings, date offsets), not call the HTTP API.

Two transports are needed:

- **stdio** for local use: the client starts the process and talks over stdin/stdout.
- **Streamable HTTP** for remote use (`/mcp`), later behind a tunnel and in k3s with more than one replica.

Constraints:

- SDK v2 (`@modelcontextprotocol/server` 2.4, `@modelcontextprotocol/node` 2.1). It serves spec 2026-07-28 (per-request envelope) and can still serve 2025-era clients.
- All tools are read-only, one round trip each. No tool needs state between requests.
- The user must come only from the auth context (PAT on stdio, Entra token on HTTP), never from tool input.

## Decision

The MCP server is a **third entrypoint** of the same codebase (`mcp.ts` for stdio, `mcp-http.ts` for HTTP, next to `main.ts` and the worker). Tools call domain services directly.

There is **one factory** that registers every tool, and both transports use it:

- `makeMcpServerFactory(services, resolveUserId)` returns `(ctx) => createMCPServer(resolveUserId(ctx), services)`.
- **stdio:** `serveStdio(factory)`, with `resolveUserId = () => userId`. The PAT is resolved once at startup.
- **HTTP:** `createMcpHandler(factory)`, wrapped with `toNodeHandler` and mounted in a Nest controller (`@All('mcp')`, `@Res()`, `req.body` passed as `parsedBody`). The handler is built **once**, and a **fresh `McpServer` is built per request**. `resolveUserId` reads `ctx.authInfo.extra.userId`, set by the guard (ADR-0012). If it's missing, the factory throws. It never falls back to a default user.

**Legacy clients:** keep `legacy: 'stateless'` (the SDK default). A 2025-era request is answered by a fresh server per request, and GET/DELETE get `405`. Switch to `'reject'` once the clients I use speak 2026-07-28.

## Alternatives considered

| Option                                                | Why not                                                                                                                          |
| ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `server.connect(new StdioServerTransport())` on stdio | SDK v1 style: skips the era negotiation that `serveStdio` does, so a 2026-07-28 client can't be served                           |
| A stdio transport inside the HTTP controller          | Talks to the process's stdin/stdout, not to the HTTP request; doesn't work at all                                                |
| One shared `McpServer` for all HTTP requests          | Server would carry one user's identity across requests; tools capture `userId` at registration time                              |
| Sessionful Streamable HTTP (session id + event store) | Needs sticky routing or a shared store across k3s replicas; read-only single-call tools gain nothing from sessions               |
| MCP tools calling my own HTTP API                     | Duplicate auth, an extra network hop, and the HTTP layer is not the domain; domain services already enforce the rules            |
| `legacy: 'reject'` now                                | Would cut off clients that haven't moved to 2026-07-28 yet; the stateless legacy path keeps no state either, so it costs nothing |

## Consequences

- Any replica can answer any request, so the service scales horizontally with no session store.
- Tools are written once; stdio and HTTP differ only in **where the user id comes from**.
- A new server per request means tool registration runs per request. That's cheap for three tools; watch it if the tool count grows.
- Write tools that need user confirmation (elicitation, SDK v2 `inputRequired`) will need a fresh look at state before they're added.
- `McpModule` imports the domain modules, which also declare REST controllers, so the `mcp-http` app currently serves the REST routes too (guarded by `JwtAuthGuard`, but unintended surface). Tracked in PROGRESS: split service modules from HTTP modules.
- Nest's JSON body parser reads the request stream before the SDK does, so the controller must pass `req.body` as `parsedBody`. Without `@Res()`, Nest would write a second response.

## What I learned / where I got burned

_Draft from the implementation session. Rewrite it in your own words._

- My first controller called `server.connect(new StdioServerTransport())` inside an HTTP route. A transport is _how bytes move_, not an adapter you can drop anywhere.
- "Factory" = a recipe the SDK calls; I hand it over, I don't call it. The closure captures the services once, and `ctx` arrives per request.
- A floating promise (`nodeHandler(...)` without `await`) compiles fine but bypasses Nest's error handling.
- Declaring an imported module's services in `providers` again creates a second instance.
