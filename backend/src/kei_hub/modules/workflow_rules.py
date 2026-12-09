"""The required actions and dependencies of a published evaluation case."""

from graphlib import CycleError, TopologicalSorter
from typing import Annotated

from pydantic import Field, StrictBool, model_validator

from kei_hub.modules.projects import Key, Record

Actions = Annotated[list[Key], Field(max_length=25)]


class ActionDependency(Record):
    action: Key
    requires: Annotated[list[Key], Field(min_length=1, max_length=25)]


class ConditionalRoute(Record):
    decision: Key
    when_true: Key
    when_false: Key


class PublishedWorkflow(Record):
    source_ref: Key
    required: Actions = Field(default_factory=list)
    dependencies: Annotated[list[ActionDependency], Field(max_length=25)] = Field(default_factory=list)
    route: ConditionalRoute | None = None
    stop_actions: Actions = Field(default_factory=list)
    readonly: StrictBool = False

    @model_validator(mode="after")
    def validate_workflow(self):
        upstream = {item.action: set(item.requires) for item in self.dependencies}
        if (
            len(upstream) != len(self.dependencies)
            or any(len(upstream[item.action]) != len(item.requires) for item in self.dependencies)
            or len(set(self.required)) != len(self.required)
            or len(set(self.stop_actions)) != len(self.stop_actions)
        ):
            raise ValueError("路径规则中的动作或依赖重复")
        if self.route:
            route = self.route
            if len({route.decision, route.when_true, route.when_false}) != 3:
                raise ValueError("条件步骤及两个分支入口须不同")
            if {route.when_true, route.when_false}.intersection(self.required):
                raise ValueError("条件分支入口不可同时设为公共必需动作")
            for entry in (route.when_true, route.when_false):
                upstream.setdefault(entry, set()).add(route.decision)
        try:
            TopologicalSorter(upstream).prepare()
        except CycleError:
            raise ValueError("路径规则不能含循环依赖") from None
        return self
