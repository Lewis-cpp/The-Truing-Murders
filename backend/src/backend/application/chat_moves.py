"""Recognize case references in player dialogue before the model writes a reply."""

import re
import unicodedata
from dataclasses import dataclass

from backend.domain import rules
from backend.domain.models import Case, GameState

# Short names used in dialogue and on the evidence cards. The case and held evidence
# still come from the save. These phrases do not grant access to evidence or testimony.
EVIDENCE_ALIASES = {
    "case_001": {
        "E01": ("门禁记录", "刷卡记录", "备用门禁"),
        "E02": ("铜镇纸", "现场检验单"),
        "E03": ("审计移交联", "审计移交单", "翻柜痕迹"),
        "E04": ("侧门封条",),
        "E05": ("借阅记录",),
        "E06": ("复印回执", "复印任务"),
        "E07": ("备份索引", "备份队列"),
        "E08": ("签名快照", "实验快照"),
        "E09": ("比对草稿",),
        "E10": ("工单",),
        "E11": ("校时记录", "电源记录"),
        "E12": ("通话记录",),
    },
    "case_002": {
        "E01": ("门禁记录", "刷卡记录", "端门铅封"),
        "E02": ("检车锤", "初检单"),
        "E03": ("复检移交单", "箱内血迹"),
        "E04": ("茶座签单", "私洽便笺"),
        "E05": ("值班日志", "静默拨片"),
        "E06": ("供电记录", "校时记录", "校时核验单"),
        "E07": ("工具架", "领用台账"),
        "E08": ("高仿青釉执壶", "底片核对单"),
    },
}
TOPIC_ALIASES = {
    "case_001": {
        "Q01": ("档案室丢了什么", "档案室少了什么", "什么被拿走"),
        "Q02": ("发现陆衡", "发现陆所长", "发现尸体"),
        "Q03": ("为什么停电", "怎么会停电", "自动跳闸", "停电原因"),
        "Q04": ("复制过b17", "复印过b17", "复制b17", "复制数据"),
        "Q05": ("沈砚最近", "沈砚的异常", "沈砚有什么异常"),
    },
    "case_002": {
        "Q01": ("蜂鸣器为什么没响", "蜂鸣器怎么没响", "蜂鸣器失灵", "电磁干扰"),
        "Q02": ("发现韩铮", "发现尸体"),
        "Q03": ("谈过复检", "执壶复检", "韩铮找你"),
        "Q04": ("私下谈执壶", "私下找过韩铮", "求购"),
        "Q05": ("餐车见过谁", "餐车里有谁", "餐车谁在走动"),
    },
}
CHALLENGE = re.compile(r"矛盾|相反|不一致|说法对不上|却|但是|可是|你不是说|你刚才说|你之前说")


@dataclass(frozen=True)
class ChatMove:
    event_type: str
    evidence_id: str | None = None
    knowledge_id: str | None = None
    topic_id: str | None = None


def _normalize(text: str) -> str:
    return unicodedata.normalize("NFKC", text).casefold()


def _compact(text: str) -> str:
    return "".join(char for char in _normalize(text) if char.isalnum())


def _mentions_id(text: str, item_id: str) -> bool:
    return bool(re.search(rf"(?<![a-z0-9]){re.escape(_normalize(item_id))}(?![a-z0-9])", text))


def resolve_chat(case: Case, state: GameState, npc_id: str, message: str) -> ChatMove | None:
    """Choose one unambiguous move using only references the player can already cite."""
    text = _normalize(message)
    compact = _compact(message)
    evidence = [item for item in case.evidence if item.id in state.evidence_ids]
    evidence_aliases = EVIDENCE_ALIASES.get(case.case_id, {})
    cited = [item for item in evidence if _mentions_id(text, item.id)]
    if not cited:
        cited = [
            item
            for item in evidence
            if any(
                _compact(name) in compact
                for name in (item.title, *evidence_aliases.get(item.id, ()))
            )
        ]
    if len(cited) > 1:
        return ChatMove("CLARIFY_EVIDENCE")

    topics = [topic for topic in case.interrogation.topics if topic.npc_id == npc_id]
    topic_aliases = TOPIC_ALIASES.get(case.case_id, {})
    matching_topics = [
        topic
        for topic in topics
        if _mentions_id(text, topic.id)
        or any(
            _compact(label) in compact for label in (topic.label, *topic_aliases.get(topic.id, ()))
        )
    ]

    if cited:
        evidence_id = cited[0].id
        citable = rules.citable_testimony(case, state, npc_id)
        explicit = [
            item.id
            for item in case.knowledge
            if item.id in citable
            and (_mentions_id(text, item.id) or _compact(item.content) in compact)
        ]
        if len(explicit) == 1:
            return ChatMove("POINT_CONTRADICTION", evidence_id, explicit[0])
        if CHALLENGE.search(text):
            topical_refs = {topic.knowledge_id for topic in matching_topics}
            pairings = [
                pair
                for pair in case.interrogation.contradictions
                if pair.npc_id == npc_id
                and pair.evidence_id == evidence_id
                and pair.knowledge_id in citable
                and (not topical_refs or pair.knowledge_id in topical_refs)
                and f"contradiction:{npc_id}:{pair.id}" not in state.consumed_effects
            ]
            if len(pairings) == 1:
                return ChatMove("POINT_CONTRADICTION", evidence_id, pairings[0].knowledge_id)
        return ChatMove("PRESENT_EVIDENCE", evidence_id)
    if len(matching_topics) == 1:
        return ChatMove("ASK_TOPIC", topic_id=matching_topics[0].id)
    return None
