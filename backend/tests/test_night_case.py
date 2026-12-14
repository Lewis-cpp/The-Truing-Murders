"""The four rooms must be solvable in either direction, including delayed calls."""

import random

import pytest

from backend.application.night_case import grade, project, replay

pytestmark = [pytest.mark.unit, pytest.mark.rule]
ANSWERS = [1, 2, 0, 1, 2, 1, 0]
PROOF = [[11], [8, 12], [10], [11, 13]]
MAIN = (
    "guard visit expert deny packet verify phone echo assistant "
    "first break books sum diff checksale money split chat topic pressure plea parting"
).split()
OTHER = "video enter reply linend job call blame attendance neglect relief xuend".split()


def test_projection_keeps_the_last_words_separate():
    state = project(["phone", "echo"])
    assert state["queue"] == ["echo"]
    assert "echo" not in state["active"] and "parting" not in state["active"]
    assert all("lines" not in a for a in state["D"] if a["id"] != "phone")
    assert "ending" not in state and not state["reply"]
    with pytest.raises(ValueError):
        replay(["phone", "echo", "echo"])
    with pytest.raises(ValueError):
        replay(["phone", "assistant", "books", "sum", "diff", "echo", "parting"])


def test_two_pending_requests_return_together():
    early = MAIN[:8]
    assert project(early)["queue"] == ["verify", "echo"]
    result = project([*early, "assistant"])
    assert result["queue"] == []
    assert result["log"][-2:] == ["verify", "echo"]
    assert replay(result["log"]) == (result["log"], [])


def test_all_grades_and_retry():
    main, _ = replay(MAIN)
    assert grade(main, [0, *ANSWERS[1:]], PROOF)["tier"] == 0
    insufficient = grade(main, ANSWERS, [*PROOF[:3], [11]])
    assert insufficient["tier"] == 1 and "ending" not in insufficient
    assert grade(main, ANSWERS, PROOF)["tier"] == 2
    complete, _ = replay(MAIN + OTHER)
    assert grade(complete, ANSWERS, PROOF)["tier"] == 3
    for extra in (["refute", "entrust", "out"], ["entrust", "out", "refute"]):
        log, _ = replay(MAIN + OTHER + extra)
        assert grade(log, ANSWERS, PROOF)["tier"] == 4
        assert project(log + ["last"])["reply"]


def test_free_order_never_locks_out_complete_solution():
    for seed in range(24):
        rng = random.Random(seed)
        choices = []
        while state := project(choices):
            if not state["active"]:
                break
            choices.append(rng.choice(state["active"]))
            assert len(choices) <= 48
        assert not state["queue"]
        assert grade(state["log"], ANSWERS, PROOF)["tier"] == 4
        assert "last" in state["log"]
