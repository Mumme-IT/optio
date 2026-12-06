# OpenCode v2 agent image in disposable pods

The fork test is intentionally opt-in. The normal agent base still installs
OpenCode 1.x. A dedicated amd64 artifact from this checkout uses:

```sh
docker buildx build --platform linux/amd64 --load -f images/base.Dockerfile \
  --build-arg AGENT_CLIS=opencode --build-arg OPENCODE_INSTALL_METHOD=v2-pinned \
  -t optio-agent-v2-smoke:local .
```

The OpenCode 2.4.4 binary is checksum-verified against the selected native npm
package. No npm lifecycle script runs for this installation. The standard
Optio image entrypoint, bridge, user and Pod utilities are unchanged.

## Fast preview

Push only to `Mumme-IT/optio:test/opencode-v2-agent-image`. The branch-only
hook accepts just the image, its smoke test, and the preview machinery. It
runs focused syntax and scope checks instead of the full release suite.
All other push destinations retain the existing checks. A Kubernetes smoke
runs after the image artifact is uploaded; the artifact is not a release or
a successful Kubernetes verdict.

Download the commit-named Actions artifact. In its extracted directory:

```sh
sha256sum -c SHA256SUMS
zstd -dc image.tar.zst | docker load
```

The artifact expires after three days. It does not publish to a registry,
change the default image, or redeploy an existing Optio instance.

## Stage 1: image/runtime smoke

The branch-only CI job builds and imports the artifact into a new one-node
Kubernetes cluster on its GitHub-hosted runner. It does not publish an image
or use a production kubeconfig. The tested Pod has no credentials, PVC, host
mount or service-account token. A loopback model fixture returns a fixed
marker; `kubectl exec` runs the real standalone OpenCode path under the
already running Pod entrypoint, then checks that the Kubernetes native TTL
controller removes the completed Job and Pod. Namespace removal takes away
the temporary fixture and network policy. This is a test of the image,
OpenCode executable and Kubernetes lifecycle, **not** of the Optio controller.

## Stage 2: Optio-native standalone Job

Use a separate test installation of the pinned Optio API, with temporary
Postgres and Redis, in a throwaway cluster. Keep the installation internal
and expose its API only via localhost. Set its private test default agent
image to the same locally imported artifact; never change the production
Optio default. Configure a synthetic OpenAI-compatible endpoint limited to
that cluster. Create a plain Optio Job through `POST /api/jobs` with
`agentRuntime: opencode`, explicit model and synthetic `agentOptions.opencodeBaseUrl`,
cluster run target, `maxRetries: 0`, `warmPoolSize: 0` and at most one
agent/Pod. Start it via `POST /api/jobs/<id>/runs`. The real API/worker must
report success and persist both the V2-start log and matching synthetic
marker. Verify the actual Pod image, absence of PVC/host/credential mounts
and service account token, and show that the Optio idle reaper removes the
Job, Pod and agent-pool row without manual deletes. Record controller
infrastructure PVCs separately, then destroy the entire test cluster.

The standalone Job pool is warm/reusable until idle, not one Pod per run.
`OPTIO_WORKFLOW_POD_IDLE_MS` defaults to 600000 (10 min); shorten it only in
the disposable installation. Default reaper ticks are 30 s and 60 s.
The Kubernetes Job has a 300 s TTL _after the Job terminates_, but its normal
entrypoint stays alive between attempts: Optio's idle reaper, not that TTL,
is the normal cleanup mechanism.

Ordinary **repository Tasks** are a different pool. The Kubernetes bare-Pod
creation path attempts to create a 5 GiB home PVC, and the StatefulSet path
declares separate home and workspace claims (10 GiB each by default).
`OPTIO_REPO_POD_IDLE_MS` (10 min by default) controls compute reuse; idle
cleanup does not remove all those claims. A successful PVC-free standalone
Job therefore does not prove that repository Tasks can run PVC-free.
