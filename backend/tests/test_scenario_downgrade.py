"""Exercise the scenario repair downgrade through Alembic on real PostgreSQL."""

import subprocess
import sys
from pathlib import Path

import pytest
import sqlalchemy as sa
import test_s4_0c_hardening
from test_experiments import migrate

database = test_s4_0c_hardening.database
BACKEND = Path(__file__).resolve().parents[1]
BASE = "0012_assessment_trials"
BEFORE_SCENARIO_REPAIR = "0023_scenario_comparisons"
SCENARIO_REPAIR = "0024_scenario_repair_decisions"
HEAD = "0027_project_cutover"
LEGACY_TABLES = ("evaluation_issues", "evaluation_retests", "evaluation_experiments")
UPSTREAM_TABLES = (
    "evaluation_case_candidates",
    "evaluation_operations_patrols",
    "evaluation_project_cutovers",
)
REFUSAL = "Cannot downgrade below 0024 while scenario repair data exists"


def alembic(*args):
    command = (
        "import logging, sys; from alembic.config import main; "
        "logging.basicConfig(level=logging.INFO); main(argv=sys.argv[1:])"
    )
    return subprocess.run(
        [sys.executable, "-X", "utf8", "-B", "-c", command, *args],
        cwd=BACKEND, check=False, capture_output=True, text=True, encoding="utf8", timeout=45,
    )


def seed_legacy(engine):
    with engine.begin() as conn:
        conn.exec_driver_sql("INSERT INTO projects (id, name) VALUES ('d1', 'D1 fixture')")
        conn.exec_driver_sql("""
            INSERT INTO evaluation_suite_versions (project_id, suite_id, version_id, definition)
            VALUES ('d1', 'suite', 'v1', '{}')
        """)
        conn.exec_driver_sql("""
            INSERT INTO evaluation_experiments
                (project_id, id, suite_id, suite_version_id, manifest, manifest_sha256)
            VALUES ('d1', '10000000-0000-4000-8000-000000000001', 'suite', 'v1', '{}', 'legacy')
        """)
        conn.exec_driver_sql("""
            INSERT INTO evaluation_issues (project_id, id, assignee, opened_by)
            VALUES ('d1', '20000000-0000-4000-8000-000000000001', 'owner', 'owner')
        """)
        conn.exec_driver_sql("""
            INSERT INTO evaluation_retests
                (project_id, id, issue_id, experiment_id, repair_version_id, control_case_id,
                 control_original, decision)
            VALUES ('d1', '30000000-0000-4000-8000-000000000001',
                    '20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001',
                    'v2', 'control', '{"status":"missing"}', '{"choice":"hold","reason":"legacy"}')
        """)


def seed_upstream(engine):
    with engine.begin() as conn:
        conn.exec_driver_sql("""
            INSERT INTO evaluation_case_candidates
                (project_id, id, event_key, assignee, state, revision,
                 triage_history, approvals, dispositions)
            VALUES ('d1', '50000000-0000-4000-8000-000000000001', 'fixture', 'owner', 'open', 1,
                    '[]', '[]', '[]')
        """)
        conn.exec_driver_sql("""
            INSERT INTO evaluation_operations_patrols (project_id, id, request_sha256, payload, sha256)
            VALUES ('d1', '60000000-0000-4000-8000-000000000001', 'request', '{"upstream":true}', 'patrol')
        """)
        conn.exec_driver_sql("""
            INSERT INTO evaluation_project_cutovers
                (project_id, mode, authoritative_writer, enforce_single_writer, version)
            VALUES ('d1', 'dual_read', 'scenario', true, 1)
        """)


def stored_rows(engine, *tables):
    with engine.connect() as conn:
        return {
            table: conn.exec_driver_sql(
                f"SELECT to_jsonb(row_data) FROM {table} AS row_data ORDER BY to_jsonb(row_data)"
            ).scalars().all()
            for table in tables
        }


@pytest.mark.parametrize(
    ("origin", "target", "scenario_data"),
    [
        (HEAD, BEFORE_SCENARIO_REPAIR, "issue"),
        (HEAD, BASE, "retest"),
        (HEAD, "-4", "adoption"),
        (SCENARIO_REPAIR, "-1", "issue"),
    ],
    ids=("issue-to-0023", "retest-and-decision-to-0012", "adoption-relative", "direct-0024"),
)
def test_downgrade_refuses_to_discard_scenario_repairs(database, origin, target, scenario_data):
    migrate("upgrade", origin)
    seed_legacy(database)
    if origin == HEAD:
        seed_upstream(database)
    with database.begin() as conn:
        if scenario_data == "issue":
            conn.exec_driver_sql("""
                INSERT INTO evaluation_issues
                    (project_id, id, assignee, opened_by, scenario_source_key,
                     scenario_source, scenario_source_sha256)
                VALUES ('d1', '20000000-0000-4000-8000-000000000002', 'owner', 'owner', 'report',
                        '{"kind":"report"}', 'issue-evidence')
            """)
        elif scenario_data == "retest":
            conn.exec_driver_sql("""
                INSERT INTO evaluation_retests
                    (project_id, id, issue_id, repair_version_id, control_case_id,
                     control_original, scenario_snapshot, scenario_sha256, decision)
                VALUES ('d1', '30000000-0000-4000-8000-000000000002',
                        '20000000-0000-4000-8000-000000000001', 'v3', 'control', '{}',
                        '{"scenario":"retest"}', 'retest-evidence', '{"choice":"hold","reason":"reviewed"}')
            """)
        else:
            conn.exec_driver_sql("""
                INSERT INTO evaluation_baseline_history
                    (project_id, scenario_id, agent_id, sequence, retest_id, snapshot, sha256)
                VALUES ('d1', '40000000-0000-4000-8000-000000000001', 'worker', 1,
                        '30000000-0000-4000-8000-000000000001', '{"choice":"adoptable"}', 'signed-decision')
            """)
    tables = (*LEGACY_TABLES, "evaluation_baseline_history", "alembic_version")
    if origin == HEAD:
        tables += UPSTREAM_TABLES
    before = stored_rows(database, *tables)
    before_tables = sa.inspect(database).get_table_names()
    assert before["alembic_version"] == [{"version_num": origin}]

    denied = alembic("downgrade", target)

    assert denied.returncode != 0, "Downgrade accepted and discarded scenario repair data"
    assert REFUSAL in denied.stderr
    assert "verified pre-0024 backup" in denied.stderr
    if origin == HEAD:
        assert "Running downgrade 0027_" not in denied.stderr
    assert sa.inspect(database).get_table_names() == before_tables
    assert stored_rows(database, *tables) == before


def test_legacy_issue_and_decision_survive_downgrade_round_trip(database):
    migrate("upgrade", BASE)
    seed_legacy(database)
    before = stored_rows(database, *LEGACY_TABLES)
    migrate("upgrade", HEAD)
    upgraded = stored_rows(database, *LEGACY_TABLES)
    for target in (BEFORE_SCENARIO_REPAIR, BASE):
        migrate("downgrade", target)
        assert stored_rows(database, "alembic_version") == {
            "alembic_version": [{"version_num": target}]
        }
        assert stored_rows(database, *LEGACY_TABLES) == before
        migrate("upgrade", HEAD)
        assert stored_rows(database, *LEGACY_TABLES) == upgraded


def test_offline_downgrade_checks_data_before_removing_upstream_tables():
    output = alembic("downgrade", f"{HEAD}:{BEFORE_SCENARIO_REPAIR}", "--sql")
    assert output.returncode == 0, output.stderr
    sql = output.stdout
    assert (sql.index("BEGIN;") < sql.index(REFUSAL)
            < sql.index("DROP TABLE evaluation_cutover_trial_settlements")
            < sql.index("COMMIT;"))
