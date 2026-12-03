"""Lease verifier work, persist checkpoints and separate issue and diagnosis identities."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0009_s4_0c_backend_hardening"
down_revision = "0008_auth_users_sessions"
branch_labels = None
depends_on = None

ISSUES = "evaluation_issues"
RETESTS = "evaluation_retests"
DIAGNOSES = "evaluation_diagnoses"
OLD_DIAGNOSIS_FK = "evaluation_issues_project_id_id_fkey"
RETEST_FK = "evaluation_retests_project_id_issue_id_fkey"
PENDING = "ix_evaluation_diagnoses_pending"
ISSUE_DIAGNOSIS = "uq_evaluation_issues_project_diagnosis"


def _restore_retest_fk():
    op.create_foreign_key(
        RETEST_FK, RETESTS, ISSUES, ["project_id", "issue_id"], ["project_id", "id"]
    )


def upgrade() -> None:
    op.add_column(DIAGNOSES, sa.Column("claimed_by", sa.String(64)))
    op.add_column(DIAGNOSES, sa.Column("claimed_at", sa.DateTime(timezone=True)))
    op.add_column(DIAGNOSES, sa.Column("lease_expires_at", sa.DateTime(timezone=True)))
    op.add_column(
        DIAGNOSES, sa.Column("attempt_count", sa.Integer, nullable=False, server_default="0")
    )
    op.drop_index(PENDING, table_name=DIAGNOSES)
    op.create_index(
        PENDING,
        DIAGNOSES,
        ["lease_expires_at", "created_at", "id"],
        postgresql_where=sa.text("report IS NULL"),
    )
    op.create_table(
        "diagnosis_checkpoints",
        sa.Column("thread_id", sa.String(128), primary_key=True),
        sa.Column("checkpoint_ns", sa.String, primary_key=True),
        sa.Column("checkpoint_id", sa.String, primary_key=True),
        sa.Column("parent_checkpoint_id", sa.String),
        sa.Column("checkpoint", JSONB),
        sa.Column("metadata", JSONB),
        sa.Column("pending_writes", JSONB, nullable=False, server_default="{}"),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
    )
    op.add_column(
        "agent_versions",
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
    )
    op.add_column(
        "project_memberships",
        sa.Column("role", sa.String(24), nullable=False, server_default="member"),
    )
    op.create_check_constraint(
        "ck_project_memberships_role",
        "project_memberships",
        "role IN ('readonly','member','admin')",
    )

    op.add_column(ISSUES, sa.Column("diagnosis_id", sa.Uuid))
    op.execute("UPDATE evaluation_issues SET diagnosis_id = id")
    op.drop_constraint(OLD_DIAGNOSIS_FK, ISSUES, type_="foreignkey")
    # A populated downgrade parks 0009-only data outside the 0008 application's
    # search path. Recover it before serving v2 retries or authorizing old members.
    op.execute("""
        DO $$ DECLARE
            live name := current_schema();
            archive name := 'kei_s4_0c_rollback_' || md5(live);
            original_path text := current_setting('search_path');
        BEGIN
            IF to_regnamespace(archive) IS NULL THEN RETURN; END IF;
            PERFORM set_config('search_path', format('%I,%I', archive, live), true);
            UPDATE agent_versions v SET created_at = a.created_at FROM saved_version_times a
                WHERE (v.project_id, v.agent_id, v.id) = (a.project_id, a.agent_id, a.id);
            UPDATE project_memberships m SET role = a.role FROM saved_member_roles a
                WHERE (m.project_id, m.subject) = (a.project_id, a.subject);
            UPDATE evaluation_diagnoses d SET attempt_count = a.attempt_count,
                claimed_by = CASE WHEN d.report IS NULL THEN a.claimed_by END,
                claimed_at = CASE WHEN d.report IS NULL THEN a.claimed_at END,
                lease_expires_at = CASE WHEN d.report IS NULL THEN a.lease_expires_at END
                FROM saved_claims a WHERE (d.project_id, d.id) = (a.project_id, a.id);
            INSERT INTO diagnosis_checkpoints SELECT * FROM saved_checkpoints;
            IF EXISTS (SELECT FROM saved_issues) THEN
                ALTER TABLE evaluation_retests DROP CONSTRAINT evaluation_retests_project_id_issue_id_fkey;
                ALTER TABLE evaluation_issues DROP CONSTRAINT evaluation_issues_pkey;
                UPDATE evaluation_retests r SET issue_id = a.id FROM saved_issues a
                    WHERE (r.project_id, r.issue_id) = (a.project_id, a.diagnosis_id);
                UPDATE evaluation_issues i SET id = a.id FROM saved_issues a
                    WHERE (i.project_id, i.diagnosis_id) = (a.project_id, a.diagnosis_id);
                INSERT INTO evaluation_issues (project_id, id, assignee, opened_by, created_at, diagnosis_id)
                    SELECT project_id, id, assignee, opened_by, created_at, diagnosis_id
                    FROM saved_issues WHERE diagnosis_id IS NULL;
                INSERT INTO evaluation_retests SELECT * FROM saved_retests;
                ALTER TABLE evaluation_issues ADD PRIMARY KEY (project_id, id);
                ALTER TABLE evaluation_retests ADD CONSTRAINT evaluation_retests_project_id_issue_id_fkey
                    FOREIGN KEY (project_id, issue_id) REFERENCES evaluation_issues(project_id, id);
            END IF;
            DROP TABLE saved_retests, saved_issues, saved_version_times, saved_member_roles,
                       saved_claims, saved_checkpoints;
            PERFORM set_config('search_path', original_path, true);
            EXECUTE format('DROP SCHEMA %I', archive);
        END $$
    """)
    op.create_foreign_key("fk_evaluation_issues_project", ISSUES, "projects", ["project_id"], ["id"])
    op.create_foreign_key(
        "fk_evaluation_issues_diagnosis",
        ISSUES,
        DIAGNOSES,
        ["project_id", "diagnosis_id"],
        ["project_id", "id"],
    )
    op.create_index(
        ISSUE_DIAGNOSIS,
        ISSUES,
        ["project_id", "diagnosis_id"],
        unique=True,
        postgresql_where=sa.text("diagnosis_id IS NOT NULL"),
    )


def downgrade() -> None:
    op.drop_constraint(RETEST_FK, RETESTS, type_="foreignkey")
    op.drop_constraint("fk_evaluation_issues_project", ISSUES, type_="foreignkey")
    op.drop_constraint("fk_evaluation_issues_diagnosis", ISSUES, type_="foreignkey")
    op.drop_index(ISSUE_DIAGNOSIS, table_name=ISSUES)
    # At 0008 a linked issue must use the diagnosis PK. Preserve public issue IDs,
    # unlinked issues/children and all fields that have no representation at 0008.
    op.execute("""
        DO $$ DECLARE
            live name := current_schema();
            archive name := 'kei_s4_0c_rollback_' || md5(live);
            original_path text := current_setting('search_path');
        BEGIN
            LOCK TABLE project_memberships, agent_versions, evaluation_diagnoses, diagnosis_checkpoints
                IN ACCESS EXCLUSIVE MODE;
            IF NOT (EXISTS (SELECT FROM agent_versions)
                 OR EXISTS (SELECT FROM project_memberships WHERE role <> 'member')
                 OR EXISTS (SELECT FROM diagnosis_checkpoints)
                 OR EXISTS (SELECT FROM evaluation_diagnoses WHERE attempt_count <> 0 OR claimed_by IS NOT NULL)
                 OR EXISTS (SELECT FROM evaluation_issues WHERE id IS DISTINCT FROM diagnosis_id))
            THEN RETURN; END IF;
            EXECUTE format('CREATE SCHEMA %I', archive);
            PERFORM set_config('search_path', format('%I,%I', archive, live), true);
            CREATE TABLE saved_version_times AS SELECT project_id, agent_id, id, created_at FROM agent_versions;
            CREATE TABLE saved_member_roles AS SELECT project_id, subject, role FROM project_memberships
                WHERE role <> 'member';
            CREATE TABLE saved_claims AS SELECT project_id, id, claimed_by, claimed_at, lease_expires_at,
                attempt_count FROM evaluation_diagnoses WHERE attempt_count <> 0 OR claimed_by IS NOT NULL;
            CREATE TABLE saved_checkpoints AS TABLE diagnosis_checkpoints;
            CREATE TABLE saved_issues AS SELECT * FROM evaluation_issues WHERE id IS DISTINCT FROM diagnosis_id;
            CREATE TABLE saved_retests AS SELECT r.* FROM evaluation_retests r JOIN saved_issues i
                ON (r.project_id, r.issue_id) = (i.project_id, i.id) WHERE i.diagnosis_id IS NULL;
            IF EXISTS (SELECT FROM saved_issues) THEN
                DELETE FROM evaluation_retests r USING saved_retests a
                    WHERE (r.project_id, r.id) = (a.project_id, a.id);
                DELETE FROM evaluation_issues WHERE diagnosis_id IS NULL;
                UPDATE evaluation_retests r SET issue_id = i.diagnosis_id FROM evaluation_issues i
                    WHERE (r.project_id, r.issue_id) = (i.project_id, i.id) AND i.id <> i.diagnosis_id;
                ALTER TABLE evaluation_issues DROP CONSTRAINT evaluation_issues_pkey;
                UPDATE evaluation_issues SET id = diagnosis_id WHERE id <> diagnosis_id;
                ALTER TABLE evaluation_issues ADD PRIMARY KEY (project_id, id);
            END IF;
            PERFORM set_config('search_path', original_path, true);
        END $$
    """)
    _restore_retest_fk()
    op.create_foreign_key(
        OLD_DIAGNOSIS_FK, ISSUES, DIAGNOSES, ["project_id", "id"], ["project_id", "id"]
    )
    op.drop_column(ISSUES, "diagnosis_id")
    op.drop_constraint("ck_project_memberships_role", "project_memberships", type_="check")
    op.drop_column("project_memberships", "role")
    op.drop_column("agent_versions", "created_at")
    op.drop_table("diagnosis_checkpoints")
    op.drop_index(PENDING, table_name=DIAGNOSES)
    op.create_index(
        PENDING, DIAGNOSES, ["created_at", "id"], postgresql_where=sa.text("report IS NULL")
    )
    for name in ("attempt_count", "lease_expires_at", "claimed_at", "claimed_by"):
        op.drop_column(DIAGNOSES, name)
