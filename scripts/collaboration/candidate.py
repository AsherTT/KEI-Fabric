"""Freeze the tracked and untracked implementation without copying local credentials or evidence."""

import argparse
import hashlib
import json
import shutil
import subprocess
import tempfile
from pathlib import Path


def candidate_paths(root: Path, specs: list[str]) -> set[str]:
    raw = subprocess.check_output(
        ["git", "ls-files", "--cached", "--others", "--exclude-standard", "-z"],
        cwd=root,
    )
    names = {p.decode("utf8") for p in raw.split(b"\0") if p}
    mutable = {"docs/collaboration/state.json", "docs/collaboration/current-state.md"}
    prefixes = (
        "docs/development/stages/",
        "docs/collaboration/history/",
        ".agents/skills/",
    )
    return {p for p in names if p not in mutable and not p.startswith(prefixes)} | set(
        specs
    )


def sha256(path: Path) -> str:
    with path.open("rb") as handle:
        return hashlib.file_digest(handle, "sha256").hexdigest()


def freeze(root: Path, spec: str, output: Path) -> Path:
    if (
        output.exists()
        or output.is_relative_to(root)
        or not output.is_relative_to(root.parent)
    ):
        raise ValueError("使用项目同级 E 盘的新候选目录")
    if not spec.startswith("docs/development/stages/") or not spec.endswith("/spec.md"):
        raise ValueError("阶段 Spec 路径无效")
    output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=output.parent) as tmp:
        stage = Path(tmp) / "candidate"
        source = stage / "source"
        members = []
        for name in sorted(candidate_paths(root, [spec])):
            live = root / name
            if not live.resolve().is_relative_to(root) or live.is_symlink():
                raise ValueError(f"成员越过工作区或是符号链接: {name}")
            if not live.exists():
                members.append({"path": name, "sha256": None})
                continue
            saved = source / name
            saved.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(live, saved)
            digest = sha256(saved)
            if digest != sha256(live):
                raise ValueError(f"复制时文件发生变化: {name}")
            members.append(
                {"path": name, "sha256": digest, "bytes": saved.stat().st_size}
            )
        manifest = {"scope": "git-worktree-v1", "specs": [spec], "files": members}
        (stage / "manifest.json").write_text(
            json.dumps(manifest, ensure_ascii=False, indent=2) + "\n",
            encoding="utf8",
            newline="\n",
        )
        stage.rename(output)
    return output / "manifest.json"


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--spec", required=True)
    parser.add_argument("--output", required=True, type=Path)
    args = parser.parse_args()
    manifest = freeze(
        Path(__file__).resolve().parents[2], args.spec, args.output.resolve()
    )
    print(f"{sha256(manifest)}  {manifest}")
