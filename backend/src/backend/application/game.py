"""Local session for the command line. Commit immutable candidates only after validation."""

from dataclasses import replace

from backend.application.case import validate_case
from backend.domain import narration, rules
from backend.domain.evidence import (
    current_statement,
    fixed_review,
    knowledge_speaker,
    validate_accusation,
)
from backend.domain.models import (
    Accusation,
    Case,
    GameError,
    GameState,
    Phase,
)
from backend.domain.state_machine import display_state, evading, guard, transition

# How the terminal tells the player to stop an interrogation.
LEAVE = "back 结束审讯"


class Game:
    def __init__(self, case: Case):
        validate_case(case)
        self._case = case
        self._state = rules.new_game(case)

    @property
    def state(self) -> GameState:
        return self._state

    @property
    def case(self) -> Case:
        return self._case

    @property
    def evading(self) -> bool:
        npc = self._state.npcs.get(self._state.active_npc_id) if self._state.active_npc_id else None
        return npc is not None and evading(self._case, npc)

    def view(self) -> dict:
        """An allowlist for the terminal, never a serialization of the case or its rules."""
        state = self._state
        case = self._case
        open_ids = set(rules.open_scenes(case, state))
        npc_id = state.active_npc_id
        view = {
            "title": case.title,
            "introduction": case.introduction,
            "phase": state.phase.value,
            "scenes": [
                {
                    "id": scene.id,
                    "name": scene.name,
                    "text": scene.description,
                    "actions": [{"id": a.id, "label": a.label} for a in scene.actions],
                }
                for scene in case.scenes
                if scene.id in open_ids
            ],
            "npcs": [
                {
                    "id": c.id,
                    "name": c.name,
                    "role": c.public_identity,
                    "state": display_state(case, state, c.id),
                    "statement": current_statement(case, state, c.id) if c.id == npc_id else None,
                }
                for c in case.characters
                if c.interrogatable
            ],
            "evidence": [
                {
                    "id": e.id,
                    "title": e.title,
                    "content": e.content,
                    "source": e.source,
                    "credibility": e.credibility,
                    "kind": e.kind,
                    "key_badge": case.show_key_badges and e.is_key,
                }
                for e in case.evidence
                if e.id in state.evidence_ids
            ],
            "knowledge": [
                {
                    "id": k.id,
                    "content": k.content,
                    "credibility": "UNVERIFIED",
                    "source": "案件公开信息"
                    if k.disclosure == "PUBLIC"
                    else case.name_of(knowledge_speaker(case, k.id)),
                }
                for k in case.knowledge
                if k.disclosure == "PUBLIC" or k.id in state.disclosed_knowledge
            ],
            "topics": [
                {"id": t.id, "label": t.label, "asked": t.knowledge_id in state.disclosed_knowledge}
                for t in case.interrogation.topics
                if npc_id is not None and t.npc_id == npc_id
            ],
            "choices": {
                name: [choice.model_dump() for choice in getattr(case, name)]
                for name in ("suspects", "weapons", "motives", "process_steps")
            },
        }
        if state.verdict is not None and state.phase in {Phase.REVIEW, Phase.FINISHED}:
            view["truth"] = case.truth.explanation
        return view

    def _commit(self, candidate: GameState) -> None:
        if candidate != self._state:
            self._state = replace(candidate, version=self._state.version + 1)

    def inspect(self, action_id: str) -> str:
        before = self._state
        self._commit(rules.investigate(self._case, before, action_id))
        result = narration.investigation(self._case, before, self._state, action_id)
        if result.gained is None:
            return result.summary
        return f"{result.summary}\n{result.gained.content}"

    def talk(self, npc_id: str) -> str:
        guard(self._state, "talk")
        try:
            interrogatable = self._case.character(npc_id).interrogatable
        except KeyError:
            interrogatable = False
        if not interrogatable:
            raise GameError("该角色不在本版本可审讯范围内。", "NPC_NOT_FOUND")
        self._commit(transition(self._state, "talk", npc_id))
        return current_statement(self._case, self._state, npc_id)

    def _active_npc(self, action: str) -> str:
        """The interrogated NPC, after checking the phase allows `action`."""
        guard(self._state, action)
        npc_id = self._state.active_npc_id
        assert npc_id is not None, "the interrogation phase always has an active NPC"
        return npc_id

    def ask(self, text: str) -> str:
        npc_id = self._active_npc("ask")
        if not isinstance(text, str) or not text.strip() or len(text) > 4000:
            raise GameError("请输入 1 至 4000 字的问题。")
        return current_statement(self._case, self._state, npc_id)

    def topic(self, topic_id: str) -> str:
        before = self._state
        npc_id = self._active_npc("topic")
        self._commit(rules.ask_topic(self._case, before, npc_id, topic_id))
        result = narration.topic(self._case, before, self._state, topic_id, LEAVE)
        if result.code == "TESTIMONY_RECORDED":
            # The terminal shows the testimony id: `contradict` needs it.
            topic = next(t for t in self._case.interrogation.topics if t.id == topic_id)
            return f"证词已记录（未经核验），编号 {topic.knowledge_id}。\n{topic.reply}"
        return f"{result.summary}\n{result.reply}"

    def present(self, npc_id: str, evidence_id: str) -> str:
        before = self._state
        self._commit(rules.present(self._case, before, npc_id, evidence_id))
        result = narration.presentation(self._case, before, self._state, npc_id, evidence_id, LEAVE)
        return f"{result.summary}\n{result.reply}"

    def contradict(self, knowledge_id: str, evidence_id: str) -> str:
        before = self._state
        npc_id = self._active_npc("contradict")
        self._commit(rules.contradict(self._case, before, npc_id, knowledge_id, evidence_id))
        result = narration.contradiction(
            self._case, before, self._state, npc_id, knowledge_id, evidence_id, LEAVE
        )
        return f"{result.summary}\n{result.reply}"

    def back(self) -> None:
        self._commit(transition(self._state, "back"))

    def accuse(self) -> None:
        self._commit(transition(self._state, "accuse"))

    def submit(self, accusation: Accusation) -> None:
        self._commit(rules.judge(self._case, self._state, accusation))

    def check_accusation(self, accusation: Accusation) -> None:
        guard(self._state, "submit")
        validate_accusation(self._case, self._state, accusation)

    def review(self) -> str:
        if self._state.phase not in {Phase.REVIEW, Phase.FINISHED} or self._state.verdict is None:
            raise GameError("正式结案后才能查看复盘。")
        return fixed_review(self._case, self._state.verdict)

    def finish(self) -> None:
        self._commit(transition(self._state, "finish"))
