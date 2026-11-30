# Account creation

**Rule.** Creating an account gives its creator the owner role. Identity publishes that decision for other systems.

| Step | Observable result |
| --- | --- |
| A signed-in principal creates an account | Identity commits the account, membership, owner role, and one `identity.snapshot.membership.v1` outbox row together. A rollback leaves none of them. |
| The relay publishes the snapshot | JetStream acknowledges publication before the relay removes the row. |
| A product receives a duplicate or older membership snapshot | Keep the stored roles and revision. |
| A principal requests an account-owned resource | The product checks its membership projection for the principal and the resource’s account, then checks whether the projected roles permit the operation. A missing membership denies access. |

Follow the [account transaction](../../identity/api/src/services/accounts/create.mjs), [message examples](../../identity/contracts/examples/), and [relay](../../platform/outbox-relay/src/relay.mjs).
