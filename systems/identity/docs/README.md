# Identity

Identity authenticates a principal and records their account memberships. The UI exercises the API.

## Rules

- Registration commits the principal, first passkey and their two outbox messages together.
- Authentication verifies a passkey and identifies its principal. Registration and authentication each require a fresh, single-use challenge.
- After either operation succeeds, Identity starts a session in a separate step. Session changes stay private to Identity.
- A live session can mint an access token for up to five minutes, bounded by session expiry. Logout revokes that session. Identity checks the live session when accepting its access tokens.
- Account creation is explicit. The creator becomes an `account.owner` in the same transaction. The account list shows only the caller's memberships.
- Account creation publishes an event with the account ID, creator’s principal ID, and creation time. It also publishes a membership snapshot with the owner’s roles. Each product authorizes operations against its local membership projection.

## Examples

| When | Expected result |
| --- | --- |
| A new user completes registration and lists accounts | The list is empty. After creating their first account, they see it with the owner role. |
| Registration commits but starting the session fails | The user can sign in with the saved passkey. The principal and credential are registered only once. |
| A user signs in on two devices and logs out on one | Identity rejects the revoked session's credentials. The other session can still mint access tokens. |

**Open question.** Must the first product reject an issued access token immediately after logout? A product checking only signature and expiry may accept it until it expires.

## Message contracts

Identity validates messages with Ajv before writing them to the outbox. Consumers can use a JSON Schema validator in their own language. [Catalog and replay instructions](../contracts/asyncapi.yaml) · [Example messages](../contracts/examples/)

To publish, bump `version` in `contracts/package.json` and `info.version` in the catalog together. Merging the manifest change to `master` publishes the package tarball under `identity-contracts/v<version>`. Consumers pin that release asset.

## Proposed

- The OIDC provider will use `principals.id` as `sub` and store its state in [`oidc_artifacts`](../migrations/sql/V001__init.sql). Remove the current `sessions` table when the session-token endpoints retire.
- Each web client starts its own application session after a successful OIDC callback. If the callback fails after Identity signs the user in, the client can retry authorization using the existing Identity session.
- Machines use [OAuth 2.0 client credentials](machines.md) and the same `account_memberships` as people. [Farm UAV example](../../docs/examples/automated-farm.md#uav-example)
- Isolated development and promotion of tested releases. [Acceptance criteria](development-and-release.md)

## References

- [HTTP routes and generated OpenAPI](../api/src/routes/v1/index.mjs) · [Session verification](../api/src/services/sessions/authenticate.mjs) · [Account creation and listing](../api/src/services/accounts/)
- [Browser scenarios](../ui/test/e2e/identity.spec.mjs)
- [Run and test Identity locally](run-locally.md)
