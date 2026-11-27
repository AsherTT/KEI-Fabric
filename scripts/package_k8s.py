"""Render and package KEI's test deployment pinned to a real OCI image digest."""

import argparse
import gzip
import hashlib
import io
import json
import os
import re
import subprocess
import tarfile
import tempfile
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[1]


def package(image: str, output: Path) -> str:
    name, separator, digest = image.partition("@")
    if (
        not separator
        or not re.fullmatch(r"[a-z0-9][a-z0-9./:_-]*", name)
        or not re.fullmatch(r"sha256:[0-9a-f]{64}", digest)
    ):
        raise ValueError("请提供 repository@sha256:<64 位小写十六进制摘要>")
    if output.exists():
        raise FileExistsError(output)
    output.parent.mkdir(parents=True, exist_ok=True)
    temp_root = ROOT / ".tmp" / "release"
    temp_root.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=temp_root) as temp:
        overlay = Path(temp)
        relative = os.path.relpath(ROOT / "deploy/k8s", overlay).replace(os.sep, "/")
        (overlay / "kustomization.yaml").write_text(
            json.dumps(
                {
                    "apiVersion": "kustomize.config.k8s.io/v1beta1",
                    "kind": "Kustomization",
                    "resources": [relative],
                    "images": [
                        {"name": "kei-fabric", "newName": name, "digest": digest}
                    ],
                }
            ),
            encoding="utf8",
        )
        manifest = subprocess.check_output(["kubectl", "kustomize", str(overlay)])
    workloads = {
        (resource["kind"], resource["metadata"]["name"]): resource
        for resource in yaml.safe_load_all(manifest)
    }
    for kind, workload, container in (
        ("Deployment", "kei-fabric-api", "api"),
        ("Job", "kei-fabric-smoke", "smoke"),
    ):
        resource = workloads.get((kind, workload), {})
        pod = resource.get("spec", {}).get("template", {}).get("spec", {})
        images = [
            c.get("image")
            for c in pod.get("containers", [])
            if c.get("name") == container
        ]
        if images != [image]:
            raise ValueError(f"{workload}/{container} 镜像没有固定到指定 digest")
    data = json.dumps(
        {"image": image, "manifest_sha256": hashlib.sha256(manifest).hexdigest()},
        indent=2,
    ).encode()
    with tempfile.NamedTemporaryFile(dir=output.parent, delete=False) as fp:
        archive = Path(fp.name)
    try:
        with (
            archive.open("wb") as raw,
            gzip.GzipFile(fileobj=raw, filename="", mode="wb", mtime=0) as compressed,
            tarfile.open(fileobj=compressed, mode="w") as tar,
        ):
            for path, content in (("release.yaml", manifest), ("image.json", data)):
                info = tarfile.TarInfo(path)
                info.size = len(content)
                tar.addfile(info, io.BytesIO(content))
        # An exclusive output prevents concurrent packagers overwriting a release.
        os.link(archive, output)
        with output.open("rb") as handle:
            return hashlib.file_digest(handle, "sha256").hexdigest()
    finally:
        archive.unlink(missing_ok=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--image", required=True)
    parser.add_argument("--output", required=True, type=Path)
    args = parser.parse_args()
    try:
        checksum = package(args.image, args.output.resolve())
    except (ValueError, OSError, subprocess.CalledProcessError) as exc:
        parser.exit(1, f"打包失败: {exc}\n")
    print(f"{checksum}  {args.output}")
