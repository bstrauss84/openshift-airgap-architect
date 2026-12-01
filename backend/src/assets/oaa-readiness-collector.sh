#!/usr/bin/env bash
# OpenShift Airgap Architect - read-only readiness collector and local readiness report.
# PROTOTYPE (readiness-proposal, 2026-11-19). Not the shipped script. Bundle format v1 is unchanged.
#
# What it does
#   Runs only read-only `oc get` commands against the cluster you are logged in to, keeps only
#   the fields Architect's readiness checks use (names, versions, channels, phases, conditions,
#   counts) and, when you name the update you are about to run (--target), prints a readiness
#   report for that one update right here. You do not need to carry anything back to Architect.
#   It can also write the same JSON bundle as before, for optional import on Upgrade > Readiness.
#
# What it never does
#   - changes anything in the cluster (no create, apply, patch, delete, adm, debug or exec);
#   - reads Secrets, pull secrets, tokens, certificates or your kubeconfig's contents;
#   - records or prints your user name, the cluster ID, the API server URL or the update service URL;
#   - prints the error text of a failed command (it can contain user and server names); only a
#     classification (forbidden | not-found | failed) is shown;
#   - sends anything anywhere.
#
# Requirements: bash, oc (logged in; the cluster-reader role is enough) and jq.
#
# Usage
#   bash oaa-readiness-collector.sh [output-file]                       # as before: write the bundle
#   bash oaa-readiness-collector.sh --from 4.20.8 --target 4.21.42 --stage 2/3 --risks none
#                                                                       # report + bundle
#   bash oaa-readiness-collector.sh --target 4.21.42 --format text      # report only, no file
#   bash oaa-readiness-collector.sh --evaluate bundle.json --target ... # report from an existing bundle
#
# Options (Architect pre-fills them in each update's command)
#   --target VERSION      the release this update goes to (required for a report)
#   --from VERSION        the release the plan says the cluster runs now (checked against the cluster)
#   --stage N[/M]         the plan's stage for this update (shown in the report only)
#   --strategy standard|cpo   cpo = Control Plane Only (non-master pools are expected to be paused)
#   --channel CHANNEL     the channel this update uses (informational)
#   --risks none|A,B      conditional-update risks Architect's graph lists for this update
#   --method osus|console|no-osus  how the update is run: osus = command line with your OpenShift Update
#                         Service, console = web console with it (both add the OSUS item to the manual
#                         list), no-osus = without it (explicit release image); cli = earlier name of no-osus
#   --format text|json|both   text = report only; json = bundle only (the default without
#                         --target); both = report and bundle (the default with --target)
#   --output FILE         bundle file name (default oaa-readiness-<time>.json)
#   --report FILE         also save the text report to FILE (mode 0600)
#   --evaluate FILE       evaluate an existing bundle instead of reading the cluster (no oc needed)
#
# Exit codes: 0 ready (or bundle written without --target) · 1 not ready · 2 unable to confirm
set -uo pipefail
umask 077

SELF="oaa-readiness-collector/2-proposed"
FORMAT=""; OUT=""; REPORT=""; FROM=""; TARGET=""; STAGE=""; STRATEGY="standard"; CHANNEL=""
RISKS=""; RISKS_GIVEN=0; METHOD=""; EVALUATE=""

usage() { sed -n '/^# Usage/,/^# Exit codes/p' "$0" | sed 's/^# \{0,1\}//' >&2; }
die_usage() { echo "$1" >&2; echo "Run with --help for the options." >&2; exit 2; }
need() { [ "$#" -ge 2 ] && [ -n "$2" ] || die_usage "$1 needs a value."; }

while [ "$#" -gt 0 ]; do
  case "$1" in
    --target) need "$@"; TARGET="$2"; shift 2 ;;
    --from) need "$@"; FROM="$2"; shift 2 ;;
    --stage) need "$@"; STAGE="$2"; shift 2 ;;
    --strategy) need "$@"; STRATEGY="$2"; shift 2 ;;
    --channel) need "$@"; CHANNEL="$2"; shift 2 ;;
    --risks) need "$@"; RISKS="$2"; RISKS_GIVEN=1; shift 2 ;;
    --method) need "$@"; METHOD="$2"; shift 2 ;;
    --format) need "$@"; FORMAT="$2"; shift 2 ;;
    --output) need "$@"; OUT="$2"; shift 2 ;;
    --report) need "$@"; REPORT="$2"; shift 2 ;;
    --evaluate) need "$@"; EVALUATE="$2"; shift 2 ;;
    -h|--help) usage; exit 0 ;;
    --*) die_usage "Unknown option: $1" ;;
    *) [ -z "$OUT" ] || die_usage "Only one output file may be given."; OUT="$1"; shift ;;
  esac
done

# Strict input validation: values only ever reach jq as --arg strings, but a typo must not
# silently evaluate the wrong update.
VRE='^4\.[0-9]{1,2}\.[0-9]{1,3}$'
[ -z "$TARGET" ] || [[ "$TARGET" =~ $VRE ]] || die_usage "--target must look like 4.21.42."
[ -z "$FROM" ] || [[ "$FROM" =~ $VRE ]] || die_usage "--from must look like 4.20.8."
[ -z "$STAGE" ] || [[ "$STAGE" =~ ^[0-9]{1,2}(/[0-9]{1,2})?$ ]] || die_usage "--stage must look like 2 or 2/3."
[[ "$STRATEGY" =~ ^(standard|cpo)$ ]] || die_usage "--strategy must be standard or cpo."
[ -z "$CHANNEL" ] || [[ "$CHANNEL" =~ ^[a-z]+-4\.[0-9]{1,2}$ ]] || die_usage "--channel must look like stable-4.21."
[ -z "$RISKS" ] || [[ "$RISKS" =~ ^[A-Za-z0-9._-]+(,[A-Za-z0-9._-]+)*$ ]] || die_usage "--risks must be none or a comma-separated list of risk names."
[ -z "$METHOD" ] || [[ "$METHOD" =~ ^(osus|console|no-osus|cli)$ ]] || die_usage "--method must be osus, console or no-osus."
[ -z "$FORMAT" ] && { [ -n "$TARGET" ] && FORMAT="both" || FORMAT="json"; }
[[ "$FORMAT" =~ ^(text|json|both)$ ]] || die_usage "--format must be text, json or both."
[ -z "$OUT" ] || [ "$FORMAT" != "text" ] || die_usage "--format text writes no bundle; drop the output file or use --format both."
OUT="${OUT:-oaa-readiness-$(date -u +%Y%m%dT%H%M%SZ).json}"

WANT_REPORT=0; [ "$FORMAT" != "json" ] && WANT_REPORT=1
WANT_BUNDLE=0; [ "$FORMAT" != "text" ] && [ -z "$EVALUATE" ] && WANT_BUNDLE=1

emit() {  # print the report and, if asked, save it
  if [ -n "$REPORT" ]; then printf '%s\n' "$1" | tee "$REPORT"; else printf '%s\n' "$1"; fi
}

# A preflight problem means NO cluster check ran. The report says so in plain bash (jq may be
# the thing that is missing) and never states anything about cluster health.
unable_preflight() {  # code, what happened, what to do, [legacy one-line message for --format json]
  if [ "$WANT_REPORT" = 0 ]; then echo "${4:-$2}" >&2; exit 2; fi
  local upd="${FROM:-(current)} -> ${TARGET:-(no target given)}"
  emit "$(cat <<EOF
OpenShift Airgap Architect - cluster readiness report (read-only; nothing was sent anywhere)
Update evaluated : $upd${STAGE:+  (stage $STAGE)}
Generated        : $(date -u +%Y-%m-%dT%H:%M:%SZ) by $SELF

RESULT: UNABLE TO CONFIRM - no cluster check could run ($1)
  $2
  This is not a finding about the cluster's health.

What to do
  $3

Checks that would have run (read-only): oc get clusterversion version | oc get clusteroperators |
  oc get machineconfigpools | oc get subscriptions.operators.coreos.com -A |
  oc get clusterserviceversions.operators.coreos.com -A | oc get apirequestcounts |
  oc get configmap admin-gates -n openshift-config-managed | oc get configmap admin-acks -n openshift-config
  You can run them by hand and compare with "How to check" in Architect's update instructions.
EOF
)"
  exit 2
}

command -v jq >/dev/null 2>&1 || unable_preflight "jq-missing" "jq was not found on PATH; the script needs it to read the cluster's JSON." \
  "Install jq (dnf install jq) from your disconnected repository, or run the commands below by hand." \
  "jq is required (dnf install jq). Or use the individual read-only commands under Advanced on the Readiness step."

TMP="$(mktemp -d)" || { echo "Could not create a temporary folder." >&2; exit 2; }
trap 'rm -rf "$TMP"' EXIT

if [ -n "$EVALUATE" ]; then
  [ -r "$EVALUATE" ] || unable_preflight "bundle-unreadable" "The bundle file cannot be read." "Check the path given to --evaluate."
  jq -e 'type == "object" and .kind == "OAAReadinessBundle" and .apiVersion == "v1" and (.sections | type == "object")' "$EVALUATE" >/dev/null 2>&1 \
    || unable_preflight "bundle-invalid" "That file is not a v1 readiness bundle." "Give --evaluate a file this script wrote."
  cp "$EVALUATE" "$TMP/bundle.json"
else
  command -v oc >/dev/null 2>&1 || unable_preflight "oc-missing" "oc was not found on PATH." \
    "Install the oc client that matches the cluster, log in, and run this again." "oc was not found on PATH."
  if ! oc whoami >/dev/null 2>"$TMP/err"; then
    # Classify only; the error text (user and server names) is never printed.
    if grep -qiE "unauthorized|must be logged in|401|token.*(expired|invalid)|no configuration has been provided|current-context" "$TMP/err"; then
      unable_preflight "not-logged-in" "oc is not logged in to a cluster (or the login expired)." \
        "Run 'oc login' (the cluster-reader role is enough), then run this again." "Log in with 'oc login' first (the cluster-reader role is enough)."
    elif grep -qiE "unable to connect|connection refused|no such host|i/o timeout|deadline exceeded|no route to host|x509|tls|certificate" "$TMP/err"; then
      unable_preflight "api-unreachable" "The cluster API could not be reached from here (network, DNS, proxy or certificate trust)." \
        "Run this on a machine that reaches the API server, or fix the network or CA trust, then run it again." "The cluster API could not be reached (network, DNS or certificate trust)."
    else
      unable_preflight "oc-failed" "'oc whoami' failed for another reason." \
        "Run 'oc whoami' yourself to see the error, fix it, then run this again." "'oc whoami' failed; run it yourself to see why."
    fi
  fi
  rm -f "$TMP/err"

  # ---- Collection: identical to bundle format v1 (oaa-readiness-collector/1). ----------------
  REDACT='def redact: if type == "string" then (.[0:4000]
  | gsub("(?<s>[a-zA-Z][a-zA-Z0-9+.-]*://)[^\\s/@]+@"; "\(.s)[redacted]@")
  | gsub("(?<k>(?i)bearer|basic)\\s+[A-Za-z0-9._~+/=-]{8,}"; "\(.k) [redacted]")
  | gsub("(?<k>(?i)token|password|passwd|secret|auth|apikey|api_key|access_key)(?<sep>[\"'"'"']?\\s*[:=]\\s*[\"'"'"']?)[^\\s\"'"'"',;]+"; "\(.k)\(.sep)[redacted]")
  | gsub("[A-Za-z0-9+/]{64,}={0,2}"; "[redacted]")
  | .[0:1000]) else . end;'
  CONDS='[.status.conditions[]? | {type, status, reason, message: (.message | redact)}]'

  collect() {
    local name="$1" filter="$2"
    shift 2
    if oc get "$@" -o json >"$TMP/raw" 2>"$TMP/err" && jq -c "$REDACT $filter" "$TMP/raw" >"$TMP/$name.json" 2>/dev/null; then
      :
    else
      local why="failed"
      grep -qi "forbidden" "$TMP/err" && why="forbidden"
      grep -qiE "not ?found|the server doesn't have a resource type" "$TMP/err" && why="not-found"
      jq -nc --arg e "$why" '{error: $e}' >"$TMP/$name.json"
    fi
    rm -f "$TMP/raw" "$TMP/err"
    echo "  $name: $(jq -r 'if .error then "not collected (" + .error + ")" else "collected" end' "$TMP/$name.json")" >&2
  }

  echo "Collecting read-only readiness evidence..." >&2
  collect clusterversion "{kind, spec: {channel: .spec.channel, upstream: (if .spec.upstream then \"configured\" else null end)},
  status: {desired: {version: .status.desired.version},
           history: [.status.history[]? | {version, state, completionTime}][:50],
           conditions: $CONDS,
           conditionalUpdates: [.status.conditionalUpdates[]? | {release: {version: .release.version}, risks: [.risks[]? | {name}],
                                conditions: [.conditions[]? | select(.type == \"Recommended\") | {type, status, reason}]}]}}" \
    clusterversion version
  collect clusteroperators "{kind: \"List\", items: [.items[] | {kind, metadata: {name: .metadata.name},
  status: {conditions: $CONDS, versions: [.status.versions[]? | select(.name == \"operator\") | {name, version}]}}]}" \
    clusteroperators
  collect mcp "{kind: \"List\", items: [.items[] | {kind, metadata: {name: .metadata.name}, spec: {paused: (.spec.paused // false)},
  status: {conditions: [.status.conditions[]? | select(.type == \"Updated\" or .type == \"Updating\" or .type == \"Degraded\") | {type, status, reason}],
           machineCount: .status.machineCount, updatedMachineCount: .status.updatedMachineCount, degradedMachineCount: .status.degradedMachineCount}}]}" \
    machineconfigpools
  collect subscriptions "{kind: \"List\", items: [.items[] | {kind, metadata: {name: .metadata.name, namespace: .metadata.namespace},
  spec: {name: .spec.name, channel: .spec.channel, source: .spec.source, installPlanApproval: .spec.installPlanApproval},
  status: {installedCSV: .status.installedCSV, currentCSV: .status.currentCSV, state: .status.state}}]}" \
    subscriptions.operators.coreos.com -A
  collect csv "{kind: \"List\", items: [.items[] | select((.metadata.labels[\"olm.copiedFrom\"] // \"\") == \"\") | {kind,
  metadata: {name: .metadata.name, namespace: .metadata.namespace},
  spec: {version: .spec.version},
  status: {phase: .status.phase},
  maxOpenShiftVersion: ((.metadata.annotations[\"olm.properties\"] // \"[]\") | (try fromjson catch []) | map(select(.type == \"olm.maxOpenShiftVersion\") | .value) | first // null)}]}" \
    clusterserviceversions.operators.coreos.com -A
  collect apirequestcounts "{kind: \"List\", items: [.items[] | select(.status.removedInRelease != null and .status.removedInRelease != \"\") | {kind,
  metadata: {name: .metadata.name}, status: {removedInRelease: .status.removedInRelease, requestCount: .status.requestCount}}]}" \
    apirequestcounts.apiserver.openshift.io
  collect admingates "{kind, data: ((.data // {}) | map_values(redact))}" configmap admin-gates -n openshift-config-managed
  collect adminacks "{kind, data: ((.data // {}) | with_entries(select(.key | startswith(\"ack-\")) | .value |= (. == \"true\")))}" configmap admin-acks -n openshift-config

  jq -n --arg at "$(date -u +%Y-%m-%dT%H:%M:%SZ)" \
    --slurpfile clusterversion "$TMP/clusterversion.json" --slurpfile clusteroperators "$TMP/clusteroperators.json" \
    --slurpfile mcp "$TMP/mcp.json" --slurpfile subscriptions "$TMP/subscriptions.json" --slurpfile csv "$TMP/csv.json" \
    --slurpfile apirequestcounts "$TMP/apirequestcounts.json" --slurpfile admingates "$TMP/admingates.json" --slurpfile adminacks "$TMP/adminacks.json" \
    '{kind: "OAAReadinessBundle", apiVersion: "v1", collector: "oaa-readiness-collector/1", collectedAt: $at,
      sections: {clusterversion: $clusterversion[0], clusteroperators: $clusteroperators[0], mcp: $mcp[0], subscriptions: $subscriptions[0],
                 csv: $csv[0], apirequestcounts: $apirequestcounts[0], admingates: $admingates[0], adminacks: $adminacks[0]}}' >"$TMP/bundle.json"

  if [ "$WANT_BUNDLE" = 1 ]; then
    cp "$TMP/bundle.json" "$OUT"
    if [ "$WANT_REPORT" = 1 ]; then
      echo "Wrote $OUT ($(wc -c <"$OUT") bytes). Optional: import it on Upgrade > Readiness." >&2
    else
      echo "Wrote $OUT ($(wc -c <"$OUT") bytes). Review it, then upload it on Upgrade > Readiness." >&2
      [ -n "$TARGET" ] || echo "Tip: add --target <version> (Architect shows the exact command per update) for a readiness report right here." >&2
    fi
  fi
fi

[ "$WANT_REPORT" = 1 ] || exit 0

# ---- Evaluation: one update (FROM -> TARGET), same rules as backend/src/upgradeReadiness.js ----
# Differences from the server, on purpose (see PROPOSAL.md section 1.4): "in progress" states are
# NOT READY (wait), the operator check is split into evidence (declared maximum) and your manual
# confirmation, stale or unreadable evidence is UNABLE, and only this one update is evaluated.
EVAL='
. as $b |
def minorOf: (tostring | capture("^4\\.(?<m>[0-9]+)\\.")? | .m | tonumber) // null;
def zOf: (tostring | capture("^4\\.[0-9]+\\.(?<z>[0-9]+)$")? | .z | tonumber) // null;
def kubeFor($m): {"20": 33, "21": 34, "22": 35}[($m // -1) | tostring];
def kubeNum: (tostring | capture("^1\\.(?<k>[0-9]+)")? | .k | tonumber) // null;
def sec($n): $b.sections[$n];
def ok($n): (sec($n) | type) == "object" and (sec($n).error == null);
def why($n): if (sec($n) | type) != "object" then "missing" else (sec($n).error // "invalid") end;
def cond($o; $t): ([$o.status.conditions[]? | select(.type == $t)] | first);
def st($o; $t): (cond($o; $t).status // "");
def mk($id; $title; $state; $req; $detail; $ev; $fix): {id: $id, title: $title, state: $state, required: $req, detail: $detail, evidence: $ev, resolve: $fix};
def unav($id; $title; $n; $ev): mk($id; $title; "UNAVAILABLE"; true; "Could not read it: \(why($n)).";  $ev;
  (if why($n) == "forbidden" then "The logged-in user may not read this. Log in as a user with the cluster-reader role, then run again."
   elif why($n) == "not-found" then "This resource was not found on this cluster (unsupported condition). Check it by hand (How to check in Architect)."
   else "The command failed (network, timeout or API error). Run again; if it keeps failing, run the command by hand." end));
def names($l): ($l | map(.metadata.name) | join(", "));
def cut($n): if length > $n then .[0:$n] + "..." else . end;

($target) as $T |
(sec("clusterversion")) as $cv |
(if ok("clusterversion") then
   ([$cv.status.desired.version, ([$cv.status.history[]? | select(.state == "Completed") | .version] | first)]
    | map(select(type == "string" and test("^4\\.[0-9]+\\.[0-9]+$"))) | first) // null
 else null end) as $running |
(if $from != "" then $from else $running end) as $F |
($F | minorOf) as $fm | ($T | minorOf) as $tm |
(if $fm == null or $tm == null then null elif $fm == $tm then "z-stream" else "minor" end) as $kind |
($kind == "minor") as $minor |
"oc get clusterversion version (status.desired.version, history, conditions)" as $E_CV |
"oc get clusteroperators (Available, Degraded, Progressing, Upgradeable)" as $E_CO |
"oc get machineconfigpools (Updated, Degraded, spec.paused, machine counts)" as $E_MCP |
"oc get csv -A (olm.maxOpenShiftVersion in olm.properties)" as $E_CSV |
"oc get apirequestcounts (status.removedInRelease, status.requestCount)" as $E_API |
"oc get configmap admin-gates -n openshift-config-managed; admin-acks -n openshift-config" as $E_ACK |
"oc get clusterversion version (status.conditionalUpdates[].conditions Recommended)" as $E_RISK |
(($b.collectedAt // "") | try fromdateiso8601 catch null) as $at |

[
  # Update context: the cluster must run the release this update starts from.
  ( if $T == "" then mk("update-context"; "Update evaluated"; "UNSUPPORTED"; true; "No --target given, so there is no update to evaluate."; "command line"; "Run the command Architect shows for this update (it includes --target).")
    elif ok("clusterversion") | not then unav("update-context"; "Current version"; "clusterversion"; $E_CV)
    elif $running == null then mk("update-context"; "Current version"; "UNAVAILABLE"; true; "ClusterVersion has no completed version."; $E_CV; "Run oc get clusterversion by hand.")
    elif $running == $T then mk("update-context"; "Current version"; "MISMATCH"; true; "The cluster already runs \($T); this update is done."; $E_CV; "Record it as completed in Architect and run the report for the next update.")
    elif $from != "" and $running != $from then mk("update-context"; "Current version"; "MISMATCH"; true; "The plan says this update starts at \($from), but the cluster runs \($running)."; $E_CV; "Use the update in Architect that starts at \($running), or compute the route again from \($running).")
    elif $fm == null or $tm == null or ([$fm, $tm] | any(. < 20 or . > 22)) then mk("update-context"; "Current version"; "UNSUPPORTED"; true; "\($F) -> \($T) is outside the versions this script knows (4.20 to 4.22)."; "command line"; "Use the collector served by the Architect version that made the plan.")
    elif $tm < $fm or $tm > $fm + 1 or ($tm == $fm and (($T | zOf) <= ($F | zOf))) then mk("update-context"; "Current version"; "UNSUPPORTED"; true; "\($F) -> \($T) is not a single forward update (one minor at most)."; "command line"; "Run the report for each update on the route separately.")
    else mk("update-context"; "Current version"; "PASS"; true; "The cluster runs \($running)\(if $from == "" then " (no --from given; taken from the cluster)" else ", as the plan says" end)."; $E_CV; null) end ),

  ( if ok("clusterversion") | not then unav("cvo-health"; "Cluster version operator"; "clusterversion"; $E_CV)
    else cond($cv; "Failing") as $f | cond($cv; "Progressing") as $p |
      if $f.status == "True" then mk("cvo-health"; "Cluster version operator"; "FAIL"; true; "Failing=True: \($f.reason // "") \(($f.message // "") | cut(300))"; $E_CV; "Run oc describe clusterversion version, fix the component the Failing message names. Do not start the update.")
      elif st($cv; "Available") != "True" then mk("cvo-health"; "Cluster version operator"; "FAIL"; true; "Available is not True."; $E_CV; "Run oc describe clusterversion version and resolve the cause first.")
      elif $p.status == "True" then mk("cvo-health"; "Cluster version operator"; "FAIL"; true; "Progressing=True: an update to \($cv.status.desired.version // "?") is still in progress."; $E_CV; "Wait until oc get clusterversion shows PROGRESSING False, then run this again.")
      else mk("cvo-health"; "Cluster version operator"; "PASS"; true; "Available=True, Failing=\($f.status // "absent"), Progressing=False."; $E_CV; null) end end ),

  ( if ok("clusterversion") | not then unav("cvo-upgradeable"; "Upgradeable condition"; "clusterversion"; $E_CV)
    else cond($cv; "Upgradeable") as $u |
      if $u.status == "False" then mk("cvo-upgradeable"; "Upgradeable condition"; (if $minor then "FAIL" else "WARN" end); $minor;
          "Upgradeable=False (\($u.reason // "no reason")): \(($u.message // "") | cut(300))\(if $minor then "" else " This blocks minor updates only." end)"; $E_CV;
          (if $minor then "Resolve the cause the message names (often an operator or an acknowledgement); the minor update cannot start before." else null end))
      else mk("cvo-upgradeable"; "Upgradeable condition"; "PASS"; $minor; "No Upgradeable=False condition."; $E_CV; null) end end ),

  ( if ok("clusterversion") and $channel != "" and ($cv.spec.channel // "") != $channel then
      mk("current-channel"; "Channel"; "INFO"; false; "The cluster is on \($cv.spec.channel // "no channel"); this update uses \($channel). The update instructions set it."; $E_CV; null)
    else empty end ),

  ( if ok("clusteroperators") | not then unav("cluster-operators"; "Cluster operators (OpenShift platform)"; "clusteroperators"; $E_CO)
    else (sec("clusteroperators").items // []) as $cos |
      [$cos[] | select(st(.; "Available") == "False")] as $down |
      [$cos[] | select(st(.; "Degraded") == "True")] as $deg |
      [$cos[] | select(st(.; "Upgradeable") == "False")] as $notUp |
      [$cos[] | select(st(.; "Progressing") == "True")] as $prog |
      ($notUp | map("\(.metadata.name) (\(cond(.; "Upgradeable").reason // "no reason"): \((cond(.; "Upgradeable").message // "") | cut(200)))") | join("; ")) as $nu |
      if ($cos | length) == 0 then mk("cluster-operators"; "Cluster operators (OpenShift platform)"; "UNAVAILABLE"; true; "No cluster operators were listed."; $E_CO; "Run oc get clusteroperators by hand.")
      elif ($down | length) > 0 or ($deg | length) > 0 then mk("cluster-operators"; "Cluster operators (OpenShift platform)"; "FAIL"; true;
          ([if ($down | length) > 0 then "Not available: \(names($down))." else empty end, if ($deg | length) > 0 then "Degraded: \(names($deg))." else empty end] | join(" ")); $E_CO;
          "Run oc describe clusteroperator <name> for each and follow its message.")
      elif ($notUp | length) > 0 and $minor then mk("cluster-operators"; "Cluster operators (OpenShift platform)"; "FAIL"; true; "Upgradeable=False: \($nu)"; $E_CO;
          (if (($notUp | map(.metadata.name) | index("operator-lifecycle-manager")) != null) or (($notUp | map(.metadata.name) | index("olm")) != null) then "These are OpenShift components (they cannot be uninstalled); fix the cause each message names. operator-lifecycle-manager (or olm, for OLM v1) reports this because an installed operator does not allow the next minor: update that operator (see Installed Operators (OLM) below)." else "These are OpenShift components (they cannot be uninstalled); fix the cause each message names, then run this again." end))
      elif ($prog | length) > 0 then mk("cluster-operators"; "Cluster operators (OpenShift platform)"; "FAIL"; true; "Still progressing: \(names($prog))."; $E_CO; "Wait until every operator shows PROGRESSING False, then run this again.")
      elif ($notUp | length) > 0 then mk("cluster-operators"; "Cluster operators (OpenShift platform)"; "WARN"; true; "Upgradeable=False (blocks minor updates only, not this one): \($nu)"; $E_CO; null)
      else mk("cluster-operators"; "Cluster operators (OpenShift platform)"; "PASS"; true; "All \($cos | length) cluster operators are available, not degraded, not progressing\(if $minor then " and not blocking minor updates" else "" end)."; $E_CO; null) end end ),

  ( if ok("mcp") | not then unav("mcp-health"; "Machine config pools"; "mcp"; $E_MCP)
    else (sec("mcp").items // []) as $pools |
      ($strategy == "cpo") as $cpo |
      [$pools[] | select(st(.; "Degraded") == "True")] as $deg |
      [$pools[] | select(.spec.paused == true and ($cpo | not))] as $paused |
      [$pools[] | select(.spec.paused == true and .metadata.name == "master")] as $masterPaused |
      [$pools[] | select(.spec.paused != true and (st(.; "Updated") != "True" or ((.status.updatedMachineCount // 0) < (.status.machineCount // 0))))] as $upd |
      if ($pools | length) == 0 then mk("mcp-health"; "Machine config pools"; "UNAVAILABLE"; true; "No pools were listed."; $E_MCP; "Run oc get mcp by hand.")
      elif ($deg | length) > 0 then mk("mcp-health"; "Machine config pools"; "FAIL"; true; "Degraded: \(names($deg))."; $E_MCP; "Run oc describe mcp <name>; fix the node it names (often a failed config or a drain blocked by a PodDisruptionBudget).")
      elif ($masterPaused | length) > 0 then mk("mcp-health"; "Machine config pools"; "FAIL"; true; "The master pool is paused."; $E_MCP; "Unpause the master pool before any update.")
      elif ($upd | length) > 0 then mk("mcp-health"; "Machine config pools"; "FAIL"; true; "Still updating: \($upd | map("\(.metadata.name) (\(.status.updatedMachineCount // "?")/\(.status.machineCount // "?") updated)") | join(", "))."; $E_MCP; "Wait until every pool shows UPDATED True with all machines updated, then run this again.")
      elif ($paused | length) > 0 then mk("mcp-health"; "Machine config pools"; "WARN"; true; "Paused: \(names($paused)). Nodes in a paused pool do not receive this update until the pool is unpaused."; $E_MCP; null)
      else mk("mcp-health"; "Machine config pools"; "PASS"; true; "\($pools | length) pool(s), every unpaused pool updated (\($pools | map("\(.metadata.name) \(.status.updatedMachineCount // "?")/\(.status.machineCount // "?")") | join(", "))), none degraded\(if $cpo then "; paused non-master pools are expected for Control Plane Only" else "" end)."; $E_MCP; null) end end ),

  ( if $strategy != "cpo" then empty
    elif ok("mcp") | not then unav("cpo-topology"; "Control Plane Only: pools to pause"; "mcp"; $E_MCP)
    else [sec("mcp").items[]? | select(.metadata.name != "master")] as $nm |
      if ($nm | length) > 0 then mk("cpo-topology"; "Control Plane Only: pools to pause"; "PASS"; true; "Non-master pools: \(names($nm))."; $E_MCP; null)
      else mk("cpo-topology"; "Control Plane Only: pools to pause"; "FAIL"; true; "Only the master pool exists."; $E_MCP; "Use a standard update.") end end ),

  ( if $minor | not then mk("operator-max-version"; "Installed Operators (OLM): maximum OpenShift version"; "N/A"; false; "Not used for an update within 4.\($fm // "?")."; $E_CSV; null)
    elif ok("csv") | not then unav("operator-max-version"; "Installed Operators (OLM): maximum OpenShift version"; "csv"; $E_CSV)
    else (sec("csv").items // []) as $csvs |
      [$csvs[] | select((.maxOpenShiftVersion // "" | tostring | test("^4\\.[0-9]+")) )] as $capped |
      [$capped[] | select((.maxOpenShiftVersion | tostring | capture("^4\\.(?<m>[0-9]+)").m | tonumber) < $tm)] as $blk |
      if ($blk | length) > 0 then mk("operator-max-version"; "Installed Operators (OLM): maximum OpenShift version"; "FAIL"; true;
          "Installed operators that do not allow 4.\($tm): \($blk | map("\(.metadata.namespace)/\(.metadata.name) (maximum \(.maxOpenShiftVersion))") | join(", "))."; $E_CSV;
          "Update each to a version that allows 4.\($tm) (change its channel if it is version-named) from the content mirrored for this stage. Removing an operator can delete the data it manages; follow its documentation first.")
      else mk("operator-max-version"; "Installed Operators (OLM): maximum OpenShift version"; "PASS"; true; "\($csvs | length) operator version(s) read; none declares a maximum below 4.\($tm) (\($capped | length) declare one). OLM will not block this update; that alone does not prove support (see the manual list)."; $E_CSV; null) end end ),

  ( if $minor | not then mk("api-removals"; "Removed APIs"; "N/A"; false; "No Kubernetes version change within 4.\($fm // "?")."; $E_API; null)
    elif kubeFor($fm) == null or kubeFor($tm) == null then mk("api-removals"; "Removed APIs"; "UNSUPPORTED"; true; "The Kubernetes version of 4.\($fm) or 4.\($tm) is not known to this script."; $E_API; "Use the collector served by the Architect version that made the plan.")
    elif ok("apirequestcounts") | not then unav("api-removals"; "Removed APIs"; "apirequestcounts"; $E_API)
    else kubeFor($fm) as $kf | kubeFor($tm) as $kt |
      [sec("apirequestcounts").items[]? | select((.status.removedInRelease | kubeNum) as $k | $k != null and $k > $kf and $k <= $kt)] as $on |
      [$on[] | select((.status.requestCount // 0) > 0)] as $used |
      if ($used | length) > 0 then mk("api-removals"; "Removed APIs"; "FAIL"; true; "Still in use (last 24 h) and removed in Kubernetes 1.\($kt): \($used[0:12] | map("\(.metadata.name) (\(.status.requestCount) requests)") | join(", "))\(if ($used | length) > 12 then " and \(($used | length) - 12) more" else "" end)."; $E_API; "Find the clients (How to check in Architect) and migrate them, then run this again.")
      else mk("api-removals"; "Removed APIs"; "PASS"; true; "No requests in the last 24 h to an API removed in Kubernetes 1.\($kt)\(if ($on | length) > 0 then " (\($on | length) such API(s) exist, all unused)" else "" end). Clients that run less often than daily do not show here."; $E_API; null) end end ),

  ( if $minor | not then mk("admin-acks"; "Administrator acknowledgements"; "N/A"; false; "Required only for minor updates."; $E_ACK; null)
    elif ok("admingates") | not then unav("admin-acks"; "Administrator acknowledgements"; "admingates"; $E_ACK)
    else "ack-4.\($fm)-" as $p |
      [(sec("admingates").data // {}) | to_entries[] | select(.key | startswith($p))] as $rel |
      (if ok("adminacks") then (sec("adminacks").data // {}) else null end) as $acks |
      [$rel[] | select(($acks // {})[.key] != true)] as $open |
      if ($rel | length) == 0 then mk("admin-acks"; "Administrator acknowledgements"; "PASS"; true; "The cluster lists no acknowledgement for leaving 4.\($fm)."; $E_ACK; null)
      elif ($open | length) == 0 and $acks != null then mk("admin-acks"; "Administrator acknowledgements"; "PASS"; true; "Every acknowledgement for leaving 4.\($fm) was given: \($rel | map(.key) | join(", "))."; $E_ACK; null)
      elif $acks == null then mk("admin-acks"; "Administrator acknowledgements"; "UNAVAILABLE"; true; "Required: \($rel | map(.key) | join(", ")); admin-acks could not be read (\(why("adminacks"))), so whether they were given is unknown."; $E_ACK; "Log in as a user who can read configmap admin-acks in openshift-config, then run again.")
      else mk("admin-acks"; "Administrator acknowledgements"; "FAIL"; true; "Not yet acknowledged: \($open | map("\(.key) - \((.value // "") | tostring | cut(200))") | join("; "))."; $E_ACK; "Review and resolve what each describes, then acknowledge it (oc -n openshift-config patch cm admin-acks ...; this CHANGES the cluster).") end end ),

  ( ($risks | if . == "" or . == "none" then [] else split(",") end) as $rk |
    if ok("clusterversion") | not then unav("conditional-risk"; "Conditional update risks"; "clusterversion"; $E_RISK)
    else ([$cv.status.conditionalUpdates[]? | select(.release.version == $T)] | first) as $cu |
      ([$cu.conditions[]? | select(.type == "Recommended")] | first) as $rec |
      if $cu != null and $rec.status == "True" then mk("conditional-risk"; "Conditional update risks"; "WARN"; true; "The cluster evaluated the risks of \($T) (\($cu.risks | map(.name) | join(", "))) and found Recommended=True."; $E_RISK; null)
      elif $cu != null then mk("conditional-risk"; "Conditional update risks"; "FAIL"; true; "The cluster evaluated \($T) as Recommended=\($rec.status // "Unknown") (\($rec.reason // "no reason")); risks: \($cu.risks | map(.name) | join(", "))."; $E_RISK; "Read each risk and choose another target on the route. Architect never generates commands that accept a not-recommended update.")
      elif ($rk | length) > 0 then mk("conditional-risk"; "Conditional update risks"; "UNAVAILABLE"; true; "Architect lists risks for \($T) (\($rk | join(", "))), but the cluster did not evaluate them (update service \(if $cv.spec.upstream then "configured" else "not configured" end))."; $E_RISK; "Evaluate the risks per their documentation. Your judgment is recorded in Architect as yours; it never makes this report ready.")
      elif $risks_given == "1" then mk("conditional-risk"; "Conditional update risks"; "PASS"; true; "Architect lists no risk for \($T) and the cluster lists none."; $E_RISK; null)
      elif $cv.spec.upstream then mk("conditional-risk"; "Conditional update risks"; "PASS"; true; "The cluster (update service configured) lists no conditional risk for \($T)."; $E_RISK; null)
      else mk("conditional-risk"; "Conditional update risks"; "UNAVAILABLE"; true; "Unknown: no --risks was given and the cluster has no update service to evaluate risks."; $E_RISK; "Run the exact command Architect shows for this update (it includes --risks).") end end ),

  ( if $evaluated_file == "" then mk("evidence-age"; "Evidence age"; "PASS"; true; "Collected just now."; "this run"; null)
    elif $at == null then mk("evidence-age"; "Evidence age"; "UNAVAILABLE"; true; "The bundle has no valid collection time."; "bundle collectedAt"; "Collect again.")
    elif (now - $at) > 86400 then mk("evidence-age"; "Evidence age"; "UNAVAILABLE"; true; "The bundle was collected \($b.collectedAt) (\(((now - $at) / 3600) | floor) h ago); too old to confirm readiness now."; "bundle collectedAt"; "Run the script against the cluster right before the update.")
    else mk("evidence-age"; "Evidence age"; "PASS"; true; "Collected \($b.collectedAt) (\(((now - $at) / 3600) | floor) h ago)."; "bundle collectedAt"; null) end )
] as $checks |

[ "etcd backup taken right before this update and copied off the cluster (cluster-backup.sh).",
  "Release \($T) content and its signature are in the mirror registry, and the cluster has the release signature ConfigMap (oc-mirror cluster-resources applied).",
  (if $minor then "Each installed operator supports 4.\($tm) (no declared maximum is not proof of support; check version-named channels such as stable-4.\($tm))." else empty end),
  (if $method == "osus" or $method == "console" then "The OpenShift Update Service answers and ClusterVersion upstream points to it." else empty end),
  (if $strategy == "cpo" then "The paused-pool window fits the documented limit, and the cluster is entitled to EUS." else empty end)
] as $manual |

[$checks[] | select(.state == "FAIL")] as $fail |
[$checks[] | select(.required and (.state == "MISMATCH" or .state == "UNSUPPORTED"))] as $ctx |
[$checks[] | select(.required and .state == "UNAVAILABLE")] as $un |
{ kind: "OAAReadinessReport", apiVersion: "v1alpha1", generator: $self,
  evidence: {collectedAt: $b.collectedAt, source: (if $evaluated_file == "" then "read by this run" else "bundle file" end)},
  update: {from: $F, target: (if $T == "" then null else $T end), stage: (if $stage == "" then null else $stage end), kind: $kind, strategy: $strategy, channel: (if $channel == "" then null else $channel end)},
  cluster: {version: $running, channel: (if ok("clusterversion") then $cv.spec.channel else null end)},
  outcome: (if ($ctx | length) > 0 then "UNABLE" elif ($fail | length) > 0 then "NOT_READY" elif ($un | length) > 0 then "UNABLE" else "READY" end),
  checks: $checks, manual: $manual }
'

RENDER='
def tag: {PASS: "[ OK ]", FAIL: "[FAIL]", WARN: "[WARN]", UNAVAILABLE: "[ ?? ]", MISMATCH: "[ ?? ]", UNSUPPORTED: "[ ?? ]", "N/A": "[ -- ]", INFO: "[INFO]"}[.state];
def row: "  \(tag) \(.title): \(.detail)", "         Evidence: \(.evidence)", (if .resolve then "         Resolve : \(.resolve)" else empty end);
. as $r |
[.checks[] | select(.state == "FAIL")] as $fail |
[.checks[] | select(.required and (.state == "UNAVAILABLE" or .state == "MISMATCH" or .state == "UNSUPPORTED"))] as $un |
[.checks[] | select(.state == "WARN" or .state == "INFO")] as $warn |
[.checks[] | select(.state == "PASS" or .state == "N/A")] as $pass |
"OpenShift Airgap Architect - cluster readiness report (read-only; nothing was sent anywhere)",
"Update evaluated : \(.update.from // "?") -> \(.update.target // "(no target given)")\(if .update.stage then "  (stage \(.update.stage))" else "" end)  \(.update.kind // "") update, \(.update.strategy)",
"Cluster          : runs \(.cluster.version // "unknown"), channel \(.cluster.channel // "unknown")",
"Evidence         : collected \(.evidence.collectedAt // "at an unknown time") (\(.evidence.source))",
"",
( if .outcome == "READY" then
    "RESULT: READY for the update to \(.update.target) (based on the evidence collected)",
    "  Every required check passed. \($warn | length) warning(s) to review. This report does not cover the items",
    "  listed under \"Not covered\"; they are yours to do and are never counted as ready."
  elif .outcome == "NOT_READY" then
    "RESULT: NOT READY for the update to \(.update.target)",
    "  \($fail | length) check(s) failed. Resolve them (see Resolve), then run this script again."
  else
    "RESULT: UNABLE TO CONFIRM readiness for the update to \(.update.target // "(no target)")",
    "  \($un | length) required check(s) could not be evaluated. This is not a finding about cluster health."
  end ),
"",
(if ($fail | length) > 0 then "Failed (cluster evidence shows a problem)", ($fail[] | row), "" else empty end),
(if ($un | length) > 0 then "Could not confirm (permission, missing data, plan mismatch or unsupported)", ($un[] | row), "" else empty end),
(if ($warn | length) > 0 then "Warnings and notes (do not block this update)", ($warn[] | row), "" else empty end),
(if ($pass | length) > 0 then "Passed / not applicable", ($pass[] | "  \(tag) \(.title): \(.detail)", "         Evidence: \(.evidence)"), "" else empty end),
"Not covered by this report (do these yourself; never counted as ready)",
(.manual[] | "  [ ME ] \(.)"),
"",
"Exit code: \({READY: 0, NOT_READY: 1, UNABLE: 2}[.outcome])"
'

if ! jq --arg target "$TARGET" --arg from "$FROM" --arg stage "$STAGE" --arg strategy "$STRATEGY" --arg channel "$CHANNEL" \
     --arg risks "$RISKS" --arg risks_given "$RISKS_GIVEN" --arg method "$METHOD" --arg self "$SELF" --arg evaluated_file "$EVALUATE" \
     "$EVAL" "$TMP/bundle.json" >"$TMP/report.json" 2>"$TMP/jqerr"; then
  cat "$TMP/jqerr" >&2
  unable_preflight "evaluation-failed" "The evaluation itself failed (unexpected data); no conclusion was drawn." "Report this with the bundle; check by hand meanwhile."
fi
emit "$(jq -r "$RENDER" "$TMP/report.json")"
case "$(jq -r .outcome "$TMP/report.json")" in READY) exit 0 ;; NOT_READY) exit 1 ;; *) exit 2 ;; esac
