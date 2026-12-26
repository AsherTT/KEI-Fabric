"""Register a project administrator's review fact using an existing active account."""

import argparse
import getpass
import os
import sys
import warnings
from pathlib import Path

from fastapi import HTTPException
from pydantic import TypeAdapter, ValidationError
from sqlalchemy.exc import SQLAlchemyError

from kei_hub.api.projects import DB_URL, database_engine
from kei_hub.modules.experiments import EvaluationNotFound, ManifestIntegrityError
from kei_hub.modules.projects import Key
from kei_hub.modules.review_facts import ReviewFactError, fact_input, record_review_fact


def protected_password():
    if not sys.stdin.isatty():
        # For unattended local use, accept one line via a protected stdin pipe.
        return sys.stdin.readline(1025).rstrip("\r\n")
    with warnings.catch_warnings():
        warnings.simplefilter("error", getpass.GetPassWarning)
        return getpass.getpass("Account password: ")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("project")
    parser.add_argument("email")
    parser.add_argument("fact", type=Path)
    args = parser.parse_args()
    url = os.environ.get(DB_URL)
    if not url:
        parser.exit(1, "SOURCE_UNAVAILABLE\n")
    try:
        project = TypeAdapter(Key).validate_python(args.project)
        with args.fact.open("rb") as file:
            payload = file.read(8193)
        if len(payload) > 8192:
            raise ValueError
        body = fact_input.validate_json(payload)
        email = args.email.strip().lower()
        if not 1 <= len(email) <= 190 or "\x00" in email:
            raise ValueError
        password = protected_password()
        if not 1 <= len(password) <= 1024:
            raise ValueError
        engine = database_engine(url)
    except (OSError, ValueError, getpass.GetPassWarning, EOFError):
        parser.exit(1, "INVALID_INPUT\n")
    try:
        with engine.begin() as conn:
            result = record_review_fact(conn, project, email, password, body)
    except EvaluationNotFound:
        parser.exit(1, "SOURCE_OR_ACCESS_UNAVAILABLE\n")
    except ReviewFactError as exc:
        parser.exit(1, f"{exc}\n")
    except HTTPException as exc:
        parser.exit(1, "WRITER_LOCKED\n" if exc.status_code == 409 else "ACCESS_DENIED\n")
    except (ManifestIntegrityError, ValidationError, SQLAlchemyError):
        parser.exit(1, "REVIEW_WRITE_FAILED\n")
    finally:
        engine.dispose()
    print(result.model_dump_json())


if __name__ == "__main__":
    main()
