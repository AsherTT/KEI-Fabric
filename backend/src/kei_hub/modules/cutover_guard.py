"""Project policy and transaction ordering shared by the two write paths."""

from typing import Literal

from pydantic import model_validator
from sqlalchemy import BigInteger, Boolean, Column, ForeignKey, String, Table, func, select
from sqlalchemy.dialects.postgresql import insert

from kei_hub.modules.experiments import ManifestIntegrityError
from kei_hub.modules.projects import Key, Record, metadata

cutovers = Table(
    "evaluation_project_cutovers",
    metadata,
    Column("project_id", String(64), ForeignKey("projects.id"), primary_key=True),
    Column("mode", String(16), nullable=False),
    Column("authoritative_writer", String(8), nullable=False),
    Column("enforce_single_writer", Boolean, nullable=False),
    Column("version", BigInteger, nullable=False),
)

CutoverMode = Literal["legacy_only", "dual_read", "scenario_primary"]
Writer = Literal["legacy", "scenario"]


class CutoverPolicy(Record):
    mode: CutoverMode = "legacy_only"
    authoritative_writer: Writer = "legacy"
    enforce_single_writer: bool = False

    @model_validator(mode="after")
    def writer_matches_mode(self):
        required = {"legacy_only": "legacy", "scenario_primary": "scenario"}.get(self.mode)
        if required is not None and self.authoritative_writer != required:
            raise ValueError("当前切换模式要求对应的权威写入方")
        return self


class CutoverConfig(CutoverPolicy):
    project_id: Key
    version: int = 0


def get_cutover(conn, project_id: str) -> CutoverConfig:
    row = conn.execute(select(cutovers).filter_by(project_id=project_id)).mappings().one_or_none()
    return CutoverConfig(project_id=project_id) if row is None else CutoverConfig(**row)


def lock_cutover(conn, project_id: str, *, advance: bool = False) -> CutoverConfig:
    initial = insert(cutovers).values(**CutoverConfig(project_id=project_id).model_dump())
    if advance:
        # A new row version makes an older REPEATABLE READ snapshot retry even when the
        # operation only enqueued work. A lock alone would leave that work invisible.
        row = (
            conn.execute(
                initial.on_conflict_do_update(
                    index_elements=[cutovers.c.project_id],
                    set_={"version": cutovers.c.version},
                ).returning(*cutovers.c)
            )
            .mappings()
            .one()
        )
        return CutoverConfig(**row)

    query = select(cutovers).filter_by(project_id=project_id).with_for_update(read=True)
    row = conn.execute(query).mappings().one_or_none()
    if row is None:
        conn.execute(initial.on_conflict_do_nothing(index_elements=[cutovers.c.project_id]))
        row = conn.execute(query).mappings().one()
    return CutoverConfig(**row)


def guard_policy(conn, project_id: str, *, starts_work: bool) -> CutoverConfig:
    if conn.scalar(select(func.to_regclass(cutovers.name))) is None:
        revision = conn.exec_driver_sql("SELECT version_num FROM alembic_version").scalar_one()
        if revision[:5] in {f"{number:04d}_" for number in range(1, 27)}:
            return CutoverConfig(project_id=project_id)
        raise ManifestIntegrityError
    return lock_cutover(conn, project_id, advance=starts_work)
