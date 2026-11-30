"""Domain-side presentation: validation, statements, and outcome wording."""

from backend.domain.models import (
    Accusation,
    AccusationDraft,
    Case,
    GameError,
    GameState,
    LieChain,
    LieStage,
    Verdict,
)
from backend.domain.state_machine import evading


def require_held(state: GameState, evidence_id: str) -> None:
    if evidence_id not in state.evidence_ids:
        raise GameError("只能出示或引用已经取得的证据。", "EVIDENCE_NOT_OWNED")


def knowledge_speaker(case: Case, knowledge_id: str) -> str | None:
    """ASKED knowledge is spoken by its topic's NPC, ADMITTED by the layer that reveals it."""
    topic = next((t for t in case.interrogation.topics if t.knowledge_id == knowledge_id), None)
    if topic is not None:
        return topic.npc_id
    lie = next((lie for lie in case.lies if lie.admitted_knowledge_id == knowledge_id), None)
    if lie is not None:
        return lie.npc_id
    return None


_CANDIDATES = {"culprit": "suspects", "weapon": "weapons", "motive": "motives"}


def _check_choices(case: Case, holder, names) -> None:
    for name in names:
        value = getattr(holder, name)
        if value is None:
            continue
        choices = getattr(case, _CANDIDATES[name])
        if value not in {choice.id for choice in choices}:
            raise GameError("请选择候选列表中的凶手、凶器和动机。", "INVALID_ACCUSATION_OPTION")


def _check_links(links, steps: tuple[str, ...], cited: tuple[str, ...]) -> None:
    pairs = [(link.step_id, link.evidence_id) for link in links]
    if len(pairs) != len(set(pairs)):
        raise GameError("步骤与证据的关联不能重复。", "INVALID_ACCUSATION_OPTION")
    for step_id, evidence_id in pairs:
        if step_id not in steps or evidence_id not in cited:
            raise GameError(
                "关联只能使用本次选择的步骤和本次引用的证据。", "INVALID_ACCUSATION_OPTION"
            )


def validate_accusation(case: Case, state: GameState, accusation: Accusation) -> None:
    _check_choices(case, accusation, ("culprit", "weapon", "motive"))
    if not accusation.steps or not set(accusation.steps) <= {c.id for c in case.process_steps}:
        raise GameError("至少选择一个有效的过程步骤。", "INVALID_ACCUSATION_OPTION")
    for values in (accusation.steps, accusation.cited_evidence_ids):
        if len(values) != len(set(values)):
            raise GameError("步骤和引用证据不能重复。", "INVALID_ACCUSATION_OPTION")
    for evidence_id in accusation.cited_evidence_ids:
        require_held(state, evidence_id)
    _check_links(accusation.evidence_links, accusation.steps, accusation.cited_evidence_ids)


def validate_draft(case: Case, state: GameState, draft: AccusationDraft) -> None:
    """A draft may stay partial, but every filled part must already be legal."""
    _check_choices(case, draft, ("culprit", "weapon", "motive"))
    if len(draft.steps) != len(set(draft.steps)) or not set(draft.steps) <= {
        c.id for c in case.process_steps
    }:
        raise GameError("过程步骤必须在候选列表中且不能重复。", "INVALID_ACCUSATION_OPTION")
    if len(draft.cited_evidence_ids) != len(set(draft.cited_evidence_ids)):
        raise GameError("引用证据不能重复。", "INVALID_ACCUSATION_OPTION")
    for evidence_id in draft.cited_evidence_ids:
        require_held(state, evidence_id)
    _check_links(draft.evidence_links, draft.steps, draft.cited_evidence_ids)


def current_layer(chain: LieChain, stages) -> str | None:
    """The first layer of the chain not yet admitted; None once every layer is admitted."""
    return next((lie_id for lie_id in chain.lie_ids if stages[lie_id] != LieStage.ADMITTED), None)


def current_statement(
    case: Case, state: GameState, npc_id: str, *, ignore_evasion: bool = False
) -> str:
    """What the NPC says now: the evasion line, each chain's current line, or the default.

    The memory fingerprint computes this with ignore_evasion=True so that mood alone
    never looks like an authorization change."""
    npc = state.npcs[npc_id]
    if not ignore_evasion and evading(case, npc):
        return case.interrogation.evade_reply
    chains = case.chains_of(npc_id)
    if not chains:
        return case.character(npc_id).default_reply or ""
    lines = []
    for chain in chains:
        current = current_layer(chain, npc.lies)
        lie = case.lie(current or chain.lie_ids[-1])
        if current is None:
            lines.append(lie.statements.admitted)
        else:
            lines.append(getattr(lie.statements, npc.lies[current].value.lower()))
    return "\n".join(lines)


def fixed_review(case: Case, verdict: Verdict) -> str:
    lines = [f"结案：{verdict.category} · {verdict.score}/100"]
    lines.extend(f"{c.label} {c.points}/{c.maximum}：{c.explanation}" for c in verdict.criteria)
    lines.extend(["案情复盘", case.truth.explanation])
    lines.append("复盘不会补发遗漏证据，证词与调查记录已经冻结。")
    return "\n".join(lines)
