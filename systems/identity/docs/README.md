# Identity

One installation serves one application. Its web systems share a sign-in on
one host. Each system owns its pages, application state and business rules.
Every server and script on that host is trusted. Paths do not isolate cookies
or scripts. A separate installation needs its own origins and database.

## Sign in

1. Link to `/identity/signup` or `/identity/login` on the web host.
   [Identity Web](../web/src/app.ts) requests options from the API and sets
   an HttpOnly challenge cookie for the browser session. The browser uses
   [WebAuthn](../web/src/public/passkeys.ts) with a discoverable passkey.
2. Web checks the POST origin and pairs the challenge from its HttpOnly cookie
   with the credential JSON. The [API](../api/src/routes/v1/passkeys/routes.mjs)
   checks the challenge in the credential against that value. PostgreSQL
   enforces the two-minute expiry. The API consumes a matching challenge
   once, even if verification fails. It checks the relying party, origin
   and user verification.
3. Registration commits the principal, passkey, session and two outbox messages
   together. Login commits the counter update and new session together.
   If the registration response is lost, try logging in with the saved passkey.
4. The API returns `session_token` and `expires_in` to Web. Web sets the
   host-only `__Host-session` cookie with `Path=/`, `Secure`, `HttpOnly` and
   `SameSite=Lax`. Local HTTP uses `session` without `Secure`. Only a hash of
   the random session token is stored in Postgres.

## Call an API

All routes below are relative to `/identity/v1` on the API host.
[OpenAPI](../api/src/app.mjs) is served at `/identity/v1/docs/`.

| Method | Path | Input |
| --- | --- | --- |
| POST | `/passkeys/registration/options` | No body |
| POST | `/passkeys/registration` | `challenge` from options and `credential` from WebAuthn creation |
| POST | `/passkeys/authentication/options` | No body |
| POST | `/passkeys/authentication` | `challenge` from options and `credential` from WebAuthn sign-in |
| DELETE | `/session` | Opaque session bearer |
| GET | `/accounts` | Opaque session bearer |
| POST | `/accounts` | Opaque session bearer and `{"name":"Example"}` |

A web loader or action reads the session cookie on the server. Send
`Authorization: Bearer <session_token>` to the intended API over a protected
connection. Keep the token out of JavaScript, URLs and logs. Check the
browser origin on state-changing requests. Never automatically repeat an
account creation after a timeout.

PostgreSQL sets the session expiry at issuance, currently one hour later.
Every session check enforces that deadline independently of database cleanup.
The API returns the lifetime in seconds for the browser cookie.

The Web logout form posts to `/identity/logout`. Like account creation, it
checks that the session is still the one that opened the page. An old tab
gets 409 if someone else has since signed in. Web revokes the current
session through `DELETE /identity/v1/session` (204), clears the cookies
and redirects to login (303). Other sessions remain active. A request
already admitted can still finish.

## Protect a domain API

Apply the `identity` middleware to both internal and external protected
routes using the [platform routing instructions](../../platform/docs/README.md#calling-domain-apis-from-web).

1. The [local](../../platform/traefik/kustomize/overlays/local/middlewares.yaml)
   and [production](../../platform/traefik/kustomize/overlays/production/middlewares.yaml) Traefik overlays
   strip caller-supplied `X-Principal-Id` on every route through the gateway.
2. For protected routes Traefik sends the bearer to
   [`GET /session/check`](../api/src/routes/v1/sessions/routes.mjs)
   over the cluster Service. A live session returns 204 with `X-Principal-Id`.
   A missing or invalid bearer returns 401. Dependency failures block access
   with a server error. Keep this endpoint off public routes.
3. Traefik forwards the principal ID to the domain API, removes Authorization
   and Cookie, and marks the response `no-store`. The domain must reject a
   missing or invalid principal and authorize the operation locally.

Only accept that header on a protected path from the trusted gateway.
Restrict ingress to Traefik with an enforced NetworkPolicy and secure the
workload connections. A client able to reach the API directly can forge a
header. [Web loaders and actions use the internal gateway](../../platform/docs/README.md#calling-domain-apis-from-web).

Identity Web calls Identity API directly. Identity checks session tokens itself,
including on account reads and writes. Keep its routes outside the chain so
passkey sign-in stays public and logout can receive the original bearer.

## Accounts

Registration leaves the account list empty. Creating an account at
`/identity/accounts` commits the account, membership, `account.owner` role,
account creation event and membership snapshot together. Domains can use
the snapshots to maintain local membership data for authorization.

## Message contracts

Identity validates messages with Ajv before writing them to the outbox.
Consumers can use a JSON Schema validator in their own language.

- [Catalog and replay instructions](../contracts/asyncapi.yaml)
- [Example messages](../contracts/examples/)

To publish, bump `version` in `contracts/package.json` and `info.version` in the
catalog together. Merging the manifest change to `master` publishes the package
tarball under `identity-contracts/v<version>`. Consumers pin that release asset.

## References

- [Run and test Identity locally](run-locally.md)
- [Development and release criteria](development-and-release.md)
- [Same-domain browser sessions, RFC 10017 §7.1](https://www.rfc-editor.org/rfc/rfc10017.html#section-7.1)
- [WebAuthn ceremonies](https://www.w3.org/TR/webauthn-3/#sctn-rp-operations)
- [Traefik ForwardAuth](https://doc.traefik.io/traefik/v3.8/reference/routing-configuration/http/middlewares/forwardauth/)
- [Session timeout guidance, NIST SP 800-63B-4](https://pages.nist.gov/800-63-4/sp800-63b/aal/)
