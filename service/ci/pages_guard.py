#!/usr/bin/env python3
"""
pages_guard.py — prove a change does not alter what GitHub Pages visitors see.

  python service/ci/pages_guard.py --base origin/main     # local
  python service/ci/pages_guard.py --base <sha> --summary "$GITHUB_STEP_SUMMARY"

The hosted service (service/) is additive: the static, read-only site that
build_site.py publishes must not change because of it. This builds the site
twice, from the merge-base and from the working tree, over the SAME content
(the working tree's content/ and data/ are copied into both), so content
edits and the daily discovery commit never count as a difference:

  1. Byte check — site/ trees identical  -> PASS.
  2. Render check — otherwise, serve both builds and load every page in
     headless Chromium exactly as a visitor would (config.js ships
     RADAR_EDIT=false). If the visible text of every page matches -> PASS:
     the differences are code-only or edit-mode-only (e.g. a hint that only
     renders in edit mode).
  3. Anything a visitor would see differently -> FAIL, unless the change is
     intentional: set PAGES_CHANGE_APPROVED=1 (CI sets it when the pull
     request carries the `pages-change` label).

Needs git, node and the `playwright` npm package with Chromium. Stdlib only.
"""

import argparse
import difflib
import filecmp
import functools
import http.server
import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
RENDER_JS = os.path.join(os.path.dirname(os.path.abspath(__file__)), "render_text.js")
# pages a visitor can open on the published site
PAGES = ["index.html", "learning.html", "projects.html", "people.html",
         "discover.html", "similarity.html"]
# shared inputs: identical in both builds so only CODE differences remain
SHARED_INPUTS = ["content", "data"]
MIN_TEXT = 80          # characters of visible text a real page always has


class _Done(Exception):
    """Verdict reached early; skip to the report."""


def sh(*args, cwd=ROOT, capture=True):
    r = subprocess.run(args, cwd=cwd, text=True,
                       stdout=subprocess.PIPE if capture else None,
                       stderr=subprocess.STDOUT if capture else None)
    if r.returncode != 0:
        raise SystemExit(f"command failed ({r.returncode}): {' '.join(args)}\n{r.stdout or ''}")
    return (r.stdout or "").strip()


def copy_working_tree(dest):
    """Tracked + untracked-but-not-ignored files: what the PR would contain."""
    files = sh("git", "ls-files", "-co", "--exclude-standard", "-z").split("\0")
    for rel in filter(None, files):
        src = os.path.join(ROOT, rel)
        if os.path.isfile(src):
            os.makedirs(os.path.dirname(os.path.join(dest, rel)), exist_ok=True)
            shutil.copy2(src, os.path.join(dest, rel))


def share_inputs(src_root, dest_root):
    for d in SHARED_INPUTS:
        target = os.path.join(dest_root, d)
        if os.path.isdir(target):
            shutil.rmtree(target)
        if os.path.isdir(os.path.join(src_root, d)):
            shutil.copytree(os.path.join(src_root, d), target)


def build(tree):
    sh(sys.executable, "build_site.py", cwd=tree)
    return os.path.join(tree, "site")


def tree_diff(a, b, rel=""):
    """Relative paths that differ between two directory trees."""
    out = []
    cmp = filecmp.dircmp(os.path.join(a, rel), os.path.join(b, rel))
    out += [os.path.join(rel, f) + " (only in base)" for f in cmp.left_only]
    out += [os.path.join(rel, f) + " (only in change)" for f in cmp.right_only]
    for f in cmp.common_files:
        if not filecmp.cmp(os.path.join(a, rel, f), os.path.join(b, rel, f), shallow=False):
            out.append(os.path.join(rel, f))
    for d in cmp.common_dirs:
        out += tree_diff(a, b, os.path.join(rel, d))
    return sorted(out)


class _Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


def serve(directory):
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0),
                                          functools.partial(_Quiet, directory=directory))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, f"http://127.0.0.1:{srv.server_address[1]}/"


def render(site_dir):
    """{page: visible text} for every page, rendered in headless Chromium."""
    srv, url = serve(site_dir)
    try:
        out = sh("node", RENDER_JS, url, *PAGES)
    finally:
        srv.shutdown()
    return json.loads(out.splitlines()[-1])


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--base", default="origin/main", help="ref to compare against (merge-base is used)")
    ap.add_argument("--summary", help="append a Markdown report here (GitHub step summary)")
    ap.add_argument("--keep", action="store_true", help="keep the temp build dirs")
    args = ap.parse_args()

    approved = os.environ.get("PAGES_CHANGE_APPROVED") == "1"
    base = sh("git", "merge-base", "HEAD", args.base)
    work = tempfile.mkdtemp(prefix="pages-guard-")
    base_tree, head_tree = os.path.join(work, "base"), os.path.join(work, "head")
    lines, verdict = [], None
    try:
        print(f"base {base[:10]} (merge-base with {args.base}) vs working tree")
        sh("git", "worktree", "add", "--detach", base_tree, base)
        os.makedirs(head_tree)
        copy_working_tree(head_tree)
        share_inputs(head_tree, base_tree)
        site_base, site_head = build(base_tree), build(head_tree)

        changed = tree_diff(site_base, site_head)
        if not changed:
            verdict = "pass"
            lines.append("✅ **Pages unchanged** — the published site is byte-identical.")
        else:
            lines.append(f"Static build differs in {len(changed)} file(s): " +
                         ", ".join(f"`{c}`" for c in changed))
            text_base, text_head = render(site_base), render(site_head)
            # a blank or crashed page would "match" its twin and pass vacuously
            # (e.g. the React/Babel CDN failed to load): refuse to judge then
            broken = [f"{side}/{p}" for side, texts in (("base", text_base), ("change", text_head))
                      for p in PAGES if len(texts.get(p, "")) < MIN_TEXT or "[page errors]" in texts.get(p, "")]
            if broken:
                verdict = "fail"
                lines.append("❌ **Inconclusive** — these pages rendered (almost) nothing or threw errors, "
                             "so the comparison can't be trusted: " + ", ".join(f"`{b}`" for b in broken))
                raise _Done
            # the pages draw with dates/randomness: render twice to prove the
            # comparison itself is stable before trusting a "different"
            stable = render(site_base) == text_base
            differing = [p for p in PAGES if text_base.get(p) != text_head.get(p)]
            if not differing:
                verdict = "pass"
                lines.append("✅ **Pages render identically** — every page shows the same text to a "
                             "visitor, so the differences are code-only or edit-mode-only.")
            else:
                verdict = "approved" if approved else "fail"
                lines.append(("⚠️ **Approved visible change** (`pages-change` label)" if approved else
                              "❌ **Visitors would see a change** on: ") +
                             ", ".join(f"`{p}`" for p in differing))
                if not stable:
                    lines.append("Note: a second render of the base build also differed, so part of "
                                 "this may be nondeterminism in the page.")
                for p in differing:
                    diff = list(difflib.unified_diff(
                        text_base.get(p, "").splitlines(), text_head.get(p, "").splitlines(),
                        f"base/{p}", f"change/{p}", n=1, lineterm=""))
                    lines.append(f"\n<details><summary>{p}</summary>\n\n```diff\n" +
                                 "\n".join(diff[:80]) + ("\n…" if len(diff) > 80 else "") +
                                 "\n```\n</details>")
                if not approved:
                    lines.append("\nIf this is intentional, add the `pages-change` label to the pull request.")
    except _Done:
        pass
    finally:
        if not args.keep:
            subprocess.run(["git", "worktree", "remove", "--force", base_tree], cwd=ROOT,
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            shutil.rmtree(work, ignore_errors=True)
        else:
            print(f"kept {work}")

    report = "## GitHub Pages guard\n\n" + "\n".join(lines) + "\n"
    print(report)
    if args.summary:
        with open(args.summary, "a", encoding="utf-8") as f:
            f.write(report)
    return 1 if verdict == "fail" else 0


if __name__ == "__main__":
    sys.exit(main())
