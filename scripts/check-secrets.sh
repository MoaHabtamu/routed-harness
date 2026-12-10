#!/usr/bin/env bash
# Fail if anything under the given paths (default: runs traces) looks like an API key, or
# contains the value of a key set in .env / the environment.
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"; cd "$ROOT"
[[ -f .env ]] && set -a && . ./.env && set +a
PATHS=("${@:-runs traces}"); PATHS=(${PATHS[@]})
bad=0
if grep -rIlE '(^|[^A-Za-z0-9_-])(sk-ant-[A-Za-z0-9_-]{20,}|sk-(proj-)?[A-Za-z0-9_-]{32,}|sk-or-v1-[a-f0-9]{32,}|AIza[0-9A-Za-z_-]{35}|LLM\|[0-9]+\|[A-Za-z0-9_-]{20,})' "${PATHS[@]}" 2>/dev/null; then bad=1; fi
for k in META_API_KEY ANTHROPIC_API_KEY OPENAI_API_KEY OPENROUTER_API_KEY GEMINI_API_KEY DEEPSEEK_API_KEY; do
  v="${!k:-}"; [[ ${#v} -ge 12 ]] || continue
  if grep -rIlF -- "$v" "${PATHS[@]}" 2>/dev/null; then echo "contains \$$k" >&2; bad=1; fi
done
if find "${PATHS[@]}" -name "auth.json" 2>/dev/null | grep -q .; then echo "contains auth.json" >&2; bad=1; fi
[[ $bad == 0 ]] && echo "no secrets found in ${PATHS[*]}" || { echo "SECRETS FOUND: do not commit" >&2; exit 1; }
