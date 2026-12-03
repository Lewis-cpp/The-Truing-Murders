"""frontend/src/api/types.ts mirrors api/schemas/responses.py by hand. For every interface
named like a response model, each field the page reads must exist in the model with the same
nullability; otherwise the page reads a field the server never sends, or skips a null check
it needs. Offline: it parses source text only."""

import re
import types
import typing
from pathlib import Path

from pydantic import BaseModel

from backend.api.schemas import responses

TYPES_TS = Path(__file__).resolve().parents[2] / "frontend/src/api/types.ts"
INTERFACE = re.compile(r"^export interface (\w+)(?:<[^>]*>)? \{$")
FIELD = re.compile(r"^  (\w+)(\??): (.+?);?$")


def _interfaces() -> dict[str, dict[str, bool]]:
    """Interface name -> {field: nullable} for top-level fields."""
    found: dict[str, dict[str, bool]] = {}
    current = None
    depth = 0
    for line in TYPES_TS.read_text(encoding="utf-8").splitlines():
        if current is None:
            match = INTERFACE.match(line)
            if match:
                current, depth = found.setdefault(match.group(1), {}), 1
            continue
        if depth == 1:
            match = FIELD.match(line)
            if match:
                parts = {part.strip() for part in match.group(3).split("|")}
                current[match.group(1)] = "null" in parts
        depth += line.count("{") - line.count("}")
        if depth == 0:
            current = None
    return found


def _nullable(annotation) -> bool:
    origin = typing.get_origin(annotation)
    return (origin is typing.Union or origin is types.UnionType) and type(None) in (
        typing.get_args(annotation)
    )


def test_frontend_types_match_response_models():
    interfaces = _interfaces()
    models = {
        name: model
        for name, model in vars(responses).items()
        if isinstance(model, type) and issubclass(model, BaseModel) and name in interfaces
    }
    assert len(models) > 20, "the parser found the shared DTOs"
    problems = []
    for name, model in models.items():
        fields = model.model_fields
        for field, ts_nullable in interfaces[name].items():
            if field not in fields:
                problems.append(f"{name}.{field}: not sent by the server")
            elif ts_nullable != _nullable(fields[field].annotation):
                problems.append(f"{name}.{field}: nullable in TS={ts_nullable}")
    assert not problems, problems
