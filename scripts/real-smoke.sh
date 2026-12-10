#!/usr/bin/env bash
# One small real task through Pi 1.8.0 + this plugin on router/auto, with the production policy
# and real providers: Sol 6.2 through the Codex plan (openai-codex) and Muse Ember 1.1 directly
# through Meta's Model API (dev.meta.ai, provider `meta`, META_API_KEY). Runs in a container; the
# host's Pi login (auth.json) is copied in read-only and META_API_KEY is passed through the
# environment (or loaded from .env). Nothing secret is written under the repo except that copy,
# which is deleted on exit.
#
#   META_API_KEY=... scripts/real-smoke.sh [name]   -> tmp/real-smoke/<name>/ (traces/, pi.jsonl)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
[[ -f "$ROOT/.env" ]] && set -a && . "$ROOT/.env" && set +a
NAME="${1:-run-$(date -u +%Y%m%dT%H%M%SZ)}"
D="$ROOT/tmp/real-smoke/$NAME"
AUTH="${PI_AUTH_FILE:-$HOME/.pi/agent/auth.json}"
: "${META_API_KEY:?set META_API_KEY (from dev.meta.ai) in the environment or routed-harness/.env}"
[[ -f $AUTH ]] || { echo "no Pi login at $AUTH (run pi and /login to the Codex plan)" >&2; exit 1; }

rm -rf "$D"; mkdir -p "$D/agent" "$D/task" "$D/traces"
trap 'rm -f "$D/agent/auth.json"' EXIT
install -m 600 "$AUTH" "$D/agent/auth.json"
cp "$ROOT/policy/models.json" "$D/agent/models.json"

# The task: a slug helper with three failing tests.
cat > "$D/task/slug.js" <<'EOF'
// Turn a title into a URL slug: lowercase, words joined by single dashes, no leading/trailing dashes.
export function slugify(title) {
  return title.toLowerCase().replace(/[^a-z0-9]/g, "-");
}
EOF
cat > "$D/task/slug.test.js" <<'EOF'
import { test } from "node:test";
import assert from "node:assert/strict";
import { slugify } from "./slug.js";
test("basic", () => assert.equal(slugify("Hello World"), "hello-world"));
test("punctuation collapses", () => assert.equal(slugify("Hello,  World!"), "hello-world"));
test("trims dashes", () => assert.equal(slugify("  --Rust & Go--  "), "rust-go"));
EOF
echo '{"type":"module"}' > "$D/task/package.json"

PI=/plugin/node_modules/@earendil-works/pi-coding-agent/dist/bundle/cli.js
docker run --rm --user "$(id -u):$(id -g)" -e HOME=/tmp/home \
  -v "$ROOT:/plugin:ro" -v "$D:/out" -w /out/task \
  -e PI_CODING_AGENT_DIR=/out/agent -e META_API_KEY \
  -e PI_ROUTER_TRACE_DIR=/out/traces -e PI_ROUTER_TASK_ID="real-smoke-$NAME" -e PI_ROUTER_ENGINE="${PI_ROUTER_ENGINE:-rules}" \
  node:22-slim sh -c "node $PI -e /plugin/src/index.ts --model router/auto -p --mode json --no-session \
    'The tests in slug.test.js fail. Run them with: node --test. Fix slug.js so they pass.' \
    > /out/pi.jsonl 2> /out/stderr.txt; echo exit=\$? >> /out/stderr.txt"
echo "== $NAME: $(tail -1 "$D/stderr.txt")  tests: $(cd "$D/task" && node --test 2>&1 | grep -E '^(#|ℹ) (pass|fail)' | tr '\n' ' ')"
