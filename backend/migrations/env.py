"""Run migrations on the explicitly configured project database."""

import os

from alembic import context

from kei_hub.api.projects import DB_URL, database_engine
from kei_hub.modules import auth, issues, run_queue  # noqa: F401 - register metadata
from kei_hub.modules.projects import metadata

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
            context.configure(connection=connection, target_metadata=metadata)
            with context.begin_transaction():
                context.run_migrations()
    finally:
        engine.dispose()
