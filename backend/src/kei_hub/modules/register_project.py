"""Register a fixed project and Agent version using a local manifest."""

import argparse
import os
from pathlib import Path

from pydantic import ValidationError
from sqlalchemy.exc import SQLAlchemyError

from kei_hub.api.projects import DB_URL, database_engine
from kei_hub.modules.projects import Enrollment, enroll


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("manifest", type=Path)
    args = parser.parse_args()
    url = os.environ.get(DB_URL)
    if not url:
        parser.exit(1, f"请先配置 {DB_URL}\n")
    try:
        record = Enrollment.model_validate_json(args.manifest.read_bytes())
    except (OSError, ValidationError):
        parser.exit(1, "登记文件无法读取或字段无效。\n")
    try:
        engine = database_engine(url)
    except ValueError as exc:
        parser.exit(1, f"{exc}\n")
    try:
        enroll(engine, record)
    except ValueError as exc:
        parser.exit(1, f"{exc}\n")
    except SQLAlchemyError:
        parser.exit(1, "登记失败，请核对项目数据库与迁移。\n")
    finally:
        engine.dispose()
    print(f"{record.project.id}/{record.agent.id}/{record.version.id} 已登记")


if __name__ == "__main__":
    main()
