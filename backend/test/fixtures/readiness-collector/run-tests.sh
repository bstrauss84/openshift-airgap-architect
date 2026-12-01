#!/usr/bin/env bash
# Tests for the readiness collector against the v2.3.0 synthetic readiness bundle (fake oc; no cluster).
# Run by backend/test/upgrade-readiness-collector.test.js. Developed with AI assistance from Claude (Anthropic).
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"
SCRIPT="${COLLECTOR:-$HERE/../../../src/assets/oaa-readiness-collector.sh}"
ORIG="$HERE/oaa-readiness-collector.v1.sh"   # the collector as shipped before the local report (compatibility)
SYN="${SYN:-$HERE/synthetic-readiness-bundle.json}"
W="$(mktemp -d)"; trap 'rm -rf "$W"' EXIT
OUTDIR="${OUTDIR:-$W/out}"; mkdir -p "$OUTDIR"
export PATH="$HERE/bin:$PATH"
pass=0; fail=0
fx() { jq "$2" "$SYN" >"$W/$1.json"; }   # fixture name, jq mutation
run() {  # name, fixture, mode, expected exit, grep pattern(s)..., -- script args
  local name="$1" fixture="$2" mode="$3" want="$4"; shift 4
  local pats=(); while [ "$1" != "--" ]; do pats+=("$1"); shift; done; shift
  ( cd "$W" && FAKE_BUNDLE="$W/$fixture.json" FAKE_OC_MODE="$mode" bash "$SCRIPT" "$@" ) >"$OUTDIR/$name.txt" 2>"$OUTDIR/$name.stderr"
  local got=$? ok=1
  [ "$got" = "$want" ] || { ok=0; echo "  exit $got, want $want"; }
  for p in "${pats[@]}"; do grep -qE -- "$p" "$OUTDIR/$name.txt" || { ok=0; echo "  missing: $p"; }; done
  if grep -qiE "secretuser|secret\.example" "$OUTDIR/$name.txt" "$OUTDIR/$name.stderr"; then ok=0; echo "  LEAK of user or server name"; fi
  [ "$ok" = 1 ] && { pass=$((pass+1)); echo "PASS $name"; } || { fail=$((fail+1)); echo "FAIL $name"; }
}

fx base '.'
fx co-forbidden '.sections.clusteroperators = {error: "forbidden"}'
fx gates-open-acks-forbidden '.sections.clusteroperators.items |= map(.status.conditions |= map(if .type == "Upgradeable" then .status = "True" else . end)) | .sections.csv.items |= map(.maxOpenShiftVersion = null) | .sections.admingates.data = {"ack-4.20-kube-1.34-api-removals-in-4.21": "Kubernetes 1.34 removes v1beta1 APIs; see https://access.redhat.com/articles/x"}'
fx gates-open-acks-false '.sections.admingates.data = {"ack-4.20-kube-1.34-api-removals-in-4.21": "Kubernetes 1.34 removes APIs"} | .sections.adminacks = {kind: "ConfigMap", data: {"ack-4.20-kube-1.34-api-removals-in-4.21": false}}'
fx gates-open-acks-false-forbidden '.sections.admingates.data = {"ack-4.20-x": "desc"}'
fx healthy '.sections.clusteroperators.items |= map(.status.conditions |= map(if .type == "Upgradeable" then .status = "True" else . end)) | .sections.csv.items |= map(.maxOpenShiftVersion = null)'
fx mcp-updating '.sections.mcp.items[1].status.conditions |= map(if .type == "Updated" then .status = "False" else . end) | .sections.mcp.items[1].status.updatedMachineCount = 1'
fx cvo-progressing '.sections.clusterversion.status.conditions |= map(if .type == "Progressing" then .status = "True" else . end)'
fx api-used '.sections.apirequestcounts.items = [{kind: "APIRequestCount", metadata: {name: "flowschemas.v1beta3.flowcontrol.apiserver.k8s.io"}, status: {removedInRelease: "1.34", requestCount: 17}}]'
fx cv-risk '.sections.clusterversion.status.conditionalUpdates = [{release: {version: "4.20.12"}, risks: [{name: "SomeRisk"}], conditions: [{type: "Recommended", status: "False", reason: "SomeRisk"}]}]'

echo "== report outcomes"
run fail-beats-unavailable gates-open-acks-false-forbidden ok 1 "NOT READY" "\[FAIL\] Cluster operators \(OpenShift platform\)" "Could not confirm" "admin-acks could not be read" -- --target 4.21.42 --risks none --format text
run minor-not-ready base ok 1 "RESULT: NOT READY for the update to 4.21.42" "\[FAIL\] Cluster operators \(OpenShift platform\): Upgradeable=False: olm" "\[FAIL\] Installed Operators \(OLM\): maximum OpenShift version: .*example-operator.v1.0.0 \(maximum 4.20\)" "\[ OK \] Administrator acknowledgements" "\[ ME \] etcd backup" "Evidence: oc get clusteroperators" -- --from 4.20.8 --target 4.21.42 --stage 2/3 --risks none --format text
run zstream-ready base ok 0 "RESULT: READY for the update to 4.20.12 \(based on the evidence collected\)" "\[WARN\] Cluster operators \(OpenShift platform\): Upgradeable=False \(blocks minor updates only" "\[ -- \] Removed APIs" "Not covered by this report" -- --from 4.20.8 --target 4.20.12 --risks none --format text
run minor-ready healthy ok 0 "RESULT: READY for the update to 4.21.42" "\[ OK \] Installed Operators \(OLM\): maximum" "\[ ME \] Each installed operator supports 4.21" -- --from 4.20.8 --target 4.21.42 --risks none --format text
run co-forbidden co-forbidden ok 2 "RESULT: UNABLE TO CONFIRM" "\[ \?\? \] Cluster operators \(OpenShift platform\): Could not read it: forbidden" "cluster-reader" -- --from 4.20.8 --target 4.20.12 --risks none --format text
run acks-forbidden gates-open-acks-forbidden ok 2 "UNABLE TO CONFIRM" "admin-acks could not be read \(forbidden\)" -- --target 4.21.42 --risks none --format text
run acks-not-given gates-open-acks-false ok 1 "NOT READY" "\[FAIL\] Administrator acknowledgements: Not yet acknowledged: ack-4.20-kube-1.34" -- --target 4.21.42 --risks none --format text
run mcp-updating mcp-updating ok 1 "NOT READY" "Still updating: worker \(1/3 updated\)" "Wait until every pool" -- --target 4.20.12 --risks none --format text
run cvo-progressing cvo-progressing ok 1 "Progressing=True: an update to 4.20.8 is still in progress" -- --target 4.20.12 --risks none --format text
run api-used api-used ok 1 "\[FAIL\] Removed APIs: Still in use .*flowschemas.v1beta3.* \(17 requests\)" -- --target 4.21.42 --risks none --format text
run cluster-risk cv-risk ok 1 "\[FAIL\] Conditional update risks: The cluster evaluated 4.20.12 as Recommended=False" -- --target 4.20.12 --risks none --format text
run graph-risk-unevaluated base ok 2 "UNABLE" "Architect lists risks for 4.20.12 \(SomeRisk\), but the cluster did not evaluate them" -- --target 4.20.12 --risks SomeRisk --format text
run risks-flag-missing base ok 2 "no --risks was given and the cluster has no update service" -- --target 4.20.12 --format text
run plan-mismatch base ok 2 "UNABLE" "The plan says this update starts at 4.20.6, but the cluster runs 4.20.8" "not a finding about cluster health" -- --from 4.20.6 --target 4.20.12 --risks none --format text
run already-done base ok 2 "already runs 4.20.8" -- --from 4.20.6 --target 4.20.8 --risks none --format text
run two-minors base ok 2 "not a single forward update" -- --target 4.22.3 --risks none --format text
run cpo healthy ok 0 "READY" "\[ OK \] Control Plane Only: pools to pause: Non-master pools: worker" "paused-pool window" -- --target 4.21.42 --risks none --strategy cpo --format text
# Update methods (v2.3.0): both update-service methods (console, osus = command line) list the OSUS item; no-osus (and
# its earlier name cli) does not; anything else is refused.
run method-console healthy ok 0 "READY" "\[ ME \] The OpenShift Update Service answers" -- --target 4.21.42 --risks none --method console --format text
run method-osus healthy ok 0 "\[ ME \] The OpenShift Update Service answers" -- --target 4.21.42 --risks none --method osus --format text
run method-no-osus healthy ok 0 "READY" -- --target 4.21.42 --risks none --method no-osus --format text
if grep -q "OpenShift Update Service answers" "$OUTDIR/method-no-osus.txt"; then fail=$((fail+1)); echo "FAIL method-no-osus lists the OSUS item"; else pass=$((pass+1)); echo "PASS method-no-osus has no OSUS item"; fi
run method-legacy-cli healthy ok 0 "READY" -- --target 4.21.42 --risks none --method cli --format text
( cd "$W" && FAKE_BUNDLE="$W/healthy.json" bash "$SCRIPT" --target 4.21.42 --method web --format text ) >"$OUTDIR/method-bad.txt" 2>&1; rc=$?
if [ $rc != 0 ] && grep -q "must be osus, console or no-osus" "$OUTDIR/method-bad.txt"; then pass=$((pass+1)); echo "PASS method-bad refused"; else fail=$((fail+1)); echo "FAIL method-bad ($rc)"; fi

echo "== preflight (no cluster check runs; nothing about health is said)"
run not-logged-in base notlogged 2 "UNABLE TO CONFIRM - no cluster check could run \(not-logged-in\)" "oc login" "not a finding about the cluster" -- --target 4.21.42 --format text
run api-unreachable base unreachable 2 "\(api-unreachable\)" -- --target 4.21.42 --format text
mkdir -p "$W/nojq"; for t in bash env mktemp rm date grep wc cat cp sed tee dirname; do ln -sf "$(command -v $t)" "$W/nojq/$t"; done
( cd "$W" && PATH="$W/nojq" "$W/nojq/bash" "$SCRIPT" --target 4.21.42 --format text ) >"$OUTDIR/jq-missing.txt" 2>&1; rc=$?
if [ $rc = 2 ] && grep -q "(jq-missing)" "$OUTDIR/jq-missing.txt"; then pass=$((pass+1)); echo "PASS jq-missing"; else fail=$((fail+1)); echo "FAIL jq-missing ($rc)"; fi
run legacy-not-logged-in base notlogged 2 -- 
grep -q "Log in with 'oc login' first" "$OUTDIR/legacy-not-logged-in.stderr" && { pass=$((pass+1)); echo "PASS legacy message unchanged"; } || { fail=$((fail+1)); echo "FAIL legacy message"; }

echo "== evaluate an existing bundle (no oc)"
run evaluate-file base ok 1 "Evidence         : collected .* \\(bundle file\\)" "NOT READY" -- --evaluate "$SYN" --target 4.21.42 --risks none
fx stale '.collectedAt = "2026-11-01T00:00:00Z"'
run evaluate-stale-zstream stale ok 2 "too old to confirm readiness now" -- --evaluate "$W/stale.json" --target 4.20.12 --risks none

echo "== bundle (--format json) identical to the shipped collector"
( cd "$W" && FAKE_BUNDLE="$W/base.json" bash "$ORIG" "$W/orig.json" ) 2>/dev/null
( cd "$W" && FAKE_BUNDLE="$W/base.json" bash "$SCRIPT" --format json --output "$W/new.json" ) 2>/dev/null
( cd "$W" && FAKE_BUNDLE="$W/base.json" bash "$SCRIPT" --target 4.21.42 --risks none --output "$W/both.json" ) >/dev/null 2>&1
if diff <(jq 'del(.collectedAt)' "$W/orig.json") <(jq 'del(.collectedAt)' "$W/new.json") >/dev/null && diff <(jq 'del(.collectedAt)' "$W/orig.json") <(jq 'del(.collectedAt)' "$W/both.json") >/dev/null; then
  pass=$((pass+1)); echo "PASS bundle identical (json and both)"
else fail=$((fail+1)); echo "FAIL bundle differs"; fi
[ "$(stat -c %a "$W/new.json")" = 600 ] && { pass=$((pass+1)); echo "PASS bundle mode 0600"; } || { fail=$((fail+1)); echo "FAIL mode"; }
( cd "$W" && FAKE_BUNDLE="$W/base.json" bash "$SCRIPT" --target 4.21.42 --risks none --format text ) >/dev/null 2>&1
ls "$W"/oaa-readiness-*.json >/dev/null 2>&1 && { fail=$((fail+1)); echo "FAIL --format text wrote a file"; } || { pass=$((pass+1)); echo "PASS --format text writes no file"; }
jq -e 'del(.collectedAt)' "$W/both.json" >/dev/null && cp "$W/both.json" "$OUTDIR/bundle-from-fake.json"

echo "== $pass passed, $fail failed"
[ "$fail" = 0 ]
