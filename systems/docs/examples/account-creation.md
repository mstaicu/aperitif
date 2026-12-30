# Account creation

**Rule.** Creating an account gives its creator the owner role. Identity publishes that decision for other systems.

| Step | Observable result |
| --- | --- |
| A signed-in principal creates an account | Identity commits `identity.event.account.created.v1` and `identity.snapshot.membership.v1` to the outbox in the same transaction as the account, membership, and owner role. A rollback leaves none of them. |
| The relay publishes either message | JetStream acknowledges publication before the relay removes that row. |
| Analytics receives the account-created event twice | Count the creation once using the CloudEvent source and ID. |
| A product receives a duplicate or older membership snapshot | Keep the stored roles and revision. |
| A product uses a membership projection to authorize an account-owned resource | It checks the caller's membership and roles for the resource's account. A missing membership denies access. |

Follow the [account transaction](../../identity/api/src/services/accounts/create.mjs),
the [account creation](../../identity/contracts/schemas/identity.event.account.created.v1.schema.json)
and [membership snapshot](../../identity/contracts/schemas/identity.snapshot.membership.v1.schema.json)
examples, and the [relay](../../platform/outbox-relay/src/relay.mjs).
