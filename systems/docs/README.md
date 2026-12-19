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
- When publishing a business change, commit the change and its outbox entry
  together. Consumers must tolerate redelivery.
- In the domain's contract catalog, `asyncapi.yaml` maps each NATS subject to
  `schemas/<CloudEvent type>.schema.json`. Each schema describes the complete
  message. Put a matching example in `examples/<CloudEvent type>.json`.
- Give each snapshot contract a fixed `<domain>.snapshot.<resource>.vN` subject
  and each fact a `<domain>.event.<resource>.<action>.vN` subject. Put the
  resource ID and revision in the snapshot payload.
- Snapshot producers start each resource at `data.version = 1`. When a mutation
  changes its exported state, explicitly increment the revision once and enqueue
  the full snapshot in the same transaction. Retries and re-exports of unchanged
  state keep the same revision.
- Snapshot consumers insert a missing projection. For an existing projection of
  the same resource, update only when the incoming revision is greater. Enforce
  that comparison in the database write and acknowledge the message after
  commit.
- Version each message independently. Identity's v1 schemas reject extra fields
  in both `data` and the CloudEvents envelope. Adding a field, changing a fixed
  value such as `source`, or changing a field's meaning requires a new wire type
  and NATS subject. Values such as event `id`, occurrence `time`, and snapshot
  revision can vary within one wire version. CloudEvents `specversion`
  identifies the envelope standard.

## Examples

- A caller who belongs only to account A cannot read account B's records, even
  with a known record ID.
- An API-only domain keeps its package and reusable manifests in its system.
  Each cluster chooses whether to install it.
- Account creation succeeds while the relay is stopped. The event and membership
  snapshot wait in the outbox.
- A new membership field requires a new wire version. Publish both
  `identity.snapshot.membership.v1` and `identity.snapshot.membership.v2`. Each
  consumer processes one version. Retire v1 after its last consumer migrates.

The [account creation walkthrough](examples/account-creation.md) follows a
shipped behavior. The
[farm UAV scenario](examples/automated-farm.md#uav-example) illustrates how a
product could use Identity's proposed machine principals and account
membership.

## References

- [Identity source packages and manifests](../identity/)
- [Membership snapshot v1 schema][membership]
- [Install a workload](../../clusters/docs/README.md)

[membership]:
  ../identity/contracts/schemas/identity.membership.snapshot.v1.schema.json
