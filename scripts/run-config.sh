#!/usr/bin/env bash
# Run one configuration through Harbor on a list of SWE-rebench task ids.
#
#   scripts/run-config.sh <A|B|Best> <ids-file> [jobs-dir]
#
#   A     Pi 1.8.0 pinned to the policy's strong model, default effort (Harbor's stock pi agent)
#   B     Pi 1.8.0 pinned to the policy's cheap model (stock pi agent)
#   Best  Pi 1.8.0 + routed-harness on router/auto (harbor/routed_pi.py), engine $PI_ROUTER_ENGINE (default rules)
#
# <ids-file> holds one task id per line; HELDOUT.md works as is (bullets, backticks and
# comment lines are ignored). API keys are read from .env (never committed) or the environment.
# Output: <jobs-dir>/<config>-<time>/. Run scripts/check-secrets.sh before committing runs/.
#
# Environment: N_CONCURRENT (default 2), PI_ROUTER_ENGINE, DATASET (default
# swe-rebench/swe-rebench-leaderboard), EXTRA_HARBOR_ARGS.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
CONFIG="${1:?config A|B|Best}"; IDS="${2:?ids file}"; JOBS="${3:-runs/$CONFIG}"
PI_VERSION=1.8.0
HARBOR="uvx --python 3.13 --from harbor==0.28.0 harbor"
DATASET="${DATASET:-swe-rebench/swe-rebench-leaderboard}"
[[ -f .env ]] && set -a && . ./.env && set +a

model_of() { source ~/.nvm/nvm.sh >/dev/null 2>&1 || true; node -e '
  const {parse}=require("yaml"); const p=parse(require("fs").readFileSync("policy/policy.yaml","utf8"));
  process.stdout.write(p.models[process.argv[1]].model)' "$1"; }

mapfile -t TASKS < <(sed -E -e 's/`//g' -e 's/^[[:space:]]*([-*]|[0-9]+[.)])[[:space:]]*//' "$IDS" | grep -Eo '^([A-Za-z0-9_.-]+/)?[A-Za-z0-9_.-]+__[A-Za-z0-9_.-]+' | sort -u)
[[ ${#TASKS[@]} -gt 0 ]] || { echo "no task ids in $IDS" >&2; exit 1; }
INCLUDE=()
for t in "${TASKS[@]}"; do
  if [[ "$t" != */* && "$DATASET" == swe-rebench/* ]]; then t="swe-rebench/$t"; fi
  INCLUDE+=(-i "$t")
done

# API keys are NOT passed with --ae: Harbor writes --ae values into config.json and result.json
# in plain text. PoolPi (A and B, no plugin) and RoutedPi (Best) forward provider keys at run time
# and inject policy/models.json + ~/.pi/agent/auth.json into the container (harbor/routed_pi.py).
export META_API_KEY ANTHROPIC_API_KEY OPENAI_API_KEY OPENROUTER_API_KEY GEMINI_API_KEY DEEPSEEK_API_KEY 2>/dev/null || true
export PYTHONPATH="$ROOT/harbor${PYTHONPATH:+:$PYTHONPATH}"

case "$CONFIG" in
  A)    AGENT=(-a routed_pi:PoolPi -m "$(model_of strong)" --skip-credential-checks) ;;
  B)    AGENT=(-a routed_pi:PoolPi -m "$(model_of cheap)" --skip-credential-checks) ;;
  Best) AGENT=(-a routed_pi:RoutedPi -m router/auto --skip-credential-checks --ae "PI_ROUTER_ENGINE=${PI_ROUTER_ENGINE:-rules}") ;;
  *) echo "config must be A, B or Best" >&2; exit 1 ;;
esac

NAME="$CONFIG-$(date -u +%Y%m%dT%H%M%SZ)"
echo "== $CONFIG on ${#TASKS[@]} tasks -> $JOBS/$NAME (${AGENT[*]:0:4})"
$HARBOR run -d "$DATASET" "${INCLUDE[@]}" "${AGENT[@]}" --ak version=$PI_VERSION \
  -n "${N_CONCURRENT:-2}" -y -o "$JOBS" --job-name "$NAME" ${EXTRA_HARBOR_ARGS:-}
