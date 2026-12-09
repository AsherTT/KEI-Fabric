"""Run migrations on the explicitly configured project database."""

import os

from alembic import context

from kei_hub.api.projects import DB_URL, database_engine
from kei_hub.modules import (  # noqa: F401 - register metadata
    assessment_tools,
    assessment_trials,
    auth,
    calibration,
    case_candidates,
    configuration_trials,
    cutover_comparison,
    issues,
    operations,
    project_connections,
    project_cutover,
    run_queue,
    scenario_comparisons,
    scenario_issues,
    scenario_library,
    scenario_reports,
)
from kei_hub.modules.projects import metadata


def include_name(name, type_, _parent_names):
    # This migration-owned archive can outlive 0019 or be absent on an earlier 0019 database.
    return type_ != "table" or name != "evaluation_trial_execution_archive"


if context.is_offline_mode():
    context.configure(dialect_name="postgresql", target_metadata=metadata, literal_binds=True)
    with context.begin_transaction():
        context.run_migrations()
else:
    url = os.environ.get(DB_URL)
    if not url:
        raise RuntimeError(f"请先配置 {DB_URL}")
    engine = database_engine(url)
    try:
        with engine.connect() as connection:
            context.configure(
                connection=connection, target_metadata=metadata, include_name=include_name
            )
            with context.begin_transaction():
                context.run_migrations()
    finally:
        engine.dispose()
