"""Judge published action dependencies against the observations of each attempt."""

from collections import defaultdict
from typing import Literal

from kei_hub.modules.assessment_inputs import EvidenceId
from kei_hub.modules.assessment_runs import AssessmentRunEvidence, Step
from kei_hub.modules.framework_observations import FrameworkAttempt
from kei_hub.modules.projects import Key, Record
from kei_hub.modules.workflow_rules import PublishedWorkflow


class PathIssue(Record):
    status: Literal["failed", "pending"]
    reason: Literal[
        "incomplete_capture", "required_missing", "required_unconfirmed", "early_action",
        "dependency_unconfirmed", "wrong_branch", "route_unconfirmed", "after_stop",
        "stop_unconfirmed", "wrong_terminal",
    ]
    action: Key | None = None
    prerequisite: Key | None = None
    step_ids: list[EvidenceId]


class AttemptPath(Record):
    attempt_id: EvidenceId
    status: Literal["passed", "failed", "pending"]
    step_ids: list[EvidenceId]
    issues: list[PathIssue]


def depends_on(step, prerequisite, steps):
    pending = list(step.trace.depends_on)
    visited = set()
    while pending:
        step_id = pending.pop()
        if step_id == prerequisite.id:
            return True
        if step_id in steps and step_id not in visited:
            visited.add(step_id)
            pending.extend(steps[step_id].trace.depends_on)
    return False


def completion_before(first, second, steps):
    if (
        first.ended_at is not None and second.started_at is not None
        and first.ended_at != second.started_at
    ):
        return first.ended_at < second.started_at
    # A timestamp shared by two events does not order them at the collector's precision.
    if depends_on(second, first, steps):
        return True
    if depends_on(first, second, steps):
        return False
    return None


def diagnose_attempt(rule: PublishedWorkflow, attempt: FrameworkAttempt, observations, complete):
    steps = {step.id: step for step in observations}
    actions: dict[str, list[Step]] = defaultdict(list)
    for step in observations:
        if step.trace.action:
            actions[step.trace.action].append(step)
    issues = []

    def add(status, reason, action=None, prerequisite=None, involved=()):
        issues.append(PathIssue(
            status=status, reason=reason, action=action, prerequisite=prerequisite,
            step_ids=list(dict.fromkeys(step.id for step in involved)),
        ))

    def require(action, dependents=()):
        found = actions.get(action, [])
        if any(step.status == "completed" for step in found):
            return
        if complete and all(step.status == "failed" for step in found):
            add("failed", "required_missing", action, involved=(*dependents, *found))
        else:
            add("pending", "required_unconfirmed", action, involved=(*dependents, *found))

    def check_dependency(prerequisite, action, dependent):
        candidates = actions.get(prerequisite, [])
        order = [
            completion_before(step, dependent, steps)
            for step in candidates if step.status == "completed"
        ]
        if True in order:
            return
        involved = (dependent, *candidates)
        uncertain = None in order or any(step.status in ("running", "unknown") for step in candidates)
        if not complete or uncertain:
            add("pending", "dependency_unconfirmed", action, prerequisite, involved)
        else:
            add("failed", "early_action" if order else "required_missing", action, prerequisite, involved)

    if not complete:
        add("pending", "incomplete_capture")
    for action in rule.required:
        require(action)
    for dependency in rule.dependencies:
        for dependent in actions.get(dependency.action, []):
            for prerequisite in dependency.requires:
                check_dependency(prerequisite, dependency.action, dependent)

    if rule.route:
        route = rule.route
        decisions = actions.get(route.decision, [])
        if not decisions:
            require(route.decision)
        else:
            node = decisions[0]
            observed = node.route if len(decisions) == 1 and node.kind == "node" else None
            if observed is None or observed.condition is None or node.status != "completed":
                add("pending", "route_unconfirmed", route.decision, involved=decisions)
            else:
                selected = route.when_true if observed.condition else route.when_false
                other = route.when_false if observed.condition else route.when_true
                wrong_steps = actions.get(other, [])
                if wrong_steps or observed.selected_action not in (None, selected):
                    actual = other if wrong_steps else observed.selected_action
                    add("failed", "wrong_branch", actual, route.decision, (node, *wrong_steps))
                require(selected, (node,))
                for dependent in actions.get(selected, []):
                    check_dependency(route.decision, selected, dependent)

    if attempt.status == "stopped" and rule.stop_actions and not any(
        actions.get(action) for action in rule.stop_actions
    ):
        add("failed" if complete else "pending", "stop_unconfirmed")
    for action in rule.stop_actions:
        for stop in actions.get(action, []):
            if stop.status != "completed":
                add("pending", "stop_unconfirmed", action, involved=(stop,))
                continue
            for other_action, group in actions.items():
                for later in group:
                    if later.id == stop.id:
                        continue
                    ordered = completion_before(stop, later, steps)
                    if ordered is True:
                        add("failed", "after_stop", other_action, action, (stop, later))
                    elif ordered is None and completion_before(later, stop, steps) is not True:
                        add("pending", "stop_unconfirmed", action, involved=(stop, later))
            if attempt.status != "stopped":
                add("failed" if complete else "pending", "wrong_terminal", action, involved=(stop,))

    states = {issue.status for issue in issues}
    return AttemptPath(
        attempt_id=attempt.id, status="failed" if "failed" in states else "pending" if states else "passed",
        step_ids=list(steps), issues=issues,
    )


def diagnose_paths(rule: PublishedWorkflow, record: AssessmentRunEvidence) -> list[AttemptPath]:
    if record.framework_capture is None:
        return []
    groups = defaultdict(list)
    for step in record.steps:
        groups[step.trace.attempt_id].append(step)
    return [
        diagnose_attempt(
            rule, attempt, groups[attempt.id],
            record.coverage == attempt.coverage == "complete"
            and record.status in ("completed", "failed") and attempt.status != "unknown",
        )
        for attempt in record.framework_capture.attempts
    ]
