"""Game states shared by the offline tests."""

from backend.application.case import load_case
from backend.domain import rules
from backend.domain.models import GameState

CASE = load_case()


def investigated() -> GameState:
    """Every investigation action done, in case order: all evidence held, nobody questioned."""
    state = rules.new_game(CASE)
    for scene in CASE.scenes:
        for action in scene.actions:
            state = rules.investigate(CASE, state, action.id)
    return state
