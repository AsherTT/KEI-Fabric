"""Run migrations on the explicitly configured project database."""

import os

from alembic import context
from alembic.operations import Operations
from alembic.runtime.migration import RevisionStep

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
    project_settings,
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


def run_migrations(**options):
    context.configure(target_metadata=metadata, **options)
    plan = context.get_context().opts.get("fn")

    if plan is not None:
        def guarded_plan(heads, migration_context):
            steps = list(plan(heads, migration_context))
            # If 0024 is first, its downgrade checks before issuing any DDL. Otherwise
            # run that same check before Alembic starts the first upstream downgrade.
            for step in steps[1:]:
                if (
                    isinstance(step, RevisionStep)
                    and not step.is_upgrade
                    and step.revision.revision == "0024_scenario_repair_decisions"
                ):
                    step.revision.module.require_safe_downgrade(Operations(migration_context))
                    break
            return steps

        context.configure(target_metadata=metadata, fn=guarded_plan, **options)

    with context.begin_transaction():
        context.run_migrations()


if context.is_offline_mode():
    run_migrations(dialect_name="postgresql", literal_binds=True)
else:
    url = os.environ.get(DB_URL)
    if not url:
        raise RuntimeError(f"请先配置 {DB_URL}")
    engine = database_engine(url)
    try:
        with engine.connect() as connection:
            run_migrations(connection=connection, include_name=include_name)
    finally:
        engine.dispose()
