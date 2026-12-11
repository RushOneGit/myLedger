# ADR-0012: MCP auth — PAT on stdio, Microsoft Entra ID for remote HTTP

- **Status:** accepted
- **Date:** 2026-12-11
- **Block:** 2

## Context

Each MCP request must act as exactly one local user, and that user must come from a credential, never from tool input (domain rule). The two transports have different trust models:

- **stdio:** the client starts the process on my machine. There's no HTTP and no browser login.
- **Streamable HTTP:** a remote client calls `/mcp` over the network. The MCP spec expects OAuth 2.1, with the MCP server as a **resource server** that advertises its authorization server (RFC 9728).

Constraints:

- I don't want to build and run my own OAuth authorization server (login UI, consent, code and refresh storage, key rotation).
- Tokens must be checked for **audience**, so a token issued for another API is never accepted (no token passthrough).
- Emails can change and be reassigned, so they can't be the identity key.

## Decision

**stdio: personal access token (PAT).** It's created by a CLI command, shown once and stored hashed, and it's revocable. The process reads it from env, resolves it to a user at startup, and refuses to start if it's invalid. It's never logged.

**HTTP: Microsoft Entra ID is the authorization server; the MCP server only verifies.**

- One app registration (single tenant) for the MCP server: Application ID URI `api://<client-id>`, one exposed scope `ledger.read` (consent: admins and users), and manifest `requestedAccessTokenVersion: 2`.
- v2 tokens give `iss = https://login.microsoftonline.com/<tenant-id>/v2.0` and `aud = <client-id>` (a GUID). The audience comes from the scope, since Entra v2 ignores the RFC 8707 `resource` parameter.
- **Verification** (`EntraTokenVerifier`, implements the SDK's `OAuthTokenVerifier`) uses `jose`: `createRemoteJWKSet` (built once, caches the keys, refetches on an unknown `kid`) and `jwtVerify` with a fixed `issuer` and `audience`, `algorithms: ['RS256']` and `requiredClaims: ['exp']`. It requires `scp` (a delegated token with a user), plus `oid`, `tid` and `azp`. Any failure becomes one generic `invalid_token`.
- **Guard** (`EntraAuthGuard` on the MCP controller) calls the SDK's `verifyBearerToken` with `requiredScopes: ['ledger.read']`, then maps **`oid` + `tid` → local user** (`users.entra_oid`, `users.entra_tid`, unique together). An unknown identity gets `401`. It sets `req.auth`, which `toNodeHandler` forwards as `ctx.authInfo`. Failures are translated from the SDK's `bearerAuthChallengeResponse` (status, body, `WWW-Authenticate`) into a Nest `HttpException`.
- **Discovery:** an unguarded `GET /.well-known/oauth-protected-resource/mcp` lists `resource`, `authorization_servers` (the Entra v2 issuer), `scopes_supported` (`api://<client-id>/ledger.read`) and `bearer_methods_supported: ['header']`. The URL comes from `MCP_RESOURCE_URL`, and the 401 challenge points to it.
- **Linking is explicit:** an Entra identity is linked to an existing local user by hand or with a script. There's no auto-provisioning.
- I store no remote tokens (Entra issues and refreshes them), and no bearer token is logged.
- Entra has no dynamic client registration, so an MCP client must be **pre-registered** (a second, public-client app with PKCE). For testing I pre-authorized the Azure CLI as a client.

## Alternatives considered

| Option                                                 | Why not                                                                                                                                     |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| My own OAuth authorization server                      | A lot of security-critical code (login, consent, code and token storage, key rotation) for a learning project; Entra already does this well |
| PAT over HTTP too                                      | No standard way for MCP clients to discover or obtain it; a long-lived secret on the network; no consent or expiry                          |
| Map the user by `email` / `preferred_username`         | They can change or be reassigned; `oid` + `tid` is stable and unique                                                                        |
| Auto-provision a local user on the first valid token   | Every identity in the tenant would become a ledger user                                                                                     |
| v1 tokens (the default)                                | Different `iss` (`sts.windows.net`) and `aud` (`api://…`); the guard checks one exact issuer and audience, so pick one version on purpose   |
| SDK `expectedResource` for the audience                | It compares against a URL; the v2 `aud` is a GUID, so the audience is checked in `jwtVerify` instead                                        |
| Substring check on `scp`                               | `includes('ledger.read')` would also accept `ledger.readall`; scopes are split on spaces and matched exactly                                |
| Forward the client's token to other APIs (passthrough) | Breaks the audience boundary; the token is only valid for this server                                                                       |

## Consequences

- No passwords or refresh tokens to protect for remote access; Entra handles MFA, consent and revocation.
- The guard is the security boundary: the SDK handler never reads `Authorization`.
- Shared config: `ENTRA_TENANT_ID`, `ENTRA_CLIENT_ID` and `MCP_RESOURCE_URL` are required by the shared Joi schema, so every entrypoint needs them.
- A new user needs an explicit link step before remote access works.
- Remote access depends on Entra being reachable (the JWKS fetch). Keys are cached, so a short outage only affects tokens signed with keys not seen yet.
- Still open: a pre-registered client for Claude Code, an `Origin` check (DNS rebinding) and tightening CORS (currently any origin, exposing `WWW-Authenticate`), tests with locally signed tokens, a CLI command for linking, and an end-to-end test through a tunnel.

## What I learned / where I got burned

_Draft from the implementation session. Rewrite it in your own words._

- Public vs private key: Entra signs, I only verify. `AUTH_SECRET` (HS256) works for my own API because the signer and verifier are the same app; it can't work across organisations. Pinning RS256 blocks the "public key used as an HMAC secret" attack.
- `scp` vs `roles`: no `scp` means an app-only token with no user, so there's nothing to map.
- `aud` is the client ID GUID only after switching the manifest to v2; the `api://` URI is what clients _request_.
- A Nest guard can't return a web `Response`. Set the header on Express's `res` and throw an `HttpException` with the SDK's status and body.
- `jose` checks `exp` only if it's present, so it has to be made required.
