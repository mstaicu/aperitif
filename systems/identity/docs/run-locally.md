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

## Concurrent installations

Use a separate checkout, named kind cluster and kubeconfig for each installation.
Keep the same namespaces. For a second installation, create the cluster once
and export its kubeconfig in every terminal that runs its commands.

```sh
export KUBECONFIG="$HOME/.kube/identity-review"
kind create cluster --name identity-review --kubeconfig "$KUBECONFIG"
kubectl config current-context
```

Keep the first installation on `tma.localhost`. Ports alone do not isolate
cookies or passkeys. In the second checkout, set these values before starting
Skaffold.

| Local overlay | `WEB_ORIGIN` in `kustomization.yaml` | Host in `ingress.yaml` |
| --- | --- | --- |
| [Web](../web/kustomize/overlays/local/) | `http://review.localhost:8081` | `review.localhost` |
| [API](../api/kustomize/overlays/local/) | `http://review.localhost:8081` | `api.review.localhost` |

Install Traefik and start Identity in the second cluster. Forward its HTTP
entry point with `kubectl -n traefik port-forward deployment/traefik 8081:80`.
Open [the second signup page](http://review.localhost:8081/identity/signup).

## Event delivery

The API can commit outbox rows while the relay is stopped. For event delivery
on kind, build and load the `outbox-relay:dev` image selected by the
[local relay overlay](../outbox-relay/kustomize/overlays/local/kustomization.yaml).
Replace `identity-dev` with the target cluster's name even when `KUBECONFIG` is set.

```sh
docker build --target prod -t outbox-relay:dev systems/platform/outbox-relay
kind load docker-image outbox-relay:dev --name identity-dev

kubectl apply -k systems/platform/nats/kustomize/overlays/local
kubectl rollout status -n nats statefulset/nats
kubectl apply -k systems/identity/outbox-relay/kustomize/overlays/local
kubectl rollout status -n identity deployment/outbox-relay
```

After a code change, repeat the build and load commands, then run
`kubectl -n identity rollout restart deployment/outbox-relay`. Reapplying
the same tag leaves the running pods unchanged.

Stop only the relay with this command.

```sh
kubectl delete -k systems/identity/outbox-relay/kustomize/overlays/local
```
