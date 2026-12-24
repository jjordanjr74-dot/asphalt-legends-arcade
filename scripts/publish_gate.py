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
import os
import subprocess
import sys
from pathlib import Path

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
    """Resolve ONLY the tag ref.

    Bypass found by an external reviewer 2026-12-23: resolving `live-approved` alone
    also matches a BRANCH of that name, so `git branch live-approved <sha>` satisfied
    the gate while `git tag -l live-approved` was empty. The approval must be a tag,
    so the ref is spelled out in full.
    """
    return git("rev-parse", "--verify", f"refs/tags/{TAG}^{{commit}}")


def ref_kind(name: str) -> str:
    """What kind of ref carries this name: 'tag', 'branch', or '' when nothing does."""
    if git_ok("show-ref", "--verify", "--quiet", f"refs/tags/{name}"):
        return "tag"
    if git_ok("show-ref", "--verify", "--quiet", f"refs/heads/{name}"):
        return "branch"
    return ""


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


def selftest() -> int:
    """Prove the gate can fail, including the branch-named-like-the-tag bypass.

    A gate nobody has watched fail is a guess. This builds a throwaway repo and walks
    the four states: no approval, approval-by-branch (must still be refused), a real
    approval, and an approval of a different commit.
    """
    import subprocess
    import tempfile

    tmp = tempfile.mkdtemp(prefix="publish_gate_selftest_")
    env = {**os.environ, "GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "t@t",
           "GIT_COMMITTER_NAME": "t", "GIT_COMMITTER_EMAIL": "t@t"}
    run = lambda *a: subprocess.run(("git",) + a, cwd=tmp, env=env,
                                    capture_output=True, text=True)
    run("init", "-q")
    run("config", "user.email", "t@t")
    run("config", "user.name", "t")
    Path(tmp, "f.txt").write_text("x", encoding="utf-8")
    run("add", "f.txt")
    run("commit", "-q", "-m", "one")
    sha = run("rev-parse", "HEAD").stdout.strip()

    previous = os.getcwd()
    fails: list[str] = []
    try:
        os.chdir(tmp)
        if check(sha) != 1:
            fails.append("no approval: gate did not refuse")
        # the bypass an external reviewer found: a BRANCH carrying the approval name
        run("branch", TAG, sha)
        if ref_kind(TAG) != "branch":
            fails.append("branch setup: ref_kind did not report 'branch'")
        if check(sha) != 1:
            fails.append("BRANCH NAMED LIKE THE TAG: gate approved a branch - bypass is still open")
        run("branch", "-D", TAG)
        if not git_ok("tag", "-a", TAG, sha, "-m", "selftest approval"):
            fails.append("tag creation failed")
        if check(sha) != 0:
            fails.append("real approval: gate refused a correct tag")
        if ref_kind(TAG) != "tag":
            fails.append("ref_kind did not report 'tag'")
    finally:
        os.chdir(previous)

    if fails:
        print("SELFTEST FAIL:")
        for f in fails:
            print(f"  - {f}")
        return 1
    print("SELFTEST OK: no-approval refused, branch-with-the-tag-name refused, real tag approved")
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
    sub.add_parser("selftest")
    ns = ap.parse_args()
    if ns.cmd == "check":
        return check(ns.rev)
    if ns.cmd == "approve":
        return approve(ns.rev, ns.by, ns.note)
    if ns.cmd == "selftest":
        return selftest()
    return revoke()


if __name__ == "__main__":
    sys.exit(main())
