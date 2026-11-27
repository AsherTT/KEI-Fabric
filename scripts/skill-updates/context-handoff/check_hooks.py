"""Read-only Codex project command-hook review preflight. Never executes a hook."""

import argparse
import hashlib
import json
import os
import re
import shlex
from pathlib import Path

try:
    import tomllib
except ImportError:  # The handoff runner itself still works with Python 3.10.
    tomllib = None


EVENTS = {
    "SessionStart": "session_start",
    "PostToolUse": "post_tool_use",
    "PreCompact": "pre_compact",
}
FIELDS = {
    "type",
    "command",
    "commandWindows",
    "command_windows",
    "timeout",
    "async",
    "statusMessage",
    "additionalContextLimit",
}


def declaration_hash(event, matcher, handler, windows):
    """Codex 0.171 command declarations: normalize, sort JSON keys, SHA-256."""
    if handler.get("type") != "command" or set(handler) - FIELDS:
        return None
    cmd = handler.get("command")
    override = handler.get("commandWindows", handler.get("command_windows"))
    if windows and override is not None:
        cmd = override
    timeout = handler.get("timeout", 600)
    asynchronous = handler.get("async", False)
    if (
        not isinstance(cmd, str)
        or not cmd.strip()
        or type(timeout) is not int
        or timeout < 0
        or type(asynchronous) is not bool
    ):
        return None
    h = {
        "type": "command",
        "command": cmd,
        "timeout": max(timeout, 1),
        "async": asynchronous,
    }
    status = handler.get("statusMessage")
    limit = handler.get("additionalContextLimit")
    if status is not None:
        if not isinstance(status, str):
            return None
        h["statusMessage"] = status
    if limit is not None:
        if type(limit) is not int or limit < 0:
            return None
        if limit != 2500:
            h["additionalContextLimit"] = limit
    obj = {"event_name": EVENTS[event], "hooks": [h]}
    if matcher is not None:
        obj["matcher"] = matcher
    data = json.dumps(
        obj, ensure_ascii=False, sort_keys=True, separators=(",", ":")
    ).encode()
    return "sha256:" + hashlib.sha256(data).hexdigest()


def monitors_capacity(command, override):
    if override:
        return command == override
    words = [
        w.strip("\"'").replace("\\", "/").casefold()
        for w in shlex.split(command, posix=False)
    ]
    if words and words[0].rsplit("/", 1)[-1] in {"cmd.exe", "cmd"}:
        if "/c" not in words:
            return False
        words = words[words.index("/c") + 1 :]
    if not words:
        return False
    exe = words[0].rsplit("/", 1)[-1].removesuffix(".exe")
    if exe in {"pwsh", "powershell"}:
        return (
            len(words) >= 4
            and words[-3] == "-file"
            and words[-2].rsplit("/", 1)[-1] == "hook.ps1"
            and words[-1] == "capacity"
        )
    return (
        bool(re.fullmatch(r"python(?:3(?:\.\d+)?)?", exe))
        and "-c" not in words
        and words[-1] == "hook"
        and any(
            word.endswith(
                ("context-handoff/scripts/runtime.py", "scripts/handoff/runtime.py")
            )
            for word in words
        )
    )


def preflight(project, config_file, command=None):
    root = project.resolve(strict=True)
    hook_file = root / ".codex" / "hooks.json"
    if tomllib is None:
        raise ValueError("读取宿主 TOML 需要 Python 3.11+，也可在宿主 /hooks 核对")
    cfg = tomllib.loads(config_file.read_text(encoding="utf-8-sig"))
    records = cfg.get("hooks", {}).get("state", {})
    project_trust = next(
        (
            entry.get("trust_level")
            for name, entry in cfg.get("projects", {}).items()
            if os.path.normcase(name) == os.path.normcase(str(root))
        ),
        None,
    )
    definitions = (
        json.loads(hook_file.read_text(encoding="utf-8-sig")).get("hooks")
        if hook_file.is_file()
        else {}
    )
    if not isinstance(definitions, dict) or not isinstance(records, dict):
        raise TypeError("钩子配置格式不受支持")
    rows = []
    eligible = {ev: [] for ev in EVENTS}
    for event, key_event in EVENTS.items():
        for i, group in enumerate(definitions.get(event, [])):
            matcher = group.get("matcher")
            for j, h in enumerate(group["hooks"]):
                key = f"{hook_file}:{key_event}:{i}:{j}"
                record = records.get(key, {})
                expected = declaration_hash(event, matcher, h, os.name == "nt")
                saved = record.get("trusted_hash")
                if record.get("enabled") is False:
                    status = "disabled"
                elif not expected:
                    status = "unknown_definition"
                elif not saved:
                    status = "needs_review"
                elif expected != saved:
                    status = "definition_changed"
                else:
                    status = "hash_matches"
                cmd = h.get("command", "")
                if os.name == "nt":
                    cmd = h.get("commandWindows", h.get("command_windows", cmd))
                capacity = isinstance(cmd, str) and monitors_capacity(cmd, command)
                if capacity:
                    # Scope the check to the events on which this skill depends.
                    sample = {"SessionStart": "compact", "PreCompact": "auto"}.get(
                        event
                    )
                    if matcher not in (None, "", "*", ".*") and (
                        sample is None or not re.search(matcher, sample)
                    ):
                        route = "selective_matcher"
                    elif h.get("async") is True:
                        route = "async_handler"
                    else:
                        route = "intended_route"
                    eligible[event].append(
                        status if route == "intended_route" else route
                    )
                else:
                    route = "other"
                rows.append(
                    {
                        "event": event,
                        "group": i,
                        "handler": j,
                        "capacity": capacity,
                        "review": status,
                        "route": route,
                    }
                )
    flags = cfg.get("features", {})
    flag = flags.get("hooks", flags.get("codex_hooks", True))
    if isinstance(flag, dict):
        flag = flag.get("enabled", True)
    issues = []
    if project_trust == "untrusted":
        issues.append("project_untrusted")
    if flag is False:
        issues.append("hooks_feature_disabled")
    for event, statuses in eligible.items():
        if "hash_matches" not in statuses:
            issues.append(
                event + ":" + (",".join(sorted(set(statuses))) or "missing_handler")
            )
    if not issues and project_trust != "trusted":
        issues.append("confirm_effective_project_trust")
    return {
        "check": "local_project_hook_declarations",
        "project": str(root),
        "project_trust_record": project_trust or "not_recorded",
        "result": "attention" if issues else "definitions_match",
        "handlers": rows,
        "issues": issues,
        "automatic_execution": "not_established_by_preflight",
    }


def session_observations(project, session):
    # This module lives beside runtime.py once installed. Reading the ledger never
    # simulates a lifecycle event, reserves a launch or sends the user to a new chat.
    import runtime

    runtime.configure(project)
    key = runtime.session_key(session)
    if not runtime.state_path(key).is_file():
        return {"ledger": "absent", "matched_successor_receipt": False}
    state = runtime.read_state(key)
    if state.get("session_id") != key:
        raise ValueError("会话身份不一致")
    target = state.get("target_thread_id")
    receipt_path = runtime.STORE / "packets" / key / "successor-receipt.json"
    receipt = (
        json.loads(receipt_path.read_text(encoding="utf-8-sig"))
        if receipt_path.is_file()
        else {}
    )
    verification = receipt.get("verify")
    # Legacy receipts carry the verified source in their top-level fields.
    verified = verification is True or (
        isinstance(verification, dict)
        and verification.get("session_id") == key
        and verification.get("verified") is True
    )
    matched = bool(
        state.get("phase") == "launched"
        and target
        and state.get("request_id")
        and receipt.get("sourceThreadId") == key
        and receipt.get("targetThreadId") == target
        and receipt.get("request_id") == state["request_id"]
        and verified
    )
    return {
        "ledger": "present",
        "phase": state.get("phase"),
        "recorded_trigger": state.get("trigger"),
        "target": target,
        "matched_successor_receipt": matched,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--project", type=Path, required=True)
    parser.add_argument(
        "--host-config", type=Path, help="Explicit Codex user config.toml (read only)"
    )
    parser.add_argument("--command", help="Exact command for a custom capacity wrapper")
    parser.add_argument(
        "--session", help="Also read this source session's ledger and receipt"
    )
    parser.add_argument("--summary", action="store_true")
    args = parser.parse_args()
    cfg = (
        args.host_config
        or Path(os.environ.get("CODEX_HOME") or Path.home() / ".codex") / "config.toml"
    )
    try:
        result = preflight(args.project, cfg, args.command)
        if args.session:
            result["session"] = session_observations(args.project, args.session)
    except (OSError, ValueError, TypeError, AttributeError, KeyError, re.error) as exc:
        # Configs may contain credentials. Never echo their values or input contents.
        result = {
            "result": "unknown",
            "issues": [type(exc).__name__],
            "automatic_execution": "not_established_by_preflight",
        }
    if args.summary:
        rows = result.get("handlers", [])
        matches = sum(h["review"] == "hash_matches" for h in rows)
        if result["result"] == "unknown":
            print("handoff 钩子预检未取得有效证据。")
        else:
            print(
                f"handoff 钩子预检 {result['result']}，本项目配置定义匹配 {matches}/{len(rows)}。宿主自动触发需单独验证。"
            )
        if result["result"] != "definitions_match":
            print(
                "核对项目目录与 Codex 设置 → Hooks（CLI /hooks）；"
                + "、".join(result["issues"])
            )
    else:
        print(json.dumps(result, ensure_ascii=False, indent=2))
    return {"definitions_match": 0, "attention": 1, "unknown": 2}[result["result"]]


if __name__ == "__main__":
    raise SystemExit(main())
