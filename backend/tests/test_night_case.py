"""The four rooms must be solvable in either direction, including delayed calls."""

import random

import pytest

from backend.application.night_ask import TOPICS
from backend.application.night_case import CHECKS, STEPS, grade, project, replay
from backend.application.night_dialogue import PUBLIC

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
    assert state["batch"] == "B17"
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


def test_new_interview_lines_are_locked_until_the_corresponding_action():
    before = project(MAIN[:-1])
    assert not any("chat" in step for step in before["D"] if step["id"] not in before["log"])
    after = project(MAIN)
    quote = next(step for step in after["D"] if step["id"] == "parting")
    assert "算了。刚才那句话，你就当没听见。" in quote["chat"]
    assert "我　" not in quote["chat"]
    assert "我　" in quote["lines"]


def test_free_questions_never_insert_another_player_turn():
    for key in TOPICS:
        step = STEPS[key]
        text = step.get("chat", step["lines"])
        assert text.strip()
        assert not any(line.startswith("我　") for line in text.splitlines()), key


def test_mixed_reference_questions_hide_future_prompts_and_answers():
    assert set(TOPICS) == {k for k, step in STEPS.items() if "ask" in step}
    for path in [[], ["photo"], ["packet"], MAIN[:-1], MAIN]:
        state = project(path)
        assert state["references"] == project(path)["references"]
        for person, questions in state["references"].items():
            assert len(set(questions)) == 4
            assert all(q in questions for q, _ in CHECKS[person][:2])
            assert all(focus in PUBLIC[person] for _, focus in CHECKS[person])
            valid = {q for q, _ in CHECKS[person]}
            valid.update(
                step["ask"]
                for step in state["D"]
                if step["id"] in state["active"] and step["p"] == person and "ask" in step
            )
            assert set(questions) <= valid
    assert STEPS["photo"]["ask"] in project([])["references"][7]
    assert STEPS["parting"]["ask"] in project(MAIN[:-1])["references"][7]


def test_incomplete_cases_give_identical_feedback_for_every_suspect():
    complete, _ = replay(MAIN)
    for log, proof in [([], PROOF), (complete[:-1], PROOF), (complete, [*PROOF[:3], [11]])]:
        results = [grade(log, [p, *ANSWERS[1:]], proof) for p in range(4)]
        assert results[0]["tier"] == 1
        assert results == [results[0]] * 4


def test_phone_preview_is_not_an_archived_record():
    def chat(state):
        return next(item for item in state["D"] if item["id"] == "chat")

    assert "preview" not in chat(project([]))
    opened = project(["packet"])
    assert chat(opened)["preview"] == STEPS["chat"]["lines"]
    assert "note" not in chat(opened) and "chat" not in opened["log"]
    assert "chat" in opened["active"]
    saved = project(["packet", "chat"])
    assert "chat" in saved["log"] and chat(saved)["note"]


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
