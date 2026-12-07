"""Game states and case/guard helpers shared by the offline and integration tests."""

import json
from pathlib import Path

from backend.application.case import default_case_path, load_case
from backend.application.conversation import Guard, compile_guard
from backend.domain import rules
from backend.domain.models import GameState

CASE = load_case()


def default_guard_raw() -> dict:
    return json.loads((default_case_path().parent / "guard.json").read_text(encoding="utf-8"))


def default_guard() -> Guard:
    return compile_guard(CASE, default_guard_raw())


def write_case_bundle(
    directory: Path,
    case_raw: dict,
    guard_raw: dict | None = None,
) -> Path:
    directory.mkdir(parents=True, exist_ok=True)
    case_path = directory / "case.json"
    case_path.write_text(json.dumps(case_raw, ensure_ascii=False), encoding="utf-8")
    effective_guard = (
        guard_raw
        if guard_raw is not None
        else {
            **default_guard_raw(),
            "case_id": case_raw.get("case_id", CASE.case_id),
            "version": case_raw.get("version", CASE.version),
        }
    )
    (directory / "guard.json").write_text(
        json.dumps(effective_guard, ensure_ascii=False), encoding="utf-8"
    )
    return case_path


def investigated() -> GameState:
    """Every investigation action done, in case order: all evidence held, nobody questioned."""
    state = rules.new_game(CASE)
    for scene in CASE.scenes:
        for action in scene.actions:
            state = rules.investigate(CASE, state, action.id)
    return state
