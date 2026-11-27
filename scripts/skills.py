"""Install or check the project's pinned local skill distribution."""

import argparse
import hashlib
import json
import shutil
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
TARGET = ROOT / ".agents" / "skills"
LOCK = ROOT / "docs" / "collaboration" / "skills-lock.json"
HANDOFF = "context-handoff"
UPDATE = ROOT / "scripts" / "skill-updates" / HANDOFF


def summarize(folder: Path) -> dict:
    result = {}
    for member in sorted(folder.iterdir(), key=lambda p: p.name):
        if member.is_symlink() or member.is_junction():
            raise ValueError(f"Unexpected link: {member.name}")
        items = (
            [member]
            if member.is_file()
            else sorted(
                member.rglob("*"),
                key=lambda entry: entry.relative_to(folder).as_posix(),
            )
        )
        digest = hashlib.sha256()
        size = count = 0
        for path in items:
            if path.is_symlink() or path.is_junction():
                raise ValueError(f"Unexpected link: {path}")
            if path.is_file():
                with path.open("rb") as handle:
                    content = hashlib.file_digest(handle, "sha256").hexdigest()
                name = path.relative_to(folder).as_posix()
                digest.update(f"{name}\0{content}\n".encode())
                size += path.stat().st_size
                count += 1
        if member.is_dir() and not (member / "SKILL.md").is_file():
            raise ValueError(f"Missing SKILL.md in {member}")
        result[member.name] = {
            "files": count,
            "bytes": size,
            "sha256": digest.hexdigest(),
        }
    return result


def check(folder: Path, expected: dict) -> None:
    if summarize(folder) != expected:
        raise ValueError(f"Skill installation differs from the lock: {folder}")


def apply_handoff_update(skill: Path) -> None:
    entry = skill / "SKILL.md"
    original = entry.read_text(encoding="utf8")
    anchor = "## 安全停点"
    if original.count(anchor) != 1:
        raise ValueError("Unknown handoff skill entrypoint")
    section = (UPDATE / "preflight.md").read_text(encoding="utf8").strip()
    original = original.replace(
        "收到 CONTEXT_HANDOFF_REQUIRED",
        "首次安装、迁移或自动交接未触发需检查宿主审核，收到 CONTEXT_HANDOFF_REQUIRED",
        1,
    )
    original = original.replace(
        "、指定模型不可用或宿主未信任 hook 时", "或指定模型不可用时", 1
    )
    entry.write_text(
        original.replace(anchor, section + "\n\n" + anchor),
        encoding="utf8",
        newline="\n",
    )
    shutil.copyfile(UPDATE / "check_hooks.py", skill / "scripts" / "check_hooks.py")


def install(
    source: Path | None,
    expected: dict,
    upstream: dict,
    *,
    pinned_previous: dict | None = None,
) -> None:
    if TARGET.exists():
        actual = summarize(TARGET)
        if actual == expected:
            return
        if actual != upstream and actual != pinned_previous:
            raise ValueError(
                "Existing skills have local changes; installation left intact"
            )
        with tempfile.TemporaryDirectory(dir=TARGET.parent) as temp:
            stage = Path(temp) / "new"
            skill = stage / HANDOFF
            shutil.copytree(TARGET / HANDOFF, skill)
            if actual == upstream:
                apply_handoff_update(skill)
            else:
                shutil.copyfile(
                    UPDATE / "check_hooks.py", skill / "scripts" / "check_hooks.py"
                )
            check(stage, {HANDOFF: expected[HANDOFF]})
            previous = Path(temp) / "previous"
            previous.mkdir()
            backup = previous / HANDOFF
            (TARGET / HANDOFF).rename(backup)
            try:
                check(previous, {HANDOFF: actual[HANDOFF]})
                skill.rename(TARGET / HANDOFF)
            except (OSError, ValueError):
                try:
                    backup.rename(TARGET / HANDOFF)
                except OSError as exc:
                    recovery = Path(
                        tempfile.mkdtemp(prefix="handoff-recovery-", dir=TARGET.parent)
                    )
                    backup.rename(recovery / HANDOFF)
                    raise RuntimeError(
                        f"Original skill preserved at {recovery}"
                    ) from exc
                raise
        return
    if source is None:
        raise ValueError("A fresh installation requires --source")
    check(source, upstream)
    TARGET.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=TARGET.parent) as temp:
        staged = Path(temp) / "skills"
        shutil.copytree(source, staged)
        if upstream[HANDOFF] != expected[HANDOFF]:
            apply_handoff_update(staged / HANDOFF)
        check(staged, expected)
        staged.rename(TARGET)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["install", "check"])
    parser.add_argument("--source", type=Path)
    args = parser.parse_args()
    lock = json.loads(LOCK.read_text(encoding="utf8"))
    expected = lock["members"]
    if args.action == "install":
        install(
            args.source,
            expected,
            {**expected, **lock["upstream_members"]},
            pinned_previous={**expected, **lock.get("previous_members", {})},
        )
    check(TARGET, expected)
    count = sum(item["files"] for item in expected.values())
    print(f"{sum(p.is_dir() for p in TARGET.iterdir())} skills, {count} files verified")
    if args.action == "install":
        print(
            "宿主钩子预检：python -B .agents/skills/context-handoff/scripts/check_hooks.py --project ."
        )


if __name__ == "__main__":
    main()
