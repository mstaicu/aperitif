# Machines

Status: Proposed. Owner: Identity.

A machine is a non-human principal. Its machine ID is its `principals.id`.
Identity exchanges a machine credential for a five-minute access token with
that ID as `sub`.

An account owner adds the machine's principal to `account_memberships` and
assigns roles through `account_membership_roles`, just as for a person.
Identity publishes the same [membership snapshot](../contracts/schemas/identity.membership.snapshot.v1.schema.json)
on `identity.snapshot.membership.v1`. Each product decides what the machine can do.

```text
POST   /v1/machines
DELETE /v1/machines/{machine_id}
POST   /v1/machines/{machine_id}/credentials
GET    /v1/machines/{machine_id}/credentials
DELETE /v1/machines/{machine_id}/credentials/{credential_id}

POST /oauth/token
Authorization: Basic base64(<machine_id>:<credential_secret>)
grant_type=client_credentials
```

Create a random 32-byte secret, return it once with `Cache-Control: no-store`,
and store only its SHA-256 hash. Credentials expire and revoke independently.
Machine revocation blocks new tokens; issued tokens expire normally. A
replacement credential may exist before the old one is revoked.

This is a narrow Client Credentials exchange. It does not require browser OAuth,
OIDC, PKCE, refresh tokens, or machine lifecycle events.

Start with a shared secret. Move to `private_key_jwt`, mTLS, or hardware-backed
keys only when device compromise and the operating cost justify it.
