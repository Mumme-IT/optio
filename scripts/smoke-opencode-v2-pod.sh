#!/usr/bin/env bash
# Runs only on a fresh GitHub-hosted CI machine, never a shared cluster.
set -euo pipefail

[[ "${GITHUB_ACTIONS:-}" == true && "${GITHUB_REPOSITORY:-}" == Mumme-IT/optio ]]
[[ "${GITHUB_REF:-}" == refs/heads/test/opencode-v2-agent-image ]]
image=optio-agent-v2-smoke:local
k3s='rancher/k3s:v1.37.2-k3s1@sha256:21ea6e0fac4e3930c2ce8aa40ddd41a8b18cb3e9a0222c030dc005e7e88c4332'
dir=$(mktemp -d)
cluster=optio-v2-smoke
node=k3d-$cluster-server-0
ns=optio-v2-smoke
trap 'if [[ -x "$dir/k3d" ]]; then "$dir/k3d" cluster delete "$cluster"; fi; rm -rf -- "$dir"' EXIT
curl -fsSL --proto '=https' --max-time 60 https://github.com/k3d-io/k3d/releases/download/v5.8.3/k3d-linux-amd64 -o "$dir/k3d"
echo "dbaa79a76ace7f4ca230a1ff41dc7d8a5036a8ad0309e9c54f9bf3836dbe853e  $dir/k3d" | sha256sum -c
chmod 700 "$dir/k3d"
"$dir/k3d" cluster create "$cluster" --image "$k3s" --servers 1 --agents 0 \
  --no-lb --kubeconfig-update-default=false --kubeconfig-switch-context=false \
  --api-port 127.0.0.1:6550 --k3s-arg='--disable=traefik,servicelb,metrics-server@server:0' --wait --timeout 120s
"$dir/k3d" image import "$image" -c "$cluster"
kb() { docker exec -i "$node" kubectl --kubeconfig=/etc/rancher/k3s/k3s.yaml "$@"; }

kb create namespace "$ns"
kb label namespace "$ns" pod-security.kubernetes.io/enforce=restricted
jq -n --rawfile fixture scripts/smoke-opencode-v2-pod.py \
  '{apiVersion:"v1",kind:"ConfigMap",metadata:{name:"smoke-fixture"},data:{"smoke.py":$fixture}}' |
  kb -n "$ns" apply -f -
sed "s|IMAGE_PLACEHOLDER|$image|g" <<'EOF' | kb -n "$ns" apply -f -
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: deny-all
spec:
  podSelector: {}
  policyTypes: [Ingress, Egress]
---
apiVersion: batch/v1
kind: Job
metadata:
  name: opencode-v2-smoke
spec:
  backoffLimit: 0
  activeDeadlineSeconds: 240
  ttlSecondsAfterFinished: 30
  template:
    spec:
      restartPolicy: Never
      automountServiceAccountToken: false
      securityContext:
        runAsNonRoot: true
        runAsUser: 1001
        runAsGroup: 1001
        fsGroup: 1001
        seccompProfile:
          type: RuntimeDefault
      containers:
        - name: agent
          image: IMAGE_PLACEHOLDER
          imagePullPolicy: Never
          command: [/usr/bin/tini, --, bash, -ec]
          args: ['until [[ -f /tmp/optio-smoke-complete ]]; do sleep 1; done']
          securityContext:
            allowPrivilegeEscalation: false
            readOnlyRootFilesystem: true
            capabilities:
              drop: [ALL]
          resources:
            requests:
              cpu: 100m
              memory: 128Mi
            limits:
              cpu: "1"
              memory: 1Gi
              ephemeral-storage: 768Mi
          volumeMounts:
            - name: temp
              mountPath: /tmp
            - name: fixture
              mountPath: /fixture
              readOnly: true
      volumes:
        - name: temp
          emptyDir:
            sizeLimit: 512Mi
        - name: fixture
          configMap:
            name: smoke-fixture
EOF

selector='batch.kubernetes.io/job-name=opencode-v2-smoke'
for _ in {1..30}; do
  [[ -n "$(kb -n "$ns" get pod -l "$selector" -o name)" ]] && break
  sleep 2
done
kb -n "$ns" wait --for=condition=Ready pod -l "$selector" --timeout=90s
pod=$(kb -n "$ns" get pod -l "$selector" -o json | jq -er 'if (.items | length) == 1 then .items[0].metadata.name else error("expected one pod") end')
kb -n "$ns" get pod "$pod" -o json | jq -e --arg image "$image" '
  .spec.automountServiceAccountToken == false and
  (.spec.volumes | all(has("emptyDir") or has("configMap"))) and
  (.spec.containers | length == 1) and .spec.containers[0].image == $image and
  (.status.containerStatuses[0].imageID | length > 0)
' >/dev/null
test "$(kb -n "$ns" get pvc -o json | jq '.items | length')" -eq 0
# Execute under the already running PID 1; a direct container start would miss
# the OpenCode/Bun runtime behavior seen with kubectl exec in Optio.
kb -n "$ns" exec "$pod" -- python3 /fixture/smoke.py
kb -n "$ns" exec "$pod" -- touch /tmp/optio-smoke-complete
kb -n "$ns" wait --for=condition=Complete job/opencode-v2-smoke --timeout=20s

# Observe the TTL controller; do not delete the job/pod to satisfy the check.
kb -n "$ns" wait --for=delete job/opencode-v2-smoke --timeout=90s
test -z "$(kb -n "$ns" get pod "$pod" --ignore-not-found -o name)"
test "$(kb -n "$ns" get pvc -o json | jq '.items | length')" -eq 0
kb delete namespace "$ns" --wait=true --timeout=90s
test -z "$(kb get namespace "$ns" --ignore-not-found -o name)"
echo 'KUBERNETES_TTL_AND_VOLUME_CLEANUP_OK'
