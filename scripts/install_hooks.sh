#!/usr/bin/env bash
# Install this repo's git hooks. A hook that lives only in .git/hooks is invisible to
# every other clone — that is how a "pre-push gate" silently does not exist.
# Reviewer finding 2026-12-23.
#
#   bash scripts/install-hooks.sh
#
# Note: `git push --no-verify` bypasses any local hook, so the CI job
# (.github/workflows/publish-gate.yml) is the backstop that actually holds. Both are
# required; neither alone is a lock.
set -euo pipefail
root=$(git rev-parse --show-toplevel)
hooks_src="$root/scripts/hooks"
hooks_dst="$root/.git/hooks"
mkdir -p "$hooks_dst"
for f in "$hooks_src"/*; do
  [ -f "$f" ] || continue
  name=$(basename "$f")
  cp "$f" "$hooks_dst/$name"
  chmod +x "$hooks_dst/$name"
  echo "installed $name"
done
echo
echo "verify with:  echo 'refs/heads/main $(git rev-parse HEAD) refs/heads/main 0000000000000000000000000000000000000000' | sh .git/hooks/pre-push origin x"
echo "expected: refusal while no live-approved tag points at HEAD"
