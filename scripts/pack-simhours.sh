#!/usr/bin/env bash
# Check and zip each Sim Hours scenario in interim/world/scenarios/ together with interim/world/world.yaml,
# for the Author page's Import & check. Needs the simhours-scenario-author skill in ~/.claude/skills.
# Usage: scripts/pack-simhours.sh [OUT_DIR] [scenario-id ...]
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SKILL="${SIMHOURS_SKILL:-$HOME/.claude/skills/simhours-scenario-author}"
OUT="${1:-$ROOT/../simhours-packages}"; shift || true
mkdir -p "$OUT"
ids=("$@"); [ ${#ids[@]} -eq 0 ] && ids=($(ls "$ROOT/interim/world/scenarios"))
for id in "${ids[@]}"; do
  tmp="$(mktemp -d)"
  cp "$ROOT/interim/world/scenarios/$id/"*.yaml "$tmp/"
  cp "$ROOT/interim/world/world.yaml" "$tmp/"
  echo "== $id"
  python3 "$SKILL/scripts/pack.py" "$tmp" --out "$OUT/$id.zip"
  rm -rf "$tmp"
done
