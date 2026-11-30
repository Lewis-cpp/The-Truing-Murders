"""What a move means to the player: the fixed summary and reply, shared by the CLI and the API.

Outcome codes are decided in `domain.rules`; this module only words them. Costs are
described, never shown as numbers.
"""

from dataclasses import dataclass

from backend.domain import rules
from backend.domain.evidence import current_statement
from backend.domain.models import Case, Evidence, GameState

# The API's wording for how to stop an interrogation; the CLI passes its own command.
LEAVE = "结束审讯"

FIXED_SUMMARIES = {
    "TOPIC_ALREADY_ASKED": "这个问题已经问过，证词仍在记录中。",
    "TESTIMONY_RECORDED": "证词已记录（未经核验）。",
    "ADMISSION_RECORDED": "承认已记录（未经独立核验的证词）。",
    "LIE_BROKEN": "谎言已击破。",
    "ALREADY_PRESENTED": "已经出示过，未重复增加收益。",
    "EVIDENCE_RECORDED": "出示已记录。",
    "CONTRADICTION_ALREADY_POINTED": "这个矛盾已经指出过，不会重复产生效果。",
}


@dataclass(frozen=True)
class Narration:
    code: str  # public reason code; EVASION_STARTED is already folded into NPC_EVADING
    summary: str
    reply: str


@dataclass(frozen=True)
class Investigation:
    code: str
    summary: str
    gained: Evidence | None


def investigation(case: Case, before: GameState, after: GameState, action_id: str):
    if action_id in before.completed_actions:
        return Investigation("ALREADY_COMPLETED", "这里已经调查过，证据仍在背包中。", None)
    gained = sorted(after.evidence_ids - before.evidence_ids)
    if not gained:
        return Investigation(
            "NO_NEW_INFORMATION", "调查已完成，该证据已经在背包中，没有重复发放。", None
        )
    evidence = next(e for e in case.evidence if e.id == gained[0])
    return Investigation("PROGRESS_UPDATED", f"获得 {evidence.id} · {evidence.title}", evidence)


def topic(case: Case, before: GameState, after: GameState, topic_id: str, leave: str = LEAVE):
    found = next(t for t in case.interrogation.topics if t.id == topic_id)
    code = rules.topic_outcome(case, before, found.knowledge_id)
    return _narrate(case, code, before, after, "", found.reply, leave)


def presentation(
    case: Case,
    before: GameState,
    after: GameState,
    npc_id: str,
    evidence_id: str,
    leave: str = LEAVE,
) -> Narration:
    code = rules.present_outcome(case, before, after, npc_id, evidence_id)
    label = f"这份材料和{_active_name(case, after)}现在的说法无关。"
    return _narrate(case, code, before, after, label, current_statement(case, after, npc_id), leave)


def contradiction(
    case: Case,
    before: GameState,
    after: GameState,
    npc_id: str,
    knowledge_id: str,
    evidence_id: str,
    leave: str = LEAVE,
) -> Narration:
    match = rules.find_contradiction(case, npc_id, knowledge_id, evidence_id)
    code = rules.contradiction_outcome(case, before, after, match is not None)
    if match is None:
        return _narrate(case, code, before, after, "这两项之间看不出矛盾。", "", leave)
    return _narrate(case, code, before, after, f"矛盾成立：{match.explanation}", match.reply, leave)


def _active_name(case: Case, state: GameState) -> str:
    npc_id = state.active_npc_id
    return next((c.name for c in case.characters if c.id == npc_id), npc_id or "")


def _narrate(
    case: Case, code: str, before: GameState, after: GameState, label: str, reply: str, leave: str
) -> Narration:
    """`label` is the move's own words for codes without a fixed summary."""
    policy = case.interrogation
    name = _active_name(case, after)
    if code == "NPC_EVADING":
        return Narration(code, f"{name}在回避，暂时问不出什么；{leave}后再来。", policy.evade_reply)
    if code == "EVASION_STARTED":
        summary = f"{label}连续的无关操作让{name}开始回避；{leave}后再来。"
        return Narration("NPC_EVADING", summary, policy.evade_reply)
    if code == "IRRELEVANT_MOVE":
        after_npc = after.npcs[after.active_npc_id] if after.active_npc_id else None
        before_npc = before.npcs[before.active_npc_id] if before.active_npc_id else None
        if after_npc is not None and before_npc is not None and after_npc.trust < before_npc.trust:
            label += f"{name}对你更戒备了。"
        return Narration(code, label, policy.irrelevant_reply)
    return Narration(code, FIXED_SUMMARIES.get(code, label), reply)
