"""Archive retired Orca controllers via Codex, never by moving a live rollout."""

import argparse
import hashlib
import json
import os
from pathlib import Path
import sqlite3
import subprocess
import sys
from threading import Timer
from uuid import UUID

ROOT = Path(__file__).resolve().parents[2]


def require(test, reason):
    if not test:
        raise ValueError(reason)


def verified(sid):
    require(str(UUID(sid)) == sid, "invalid thread")
    status = check_hooks.session_observations(ROOT, sid)
    require(status["matched_successor_receipt"], "no verified successor")
    state = runtime.read_state(sid)
    require(state["target_thread_id"] != sid and Path(state["project"]).resolve() == ROOT,
            "wrong project or successor")
    packet = runtime.STORE / "packets" / sid / "handoff.md"
    require(hashlib.sha256(packet.read_bytes()).hexdigest() == state["handoff_sha256"],
            "changed handoff")
    return state["request_id"]


def inspect_thread(home, sid):
    # Read-only safety checks. Unknown schema or host => no archive.
    uri = (home / "state_5.sqlite").as_uri() + "?mode=ro"
    db = sqlite3.connect(uri, uri=True, timeout=1)
    try:
        row = db.execute("""SELECT rollout_path, archived FROM threads WHERE id=?
            AND is_pinned=0 AND thread_source='user' AND agent_role IS NULL
            AND originator='orca_desktop' AND attached_thread_parent_id IS NULL
            AND NOT EXISTS (SELECT 1 FROM thread_spawn_edges WHERE parent_thread_id=? OR child_thread_id=?)
            AND NOT EXISTS (SELECT 1 FROM threads WHERE attached_thread_parent_id=?)""",
                         (sid, sid, sid, sid)).fetchone()
    finally:
        db.close()
    require(row, "not an eligible standalone controller")
    path = Path(row[0]).resolve(strict=True)
    folder = "archived_sessions" if row[1] else "sessions"
    require(path.is_relative_to(home / folder) and path.name.endswith(sid + ".jsonl"), "wrong log")
    with path.open("rb") as f:
        head = json.loads(f.readline())
        meta = head["payload"]
        require(head["type"] == "session_meta" and meta["id"] == sid and
                Path(meta["cwd"]).resolve() == ROOT, "wrong log identity")
        event = None
        for line in f:
            if b'"event_msg"' in line[:180]:
                item = json.loads(line)
                if item["type"] == "event_msg" and item["payload"]["type"] in (
                        "task_started", "task_complete", "turn_aborted"):
                    event = item["payload"]
    require(event and event.get("turn_id"), "unknown turn")
    return bool(row[1]), event["type"], event["turn_id"]


def agents():
    result = subprocess.run([os.environ["ORCA_CLI_COMMAND"], "agent", "list", "--json"],
                            capture_output=True, timeout=10, check=True)
    data = json.loads(result.stdout)["result"]
    require(data["truncated"] is False and data["agents"], "incomplete Orca status")
    return {a["orcaSessionId"]: a for a in data["agents"] if a.get("orcaSessionId")}


def archive(home, sid, exe):
    temp = ROOT / ".tmp" / "tmp"
    temp.mkdir(parents=True, exist_ok=True)
    env = dict(os.environ, CODEX_HOME=str(home), TEMP=str(temp), TMP=str(temp))
    with subprocess.Popen([exe, "app-server"], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                          stderr=subprocess.DEVNULL, env=env) as proc:
        timer = Timer(25, proc.kill)
        timer.start()
        try:
            def rpc(method, params, number=None):
                message = dict(method=method, params=params)
                if number:
                    message["id"] = number
                proc.stdin.write(json.dumps(message).encode() + b"\n")
                proc.stdin.flush()
                if number:
                    for line in proc.stdout:
                        answer = json.loads(line)
                        if answer.get("id") == number:
                            require("result" in answer, "native request failed")
                            return answer["result"]
                    raise ValueError("no host response")

            info = rpc("initialize", {"clientInfo": {"name": "kei_history", "version": "1.0"}}, 1)
            require(Path(info["codexHome"]).resolve() == home, "wrong Codex home")
            rpc("initialized", {})
            rpc("thread/archive", {"threadId": sid}, 2)
        finally:
            proc.stdin.close()
            try:
                proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                proc.kill()
            timer.cancel()


def retire(home, pending):
    sid = os.environ["CODEX_THREAD_ID"]
    orca = os.environ["ORCA_AGENT_SESSION_ID"]
    request = verified(sid)
    require(agents()[orca]["kind"] == "chat", "not an Orca chat")
    archived, phase, turn = inspect_thread(home, sid)
    require(not archived and phase == "task_started", "retire only during final source turn")
    runtime.atomic_json(pending / (sid + ".json"), dict(orca=orca, request=request, turn=turn,
                                                      home=str(home)))


def process(path, home):
    sid = path.stem
    ticket = json.loads(path.read_bytes())
    require(sid != os.environ["CODEX_THREAD_ID"] and ticket["home"] == str(home), "active or foreign")
    require(verified(sid) == ticket["request"], "different request")
    archived, phase, turn = inspect_thread(home, sid)
    require(phase == "task_complete" and turn == ticket["turn"], "source unfinished or reused")
    if not archived:
        current = agents()
        require(os.environ["ORCA_AGENT_SESSION_ID"] in current and ticket["orca"] not in current,
                "source still open or host unknown")
        exe, = Path(os.environ["CODEX_MANAGED_PACKAGE_ROOT"]).rglob("codex.exe")
        require(inspect_thread(home, sid) == (False, phase, turn), "source changed")
        archive(home, sid, exe)
        require(inspect_thread(home, sid) == (True, phase, turn), "archive not confirmed")
    path.rename(path.with_suffix(".archived"))


def main():
    # Both the skill and collaboration tools have a runtime.py. Only select
    # the skill in the standalone CLI, never during test discovery.
    global check_hooks, runtime
    sys.path.insert(0, str(ROOT / ".agents/skills/context-handoff/scripts"))
    import check_hooks
    import runtime
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["retire-controller", "sweep"])
    action = parser.parse_args().action
    runtime.configure(ROOT)
    home = Path(os.environ["CODEX_HOME"]).resolve(strict=True)
    pending = runtime.STORE / "archive"
    if action == "retire-controller":
        retire(home, pending)
        print("queued for archive after closure")
        return
    if not pending.is_dir():
        return
    with runtime.state_lock("archive-sweep"):
        for path in pending.glob("*.json"):
            try:
                process(path, home)
                print(path.stem, "archived")
            except (KeyError, TypeError, ValueError, OSError, sqlite3.Error, subprocess.SubprocessError) as exc:
                print(path.stem, "deferred", type(exc).__name__)


if __name__ == "__main__":
    main()
