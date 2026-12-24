#!/usr/bin/env python3
"""publish_gate.py - the one thing that stands between a good branch and a live site.

Owner rule (locked 2026-12-22): a game app is NOT live until the owner personally
verifies it is 100%. Nothing deployed, no exceptions, no "it's green so ship it".

Mechanism, deliberately not foolable by a passing test suite:
  * A publish is authorised by an annotated git tag `live-approved` pointing at
    the EXACT commit being pushed.
  * The pre-push hook refuses to push refs/heads/main whose commit is not the
    tag target.
  * CI (.github/workflows/publish-gate.yml) fails the build when main moves
    without that tag, so an unauthorised publish is a red X, not a quiet success.

Usage:
  python scripts/publish_gate.py check [--rev REV]     # exit 0 only if approved
  python scripts/publish_gate.py approve --rev REV --by NAME --note TEXT
      ^ ONLY after the owner has verified the build. Creating this tag yourself
        because the gates are green is exactly the failure this file exists to
        prevent.
  python scripts/publish_gate.py revoke                # delete the tag
"""
from __future__ import annotations

import argparse
import subprocess
import sys

TAG = "live-approved"


def git(*args: str) -> str:
    out = subprocess.run(("git",) + args, capture_output=True, text=True)
    if out.returncode != 0:
        return ""
    return out.stdout.strip()


def git_ok(*args: str) -> bool:
    """Success must be judged by exit status, not stdout: `git tag -a -m` prints nothing on success."""
    return subprocess.run(("git",) + args, capture_output=True, text=True).returncode == 0


def rev_of(rev: str) -> str:
    return git("rev-parse", "--verify", rev + "^{commit}")


def tag_target() -> str:
    return rev_of(TAG)


def check(rev: str) -> int:
    target = tag_target()
    commit = rev_of(rev)
    if not commit:
        print(f"publish_gate: cannot resolve {rev!r}")
        return 2
    if not target:
        print("publish_gate: NO APPROVAL TAG")
        print(f"  commit {commit} is not authorised to be live.")
        print("  The owner must verify the build, then: python scripts/publish_gate.py approve --rev " + commit[:12])
        return 1
    if target != commit:
        print("publish_gate: APPROVAL IS FOR A DIFFERENT COMMIT")
        print(f"  approved: {target}")
        print(f"  pushing : {commit}")
        print("  Re-approve the exact commit the owner actually verified.")
        return 1
    print(f"publish_gate: APPROVED - {commit} carries the owner's {TAG} tag")
    return 0


def approve(rev: str, by: str, note: str) -> int:
    commit = rev_of(rev)
    if not commit:
        print(f"publish_gate: cannot resolve {rev!r}")
        return 2
    git("tag", "-d", TAG)
    msg = f"live-approved by {by or 'owner'}: {note or 'verified 100% by owner'}"
    if not git_ok("tag", "-a", TAG, commit, "-m", msg):
        print("publish_gate: failed to create tag")
        return 2
    print(f"publish_gate: tagged {commit} as {TAG} ({msg})")
    return 0


def revoke() -> int:
    if not tag_target():
        print("publish_gate: no approval tag to revoke")
        return 0
    git("tag", "-d", TAG)
    print(f"publish_gate: {TAG} removed - main is unprotected until the next approval")
    return 0


def main() -> int:
    ap = argparse.ArgumentParser(description="Gate the deploy branch behind owner verification.")
    sub = ap.add_subparsers(dest="cmd", required=True)
    c = sub.add_parser("check")
    c.add_argument("--rev", default="HEAD")
    a = sub.add_parser("approve")
    a.add_argument("--rev", default="HEAD")
    a.add_argument("--by", default="")
    a.add_argument("--note", default="")
    sub.add_parser("revoke")
    ns = ap.parse_args()
    if ns.cmd == "check":
        return check(ns.rev)
    if ns.cmd == "approve":
        return approve(ns.rev, ns.by, ns.note)
    return revoke()


if __name__ == "__main__":
    sys.exit(main())
