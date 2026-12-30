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
3. Registration commits the principal, passkey and session together.
   Login commits the counter update and new session together.
   Both operations stay within Identity.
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
account creation event and membership snapshot together. The event's
`data.principal_id` records who created the account. Each domain determines
current access from the latest membership state and its own policies.

### Membership removal (proposal)

Identity does not yet support removal. Removing a membership must revoke
access granted through it. A membership with no roles still exists.

Consumers must preserve removals when rebuilding their projections. For
example, once a consumer processes removal at revision 2, replaying an
owner snapshot from revision 1 must never restore access.

Before implementation, decide how to represent removal, whether a returning
member keeps the same membership ID and which previous roles, if any, carry
over.

## Message contracts

Identity publishes account creation and membership snapshots under the
[domain contract rules](../../docs/README.md#message-contracts). The API
validates each message before writing it to the outbox. Consumers can use a
Draft 7 validator in their own language with `date-time` validation enabled.

- [AsyncAPI catalog](../contracts/asyncapi.yaml)
- [Account creation schema and example](../contracts/schemas/identity.event.account.created.v1.schema.json)
- [Membership snapshot schema and example](../contracts/schemas/identity.snapshot.membership.v1.schema.json)

### Rebuild a membership projection

JetStream can replay only retained messages. A complete rebuild requires
the latest snapshot for every membership. If any are missing, have Identity
re-export them before relying on the projection.

1. Create a JetStream consumer on `IDENTITY_SNAPSHOTS` with `DeliverAll`
   and filter for `identity.snapshot.membership.v1`.
2. Insert missing memberships by `data.id`. In the database write, replace
   an existing membership only if the incoming `data.version` is higher.
3. Acknowledge each message after the transaction commits.

## References

- [Run and test Identity locally](run-locally.md)
- [Publish Identity contracts](development-and-release.md#publish-identity-contracts)
- [Development and release criteria](development-and-release.md)
- [Same-domain browser sessions, RFC 10017 §7.1](https://www.rfc-editor.org/rfc/rfc10017.html#section-7.1)
- [WebAuthn ceremonies](https://www.w3.org/TR/webauthn-3/#sctn-rp-operations)
- [Traefik ForwardAuth](https://doc.traefik.io/traefik/v3.8/reference/routing-configuration/http/middlewares/forwardauth/)
- [Session timeout guidance, NIST SP 800-63B-4](https://pages.nist.gov/800-63-4/sp800-63b/aal/)
