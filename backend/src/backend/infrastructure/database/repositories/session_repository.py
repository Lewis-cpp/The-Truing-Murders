"""Save/Load for one game: assembles a GameState from runtime tables and writes back the diff.

Every write path runs inside the caller's transaction after locking the game_session row.
"""

import uuid
from dataclasses import dataclass
from datetime import datetime
from decimal import Decimal

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from backend.domain.evidence import fixed_review
from backend.domain.models import (
    Accusation,
    AccusationDraft,
    Case,
    CriterionResult,
    GameState,
    LieStage,
    NPCState,
    Phase,
    StepEvidenceLink,
    Verdict,
)
from backend.domain.rules import (
    CATEGORY_CODES,
    FIXED_EXPLANATIONS,
    RULE_EXECUTION_VERSION,
    authorization_fingerprint,
)
from backend.infrastructure.database.models import Accusation as AccusationRow
from backend.infrastructure.database.models import (
    ActionRequest,
    CaseTemplate,
    GameEventLog,
    GameSession,
    NpcMemorySummary,
    NpcState,
    PlayerEvidence,
    RuleEffect,
    Visitor,
)

SNAPSHOT_SCHEMA_VERSION = 2
CATEGORY_LABELS = {code: label for label, code in CATEGORY_CODES.items()}


class SaveIntegrityError(RuntimeError):
    """Stored records are inconsistent; never guess a repair or reveal the truth."""


@dataclass(frozen=True)
class SavedGame:
    session_id: uuid.UUID
    visitor_id: uuid.UUID
    template_id: uuid.UUID
    state: GameState
    created_at: datetime
    saved_at: datetime
    closed_at: datetime | None
    finished_at: datetime | None
    evidence_discovered_at: dict[str, datetime]
    knowledge_discovered_at: dict[str, datetime]
    submitted_at: datetime | None = None
    submitted_state_version: int | None = None
    fixed_review: str | None = None


@dataclass(frozen=True)
class EventInput:
    action: ActionRequest
    event_type: str
    input_json: dict
    target_character_id: str | None = None
    presented_evidence_id: str | None = None


@dataclass(frozen=True)
class VisitorRecordRow:
    session_id: uuid.UUID
    case_id: str
    title: str
    verdict_category: str
    score: Decimal
    max_score: Decimal
    closed_at: datetime | None
    finished_at: datetime | None
    submitted_at: datetime


def comparable(state: GameState) -> GameState:
    """Business state without bookkeeping fields, for deciding whether anything changed."""
    return GameState(
        npcs=state.npcs,
        phase=state.phase,
        active_npc_id=state.active_npc_id,
        evidence_ids=state.evidence_ids,
        completed_actions=state.completed_actions,
        disclosed_knowledge=state.disclosed_knowledge,
        consumed_effects=state.consumed_effects,
        deep_unlocked=state.deep_unlocked,
        draft=state.draft,
        verdict=state.verdict,
    )


class SessionRepository:
    def __init__(self, db: Session):
        self._db = db

    # Visitors and idempotent requests

    def find_visitor(self, token_hash: str) -> Visitor | None:
        return self._db.scalar(select(Visitor).where(Visitor.token_hash == token_hash))

    def lock_visitor(self, visitor_id: uuid.UUID) -> Visitor:
        return self._db.scalars(
            select(Visitor).where(Visitor.visitor_id == visitor_id).with_for_update()
        ).one()

    def add_visitor(self, token_hash: str, now: datetime) -> Visitor:
        visitor = Visitor(
            visitor_id=uuid.uuid4(), token_hash=token_hash, created_at=now, last_seen_at=now
        )
        self._db.add(visitor)
        self._db.flush()
        return visitor

    def find_request(self, visitor_id: uuid.UUID, request_id: uuid.UUID) -> ActionRequest | None:
        return self._db.scalar(
            select(ActionRequest).where(
                ActionRequest.visitor_id == visitor_id, ActionRequest.request_id == request_id
            )
        )

    def add_request(self, request: ActionRequest) -> ActionRequest:
        self._db.add(request)
        self._db.flush()
        return request

    # Sessions

    def get_session(
        self, visitor_id: uuid.UUID, session_id: uuid.UUID, *, lock: bool = False
    ) -> GameSession | None:
        query = select(GameSession).where(
            GameSession.session_id == session_id, GameSession.visitor_id == visitor_id
        )
        return self._db.scalar(query.with_for_update() if lock else query)

    def template(self, row: GameSession) -> CaseTemplate:
        return self._db.get_one(CaseTemplate, row.template_id)

    def history(self, visitor_id: uuid.UUID) -> list[dict]:
        rows = self._db.execute(
            select(GameSession.session_id, CaseTemplate.title, GameSession.saved_at)
            .join(CaseTemplate, CaseTemplate.template_id == GameSession.template_id)
            .where(GameSession.visitor_id == visitor_id)
            .order_by(GameSession.saved_at.desc())
        )
        return [dict(row) for row in rows.mappings()]

    def list_finished_records(self, visitor_id: uuid.UUID) -> list[VisitorRecordRow]:
        """Closed or finished sessions for this visitor that have an accusation verdict."""
        order_ts = func.coalesce(
            GameSession.finished_at, GameSession.closed_at, AccusationRow.submitted_at
        )
        rows = self._db.execute(
            select(
                GameSession.session_id,
                CaseTemplate.case_id,
                CaseTemplate.title,
                AccusationRow.verdict_category,
                AccusationRow.score,
                AccusationRow.max_score,
                GameSession.closed_at,
                GameSession.finished_at,
                AccusationRow.submitted_at,
            )
            .join(AccusationRow, AccusationRow.session_id == GameSession.session_id)
            .join(CaseTemplate, CaseTemplate.template_id == GameSession.template_id)
            .where(
                GameSession.visitor_id == visitor_id,
                GameSession.phase.in_((Phase.REVIEW.value, Phase.FINISHED.value)),
            )
            .order_by(order_ts.desc(), GameSession.session_id.desc())
        ).all()
        return [
            VisitorRecordRow(
                session_id=row.session_id,
                case_id=row.case_id,
                title=row.title,
                verdict_category=row.verdict_category,
                score=row.score,
                max_score=row.max_score,
                closed_at=row.closed_at,
                finished_at=row.finished_at,
                submitted_at=row.submitted_at,
            )
            for row in rows
        ]

    def create(
        self,
        visitor: Visitor,
        template: CaseTemplate,
        case: Case,
        action: ActionRequest,
        now,
        llm_budget: dict | None = None,
    ) -> GameSession:
        """Insert a new independent game with its initial events and NPC rows, then switch entry."""
        row = GameSession(
            session_id=uuid.uuid4(),
            visitor_id=visitor.visitor_id,
            template_id=template.template_id,
            phase=Phase.INVESTIGATION.value,
            state_version=1,
            snapshot_schema_version=SNAPSHOT_SCHEMA_VERSION,
            state_json={},
            llm_budget_json=llm_budget,
            created_at=now,
            saved_at=now,
        )
        self._db.add(row)
        self._db.flush()
        action.session_id = row.session_id
        self.add_request(action)
        event = self._add_event(
            row,
            case,
            EventInput(action, "SESSION_CREATED", {"case_id": case.case_id}),
            before=0,
            after=1,
            outcome={"phase_after": row.phase},
            now=now,
        )
        row.state_json = {
            "scene_progress": {
                scene.id: {"visited": False, "completed_action_ids": []} for scene in case.scenes
            },
            "scene_unlock_event_ids": {scene.id: str(event.event_id) for scene in case.scenes},
            "known_information": {
                "KNOWLEDGE": {
                    k.id: self._known(event, now)
                    for k in case.knowledge
                    if k.disclosure == "PUBLIC"
                }
            },
            "accusation_draft": None,
        }
        for character in case.characters:
            if not character.interrogatable:
                continue
            self._db.add(
                NpcState(
                    session_id=row.session_id,
                    template_id=row.template_id,
                    character_id=character.id,
                    pressure=character.initial_pressure,
                    trust=character.initial_trust,
                    irrelevant_streak=0,
                    lies_json={
                        lie_id: self._lie_progress(LieStage.UNBROKEN, [], None, None)
                        for chain in case.chains_of(character.id)
                        for lie_id in chain.lie_ids
                    },
                    updated_at=now,
                )
            )
        visitor.current_session_id = row.session_id
        self._db.flush()
        return row

    def load(self, row: GameSession, case: Case) -> SavedGame:
        if row.snapshot_schema_version != SNAPSHOT_SCHEMA_VERSION:
            raise SaveIntegrityError("存档结构版本不受支持。")
        npc_rows = list(
            self._db.scalars(
                select(NpcState)
                .where(NpcState.session_id == row.session_id)
                .order_by(NpcState.character_id)
            )
        )
        wanted = sorted(c.id for c in case.characters if c.interrogatable)
        if sorted(n.character_id for n in npc_rows) != wanted:
            raise SaveIntegrityError("NPC 状态缺失或不属于本案件。")
        presented: dict[str, frozenset[str]] = {}
        for npc_row in npc_rows:
            presented[npc_row.character_id] = frozenset(
                self._db.scalars(
                    select(GameEventLog.presented_evidence_id).where(
                        GameEventLog.session_id == row.session_id,
                        GameEventLog.event_type == "PRESENT_EVIDENCE",
                        GameEventLog.target_character_id == npc_row.character_id,
                    )
                )
            )
        held = list(
            self._db.scalars(
                select(PlayerEvidence).where(PlayerEvidence.session_id == row.session_id)
            )
        )
        effects = frozenset(
            self._db.scalars(
                select(RuleEffect.effect_key).where(RuleEffect.session_id == row.session_id)
            )
        )
        progress = row.state_json["scene_progress"]
        known = row.state_json["known_information"]["KNOWLEDGE"]
        private = {k.id for k in case.knowledge if k.disclosure != "PUBLIC"}
        accusation = self._db.get(AccusationRow, row.session_id)
        phase = Phase(row.phase)
        if (accusation is not None) != (phase in {Phase.REVIEW, Phase.FINISHED}):
            raise SaveIntegrityError("结案阶段与正式指控记录不一致。")
        completed: set[str] = set()
        for scene in case.scenes:
            completed |= set(progress.get(scene.id, {}).get("completed_action_ids", []))
        npcs: dict[str, NPCState] = {}
        for npc_row in npc_rows:
            stages = {
                lie_id: LieStage(entry["stage"]) for lie_id, entry in npc_row.lies_json.items()
            }
            npcs[npc_row.character_id] = NPCState(
                pressure=npc_row.pressure,
                trust=npc_row.trust,
                lies=stages,
                presented=presented[npc_row.character_id],
                irrelevant_streak=npc_row.irrelevant_streak,
            )
        draft_json = row.state_json.get("accusation_draft")
        state = GameState(
            npcs=npcs,
            phase=phase,
            active_npc_id=row.active_npc_id,
            evidence_ids=frozenset(e.evidence_id for e in held),
            completed_actions=frozenset(completed),
            disclosed_knowledge=frozenset(k for k in known if k in private),
            consumed_effects=effects,
            deep_unlocked=row.deep_unlock_event_id is not None,
            draft=AccusationDraft.model_validate(draft_json, strict=False) if draft_json else None,
            verdict=self._verdict(accusation) if accusation else None,
            version=row.state_version,
        )
        return SavedGame(
            session_id=row.session_id,
            visitor_id=row.visitor_id,
            template_id=row.template_id,
            state=state,
            created_at=row.created_at,
            saved_at=row.saved_at,
            closed_at=row.closed_at,
            finished_at=row.finished_at,
            evidence_discovered_at={e.evidence_id: e.discovered_at for e in held},
            knowledge_discovered_at={
                k: datetime.fromisoformat(v["discovered_at"]) for k, v in known.items()
            },
            submitted_at=accusation.submitted_at if accusation else None,
            submitted_state_version=accusation.submitted_state_version if accusation else None,
            fixed_review=accusation.fixed_review if accusation else None,
        )

    def save(
        self,
        row: GameSession,
        case: Case,
        before: GameState,
        after: GameState,
        event_input: EventInput,
        outcome: dict,
        now: datetime,
    ) -> GameEventLog:
        """Persist one state-changing action. The caller has verified that state changed."""
        version = row.state_version
        event = self._add_event(row, case, event_input, version, version + 1, outcome, now)

        for evidence_id in sorted(after.evidence_ids - before.evidence_ids):
            definition = next(e for e in case.evidence if e.id == evidence_id)
            self._db.add(
                PlayerEvidence(
                    session_id=row.session_id,
                    template_id=row.template_id,
                    evidence_id=evidence_id,
                    discovered_at=now,
                    acquired_event_id=event.event_id,
                    credibility=definition.credibility,
                    updated_at=now,
                )
            )
        self._db.flush()
        self._add_effects(row, sorted(after.consumed_effects - before.consumed_effects), event)

        verified = {e.id for e in case.evidence if e.credibility == "VERIFIED"}
        for character in case.characters:
            if not character.interrogatable:
                continue
            after_npc = after.npcs[character.id]
            if after_npc == before.npcs.get(character.id):
                continue
            npc_row = self._db.get_one(NpcState, (row.session_id, character.id))
            lies_json = dict(npc_row.lies_json)
            for chain in case.chains_of(character.id):
                for lie_id in chain.lie_ids:
                    old = lies_json.get(lie_id) or self._lie_progress(
                        LieStage.UNBROKEN, [], None, None
                    )
                    stage = after_npc.lies[lie_id]
                    matched = sorted(after_npc.presented & case.lie(lie_id).materials & verified)
                    lies_json[lie_id] = self._lie_progress(
                        stage,
                        matched,
                        old["broken_event_id"]
                        or (str(event.event_id) if stage != LieStage.UNBROKEN else None),
                        old["admitted_event_id"]
                        or (str(event.event_id) if stage == LieStage.ADMITTED else None),
                    )
            npc_row.pressure = after_npc.pressure
            npc_row.trust = after_npc.trust
            npc_row.irrelevant_streak = after_npc.irrelevant_streak
            npc_row.lies_json = lies_json
            npc_row.updated_at = now

        state_json = row.state_json
        progress = dict(state_json["scene_progress"])
        for scene in case.scenes:
            actions = {a.id for a in scene.actions}
            done = sorted(after.completed_actions & actions)
            entry = dict(progress.get(scene.id, {"visited": False, "completed_action_ids": []}))
            entry["completed_action_ids"] = done
            entry["visited"] = bool(done)
            progress[scene.id] = entry
        known = dict(state_json["known_information"]["KNOWLEDGE"])
        for knowledge_id in sorted(after.disclosed_knowledge - before.disclosed_knowledge):
            known[knowledge_id] = self._known(event, now)
        draft_json = after.draft.model_dump(mode="json") if after.draft else None
        # Assign a new object so SQLAlchemy writes the JSON column.
        row.state_json = {
            **state_json,
            "scene_progress": progress,
            "known_information": {**state_json["known_information"], "KNOWLEDGE": known},
            "accusation_draft": draft_json,
        }

        row.phase = after.phase.value
        row.active_npc_id = after.active_npc_id
        if after.deep_unlocked and row.deep_unlock_event_id is None:
            row.deep_unlock_event_id = event.event_id
        if after.verdict is not None and before.verdict is None:
            row.closed_at = now
            self._add_accusation(row, case, after.verdict, event_input.action, now)
        if after.phase == Phase.FINISHED and row.finished_at is None:
            row.finished_at = now
        row.state_version = version + 1
        row.saved_at = now
        self._advance_memory_epochs(row, case, before, after, now)
        self._db.flush()
        return event

    def _advance_memory_epochs(self, row: GameSession, case: Case, before, after, now) -> None:
        """One business transaction changed the state: every interrogatable character
        (present or not) gets a new memory segment when their authorization fingerprint
        changed, and their cached summary is invalidated in the same transaction."""
        for character in case.characters:
            if not character.interrogatable:
                continue
            if authorization_fingerprint(case, before, character.id) == authorization_fingerprint(
                case, after, character.id
            ):
                continue
            npc_row = self._db.get_one(NpcState, (row.session_id, character.id))
            npc_row.memory_epoch += 1
            summary_row = self._db.get(NpcMemorySummary, (row.session_id, character.id))
            if summary_row is not None:
                # Keep the row, bump the revision and clear content and cursor so a
                # late writer cannot mistake the reset record for an unchanged one.
                summary_row.summary_revision += 1
                summary_row.summary_json = None
                summary_row.covered_through_seq = 0
                summary_row.updated_at = now

    # Internals

    @staticmethod
    def _known(event: GameEventLog, now: datetime) -> dict:
        return {
            "discovered_at": now.isoformat(),
            "source_event_ids": [str(event.event_id)],
            "credibility": "UNVERIFIED",
        }

    @staticmethod
    def _lie_progress(stage: LieStage, matched: list[str], broken, admitted) -> dict:
        return {
            "stage": stage.value,
            "matched_evidence_ids": matched,
            "broken_event_id": broken,
            "admitted_event_id": admitted,
        }

    def _add_event(
        self,
        row: GameSession,
        case: Case,
        event_input: EventInput,
        before: int,
        after: int,
        outcome: dict,
        now: datetime,
    ) -> GameEventLog:
        last = self._db.scalar(
            select(func.max(GameEventLog.event_seq)).where(
                GameEventLog.session_id == row.session_id
            )
        )
        event = GameEventLog(
            event_id=uuid.uuid4(),
            session_id=row.session_id,
            template_id=row.template_id,
            action_id=event_input.action.action_id,
            event_seq=(last or 0) + 1,
            event_type=event_input.event_type,
            target_character_id=event_input.target_character_id,
            presented_evidence_id=event_input.presented_evidence_id,
            state_version_before=before,
            state_version_after=after,
            rules_version=case.rules_version,
            rule_execution_version=RULE_EXECUTION_VERSION,
            input_json=event_input.input_json,
            outcome_json=outcome,
            created_at=now,
        )
        self._db.add(event)
        self._db.flush()
        return event

    def _add_effects(self, row: GameSession, keys: list[str], event: GameEventLog) -> None:
        for key in keys:
            self._db.add(
                RuleEffect(session_id=row.session_id, effect_key=key, event_id=event.event_id)
            )
        self._db.flush()

    def _add_accusation(
        self,
        row: GameSession,
        case: Case,
        verdict: Verdict,
        action: ActionRequest,
        now: datetime,
    ) -> None:
        accusation = verdict.accusation
        credibility = {e.id: e.credibility for e in case.evidence}
        self._db.add(
            AccusationRow(
                session_id=row.session_id,
                template_id=row.template_id,
                action_id=action.action_id,
                submitted_state_version=row.state_version,  # still the pre-submit version
                rules_version=verdict.rules_version,
                rule_execution_version=RULE_EXECUTION_VERSION,
                suspect_character_id=accusation.culprit,
                weapon_option_id=accusation.weapon,
                motive_option_id=accusation.motive,
                ordered_process_step_ids_json=list(accusation.steps),
                cited_evidence_ids_json=list(accusation.cited_evidence_ids),
                step_evidence_links_json=[
                    link.model_dump(mode="json") for link in accusation.evidence_links
                ],
                explanation=accusation.explanation,
                grading_input_json={
                    "case_version": verdict.case_version,
                    "held_evidence": {
                        evidence_id: credibility[evidence_id]
                        for evidence_id in sorted(verdict.evidence_snapshot)
                    },
                },
                verdict_category=CATEGORY_CODES[verdict.category],
                score=Decimal(verdict.score),
                max_score=Decimal(sum(c.maximum for c in verdict.criteria)),
                criteria_results_json=[
                    {
                        "criterion_id": c.id,
                        "label": c.label,
                        "score": c.points,
                        "max_score": c.maximum,
                        "explanation": c.explanation,
                        "missing_evidence_ids": list(c.missing_evidence_ids),
                    }
                    for c in verdict.criteria
                ],
                fixed_review=fixed_review(case, verdict),
                submitted_at=now,
            )
        )
        self._db.flush()

    @staticmethod
    def _verdict(row: AccusationRow) -> Verdict:
        if row.rule_execution_version != RULE_EXECUTION_VERSION:
            raise SaveIntegrityError("正式指控的规则执行版本不受支持。")
        return Verdict(
            category=CATEGORY_LABELS[row.verdict_category],
            fixed_explanation=FIXED_EXPLANATIONS[CATEGORY_LABELS[row.verdict_category]],
            score=int(row.score),
            criteria=tuple(
                CriterionResult(
                    c["criterion_id"],
                    c["label"],
                    c["score"],
                    c["max_score"],
                    c["explanation"],
                    c.get("missing_evidence_ids", []),
                )
                for c in row.criteria_results_json
            ),
            accusation=Accusation(
                culprit=row.suspect_character_id,
                weapon=row.weapon_option_id,
                motive=row.motive_option_id,
                steps=tuple(row.ordered_process_step_ids_json),
                cited_evidence_ids=tuple(row.cited_evidence_ids_json),
                evidence_links=tuple(
                    StepEvidenceLink(**link) for link in row.step_evidence_links_json
                ),
                explanation=row.explanation,
            ),
            evidence_snapshot=frozenset(row.grading_input_json["held_evidence"]),
            case_version=row.grading_input_json["case_version"],
            rules_version=row.rules_version,
        )
