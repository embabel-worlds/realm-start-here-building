#!/usr/bin/env python3
"""Verify the start-here-building realm against the appliance it is installed on.

Ground truth for each view is a different door onto the same facts:

- StartHereDoors against GET /api/v1/next-steps, whose `coding-agent` step is DONE exactly when the
  code door has ever been connected (the step's own doneWhen asks the same node).
- StartHereRealms against GET /api/v1/realms: the same installed set, name for name.
- StartHereWaiting and StartHereBuilt are checked for shape and for the invariant each promises
  (no row without the field the app renders), and the app's manifest, badge and How-it-works Cypher
  are checked against the realm's own files, so the page cannot drift from the views it explains.

Usage: APPLIANCE=http://127.0.0.1:11283 EMBABEL_AUTH=user:password python3 tests/verify.py
"""
import base64
import html
import json
import os
import re
import sys
import urllib.request

try:
    import yaml  # type: ignore
except ImportError:  # the realm's YAML is simple enough to read without it; see below
    yaml = None

APPLIANCE = os.environ.get("APPLIANCE", "http://127.0.0.1:11283").rstrip("/")
AUTH = os.environ.get("EMBABEL_AUTH", "")
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

passed = failed = 0


def check(cond, what):
    global passed, failed
    if cond:
        passed += 1
        print(f"  ok   {what}")
    else:
        failed += 1
        print(f"  FAIL {what}")


def api(path, body=None):
    req = urllib.request.Request(APPLIANCE + path, method="POST" if body is not None else "GET")
    if AUTH:
        req.add_header("Authorization", "Basic " + base64.b64encode(AUTH.encode()).decode())
    if body is not None:
        req.add_header("Content-Type", "application/json")
    data = json.dumps(body).encode() if body is not None else None
    with urllib.request.urlopen(req, data, timeout=120) as r:
        raw = r.read()
        return json.loads(raw) if raw else None


def view(name, args=None):
    env = api(f"/api/v1/views/{name}/invoke", {"args": args or {}})
    check(env.get("status") == "SUCCEEDED", f"{name}: status {env.get('status')}")
    check(not env.get("warnings"), f"{name}: no warnings ({env.get('warnings')})")
    ms = (env.get("metrics") or {}).get("durationMs")
    check(ms is None or ms < 2000, f"{name}: first-paint budget, {ms} ms < 2000")
    return env.get("data") or []


def read_views_file():
    text = open(os.path.join(ROOT, "views", "start-here-building.yml")).read()
    if yaml:
        return {v["name"]: v["cypher"].rstrip() for v in yaml.safe_load(text)}
    # Without PyYAML: each `cypher: |` block runs until the next top-level `- name:`.
    out = {}
    for m in re.finditer(r"- name: (\S+)\n.*?\n  cypher: \|\n(.*?)(?=\n- name: |\Z)", text, re.S):
        out[m.group(1)] = "\n".join(line[4:] for line in m.group(2).rstrip("\n").split("\n")).rstrip()
    return out


print("== views ==")
doors = view("StartHereDoors")
realms = view("StartHereRealms")
waiting = view("StartHereWaiting")
built = view("StartHereBuilt")

print("== StartHereDoors against next-steps ==")
names = sorted(d["door"] for d in doors)
check(names == ["chat", "code"], f"two doors, chat and code: {names}")
code = next((d for d in doors if d["door"] == "code"), None)
steps = api("/api/v1/next-steps")
steps = steps if isinstance(steps, list) else steps.get("steps", [])
agent_step = next((s for s in steps if s["id"].endswith("_coding-agent")), None)
if agent_step is None:
    print("  skip the coding-agent step is not declared in this world")
else:
    check((agent_step["status"] == "DONE") == bool(code and code["everConnected"]),
          f"coding-agent step {agent_step['status']} agrees with code door everConnected={code and code['everConnected']}")
for d in doors:
    check(isinstance(d.get("sessions"), int) and d["sessions"] >= 0, f"{d['door']}: sessions is a count ({d.get('sessions')})")
    check((d["sessions"] > 0) == bool(d["everConnected"]), f"{d['door']}: sessions>0 iff everConnected")
    check(bool(d.get("firstSeenAt")) == bool(d["everConnected"]), f"{d['door']}: firstSeenAt present iff everConnected")

print("== StartHereRealms against GET /api/v1/realms ==")
listed = api("/api/v1/realms")
listed = listed if isinstance(listed, list) else listed.get("realms", listed.get("items", []))
installed_rest = sorted(r["name"] for r in listed if r.get("installed", True))
installed_view = sorted(r["name"] for r in realms if r["installed"])
check(installed_rest == installed_view, f"installed set equal: {len(installed_view)} realms")
check("start-here-building" in installed_view, "this realm is installed")
check("scope" in installed_view, "the required scope realm is installed beside it")
# A realm without a description is that realm's gap, not this one's: the app skips it in the per-realm prompts.
undescribed = [r["name"] for r in realms if r["installed"] and not r.get("description")]
print(f"  note installed realms without a description (no per-realm prompt): {undescribed or 'none'}")
check(len({r["name"] for r in realms}) == len(realms), "one row per realm")

print("== StartHereWaiting ==")
check(all(w.get("api") and w.get("unlockedBy") for w in waiting), f"every waiting row names its API and its key ({len(waiting)} rows)")
check(all(w.get("reason") for w in waiting), "every waiting row says why")

print("== StartHereBuilt ==")
check(all(b.get("kind") == "view" and b.get("name") for b in built), f"every built row is a named view ({len(built)} rows)")

print("== the app ==")
app_path = os.path.join(ROOT, "apps", "start-here-building.html")
app = open(app_path).read()
manifest = json.loads(re.search(r'<script type="application/embabel-app\+json">\s*(\{.*?\})\s*</script>', app, re.S).group(1))
views_file = read_views_file()
check(sorted(manifest["requires"]["views"]) == sorted(views_file), "manifest names exactly the realm's views")
check(manifest["requires"]["realms"] == ["start-here-building"], "manifest requires this realm")
for name, cypher in views_file.items():
    check(html.escape(cypher, quote=False) in app or cypher in app, f"how-it-works shows {name}'s Cypher as the view file has it")
check('id="embabel-badge"' in app and "worlds.embabel.com" in app, "the Embabel badge is in the page with its link")
check("Bearer <" in app and "AUTH_TOKEN\"" not in app and not re.search(r"Bearer [A-Za-z0-9_-]{20,}", app), "no token in the page, only a placeholder")
served = urllib.request.Request(APPLIANCE + "/apps/start-here-building/start-here-building.html")
if AUTH:
    served.add_header("Authorization", "Basic " + base64.b64encode(AUTH.encode()).decode())
with urllib.request.urlopen(served, timeout=30) as r:
    check(r.status == 200 and r.read() == app.encode(), "the appliance serves the page as the realm ships it")
pre = api("/api/v1/apps-runtime/v1/preflight", manifest)
check(pre.get("ok") is True or pre.get("status") in ("ok", "OK"), f"preflight: {json.dumps(pre)[:200]}")

print(f"\n{passed} passed, {failed} failed")
print("ALL CHECKS PASS" if failed == 0 else "CHECKS FAILED")
sys.exit(1 if failed else 0)
