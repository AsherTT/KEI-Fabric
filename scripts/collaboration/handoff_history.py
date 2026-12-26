"""Read selected messages from a local Codex handoff chain without changing it."""

import argparse
import json
import os
from pathlib import Path
import re
import sys
from collections import deque
from contextlib import contextmanager


def lineage(store, source):
    """The live target may not yet have a predecessor field of its own."""
    parents = {}
    for path in store.glob("*.json"):
        state = json.loads(path.read_bytes())
        if state.get("phase") == "launched":
            if state.get("session_id") != path.stem:
                raise ValueError("ledger identity mismatch")
            parents.setdefault(state["target_thread_id"], []).append(path.stem)
    seen = set()
    while source:
        if not re.fullmatch(r"[A-Za-z0-9_-]{2,101}", source) or source in seen:
            raise ValueError("invalid or cyclic lineage")
        seen.add(source)
        yield source
        links = parents.get(source, [])
        path = store / (source + ".json")
        state = json.loads(path.read_bytes()) if path.exists() else {}
        prior = state.get("predecessor")
        if len(links) > 1 or (prior and links != [prior]):
            raise ValueError("missing, ambiguous or inconsistent predecessor for " + source)
        source = links[0] if links else None


def zstd_lines(raw, zstd):
    """Check frame boundaries as a truncated archive must not look like a clean miss."""
    decoder = None
    pending = bytearray()
    while chunk := raw.read(16384):
        while chunk:
            if decoder is None:
                decoder = zstd.ZstdDecompressor().decompressobj()
            data = decoder.decompress(chunk)
            chunk = decoder.unused_data
            if decoder.eof:
                decoder = None
            pieces = data.split(b"\n")
            pending.extend(pieces[0])
            if len(pieces) > 1:
                yield bytes(pending)
                yield from pieces[1:-1]
                pending = bytearray(pieces[-1])
    if decoder is not None:
        raise ValueError("truncated zstd frame")
    if pending:
        yield bytes(pending)


@contextmanager
def stream(path):
    with path.open("rb") as raw:
        if path.suffix == ".zst":
            try:
                import zstandard
            except ImportError as exc:
                raise ValueError("zstandard unavailable, use py -3.13") from exc
            try:
                yield zstd_lines(raw, zstandard)
            except zstandard.ZstdError as exc:
                raise ValueError("invalid zstd stream") from exc
        else:
            yield raw


def message(row, role):
    p = row.get("payload")
    if not isinstance(p, dict):
        return ""
    kind = p.get("type")
    if row.get("type") == "event_msg" and kind == "user_message" and role == "user":
        return p.get("message", "")
    if row.get("type") != "response_item":
        return ""
    if role == "tool" and kind in ("function_call_output", "custom_tool_call_output"):
        body = p.get("output", "")
    elif kind == "message" and p.get("role") == role:
        body = p.get("content", "")
    else:
        return ""
    if isinstance(body, str):
        return body
    return "\n".join(x["text"] for x in body if isinstance(x, dict) and isinstance(x.get("text"), str))


def search(home, store, projects, source, query, role="user", limit=5):
    ids = list(lineage(store, source))
    files = {sid: [] for sid in ids}
    for folder in ("sessions", "archived_sessions"):
        for path in (home / folder).rglob("rollout-*.jsonl*"):
            name = re.fullmatch(r"rollout-\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-(.+)\.jsonl(?:\.zst)?", path.name)
            if name and path.resolve().is_relative_to(home):
                sid = name[1] if name[1] in files else name[1].partition("_")[0]
                if sid in files:
                    files[sid].append(path)

    pattern = re.compile(re.escape(query), re.I)
    hits, issues = [], []
    scanned = count = 0
    for sid, paths in files.items():
        if len(paths) != 1:
            issues.append([sid, "missing" if not paths else "multiple logs"])
            continue
        path = paths[0]
        recent = deque(maxlen=limit)
        try:
            with stream(path) as lines:
                header = json.loads(next(lines, b""))
                meta = header["payload"]
                if header["type"] != "session_meta" or meta["id"] != sid:
                    raise ValueError("session mismatch")
                if not meta.get("cwd") or Path(meta["cwd"]).resolve() not in projects:
                    raise ValueError("project mismatch")
                turn = None
                damaged = 0
                for number, raw in enumerate(lines, 2):
                    try:
                        row = json.loads(raw)
                        if row.get("type") == "turn_context":
                            turn = row["payload"].get("turn_id")
                        text = message(row, role)
                        match = pattern.search(text)
                    except (ValueError, KeyError, TypeError, AttributeError):
                        damaged += 1
                        continue
                    if not match:
                        continue
                    start = max(0, match.start() - 100)
                    part = re.sub(r"""(?i)(bearer\s+|(?:password|api[_-]?key|token)["']?\s*[:=]\s*)\S+|sk-[\w-]{12,}""",
                                  lambda m: "*" * len(m[0]), text)[start:start + 360]
                    recent.append(dict(session=sid, folder=path.relative_to(home).parts[0],
                                       line=number, timestamp=row.get("timestamp"), turn=turn,
                                       item=row["payload"].get("id"), excerpt=part))
                    count += 1
                if damaged:
                    issues.append([sid, f"{damaged} unreadable rows"])
                scanned += 1
        except (ValueError, OSError, EOFError, KeyError, TypeError) as exc:
            issues.append([sid, str(exc)[:140]])
        hits.extend(list(reversed(recent))[:limit - len(hits)])
    return dict(chain=len(ids), scanned=scanned, issues=issues, matched_rows=count,
                truncated=count > len(hits), hits=hits)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--session", required=True)
    parser.add_argument("--query", required=True)
    parser.add_argument("--role", choices=["user", "assistant", "tool"], default="user")
    parser.add_argument("--limit", type=int, default=5)
    parser.add_argument("--home", type=Path, default=os.environ.get("CODEX_HOME"))
    parser.add_argument("--previous-project", type=Path)
    args = parser.parse_args()
    if not args.home or not args.query.strip() or len(args.query) > 180 or not 1 <= args.limit <= 20:
        parser.error("require CODEX_HOME or --home, 1..180 query characters and 1..20 results")
    root = Path(__file__).resolve().parents[2]
    projects = {root}
    if args.previous_project:
        projects.add(args.previous_project.resolve())
    try:
        store = (root / json.loads((root / ".agents/handoff.json").read_bytes())["store"]).resolve()
        if not store.is_relative_to(root) or not store.is_dir():
            raise ValueError("invalid handoff store")
        report = search(args.home.resolve(), store, projects, args.session, args.query, args.role, args.limit)
    except (OSError, ValueError, KeyError, TypeError) as exc:
        parser.error(str(exc))
    print(json.dumps(report, ensure_ascii=False))
    return 2 if report["issues"] else 0 if report["hits"] else 1


if __name__ == "__main__":
    sys.exit(main())
