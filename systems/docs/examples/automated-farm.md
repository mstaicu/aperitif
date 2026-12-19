# Automated farm

Status: Illustrative. No Farm implementation exists.

Farm owns fields, vehicles, missions, observations, assignments, and product
permissions. It projects `identity.snapshot.membership.v1` for both people and
machines. A machine is the authenticated principal. A vehicle is a Farm
resource. Machines call the Farm API. NATS stays inside the platform.

```text
POST  /farm/v1/accounts/{account_id}/fields
POST  /farm/v1/accounts/{account_id}/vehicles
POST  /farm/v1/accounts/{account_id}/missions
GET   /farm/v1/accounts/{account_id}/missions?status=assigned
PATCH /farm/v1/accounts/{account_id}/missions/{mission_id}
POST  /farm/v1/accounts/{account_id}/missions/{mission_id}/observations
```

Farm uses the authenticated principal to check which missions the machine
can access. A machine may act only on its assigned mission.

Build only after Identity supports machine credentials. Do not add remote
vehicle control, physical safety, compliance, payments, plan gates, or
product-specific human roles without a product requirement.

## UAV example

1. The farm owner adds the survey UAV's [machine principal](../../identity/docs/machines.md)
   to the farm's account and assigns its roles.
2. Farm records the vehicle and assigns a field-survey mission to that machine.
3. The UAV authenticates as itself when calling the Farm API.
4. Farm checks the authenticated principal's account membership and the
   mission assignment. The UAV can upload observations for its assigned mission.
   Farm denies an upload for another machine's mission, even within the same
   account.
