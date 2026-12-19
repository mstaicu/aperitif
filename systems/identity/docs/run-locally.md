# Run Identity locally

Run from the repository root in the intended disposable context. Check
`kubectl config current-context` first. On macOS, `brew bundle` installs the
[CLI tools](../../../Brewfile).

## Start Identity API and Identity Web

```sh
make -C systems/identity up
(cd systems/identity && skaffold dev -m identity-api,identity-web)
```

`up` starts Postgres and runs Flyway with the SQL in your checkout. Rerun it for
new migrations. If an already applied migration changed, start with a fresh
database. Ctrl-C ends the dev loop. `make -C systems/identity down` deletes the
Identity namespace and its local database. [Makefile](../Makefile) ·
[Skaffold modules](../skaffold.yaml)

To run a component directly after `up`, run `skaffold dev` from
`systems/identity/api/` or `systems/identity/web/`. Skaffold resolves the
component's paths from that directory.

## Local ingress

[Install Traefik](../../platform/docs/README.md#install-traefik) for gateway access.
Traefik routes `/identity` to Web on `http://tma.localhost` and to the API on
`http://api.tma.localhost`. Current Chromium treats these loopback names as
secure contexts for WebAuthn over HTTP. Production requires HTTPS.

- [Register](http://tma.localhost/identity/signup) · [Sign in](http://tma.localhost/identity/login)
- [Accounts](http://tma.localhost/identity/accounts)
- [OpenAPI](http://api.tma.localhost/identity/v1/docs/)

Use port 80 for the checked-in local origins. If no load balancer is listening
there and you can bind that port, run this in another terminal.

```sh
kubectl -n traefik port-forward deployment/traefik 80:80
```

For direct Web forwarding without Traefik, forward port 80 to Web and open
the same registration link. Web reaches the API through its cluster Service.

```sh
kubectl -n identity port-forward service/web 80:3000
```

For any other browser port, set `WEB_ORIGIN` to the exact browser origin,
including the port, in **both** local overlays. A passkey registered on
`tma.localhost` belongs to that relying party. Switching to `localhost` changes
the relying party. To inspect the API separately, forward
`service/api 3000:3000` and open `http://localhost:3000/identity/v1/docs/`.

To check the pages with Playwright, run `npm run test:e2e` from
`systems/identity/web`. For a different browser origin set
`PLAYWRIGHT_BASE_URL` to match it.

## Event delivery

Start these workloads when a scenario needs published messages. The API can
commit outbox rows while the relay is stopped.

```sh
kubectl apply -k systems/platform/nats/kustomize/overlays/local
kubectl rollout status -n nats statefulset/nats
kubectl apply -k systems/identity/outbox-relay/kustomize/overlays/local
kubectl rollout status -n identity deployment/outbox-relay
```

To try a locally built relay on kind, build a fresh tag and load it into the
named cluster. Select that tag in the
[relay overlay](../outbox-relay/kustomize/overlays/local/kustomization.yaml)
before applying it. The deployment uses `IfNotPresent`.

```sh
docker build --target prod -t ghcr.io/mstaicu/outbox-relay:dev-001 \
  systems/platform/outbox-relay
kind load docker-image ghcr.io/mstaicu/outbox-relay:dev-001 --name identity-dev
```

Stop only the relay with this command.

```sh
kubectl delete -k systems/identity/outbox-relay/kustomize/overlays/local
```
