# Security review for the release candidate

This review covers the single-owner, self-hosted application, not an installed production environment. An application audit does not guarantee security.

| Area | Finding / control |
|---|---|
| Secret files in source | Ignored and checked by the release privacy scanner; no Git history bundled. |
| Client-side keys | No credential in the browser bundle; secrets bound to the Worker. |
| Database row permissions | D1 is bound server-side; this is a single-owner app rather than Supabase/PostgreSQL multi-tenant RLS. Reassess isolation before adding users. |
| Authorization | Each data, import, restore and write endpoint requires a server-verified session. |
| Rate limiting | Atomic D1 limits for login, per source and total. Raw IP is not retained. Additional edge protection is recommended. |
| SQL injection | Values are bound parameters; dynamic table and column names are selected from server allowlists. |
| Input validation | Bounded JSON, UTF-8 validation, value schemas and allowed fields; import limits and transactional restore. |
| HTML / XSS | React escapes record text; CSP and no raw HTML rendering. CSV formula injection is escaped. |
| Credential storage | Fresh setup generates a 256-bit random access token and stores only its verifier and independent signing secret. Legacy binding is for migration. Do not use a human-chosen password with this verifier. |
| Browser token storage | HttpOnly, SameSite=Strict cookie; Secure on HTTPS, no localStorage credentials. |
| Admin access | One owner only; user data and administration require authentication. |
| CORS / CSRF | No wildcard CORS; origin checked for writes, cross-site requests rejected. |
| Email verification | No registration or email-based authentication; use an outer access provider and MFA before production use. |
| Predictable IDs | New CRUD IDs use UUIDs; NML content-derived IDs are intentionally repeatable for idempotent import, never used as an authorization control. |
| Overposting | Explicit field allowlists and rejected unknown fields; server controls IDs and accounting fields. |
| Webhook verification | No webhooks in this application. Any future webhook must verify signatures and replay protections. |
| Error disclosure | Generic server errors; no stack traces returned to clients. |
| Dependency maintenance | npm lockfile, CI audit, weekly Dependabot updates, and patched WebSocket dependency. |
| Credential breach checking | No external breach API: the setup generates independent random access tokens; an existing reused password should be replaced. |
| File validation | NML and JSON type/extension, content, encoding, size and schema checks; original uploads are not remotely hosted. No general-purpose antivirus is provided. |

## Before live deployment

Apply migrations to an isolated local database first. Back up any existing instance; apply the login limit migration before deploying the Worker. Use HTTPS, a separate production database, independently generated secrets, and Cloudflare Access or comparable perimeter access with MFA. Enable security alerts and review the public profile and repository before any publication. Do not put real events, contact details, exports, credentials or logs in Git or issue attachments.
