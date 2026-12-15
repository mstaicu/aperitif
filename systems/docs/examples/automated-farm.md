# Automated farm

Status: Illustrative. No Farm implementation exists.

Farm owns fields, vehicles, missions, observations, assignments, and product
permissions. It projects `identity.snapshot.membership.v1` for both people
and machines. A machine is the authenticated principal. A vehicle is a Farm
resource. Machines call the Farm API. NATS stays inside the platform.

```text
POST  /v1/accounts/{account_id}/fields
POST  /v1/accounts/{account_id}/vehicles
POST  /v1/accounts/{account_id}/missions
GET   /v1/accounts/{account_id}/missions?status=assigned
PATCH /v1/accounts/{account_id}/missions/{mission_id}
POST  /v1/accounts/{account_id}/missions/{mission_id}/observations
```

Derive the machine ID from the access token; never accept an arbitrary machine
ID. A machine may act only on its assigned mission. Use `If-Match` for mission
changes and an `Idempotency-Key` for retried observation uploads. Store media in
object storage; Farm stores metadata and relationships.

Build only after Identity supports machine credentials. Do not add remote
vehicle control, physical safety, compliance, payments, plan gates, or
product-specific human roles without a product requirement.

## UAV example

1. The farm owner [registers a machine](../../identity/docs/machines.md) for a survey UAV, provisions its credential, and adds its principal to the farm's account through `account_memberships`.
2. Farm records the vehicle and assigns a field-survey mission to that machine.
3. The UAV exchanges its credential at Identity's proposed `POST /oauth/token` using the OAuth 2.0 `client_credentials` grant. It presents the resulting access token to the Farm API.
4. Farm uses the verified token's `sub` to check account membership and the mission assignment. The UAV can upload observations for its assigned mission. Farm denies an upload for another machine's mission, even within the same account.
