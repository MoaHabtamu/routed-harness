#!/usr/bin/env bash
# Proves the plugin loads and routes inside a real Harbor run, with no API keys:
# the Best agent (harbor/routed_pi.py) on a one-file local task, against the scripted mock provider.
#   scripts/harbor-smoke.sh            -> job in tmp/harbor-jobs/smoke-<time>/
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
rm -rf harbor/extra && mkdir -p harbor/extra
cp test/fixtures/mock-provider.ts test/fixtures/policy.mock.yaml harbor/extra/
trap 'rm -rf "$ROOT/harbor/extra"' EXIT
PYTHONPATH="$ROOT/harbor" uvx --python 3.13 --from harbor==0.28.0 harbor run \
  -p harbor/smoke-task -a routed_pi:RoutedPi -m router/auto \
  --ak version=1.8.0 --skip-credential-checks -y -n 1 \
  --ae PI_ROUTER_POLICY=/installed-agent/routed-harness/extra/policy.mock.yaml \
  --ae MOCK_SCRIPT=stepup \
  -o tmp/harbor-jobs --job-name "smoke-$(date +%Y%m%d-%H%M%S)"
