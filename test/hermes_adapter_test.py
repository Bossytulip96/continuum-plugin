"""Drive the installed Continuum adapter the way Hermes would, against a stub ctx.

Usage: python -I hermes_adapter_test.py <hermes home made by setup> <vault>
Only a stub: this proves the adapter's mapping and fail-safe behaviour, not real Hermes.
"""
import importlib.util
import json
import pathlib
import shutil
import sys

home = pathlib.Path(sys.argv[1])
vault = pathlib.Path(sys.argv[2])
plugin = home / "plugins" / "continuum"
checks = 0


def ok(name):
    global checks
    checks += 1
    print("PASS adapter %d: %s" % (checks, name))


def load(name):
    spec = importlib.util.spec_from_file_location(name, plugin / "__init__.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


class Ctx:
    def __init__(self):
        self.hooks = {}

    def register_hook(self, name, fn):
        self.hooks[name] = fn


def fm(path, key):
    for line in path.read_text(encoding="utf-8").splitlines():
        if line.startswith(key + ":"):
            return line.split(":", 1)[1].strip().strip('"')
    return None


def copies(path):
    data = path.read_bytes()
    return sum(1 for f in (vault / ".backups").rglob(path.name) if f.is_file() and f.read_bytes() == data)


mod = load("continuum_adapter")
ctx = Ctx()
mod.register(ctx)
h = ctx.hooks
assert sorted(h) == sorted(["on_session_start", "pre_llm_call", "pre_tool_call", "post_llm_call",
                            "on_session_end", "on_session_finalize", "post_approval_response"]), sorted(h)
ok("register adds the seven hooks")

topic = vault / "Knowledge" / "Adapter Topic.md"
topic.write_text('---\ntype: reference\npattern: adapter-topic\nabout: x\nwhen_to_use: "orange widget"\n'
                 'trust: ask\nstatus: active\nsuperseded_by: ""\nlast_used: ""\ntimes_used: 0\n---\nADAPTER BODY\n',
                 encoding="utf-8")
assert h["on_session_start"](session_id="s1") is None
first = h["pre_llm_call"](session_id="s1", user_message=[{"type": "text", "text": "tell me about the orange widget"}],
                          is_first_turn=True, conversation_history=[])
assert first and "# START HERE" in first["context"], first
assert "ADAPTER BODY" in first["context"]
assert first["context"].index("# START HERE") < first["context"].index("ADAPTER BODY")
assert fm(topic, "times_used") == "1", fm(topic, "times_used")
ok("first turn: start page first, then the routed note; times_used bumped once")
again = h["pre_llm_call"](session_id="s1", user_message="hello there", is_first_turn=False)
assert again is None or "# START HERE" not in again.get("context", ""), again
ok("a later turn with no routed phrase adds no start page")

home_note = vault / "Home.md"
before = copies(home_note)
res = h["pre_tool_call"](tool_name="terminal", args={"command": 'Remove-Item -LiteralPath "%s"' % home_note}, session_id="s1")
assert res and res["action"] == "approve" and res["rule_key"] == "continuum:vault-delete", res
assert res["message"].startswith("[continuum]")
assert copies(home_note) == before + 1
ok("terminal delete of a vault note: approval card continuum:vault-delete, dated copy made")
res = h["pre_tool_call"](tool_name="write_file", args={"path": str(home_note), "content": ""}, session_id="s1")
assert res and res["action"] == "approve" and res["rule_key"] == "continuum:vault-delete", res
assert h["pre_tool_call"](tool_name="write_file", args={"path": str(home_note), "content": "New text"}, session_id="s1") is None
assert h["pre_tool_call"](tool_name="patch", args={"path": str(home_note), "old_string": "x", "new_string": "y"}, session_id="s1") is None
assert h["pre_tool_call"](tool_name="read_file", args={"path": str(home_note)}, session_id="s1") is None
ok("write_file emptying a note asks; ordinary write, patch and read pass")

# Where a terminal command runs. Found live 2026-12-04: every Hermes command was read as if it ran in the notes
# folder, so "git stash" in a work folder far from the notes was refused as a change to the notes.
work = home / "work-folder"
(work / "docs").mkdir(parents=True, exist_ok=True)
(work / "docs" / "a.md").write_text("work file\n", encoding="utf-8")
stash = 'git stash push -m "put aside" -- docs/a.md'
asks = lambda r: bool(r) and r["action"] == "approve" and r["rule_key"] == "continuum:vault-delete"
assert h["pre_tool_call"](tool_name="terminal", args={"command": stash, "workdir": str(work)}, session_id="s1") is None
assert h["pre_tool_call"](tool_name="terminal", args={"command": "rm docs/a.md", "workdir": str(work)}, session_id="s1") is None
ok("terminal with a workdir outside the notes: git stash and rm on its own relative files pass")
assert asks(h["pre_tool_call"](tool_name="terminal", args={"command": stash}, session_id="s1"))
assert asks(h["pre_tool_call"](tool_name="terminal", args={"command": "rm Home.md"}, session_id="s1"))
ok("terminal with no workdir: relative paths are still read inside the notes folder, so it asks")
assert asks(h["pre_tool_call"](tool_name="terminal", args={"command": 'rm "%s"' % home_note, "workdir": str(work)}, session_id="s1"))
assert asks(h["pre_tool_call"](tool_name="terminal", args={"command": 'cd "%s" && rm Home.md' % vault, "workdir": str(work)}, session_id="s1"))
assert asks(h["pre_tool_call"](tool_name="terminal", args={"command": "rm Home.md", "workdir": str(vault)}, session_id="s1"))
assert asks(h["pre_tool_call"](tool_name="terminal", args={"command": "rm Home.md", "workdir": str(vault / "Knowledge" / "..")}, session_id="s1"))
ok("a workdir outside the notes does not hide a note named in full or a cd into the notes; a workdir inside the notes asks")
import os
try:
    up = os.path.relpath(vault, work).replace("\\", "/")           # from the work folder back into the notes
    shared = os.path.relpath(os.path.commonpath([str(work), str(vault)]), work).replace("\\", "/")  # a parent of both
except ValueError:
    up = shared = None  # different drives: no relative way from one to the other
if up:
    assert asks(h["pre_tool_call"](tool_name="terminal", args={"command": 'rm "' + up + '/Home.md"', "workdir": str(work)}, session_id="s1"))
    assert asks(h["pre_tool_call"](tool_name="terminal", args={"command": 'rm -rf "' + shared + '"', "workdir": str(work)}, session_id="s1"))
    ok("from a workdir outside the notes, a relative path back into the notes and a recursive delete of a parent of the notes ask")
for bad in ("work-folder", "..", "~/work", "", "   ", 7, None, ["C:/x"], str(work) + " ", " " + str(work), str(work) + "\n",
            "/c/Users/x" if sys.platform == "win32" else "C:/x", "\\\\server\\share\\x" if sys.platform == "win32" else "relative/x",
            "C:rel" if sys.platform == "win32" else "./x", "\u00e9:\\x" if sys.platform == "win32" else "x/"):
    assert asks(h["pre_tool_call"](tool_name="terminal", args={"command": "rm Home.md", "workdir": bad}, session_id="s1")), bad
ok("a workdir that is not a full path the gate can read is ignored, and the command is read inside the notes folder")
link = home / "link-into-notes"  # a workdir whose spelling is outside the notes but whose real place is inside them
try:
    if sys.platform == "win32":
        import subprocess
        made = subprocess.run(["cmd", "/c", "mklink", "/J", str(link), str(vault)], capture_output=True).returncode == 0
    else:
        link.symlink_to(vault, target_is_directory=True)
        made = True
except Exception:
    made = False
if made:
    assert asks(h["pre_tool_call"](tool_name="terminal", args={"command": "rm Home.md", "workdir": str(link)}, session_id="s1"))
    ok("a workdir that is a link into the notes folder still asks")
else:
    print("SKIP adapter: could not make a link into the notes folder on this machine")
assert asks(h["pre_tool_call"](tool_name="write_file", args={"path": "Home.md", "content": "", "workdir": str(work)}, session_id="s1"))
ok("workdir counts for the terminal only: a file tool's relative path is still read inside the notes folder")
res = h["pre_tool_call"](tool_name="mcp__shop__checkout", args={}, session_id="s1")
assert res and res["action"] == "block" and "money" in res["message"], res
ok("a money tool named like mcp__<server>__checkout is blocked (generic Hermes tool names are not classified)")
h["post_approval_response"](command="rm", description="[continuum] vault-delete: ...", pattern_key="continuum:vault-delete", choice="deny")
logs = "".join(p.read_text(encoding="utf-8") for p in (vault / "Log").glob("decisions-*.md"))
assert "approval card" in logs and "person chose deny" in logs
ok("post_approval_response logs the choice")

h["pre_llm_call"](session_id="s2", user_message="Digest first message", is_first_turn=True)
h["post_llm_call"](session_id="s2", user_message="Digest first message", assistant_response="The reply text.", conversation_history=[])
h["on_session_end"](session_id="s2")
digests = [p for p in (vault / "Log" / "sessions").glob("*.md") if fm(p, "session") == "s2"]
assert len(digests) == 1, digests
text = digests[0].read_text(encoding="utf-8")
assert "Digest first message" in text and "The reply text." in text and fm(digests[0], "status") == "closed"
assert fm(digests[0], "host") == "hermes"
ok("post_llm_call then on_session_end leaves one closed digest")

side = plugin / "continuum.json"
saved = side.read_text(encoding="utf-8")
side.write_text("{broken", encoding="utf-8")
broken = load("continuum_broken")
c2 = Ctx()
broken.register(c2)
for name, kw in (("pre_llm_call", {"session_id": "s3", "user_message": "orange widget", "is_first_turn": True}),
                 ("pre_tool_call", {"tool_name": "terminal", "args": {"command": "rm x"}, "session_id": "s3"}),
                 ("post_llm_call", {"session_id": "s3", "assistant_response": "x"}),
                 ("on_session_end", {"session_id": "s3"}), ("on_session_start", {"session_id": "s3"}),
                 ("post_approval_response", {"pattern_key": "continuum:x", "choice": "once"})):
    assert c2.hooks[name](**kw) is None, name
side.write_text(json.dumps({"root": str(home / "nowhere"), "node": "node", "config": str(home / "none.json")}), encoding="utf-8")
assert c2.hooks["pre_tool_call"](tool_name="terminal", args={"command": "rm x"}) is None
side.write_text(saved, encoding="utf-8")
ok("a broken sidecar makes every hook return None without raising")
print("PASS adapter: %d groups" % checks)
