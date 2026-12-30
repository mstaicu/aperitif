# Systems

Each business system owns a capability from its data to its release. Platform
supplies shared infrastructure.

## Rules

- A system owns its data, migrations, public contracts, and deployment. Other
  systems use its API or published messages.
- Each product serves its web app at `/{domain}` on the app host and its public
  API at `/{domain}/v{version}` on the API host. Use ordinary links between
  systems. Each web app handles navigation within its path.
- Identity Web serves passkey sign-in under `/identity` on the app host.
  Web systems share the [Identity session](../identity/docs/README.md) and
  manage their own application state.
- Identity establishes who the caller is and publishes account memberships and
  roles. Each product decides who can perform each operation. A product that
  needs membership data can maintain a local projection from Identity snapshots.
- Scope customer-owned records and actions to the account. A caller from another
  account must be unable to read or change them.
- Add a package, worker, broker, or contract when a use case needs it. A domain
  can start with one API and its deployment.

## Message contracts

- Publish a fact or snapshot when another system needs it. Keep internal
  operations within the owning system. Each team chooses its language and
  framework.
- Use the CloudEvent `type` as the NATS subject. Name facts
  `<domain>.event.<resource>.<action>.vN` and snapshots
  `<domain>.snapshot.<resource>.vN`.
- Keep the domain's AsyncAPI catalog at `systems/<domain>/contracts/asyncapi.yaml`.
  Reference `schemas/<type>.schema.json` relative to the catalog. Each standalone
  JSON Schema Draft 7 file describes the whole structured CloudEvent and
  includes at least one message in `examples`.
- Commit a published change and its outbox entry together. Retries preserve
  the message identity `(source, id)` and content. Consumers must tolerate
  duplicate deliveries and any arrival order, even for messages committed
  together.
- A snapshot contains the full exported state of the resource identified by
  `data.id`. Start `data.version` at 1 and increment it once per change to
  that state. Retries and re-exports of unchanged state keep the same revision.
  For each resource, the highest revision wins.
- Version each message independently of the catalog's `info.version`.
  A change that breaks existing readers or changes a field's meaning requires
  a new CloudEvent type and NATS subject. CloudEvents `specversion` identifies
  the envelope standard.

## Examples

- A caller who belongs only to account A cannot read account B's records, even
  with a known record ID.
- An API-only domain keeps its package and reusable manifests in its system.
  Each cluster chooses whether to install it.
- Account creation succeeds while the relay is stopped. The account-created
  event and membership snapshot wait in the outbox. Either can arrive first.

The [account creation walkthrough](examples/account-creation.md) follows a
shipped behavior. The
[farm UAV scenario](examples/automated-farm.md#uav-example) illustrates how a
product could use Identity's proposed machine principals and account
membership.

## Migrating a snapshot contract

Identity's v1 schemas reject undeclared fields in both `data` and the CloudEvents
envelope. Adding a field to the membership snapshot requires a new wire version.
The existing `IDENTITY_SNAPSHOTS` stream covers both subjects. Check that it
has room for both versions and the full re-export before starting.

While both versions are in use, publish only changes that both can represent.
For example, migrate all consumers that rely on membership for access before
enabling removal. A v1 snapshot with no roles still represents a membership.

1. Publish the v2 contract. Update every producer to enqueue both
   `identity.snapshot.membership.v1` and `identity.snapshot.membership.v2`
   for each change in the same transaction. Use a distinct CloudEvent ID
   for each message and the same membership ID and revision for both.
2. Once all writers publish both versions, re-export every membership as v2,
   including unchanged ones. Keep its current `data.id` and `data.version`.
   Give each new message a fresh CloudEvent ID. A delivery retry keeps that ID.
3. Each consumer builds a separate projection with `DeliverAll` filtered to
   `identity.snapshot.membership.v2`. Apply only newer revisions per membership
   so a delayed re-export cannot overwrite a concurrent change. Keep serving
   v1 until the re-export is delivered and the v2 projection is complete and
   caught up.
4. Switch each consumer independently. Retire v1 after the last consumer
   has switched.

## References

- [Identity source packages and manifests](../identity/)
- [Membership snapshot v1 schema][membership]
- [Install a workload](../../clusters/docs/README.md)

[membership]:
  ../identity/contracts/schemas/identity.snapshot.membership.v1.schema.json
