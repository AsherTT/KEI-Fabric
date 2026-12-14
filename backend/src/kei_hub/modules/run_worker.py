"""Execute local evaluation runs and regression diagnoses."""

import argparse
import hashlib
import os
import time
from uuid import UUID

from sqlalchemy.engine import Engine

from kei_hub.api.projects import DB_URL, database_engine
from kei_hub.modules.assessment_trials import execute_trial_once
from kei_hub.modules.financial_trial_worker import execute_financial_trial_once
from kei_hub.modules.run_queue import RunResult, claim_run, finish_run
from kei_hub.modules.verifier import execute_diagnosis_once


def execute_once(engine: Engine) -> UUID | None:
    claim = claim_run(engine)
    if claim is None:
        return execute_diagnosis_once(engine) or execute_financial_trial_once(engine) or execute_trial_once(engine)
    result = RunResult(
        character_count=len(claim.input_text),
        input_sha256=hashlib.sha256(claim.input_text.encode("utf-8")).hexdigest(),
    )
    return claim.run_id if finish_run(engine, claim, result) else None


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--poll", action="store_true", help="持续检查本地队列")
    poll = parser.parse_args().poll
    url = os.environ.get(DB_URL)
    if not url:
        raise SystemExit(f"请先配置 {DB_URL}")
    engine = database_engine(url)
    try:
        while True:
            run = execute_once(engine)
            if run is not None:
                print(run, flush=True)
            if not poll:
                if run is None:
                    print("当前没有可完成的本地任务")
                return
            if run is None:
                time.sleep(1)
    except KeyboardInterrupt:
        return
    finally:
        engine.dispose()


if __name__ == "__main__":
    main()
