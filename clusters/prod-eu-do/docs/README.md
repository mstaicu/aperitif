# prod-eu-do

This inventory configures Flux to reconcile `clusters/prod-eu-do` on `master`.

## Rules

- Bootstrap against the intended Kubernetes context with the Age identity matching this cluster's encrypted Secrets. Keep the private key and GitHub credential outside the checkout.
- Store installation Secrets as `<purpose>-secret.sops.yaml`. When encrypting from the repository root, select the cluster policy with `sops --config clusters/prod-eu-do/.sops.yaml`.
- Select each release by committing its tested image digest in the workload's `kustomization.yaml`. To roll back, restore the previous compatible digest.
- Identity Postgres is a disposable test fixture. It trusts any client that can reach it and loses its data when the pod is replaced. Replace it before handling customer data.

## Examples

| When | Expected result |
| --- | --- |
| The API database Secret changes | Flux can decrypt it with `sops-age`. Restart the API to read the new credentials. |
| The [shared NATS config](../../../systems/platform/nats/kustomize/base/nats.conf) changes | Kustomize generates a new ConfigMap name. The StatefulSet picks it up and rolls the brokers one at a time. |
| The NATS system password changes | After Flux applies `nats-auth`, restart the StatefulSet so each broker reads the new password. |
| Preparing the public origin | Follow the [origin TLS checklist](#origin-tls) before sending traffic to port 443. |
| Reviewing the installation before deployment | [Render the installation](bootstrap.md#render-the-installation) to check the cluster inventory and its workloads together. |

## Origin TLS

The [encrypted origin-tls Secret](../platform/traefik/origin-tls-secret.sops.yaml)
contains a **self-signed test certificate** for `puuury.com` and `api.puuury.com`.
Replace it before enabling [Cloudflare Full (strict)](https://developers.cloudflare.com/ssl/origin-configuration/ssl-modes/full-strict/).
Keep the [Origin CA](https://developers.cloudflare.com/ssl/origin-configuration/origin-ca/)
server certificate and its private key outside the checkout. From the repository
root, replace only the encrypted certificate and key.

```sh
file=clusters/prod-eu-do/platform/traefik/origin-tls-secret.sops.yaml
kubectl create secret tls origin-tls --cert="$ORIGIN_CERT" --key="$ORIGIN_KEY" \
  --dry-run=client -o jsonpath='{.data}' | sops set --value-stdin "$file" '["data"]'
```

Traefik watches the Secret in its own namespace. The [default TLSStore](../../../systems/platform/traefik/kustomize/overlays/production/tlsstore.yaml)
indexes it by hostname. Strict SNI rejects unknown names. Check both replicas
after rotation. The internal Service uses HTTP.

[Authenticated origin pulls](https://developers.cloudflare.com/ssl/origin-configuration/authenticated-origin-pull/set-up/zone-level/)
are separate and disabled. Before exposing the origin, configure a zone-specific
client certificate in Cloudflare. Put its issuing CA under `ca.crt` in a
separate `origin-pull-ca` Secret in Traefik. Enable the commented `clientAuth`
block and verify that clients without a trusted certificate are rejected.
Keep the client private key out of the cluster. Rate limit passkey requests
and bypass caching for authentication and authenticated responses.

## References

- [Bootstrap procedure](bootstrap.md) · [SOPS policy](../.sops.yaml) · [Cluster inventory](../kustomization.yaml)
