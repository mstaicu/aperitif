# Platform

Platform supplies shared infrastructure and the outbox relay executable. Each publishing domain owns its relay deployment, streams, and message contracts.

## Rules

- The relay removes a committed outbox row only after JetStream acknowledges publication. A retry can redeliver it. Consumers handle duplicates.
- A failed delivery logs the row ID, subject, and underlying error. Kubernetes retries by restarting the relay with backoff. Use `kubectl logs -n identity deployment/outbox-relay --previous` to inspect the failure.
- The domain chooses stream retention and replication. Identity requests three stream replicas. Production NATS schedules its three pods on distinct nodes.
- Install NATS for message delivery and Traefik for routed traffic. An isolated browser test can use port forwarding.
- The telemetry agent reads node-local logs and kubelet metrics. The gateway receives application telemetry and collects cluster-wide state.
- The Collector and OpenObserve share the `otel` namespace. Applications send telemetry to `otel-collector.otel`. Each installation configures the gateway's export destination and credentials.

## Install Traefik

Both overlays install the [CRDs](../traefik/kustomize/base/crds.yaml)
from the shared base. For local routing, run

```sh
kubectl apply -k systems/platform/traefik/kustomize/overlays/local
```

If the first install reports an unknown `Middleware` kind, rerun the same command.
Direct Identity Web port forwarding needs neither Traefik nor its CRDs.
Deleting the overlay also deletes the cluster-wide CRDs and every instance
of those resources across all namespaces.

When upgrading Traefik, update the image, copy the matching
[upstream CRDs](https://github.com/traefik/traefik/blob/v3.8.3/docs/content/reference/dynamic-configuration/kubernetes-crd-definition-v1.yml)
into the base and check both overlays against the
[upstream RBAC](https://github.com/traefik/traefik/blob/v3.8.3/docs/content/reference/dynamic-configuration/kubernetes-crd-rbac.yml).
Traefik reads Secrets cluster-wide.

## Calling domain APIs from Web

Product Web servers call their protected APIs through `http://gateway.traefik.svc`
in both environments. Identity Web calls its own API directly.

| Environment | External API | Internal API |
| --- | --- | --- |
| Local | Port-forward or load balancer to port 80 | ClusterIP port 80 |
| Production | Cloudflare → load balancer → HTTPS port 443 | ClusterIP port 80 |

Each domain owns its routes. Identity exposes only `/identity` and its
descendants on the public hosts. Traefik calls the Identity API Service
directly to verify sessions.

- Locally, use an Ingress with `ingressClassName: traefik`. Both hosts can
  share port 80. With [safeNaming](https://doc.traefik.io/traefik/v3.8/reference/install-configuration/providers/kubernetes/kubernetes-crd/#safenaming),
  an underscore separates the namespace from the middleware name. For protected
  paths use `traefik.ingress.kubernetes.io/router.middlewares: traefik_identity@kubernetescrd`.
- In production, use separate IngressRoutes. Public routes use
  `entryPoints: [https]` and `tls: {}` as in [Identity](../../../clusters/prod-eu-do/identity/api/ingressroute.yaml).
  Internal routes match `gateway.traefik.svc` on `entryPoints: [http]` without TLS.
- For a [protected API](../../identity/docs/README.md#protect-a-domain-api),
  define the [authentication middleware](../traefik/kustomize/overlays/production/middlewares.yaml)
  in the API namespace. Use `middlewares: [{name: identity}]` on both routes.
  Only the platform installs Traefik RBAC.
- Public pages can omit authentication. For anonymous APIs, use
  `strip-credentials` alone to remove cookies and bearer tokens and set
  `Cache-Control: no-store`.

In each domain that trusts the gateway principal, allow API ingress only
from Traefik. Use one peer so both selectors must match. For example, on
the API's NetworkPolicy:

```yaml
ingress:
  - from:
      - namespaceSelector:
          matchLabels:
            kubernetes.io/metadata.name: traefik
        podSelector:
          matchLabels:
            app: traefik
    ports:
      - port: 3000
```

Allow Web egress to the gateway it uses, plus DNS and required telemetry.
Verify that direct requests to both the API Service and pod IP fail.
Policies are additive and require a network plugin
that enforces them. Identity Web can call its own API because Identity
validates the session itself.

Internal HTTP is plaintext until workload encryption is enabled. When
adding Linkerd, use distinct workload identities, allow the proxy and
control-plane ports in NetworkPolicies and require authenticated callers
on internal routes. Test the public HTTPS listener independently.

## Examples

| When | Expected result |
| --- | --- |
| Publication succeeds but the relay exits before committing the deletion | The row remains eligible for retry with the same message ID. |
| Another transaction holds every pending row | The relay skips locked rows and polls again in one second. |
| A developer tests Identity sign-in through forwarded ports | Forward [Identity Web](../../identity/docs/run-locally.md#local-ingress) with Postgres and Identity API running. |

For local routes, follow the [Identity port-forward instructions](../../identity/docs/run-locally.md#local-ingress).

Both Traefik overlays enable the dashboard and API on port 8080 without
application authentication. Neither Service publishes this port. Enforce
NetworkPolicy and restrict pod port-forward permissions. To inspect one
replica, run `kubectl -n traefik port-forward deployment/traefik 8080:8080`
and open `http://localhost:8080/dashboard/`.

To start OpenObserve or the Collector locally, run these commands from that component's `kustomize/overlays/local/` directory.

```sh
kubectl apply -f namespace.yaml
kubectl apply -k .
```

For the full stack, run the same commands in both directories. The namespace is applied separately so `kubectl delete -k .` removes only the selected component. Deleting the shared namespace removes both components and their namespaced storage claims.

## References

- [Relay implementation](../outbox-relay/src/relay.mjs) · [Identity stream configuration](../../identity/outbox-relay/kustomize/base/streams.json) · [Broker placement](../nats/kustomize/overlays/production/statefulset.yaml)
- [Traefik](../traefik/kustomize/) · [Node agent](../otel-collector/kustomize/base/agent-config.yaml) · [Gateway](../otel-collector/kustomize/base/collector-config.yaml) · [OpenObserve dashboard](../openobserve/operations-dashboard.json)
