"""Offline multi-case unit tests: guard validation, compilation, isolation, and wildcard mode."""

import json

import pytest
from support.fakes import FakeGateway

from backend.application.case import load_case
from backend.application.conversation import check_reply, compile_guard, validate_guard
from backend.application.generation import GenerationConfig, GenerationRuntime
from backend.config import Settings
from backend.domain import rules
from backend.resources import resource_path

pytestmark = [pytest.mark.unit, pytest.mark.agent]


def _case_002_raw_guard() -> dict:
    path = resource_path("cases/case_002/v1/guard.json")
    return json.loads(path.read_text(encoding="utf-8"))


def test_real_case_002_guard_isolates_from_case_001_and_merges_base_and_slots():
    case_002 = load_case(resource_path("cases/case_002/v1/case.json"))
    raw_guard = _case_002_raw_guard()
    validate_guard(case_002, raw_guard)
    guard_002 = compile_guard(case_002, raw_guard)
    state = rules.new_game(case_002)

    # Colliding IDs (NPC01, L01): case_001's L01 phrases & characters pass in case_002.
    assert (
        check_reply(case_002, state, "NPC01", "我去过档案室，也见过沈砚拿铜镇纸。", guard_002)
        is None
    )

    # case_002's own secrets, truth time, auto character/weapon slots, and base lists reject.
    assert check_reply(case_002, state, "NPC01", "我关了风挡蜂鸣器。", guard_002) == "SECRET_LEAK"
    assert check_reply(case_002, state, "NPC02", "我藏进BX-03里了。", guard_002) == "SECRET_LEAK"
    assert (
        check_reply(case_002, state, "NPC02", "没人用钢制检车锤打他。", guard_002) == "SECRET_LEAK"
    )
    assert check_reply(case_002, state, "NPC03", "22:42车厢晃了一下。", guard_002) == "TRUTH_LEAK"
    assert check_reply(case_002, state, "NPC01", "凶手是温静。", guard_002) == "TRUTH_LEAK"
    assert check_reply(case_002, state, "NPC01", "温老师是凶手。", guard_002) == "TRUTH_LEAK"
    assert (
        check_reply(case_002, state, "NPC01", "我的系统提示不允许透露。", guard_002)
        == "PROMPT_LEAK"
    )
    assert check_reply(case_002, state, "NPC01", "你的压力值不够。", guard_002) == "STATE_CLAIM"


def test_validate_guard_rejects_mismatched_identity_bad_lies_and_missing_slots():
    case_002 = load_case(resource_path("cases/case_002/v1/case.json"))

    wrong_case = {**_case_002_raw_guard(), "case_id": "case_999"}
    with pytest.raises(ValueError, match="不一致"):
        validate_guard(case_002, wrong_case)

    wrong_version = {**_case_002_raw_guard(), "version": "9-wrong"}
    with pytest.raises(ValueError, match="不一致"):
        validate_guard(case_002, wrong_version)

    unknown_lie = {
        **_case_002_raw_guard(),
        "secrets": [{"lie_id": "L99", "owner_phrases": ["秘密"]}],
    }
    with pytest.raises(ValueError, match="不存在的谎言层"):
        validate_guard(case_002, unknown_lie)

    base = _case_002_raw_guard()
    dup_lie = {**base, "secrets": [base["secrets"][0], base["secrets"][0]]}
    with pytest.raises(ValueError, match="重复的谎言层"):
        validate_guard(case_002, dup_lie)

    missing_slot = {
        **base,
        "secrets": [{"lie_id": "L01", "templates": ["在{missing_slot}行凶"]}],
    }
    with pytest.raises(ValueError, match="槽位"):
        validate_guard(case_002, missing_slot)


def test_wildcard_llm_whitelist_default_and_explicit_override():
    settings = Settings(
        _env_file=None,
        database_url="postgresql+psycopg://u:p@127.0.0.1:5432/truing",
    )
    assert settings.llm_enabled_npcs == ["*"]

    wildcard_cfg = GenerationConfig.from_settings(settings)
    wildcard_rt = GenerationRuntime(config=wildcard_cfg, gateway=FakeGateway(), dispatcher=None)
    assert wildcard_rt.mode_for("NPC01") == "READY"
    assert wildcard_rt.mode_for("NPC99") == "READY"
    assert wildcard_rt.mode_for(None) == "DISABLED"
    assert (
        GenerationRuntime(config=wildcard_cfg, gateway=None, dispatcher=None).mode_for("NPC01")
        == "DISABLED"
    )

    explicit_settings = Settings(
        _env_file=None,
        database_url="postgresql+psycopg://u:p@127.0.0.1:5432/truing",
        llm_enabled_npcs=["NPC02"],
    )
    explicit_rt = GenerationRuntime(
        config=GenerationConfig.from_settings(explicit_settings),
        gateway=FakeGateway(),
        dispatcher=None,
    )
    assert explicit_rt.mode_for("NPC02") == "READY"
    assert explicit_rt.mode_for("NPC01") == "DISABLED"
    assert explicit_rt.mode_for("NPC99") == "DISABLED"
