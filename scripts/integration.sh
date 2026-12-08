#!/usr/bin/env bash
# Integration tests inside real Pi, in a container with no network and no keys, using the
# scripted mock provider (test/fixtures/mock-provider.ts).
#
#   scripts/integration.sh [stepup|floor|subtask|probe|off|grepmiss|all]
#   scripts/integration.sh [s1|s2|s3|s4|scenarios]   interim scenarios, production-shaped policy and prices
#
# Outputs land in tmp/integration/<script>/ (traces/, pi.jsonl, stderr.txt).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/tmp/integration"
IMAGE="${IMAGE:-node:22-slim}"
PI="/plugin/node_modules/@earendil-works/pi-coding-agent/dist/bundle/cli.js"

run() {
  local name="$1" script="$2"; shift 2
  local dir="$OUT/$name"
  rm -rf "$dir"; mkdir -p "$dir/traces" "$dir/task"
  docker run --rm --network none --user "$(id -u):$(id -g)" -e HOME=/tmp/home \
    -v "$ROOT:/plugin:ro" -v "$dir:/out" -w /out/task \
    -e PI_ROUTER_POLICY="/plugin/test/fixtures/${POLICY_FILE:-policy.mock.yaml}" \
    -e PI_ROUTER_TRACE_DIR=/out/traces \
    -e PI_ROUTER_TASK_ID="integration-$name" \
    -e MOCK_SCRIPT="$script" \
    "${EXTRA_ENV[@]}" \
    "$IMAGE" sh -c "node $PI $* > /out/pi.jsonl 2> /out/stderr.txt; echo exit=\$? >> /out/stderr.txt"
  echo "== $name: $(tail -1 "$dir/stderr.txt")  traces: $(cat "$dir"/traces/*.jsonl 2>/dev/null | wc -l) lines"
}

EXTRA_ENV=(-e PI_ROUTER_ENGINE="${PI_ROUTER_ENGINE:-rules}")
what="${1:-all}"
ROUTER="-e /plugin/test/fixtures/mock-provider.ts -e /plugin/src/index.ts --model router/auto -p --mode json --no-session"

[[ $what == stepup || $what == all ]] && run stepup stepup "$ROUTER 'Fix the failing build'"
[[ $what == grepmiss || $what == all ]] && run grepmiss grepmiss "$ROUTER 'Remove the legacy parser if it is still used'"
[[ $what == floor || $what == all ]] && run floor floor "$ROUTER 'Tidy up the helper module'"
if [[ $what == subtask || $what == all ]]; then
  EXTRA_ENV+=(-e PI_ROUTER_CHILD_EXTENSIONS=/plugin/test/fixtures/mock-provider.ts)
  run subtask subtask "$ROUTER 'Create the file via a sub-task'"
  EXTRA_ENV=(-e PI_ROUTER_ENGINE="${PI_ROUTER_ENGINE:-rules}")
fi
if [[ $what == off || $what == all ]]; then
  EXTRA_ENV=(-e PI_ROUTER=off)
  run off stepup "$ROUTER 'Fix the failing build'"
  EXTRA_ENV=(-e PI_ROUTER_ENGINE="${PI_ROUTER_ENGINE:-rules}")
fi
if [[ $what == probe || $what == all ]]; then
  run probe short "-e /plugin/test/fixtures/mock-provider.ts -e /plugin/test/fixtures/setmodel-probe.ts --model mock/strong -p --mode json --no-session 'Say two things'"
  grep PROBE "$OUT/probe/stderr.txt" || true
fi

# Interim scenarios: production-shaped policy (policy.yaml 2.0.0 with mock models) and catalog.
scenario() {
  local name="$1" script="$2" prompt="$3"; shift 3
  EXTRA_ENV=(-e PI_ROUTER_ENGINE=rules -e MOCK_CATALOG=prod -e MOCK_BASE_TOKENS="${MOCK_BASE_TOKENS:-24000}" -e MOCK_OUTPUT_TOKENS="${MOCK_OUTPUT_TOKENS:-350}" -e MOCK_LATENCY_MS="${MOCK_LATENCY_MS:-1500}" "$@")
  POLICY_FILE=policy.prodshape.yaml run "$name" "$script" "$ROUTER '$prompt'"
  EXTRA_ENV=(-e PI_ROUTER_ENGINE="${PI_ROUTER_ENGINE:-rules}")
}
[[ $what == s1 || $what == scenarios ]] && scenario s1 harmless "Is LegacyParser still used anywhere?"
[[ $what == s2 || $what == scenarios ]] && scenario s2 bigsession "Find why the settlement batcher double-settles and fix it"
[[ $what == s3 || $what == scenarios ]] && scenario s3 ratelimit "How does the settlement batcher size its worker pool?" -e MOCK_FAIL_MODEL=cheap -e MOCK_FAIL_KIND=ratelimit -e MOCK_FAIL_AT=4
[[ $what == s4 || $what == scenarios ]] && scenario s4 floorchild "Rename round_half_even to round_bankers" -e MOCK_CHILD_SCRIPT=floorchild -e PI_ROUTER_CHILD_EXTENSIONS=/plugin/test/fixtures/mock-provider.ts
true
