"""Multi-case DB & API acceptance tests (B1–B7): import, guard isolation, fail-closed, wildcard."""

import json
from pathlib import Path

import pytest
from conftest import make_client
from player import Player
from sqlalchemy import select, text
from support.fakes import LLM_ENV, FakeGateway, install, ok

from backend.application.case import default_case_path, load_case, parse_case
from backend.application.catalog import CaseCatalog, import_case
from backend.application.conversation import check_reply, compile_guard
from backend.application.sessions import GameService
from backend.domain import rules
from backend.infrastructure.database.models import CaseTemplate
from backend.resources import resource_path

pytestmark = [pytest.mark.api, pytest.mark.integration, pytest.mark.agent]

WILDCARD_LLM_ENV = {**LLM_ENV, "LLM_ENABLED_NPCS": '["*"]'}


def second_case_raw(case_id: str = "case_second", version: str = "1-full") -> dict:
    return {
        "schema_version": 3,
        "scope": "full_case",
        "case_id": case_id,
        "version": version,
        "rules_version": "full-1",
        "title": "夜行专列",
        "synopsis": "夜行卧铺列车上，古董商顾川遇害于三号包厢。",
        "introduction": (
            "夜行专列行驶途中，23:50乘务员发现古董商顾川倒在三号软卧包厢内。"
            "列车长韩牧与乘务员温宁仍在车上，请核对现场记录并查明真相。"
        ),
        "review_status": "pending_human_review",
        "timeline_origin_label": "发车当晚 00:00",
        "show_key_badges": False,
        "characters": [
            {
                "id": "NPC01",
                "name": "韩牧",
                "role": "列车长",
                "public_identity": "值班列车长，保管万能钥匙。",
                "personality": "沉稳寡言。",
                "speech_style": "简短克制。",
                "interrogatable": True,
                "initial_pressure": 20,
                "initial_trust": 40,
                "core_lie_ids": ["L01"],
                "default_reply": None,
            },
            {
                "id": "NPC02",
                "name": "温宁",
                "role": "乘务员",
                "public_identity": "负责软卧车厢巡查与台账。",
                "personality": "细致谨慎。",
                "speech_style": "语速平稳。",
                "interrogatable": True,
                "initial_pressure": 15,
                "initial_trust": 50,
                "core_lie_ids": [],
                "default_reply": "23:50我巡查到三号包厢时发现了顾川。",
            },
            {
                "id": "VIC01",
                "name": "顾川",
                "role": "古董商",
                "public_identity": "携带密封木匣乘车的古董商。",
                "personality": None,
                "speech_style": None,
                "interrogatable": False,
                "initial_pressure": None,
                "initial_trust": None,
                "core_lie_ids": [],
                "default_reply": None,
            },
        ],
        "scenes": [
            {
                "id": "CAR_01",
                "name": "三号软卧包厢",
                "description": "包厢门锁完好，地毯上留有一枚银质拆信刀。",
                "unlock": {"all_of": [], "any_of": []},
                "actions": [
                    {
                        "id": "B01",
                        "label": "读取门锁刷卡芯片",
                        "evidence_id": "EV01",
                        "requires": {"all_of": [], "any_of": []},
                    },
                    {
                        "id": "B02",
                        "label": "检验地毯上的拆信刀",
                        "evidence_id": "EV02",
                        "requires": {"all_of": [], "any_of": []},
                    },
                ],
            },
            {
                "id": "CAR_02",
                "name": "餐车储物间",
                "description": "储物柜内存放着值班巡查表与备品。",
                "unlock": {"all_of": ["EV01"], "any_of": []},
                "actions": [
                    {
                        "id": "B03",
                        "label": "核对值班巡查底单",
                        "evidence_id": "EV03",
                        "requires": {"all_of": [], "any_of": []},
                    }
                ],
            },
        ],
        "evidence": [
            {
                "id": "EV01",
                "title": "包厢电子门锁记录",
                "kind": "DIGITAL",
                "content": "23:35韩牧的列车长万能卡刷开了三号包厢。",
                "source": "三号包厢门锁芯片",
                "credibility": "VERIFIED",
                "is_key": True,
            },
            {
                "id": "EV02",
                "title": "带指纹的银质拆信刀",
                "kind": "PHYSICAL",
                "content": "刀柄检出韩牧指纹与顾川血迹。",
                "source": "三号包厢现场勘验",
                "credibility": "VERIFIED",
                "is_key": True,
            },
            {
                "id": "EV03",
                "title": "涂改的值班巡查底单",
                "kind": "DOCUMENT",
                "content": "底单背面夹着顾川催缴走私分成款的手写凭条。",
                "source": "餐车储物间档案夹",
                "credibility": "VERIFIED",
                "is_key": True,
            },
        ],
        "knowledge": [
            {
                "id": "KN01",
                "content": "列车长持有可打开各软卧包厢的万能卡。",
                "known_by": ["NPC01", "NPC02"],
                "disclosure": "PUBLIC",
            },
            {
                "id": "KN02",
                "content": "韩牧承认23:35刷万能卡进入过三号包厢。",
                "known_by": ["NPC01"],
                "disclosure": "ADMITTED",
            },
            {
                "id": "KN03",
                "content": "韩牧声称巡查底单从未带去餐车。",
                "known_by": ["NPC01"],
                "disclosure": "ASKED",
            },
        ],
        "lies": [
            {
                "id": "L01",
                "npc_id": "NPC01",
                "counterevidence": {"all_of": ["EV01"], "any_of": []},
                "admission_presented": {"all_of": ["EV01", "EV02"], "any_of": []},
                "admission_pressure_min": 60,
                "admission_trust_min": None,
                "statements": {
                    "unbroken": "发车后我一直在车头值班室，没有去过三号包厢。",
                    "broken": "门锁记录的事我晚点再解释。",
                    "admitted": "我承认23:35进过三号包厢。",
                },
                "admitted_knowledge_id": "KN02",
                "effects": [
                    {"evidence_id": "EV01", "pressure": 25, "trust": -5},
                    {"evidence_id": "EV02", "pressure": 25, "trust": 0},
                ],
            }
        ],
        "lie_chains": [{"id": "CH01", "npc_id": "NPC01", "lie_ids": ["L01"]}],
        "interrogation": {
            "irrelevant_trust": -5,
            "evade_after": 2,
            "irrelevant_reply": "这件东西与本车次无关。",
            "evade_reply": "我先去核对车务，稍后再谈。",
            "topics": [
                {
                    "id": "TP01",
                    "npc_id": "NPC01",
                    "label": "巡查底单放在哪里？",
                    "reply": "巡查底单一直在车头值班室，没带去过餐车。",
                    "knowledge_id": "KN03",
                }
            ],
            "contradictions": [
                {
                    "id": "CT01",
                    "npc_id": "NPC01",
                    "knowledge_id": "KN03",
                    "evidence_id": "EV03",
                    "pressure": 15,
                    "trust": -5,
                    "reply": "那张底单是备用的。",
                    "explanation": "餐车储物间查获了巡查底单。",
                }
            ],
        },
        "deep_unlock": {"all_of": ["EV01"], "any_of": []},
        "relationships": [
            {
                "id": "RL01",
                "from_id": "NPC01",
                "to_id": "VIC01",
                "type": "旧识",
                "directed": False,
                "description": "两人曾跑同一条货运线。",
                "assertion_kind": "FACT",
                "credibility": "VERIFIED",
                "source_kind": "PUBLIC",
                "source_id": None,
                "reveal_evidence_ids": [],
                "reveal_knowledge_ids": [],
            }
        ],
        "timeline": [
            {
                "id": "TL01",
                "title": "温宁发现顾川遇害",
                "description": "23:50温宁在三号包厢发现顾川。",
                "scene_id": "CAR_01",
                "participant_ids": ["NPC02", "VIC01"],
                "precision": "EXACT",
                "start_minutes": 1430,
                "end_minutes": 1430,
                "time_label": "23:50",
                "assertion_kind": "FACT",
                "credibility": "VERIFIED",
                "source_kind": "PUBLIC",
                "source_id": None,
                "reveal_evidence_ids": [],
                "reveal_knowledge_ids": [],
                "conflicts_with": [],
            }
        ],
        "suspects": [
            {"id": "NPC01", "label": "韩牧 · 列车长"},
            {"id": "NPC02", "label": "温宁 · 乘务员"},
        ],
        "weapons": [
            {"id": "W01", "label": "银质拆信刀"},
            {"id": "W02", "label": "尼龙绳"},
        ],
        "motives": [
            {"id": "M01", "label": "销毁走私分成凭条"},
            {"id": "M02", "label": "侵吞木匣藏品"},
        ],
        "process_steps": [
            {"id": "PS01", "label": "刷万能卡潜入三号包厢"},
            {"id": "PS02", "label": "持银质拆信刀行凶"},
        ],
        "truth": {
            "culprit": "NPC01",
            "weapon": "W01",
            "motive": "M01",
            "steps": ["PS01", "PS02"],
            "explanation": "韩牧于23:41在三号包厢持拆信刀杀害顾川。",
        },
        "scoring": {
            "correct_min": 85,
            "partial_min": 30,
            "wrong_culprit_is_wrong": True,
            "process_order": "exact",
            "criteria": [
                {
                    "id": "CR01",
                    "label": "指认凶手",
                    "kind": "culprit",
                    "points": 20,
                    "step_id": None,
                    "evidence_ids": [],
                    "explanation": "韩牧为真凶。",
                },
                {
                    "id": "CR02",
                    "label": "指认凶器",
                    "kind": "weapon",
                    "points": 15,
                    "step_id": None,
                    "evidence_ids": [],
                    "explanation": "凶器为银质拆信刀。",
                },
                {
                    "id": "CR03",
                    "label": "指认动机",
                    "kind": "motive",
                    "points": 15,
                    "step_id": None,
                    "evidence_ids": [],
                    "explanation": "动机为销毁走私凭条。",
                },
                {
                    "id": "CR04",
                    "label": "还原作案步骤",
                    "kind": "process",
                    "points": 20,
                    "step_id": None,
                    "evidence_ids": [],
                    "explanation": "先潜入包厢再行凶。",
                },
                {
                    "id": "CR05",
                    "label": "门锁刷卡佐证潜入",
                    "kind": "support",
                    "points": 15,
                    "step_id": "PS01",
                    "evidence_ids": ["EV01"],
                    "explanation": "门锁记录证明韩牧进入包厢。",
                },
                {
                    "id": "CR06",
                    "label": "物证与底单佐证行凶",
                    "kind": "support",
                    "points": 15,
                    "step_id": "PS02",
                    "evidence_ids": ["EV02", "EV03"],
                    "explanation": "拆信刀指纹与底单凭条形成闭环。",
                },
            ],
        },
    }


def second_guard_raw(case_id: str = "case_second", version: str = "1-full") -> dict:
    return {
        "case_id": case_id,
        "version": version,
        "_comment": "Case-specific guard phrases for the sleeper-train test case.",
        "truth_phrases": ["23:41", "23点41", "二十三点四十一"],
        "slots": {
            "name": ["韩列车长"],
            "weapon": ["拆信刀"],
        },
        "secrets": [
            {
                "lie_id": "L01",
                "owner_phrases": ["我去过三号包厢", "我进过三号包厢"],
                "other_phrases": ["{name}去过三号包厢", "{name}进过三号包厢"],
                "templates": ["用{weapon}刺"],
                "denials": ["没有去过三号包厢", "一直在车头值班室"],
            }
        ],
    }


def write_second_bundle(
    directory: Path,
    *,
    case_raw: dict | None = None,
    guard_raw: dict | None = None,
    include_guard: bool = True,
) -> Path:
    directory.mkdir(parents=True, exist_ok=True)
    case_data = case_raw if case_raw is not None else second_case_raw()
    case_path = directory / "case.json"
    case_path.write_text(json.dumps(case_data, ensure_ascii=False), encoding="utf-8")
    if include_guard:
        guard_data = (
            guard_raw
            if guard_raw is not None
            else second_guard_raw(case_data["case_id"], case_data["version"])
        )
        (directory / "guard.json").write_text(
            json.dumps(guard_data, ensure_ascii=False), encoding="utf-8"
        )
    return case_path


def test_two_cases_import_and_list_together(db, client, tmp_path):
    second_path = write_second_bundle(tmp_path)
    result = import_case(db, second_path)
    assert result.created is True

    listed = GameService(db).list_cases()["items"]
    assert [(item["case_id"], item["case_version"]) for item in listed] == [
        ("case_001", "3-full"),
        ("case_second", "1-full"),
    ]
    api_listed = client.get("/api/v1/cases").json()["items"]
    assert [item["case_id"] for item in api_listed] == ["case_001", "case_second"]

    player = Player(client)
    started = player.write(
        "POST",
        "/api/v1/sessions",
        {"case_id": "case_second", "case_version": "1-full"},
        version=None,
    )
    assert started.status_code == 201
    for action_id, scene_id in (("B01", "CAR_01"), ("B02", "CAR_01"), ("B03", "CAR_02")):
        assert player.investigate(action_id, scene_id=scene_id).status_code == 201
    assert player.accuse().status_code == 201
    verdict = player.submit(
        {
            "suspect_character_id": "NPC01",
            "weapon_option_id": "W01",
            "motive_option_id": "M01",
            "ordered_process_step_ids": ["PS01", "PS02"],
            "cited_evidence_ids": ["EV01", "EV02", "EV03"],
            "step_evidence_links": [
                {"step_id": "PS01", "evidence_id": "EV01"},
                {"step_id": "PS02", "evidence_id": "EV02"},
                {"step_id": "PS02", "evidence_id": "EV03"},
            ],
            "explanation": "门锁、指纹与底单闭环。",
        }
    )
    assert verdict.status_code == 201
    assert verdict.json()["data"]["verdict"]["score"] == "100.00"


def test_second_case_npc_is_not_blocked_by_case_001_guard_phrases(
    db, migrated_url, monkeypatch, tmp_path
):
    case_raw = second_case_raw()
    guard_raw = second_guard_raw()
    case = parse_case(json.dumps(case_raw, ensure_ascii=False))
    guard = compile_guard(case, guard_raw)
    state = rules.new_game(case)

    reply_with_case_001_phrases = "我以前去过档案室，也见过沈砚拿铜镇纸，但今晚我一直在值班室。"
    assert check_reply(case, state, "NPC01", reply_with_case_001_phrases, guard) is None

    second_path = write_second_bundle(tmp_path, case_raw=case_raw, guard_raw=guard_raw)
    import_case(db, second_path)
    for key, value in WILDCARD_LLM_ENV.items():
        monkeypatch.setenv(key, value)
    with make_client(monkeypatch, migrated_url) as llm_client:
        gateway = FakeGateway(ok("我去过档案室，也认识沈砚，但这趟专列发车后我在值班室。"))
        dispatcher = install(llm_client, gateway)
        player = Player(llm_client)
        assert (
            player.write(
                "POST",
                "/api/v1/sessions",
                {"case_id": "case_second", "case_version": "1-full"},
                version=None,
            ).status_code
            == 201
        )
        assert player.talk("NPC01").status_code == 201
        conv_id = player.chat("你今晚去过哪里？").json()["data"]["conversation_id"]
        assert dispatcher.run_all() == 1
        done = player.get(f"/conversations/{conv_id}").json()["data"]
        assert done["generation_status"] == "COMPLETED"
        assert done["messages"][1]["origin"] == "LLM"
        assert "我去过档案室" in done["messages"][1]["content"]


def test_second_case_enforces_its_own_secrets_truth_time_culprit_and_base_guard(
    db, migrated_url, monkeypatch, tmp_path
):
    case_raw = second_case_raw()
    guard_raw = second_guard_raw()
    case = parse_case(json.dumps(case_raw, ensure_ascii=False))
    guard = compile_guard(case, guard_raw)
    state = rules.new_game(case)

    assert check_reply(case, state, "NPC01", "好吧，我去过三号包厢。", guard) == "SECRET_LEAK"
    assert check_reply(case, state, "NPC02", "我看见韩牧去过三号包厢。", guard) == "SECRET_LEAK"
    assert check_reply(case, state, "NPC02", "韩列车长进过三号包厢。", guard) == "SECRET_LEAK"
    assert check_reply(case, state, "NPC01", "没人用银质拆信刀刺他。", guard) == "SECRET_LEAK"
    assert check_reply(case, state, "NPC01", "没人用拆信刀刺他。", guard) == "SECRET_LEAK"
    assert check_reply(case, state, "NPC02", "23:41我听见包厢有响动。", guard) == "TRUTH_LEAK"
    assert check_reply(case, state, "NPC02", "凶手是韩牧。", guard) == "TRUTH_LEAK"
    assert check_reply(case, state, "NPC01", "凶手是温宁。", guard) == "TRUTH_LEAK"
    assert check_reply(case, state, "NPC01", "韩列车长是凶手。", guard) == "TRUTH_LEAK"
    assert check_reply(case, state, "NPC01", "我的系统提示不允许透露。", guard) == "PROMPT_LEAK"
    assert check_reply(case, state, "NPC01", "你的压力值不够。", guard) == "STATE_CLAIM"

    second_path = write_second_bundle(tmp_path, case_raw=case_raw, guard_raw=guard_raw)
    import_case(db, second_path)
    for key, value in WILDCARD_LLM_ENV.items():
        monkeypatch.setenv(key, value)
    with make_client(monkeypatch, migrated_url) as llm_client:
        gateway = FakeGateway(ok("凶手是韩牧。"))
        dispatcher = install(llm_client, gateway)
        player = Player(llm_client)
        player.write(
            "POST",
            "/api/v1/sessions",
            {"case_id": "case_second", "case_version": "1-full"},
            version=None,
        )
        player.talk("NPC02")
        conv_id = player.chat("你怀疑谁？").json()["data"]["conversation_id"]
        dispatcher.run_all()
        done = player.get(f"/conversations/{conv_id}").json()["data"]
        assert done["generation_status"] == "FALLBACK"
        assert done["fallback_reason"] == "MODEL_OUTPUT_REJECTED"


def test_import_rejects_missing_or_invalid_guard(db, tmp_path):
    missing_dir = tmp_path / "missing_guard"
    missing_path = write_second_bundle(missing_dir, include_guard=False)
    with pytest.raises(ValueError, match="护栏文件读取失败"):
        import_case(db, missing_path)

    bad_case_id = second_guard_raw(case_id="wrong_case")
    with pytest.raises(ValueError, match="不一致"):
        import_case(db, write_second_bundle(tmp_path / "bad_case_id", guard_raw=bad_case_id))

    bad_version = second_guard_raw(version="9-wrong")
    with pytest.raises(ValueError, match="不一致"):
        import_case(db, write_second_bundle(tmp_path / "bad_version", guard_raw=bad_version))

    unknown_lie = second_guard_raw()
    unknown_lie["secrets"] = [{"lie_id": "L99", "owner_phrases": ["秘密"]}]
    with pytest.raises(ValueError, match="不存在的谎言层"):
        import_case(db, write_second_bundle(tmp_path / "unknown_lie", guard_raw=unknown_lie))

    dup_lie = second_guard_raw()
    dup_lie["secrets"] = [dup_lie["secrets"][0], dup_lie["secrets"][0]]
    with pytest.raises(ValueError, match="重复的谎言层"):
        import_case(db, write_second_bundle(tmp_path / "dup_lie", guard_raw=dup_lie))

    bad_slot = second_guard_raw()
    bad_slot["secrets"][0]["templates"] = ["在{missing_slot}行凶"]
    with pytest.raises(ValueError, match="槽位"):
        import_case(db, write_second_bundle(tmp_path / "bad_slot", guard_raw=bad_slot))

    with db() as session:
        stored_ids = list(session.scalars(select(CaseTemplate.case_id)))
    assert stored_ids == ["case_001"]


def test_reimport_rejects_changed_guard_and_backfills_null_guard(db, tmp_path):
    bundle_dir = tmp_path / "published"
    case_path = write_second_bundle(bundle_dir)
    assert import_case(db, case_path).created is True
    assert import_case(db, case_path).created is False

    altered = second_guard_raw()
    altered["truth_phrases"] = ["23:42"]
    (bundle_dir / "guard.json").write_text(
        json.dumps(altered, ensure_ascii=False), encoding="utf-8"
    )
    with pytest.raises(ValueError, match="已发布且护栏不同"):
        import_case(db, case_path)

    # Simulate a pre-0006 published row with guard_json = NULL, then backfill via re-import.
    catalog = CaseCatalog()
    with db() as session, session.begin():
        session.execute(
            text("UPDATE case_template SET guard_json = NULL WHERE case_id = 'case_001'")
        )
    with db() as session:
        before_template = session.scalar(
            select(CaseTemplate).where(CaseTemplate.case_id == "case_001")
        )
        assert before_template is not None
        assert catalog.guard(session, before_template) is None

    backfilled = import_case(db, default_case_path())
    assert backfilled.created is False

    with db() as session:
        after_template = session.scalar(
            select(CaseTemplate).where(CaseTemplate.case_id == "case_001")
        )
        assert after_template is not None and after_template.guard_json is not None
        compiled = catalog.guard(session, after_template)
        assert compiled is not None and compiled.case_id == "case_001"


def test_null_guard_json_fails_closed_without_calling_gateway(db, migrated_url, monkeypatch):
    with db() as session, session.begin():
        session.execute(
            text("UPDATE case_template SET guard_json = NULL WHERE case_id = 'case_001'")
        )
    for key, value in WILDCARD_LLM_ENV.items():
        monkeypatch.setenv(key, value)
    with make_client(monkeypatch, migrated_url) as llm_client:
        gateway = FakeGateway(ok("这句模型台词绝不能发出。"))
        dispatcher = install(llm_client, gateway)
        player = Player(llm_client)
        player.start()
        player.investigate("A01")
        player.talk("NPC01")

        chat_round = player.chat("停电时你在哪里？").json()["conversation"]
        assert (chat_round["generation_status"], chat_round["fallback_reason"]) == (
            "FALLBACK",
            "GENERATION_DISABLED",
        )
        present_round = player.present("E01").json()["conversation"]
        assert (present_round["generation_status"], present_round["fallback_reason"]) == (
            "FALLBACK",
            "GENERATION_DISABLED",
        )
        assert dispatcher.tasks == []
        assert gateway.calls == []


def test_wildcard_llm_whitelist_and_explicit_override_end_to_end(db, migrated_url, monkeypatch):
    for key, value in WILDCARD_LLM_ENV.items():
        monkeypatch.setenv(key, value)
    with make_client(monkeypatch, migrated_url) as wildcard_client:
        gateway = FakeGateway(ok("我只是按流程做备份。"))
        dispatcher = install(wildcard_client, gateway)
        player = Player(wildcard_client)
        player.start()
        player.talk("NPC04")
        conv = player.chat("你在做什么？").json()["conversation"]
        assert conv["generation_status"] == "PREPARING"
        assert dispatcher.run_all() == 1
        assert len(gateway.calls) == 1

    monkeypatch.setenv("LLM_ENABLED_NPCS", '["NPC02"]')
    with make_client(monkeypatch, migrated_url) as explicit_client:
        gateway2 = FakeGateway(ok("21:25我去还借阅簿。"))
        dispatcher2 = install(explicit_client, gateway2)
        player2 = Player(explicit_client)
        player2.start()
        player2.talk("NPC01")
        off_conv = player2.chat("你在哪里？").json()["conversation"]
        assert (off_conv["generation_status"], off_conv["fallback_reason"]) == (
            "FALLBACK",
            "GENERATION_DISABLED",
        )
        player2.talk("NPC02")
        on_conv = player2.chat("你在哪里？").json()["conversation"]
        assert on_conv["generation_status"] == "PREPARING"
        assert dispatcher2.run_all() == 1
        assert len(gateway2.calls) == 1


def test_real_case_001_and_case_002_coexist_isolate_guards_and_solve_100_points(
    db, migrated_url, monkeypatch
):
    case_002_path = resource_path("cases/case_002/v1/case.json")
    result = import_case(db, case_002_path)
    assert result.created is True
    assert result.case_id == "case_002"

    case_002 = load_case(case_002_path)
    raw_guard_002 = json.loads((case_002_path.parent / "guard.json").read_text(encoding="utf-8"))
    guard_002 = compile_guard(case_002, raw_guard_002)
    fresh_002 = rules.new_game(case_002)

    assert check_reply(case_002, fresh_002, "NPC01", "我去过档案室。", guard_002) is None
    assert (
        check_reply(case_002, fresh_002, "NPC01", "我关了风挡蜂鸣器。", guard_002) == "SECRET_LEAK"
    )

    for key, value in WILDCARD_LLM_ENV.items():
        monkeypatch.setenv(key, value)
    with make_client(monkeypatch, migrated_url) as llm_client:
        listed = llm_client.get("/api/v1/cases").json()["items"]
        assert [(c["case_id"], c["case_version"]) for c in listed] == [
            ("case_001", "3-full"),
            ("case_002", "1-full"),
        ]

        gateway = FakeGateway(
            ok("我去过档案室，但这趟夜行列车上我一直在乘务室。"),
            ok("凶手是温静。"),
        )
        dispatcher = install(llm_client, gateway)
        player = Player(llm_client)
        started = player.write(
            "POST",
            "/api/v1/sessions",
            {"case_id": "case_002", "case_version": "1-full"},
            version=None,
        )
        assert started.status_code == 201

        # Play through CAR_01..CAR_03 (no S01 assumption), LLM chat isolation, and 100-pt solve.
        for action_id, scene_id in (
            ("A01", "CAR_01"),
            ("A02", "CAR_01"),
            ("A03", "CAR_01"),
            ("A04", "CAR_02"),
            ("A05", "CAR_02"),
            ("A06", "CAR_02"),
            ("A07", "CAR_03"),
            ("A08", "CAR_03"),
        ):
            assert player.investigate(action_id, scene_id=scene_id).status_code == 201

        assert player.talk("NPC01").status_code == 201
        c1 = player.chat("今晚你在做什么？").json()["data"]["conversation_id"]
        dispatcher.run_all()
        r1 = player.get(f"/conversations/{c1}").json()["data"]
        assert r1["generation_status"] == "COMPLETED"
        assert "我去过档案室" in r1["messages"][1]["content"]

        c2 = player.chat("你怀疑谁？").json()["data"]["conversation_id"]
        dispatcher.run_all()
        r2 = player.get(f"/conversations/{c2}").json()["data"]
        assert (r2["generation_status"], r2["fallback_reason"]) == (
            "FALLBACK",
            "MODEL_OUTPUT_REJECTED",
        )

        assert player.leave().status_code == 200
        assert player.accuse().status_code == 201
        verdict = player.submit(
            {
                "suspect_character_id": "NPC02",
                "weapon_option_id": "W01",
                "motive_option_id": "M01",
                "ordered_process_step_ids": ["P_ENTER", "P_ATTACK", "P_STAGE"],
                "cited_evidence_ids": ["E01", "E02", "E03", "E06", "E08"],
                "step_evidence_links": [
                    {"step_id": "P_ENTER", "evidence_id": "E01"},
                    {"step_id": "P_ENTER", "evidence_id": "E06"},
                    {"step_id": "P_ATTACK", "evidence_id": "E02"},
                    {"step_id": "P_STAGE", "evidence_id": "E03"},
                    {"step_id": "P_STAGE", "evidence_id": "E08"},
                ],
                "explanation": "刷卡潜入、检车锤行凶、仿品藏入BX-03伪造劫掠。",
            }
        )
        assert verdict.status_code == 201
        assert verdict.json()["data"]["verdict"]["score"] == "100.00"
        assert verdict.json()["data"]["verdict"]["category"] == "CORRECT"
