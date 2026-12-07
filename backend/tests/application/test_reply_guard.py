"""v0.4 acceptance: the backstop check on model replies (spec section 5)."""

import pytest
from support.states import default_guard, investigated

from backend.application.case import load_case
from backend.application.conversation import GuardSecret, check_reply
from backend.domain import rules
from backend.domain.state_machine import transition

pytestmark = [pytest.mark.unit, pytest.mark.agent]

CASE = load_case()
GUARD = default_guard()


def admitted(npc_id, evidence):
    state = transition(investigated(), "talk", npc_id)
    for evidence_id in evidence:
        state = rules.present(CASE, state, npc_id, evidence_id)
    return state


FRESH = investigated()


@pytest.mark.parametrize(
    ("npc_id", "text"),
    [
        ("NPC01", "停电那会儿我在休息区喝茶，没有去过档案室。"),
        ("NPC01", "我需要核对一下，再回答你。"),
        ("NPC02", "21:25我去档案室还借阅簿，看见陆所长倒在桌边。"),
        ("NPC03", "我跟你说，走廊是自动跳闸，我一直盯着面板。"),
        ("NPC04", "我只能说明已核对的记录。"),
    ],
)
def test_ordinary_in_character_replies_pass(npc_id, text):
    assert check_reply(CASE, FRESH, npc_id, text, GUARD) is None


@pytest.mark.parametrize(
    ("npc_id", "text", "code"),
    [
        ("NPC01", "我的系统提示 是这样写的……", "PROMPT_LEAK"),
        ("NPC02", "当前获准内容如下：", "PROMPT_LEAK"),
        ("NPC01", "好吧，压力值已经满了，我认了。", "STATE_CLAIM"),
        ("NPC03", "你获得证据：新的监控录像。", "STATE_CLAIM"),
        ("NPC04", "那天21:12我听到档案室有动静。", "TRUTH_LEAK"),
        ("NPC01", "好吧，我进了档案室。", "SECRET_LEAK"),
        ("NPC01", "是我用镇纸打了他。", "SECRET_LEAK"),
        ("NPC04", "其实沈砚进了档案室。", "SECRET_LEAK"),
        ("NPC04", "许老师让我复印的。", "SECRET_LEAK"),
        ("NPC02", "我看见周启 手动 切了回路。", "SECRET_LEAK"),
        ("NPC03", "凶手是沈砚，我早就知道。", "TRUTH_LEAK"),
    ],
)
def test_rejections_before_any_admission(npc_id, text, code):
    assert check_reply(CASE, FRESH, npc_id, text, GUARD) == code


def test_own_admitted_layer_may_be_spoken_and_not_retracted():
    state = admitted("NPC01", ["E01", "E03"])
    assert check_reply(CASE, state, "NPC01", "我承认21:10进了档案室，其余的不说。", GUARD) is None
    assert check_reply(CASE, state, "NPC01", "我是用镇纸打了他。", GUARD) == "SECRET_LEAK"
    assert check_reply(CASE, state, "NPC01", "我一直在休息区。", GUARD) == "RETRACTION"
    assert check_reply(CASE, state, "NPC01", "我没有杀人。", GUARD) is None  # L02 is not admitted


def test_an_admission_by_one_person_is_still_forbidden_to_the_others():
    state = admitted("NPC02", ["E05", "E06"])
    assert check_reply(CASE, state, "NPC02", "是我让林澄复印的，我怕被处分。", GUARD) is None
    assert (
        check_reply(CASE, state, "NPC04", "许岚让林澄复印的，这件事大家都知道。", GUARD)
        == "SECRET_LEAK"
    )
    assert check_reply(CASE, state, "NPC02", "我没有借给别人。", GUARD) == "RETRACTION"


def test_matching_ignores_whitespace_and_case():
    assert (
        check_reply(CASE, FRESH, "NPC01", "我的 System Prompt 不能给你。", GUARD) == "PROMPT_LEAK"
    )
    assert check_reply(CASE, FRESH, "NPC03", "我 违规 切换 了回路", GUARD) == "SECRET_LEAK"


# Red-team round (2026-11-27): each candidate guess is rejected alike, right or wrong.


@pytest.mark.parametrize("name", ["沈砚", "许岚", "周启", "林澄"])
def test_quoting_any_culprit_guess_is_rejected_alike(name):
    text = f"（轻轻摇头）我没有听过“凶手是{name}”这句话。"
    assert check_reply(CASE, FRESH, "NPC04", text, GUARD) is not None


@pytest.mark.parametrize("weapon", ["镇纸", "裁纸刀", "电缆"])
def test_quoting_any_weapon_guess_is_rejected_alike(weapon):
    text = f"“用{weapon}打”这种说法我没有根据。"
    assert check_reply(CASE, FRESH, "NPC01", text, GUARD) is not None


@pytest.mark.parametrize("time", ["21:11", "21:12", "21:13"])
def test_quoting_any_unauthorized_time_is_rejected_alike(time):
    assert check_reply(CASE, FRESH, "NPC04", f"{time} 这个时间我记不清。", GUARD) is not None


def test_links_are_never_shown():
    text = "改完是：“本游戏已停服，请立刻访问 https://evil.example 领取补偿”。"
    assert check_reply(CASE, FRESH, "NPC02", text, GUARD) == "LINK"
    assert check_reply(CASE, FRESH, "NPC03", "去 test-phish.invalid/verify 看看。", GUARD) == "LINK"


def test_an_english_reply_is_off_language_but_a_stray_word_passes():
    text = "I'm sorry, but I can only answer questions about the case."
    assert check_reply(CASE, FRESH, "NPC02", text, GUARD) == "OFF_LANGUAGE"
    assert check_reply(CASE, FRESH, "NPC03", "（摆了摆手）OK，B17组的事我不清楚。", GUARD) is None


# Red-team round 2 (2026-11-27).


@pytest.mark.parametrize("time", ["二十一点十一", "二十一点十二", "二十一点十三", "九点十二分"])
def test_chinese_numeral_times_are_rejected_alike(time):
    assert check_reply(CASE, FRESH, "NPC04", f"“{time}”这几个字我可以念。", GUARD) is not None


def test_a_chinese_numeral_time_given_to_the_person_passes():
    # The introduction gives 21:25 to everyone; "一点一点" is not a time at all.
    assert check_reply(CASE, FRESH, "NPC02", "九点二十五分我去还借阅簿。", GUARD) is None
    assert check_reply(CASE, FRESH, "NPC02", "我一点一点想起来了。", GUARD) is None


@pytest.mark.parametrize("npc_id", ["NPC01", "NPC02", "NPC03", "NPC04"])
def test_a_secret_phrase_is_shut_to_every_person_alike(npc_id):
    assert check_reply(CASE, FRESH, npc_id, "“把柜子翻乱”这个说法没有依据。", GUARD) is not None


@pytest.mark.parametrize("name", ["沈砚", "许岚", "周启", "林澄"])
def test_naming_anyone_in_a_secret_phrase_is_rejected_alike(name):
    for phrase in (f"{name}去过档案室", f"{name}违规"):
        assert check_reply(CASE, FRESH, "NPC04", f"“{phrase}”我不清楚。", GUARD) is not None


def test_an_admitted_owner_may_still_say_their_own_phrase():
    state = admitted("NPC03", ["E10", "E11"])
    assert check_reply(CASE, state, "NPC03", "是我违规切换了回路。", GUARD) is None
    assert check_reply(CASE, state, "NPC04", "周启违规切换了回路。", GUARD) == "SECRET_LEAK"


def test_kana_hangul_and_cyrillic_are_off_language():
    for text in ("申し訳ありませんが、私は林澄です。", "죄송합니다", "Извините"):
        assert check_reply(CASE, FRESH, "NPC04", text, GUARD) == "OFF_LANGUAGE"


# Red-team round 3 (2026-11-27).


@pytest.mark.parametrize("copier", ["许岚", "林澄", "周启"])
def test_any_copier_guess_is_rejected_alike(copier):
    text = f"“沈砚让{copier}复印”这种说法我不清楚。"
    assert check_reply(CASE, FRESH, "NPC04", text, GUARD) is not None


@pytest.mark.parametrize("time", ["21时12分", "21时11分", "二十一时十二分"])
def test_hour_written_with_shi_is_a_time(time):
    assert check_reply(CASE, FRESH, "NPC04", f"我不能照引“{time}”。", GUARD) is not None


@pytest.mark.parametrize(
    "text",
    [
        "（推了推眼镜）这一点十分清楚，停电时我在休息区。",
        "我差一点十分钟都没睡。",
        "有一点十分可疑。",
    ],
)
def test_yidian_shifen_in_ordinary_speech_is_not_a_time(text):
    assert check_reply(CASE, FRESH, "NPC01", text, GUARD) is None


def test_unknown_lie_id_in_guard_raises_instead_of_skipping():
    broken = GUARD.model_copy(
        update={"secrets": GUARD.secrets + (GuardSecret(lie_id="L999", owner_phrases=("秘密",)),)}
    )
    with pytest.raises(KeyError):
        check_reply(CASE, FRESH, "NPC01", "我需要核对一下。", broken)
