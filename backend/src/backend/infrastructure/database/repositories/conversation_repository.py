"""Interaction rounds of a game: conversations, their messages, model attempts and the NPC
memory summaries built from them. The only writer of a round's status and NPC message."""

import uuid
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

from sqlalchemy import CursorResult, Integer, func, select, update
from sqlalchemy.orm import Session

from backend.infrastructure.database.models import (
    ActionRequest,
    Conversation,
    ConversationMessage,
    GameSession,
    LlmAttempt,
    NpcMemorySummary,
    NpcState,
)

# Rounds still waiting for the model; at most one per session is unexpired.
PENDING_STATUSES = ("PREPARING", "GENERATING")


@dataclass(frozen=True)
class HistoryRound:
    conversation_seq: int
    npc_id: str
    player_text: str
    npc_text: str
    status: str  # COMPLETED / FALLBACK / STALE / PREPARING / GENERATING
    memory_epoch: int = 0
    player_message_id: str = ""
    npc_message_id: str = ""


@dataclass(frozen=True)
class ConversationInput:
    action: ActionRequest
    character_id: str
    interaction_type: str
    source_state_version: int
    fixed_reply: str
    player_message: str
    npc_message: str
    now: datetime


class ConversationRepository:
    def __init__(self, db: Session):
        self._db = db

    def usage(self, session_id: uuid.UUID) -> tuple[int, int]:
        """(calls, tokens): calls are attempts not known to be unsent; tokens are KNOWN
        billable plus RESERVED/UNKNOWN reservations (doc 09 section 6.6)."""
        calls = 0
        tokens = 0
        for attempt in self._db.scalars(
            select(LlmAttempt).where(LlmAttempt.session_id == session_id)
        ):
            if attempt.usage_status != "NOT_SENT":
                calls += 1
            if attempt.usage_status == "KNOWN" and attempt.billable_tokens is not None:
                tokens += attempt.billable_tokens
            elif attempt.usage_status in ("RESERVED", "UNKNOWN"):
                tokens += attempt.reserved_tokens
        return calls, tokens

    # Conversation rounds

    def add_conversation(
        self,
        row: GameSession,
        input: ConversationInput,
        *,
        fallback_reason: str = "GENERATION_DISABLED",
        pending_deadline: datetime | None = None,
    ) -> Conversation:
        """One interaction round. With a pending deadline it starts PREPARING with only
        the player message; otherwise it is terminal in the fixed mode."""
        last = self._db.scalar(
            select(func.max(Conversation.conversation_seq)).where(
                Conversation.session_id == row.session_id
            )
        )
        pending = pending_deadline is not None
        npc_row = self._db.get_one(NpcState, (row.session_id, input.character_id))
        conversation = Conversation(
            conversation_id=uuid.uuid4(),
            session_id=row.session_id,
            template_id=row.template_id,
            action_id=input.action.action_id,
            conversation_seq=(last or 0) + 1,
            role="NPC",
            character_id=input.character_id,
            purpose_key=None,
            source_state_version=input.source_state_version,
            # The round is frozen into the memory segment current at accept time.
            response_plan_json={"memory_epoch": npc_row.memory_epoch if npc_row else 0},
            fixed_reply=input.fixed_reply,
            generation_status="PREPARING" if pending else "FALLBACK",
            active_attempt_id=None,
            generation_deadline_at=pending_deadline,
            fallback_reason=None if pending else fallback_reason,
            created_at=input.now,
            completed_at=None if pending else input.now,
        )
        self._db.add(conversation)
        self._db.flush()
        messages = [("PLAYER", "PLAYER", input.player_message)]
        if not pending:
            messages.append(("NPC", "FIXED", input.npc_message))
        for sequence, (speaker, origin, content) in enumerate(messages, start=1):
            self._db.add(
                ConversationMessage(
                    message_id=uuid.uuid4(),
                    session_id=row.session_id,
                    conversation_id=conversation.conversation_id,
                    sequence_no=sequence,
                    speaker=speaker,
                    content=content,
                    origin=origin,
                    validity="VALID",
                    created_at=input.now,
                    updated_at=input.now,
                )
            )
        self._db.flush()
        return conversation

    def pending_round(self, session_id: uuid.UUID) -> Conversation | None:
        """The at-most-one unexpired PREPARING/GENERATING round of this session."""
        return self._db.scalar(
            select(Conversation)
            .where(
                Conversation.session_id == session_id,
                Conversation.generation_status.in_(PENDING_STATUSES),
                Conversation.generation_deadline_at > datetime.now(UTC),
            )
            .order_by(Conversation.created_at)
        )

    def pending_rounds(self, session_id: uuid.UUID) -> list[Conversation]:
        """Every PREPARING/GENERATING round of this session, expired or not."""
        return list(
            self._db.scalars(
                select(Conversation).where(
                    Conversation.session_id == session_id,
                    Conversation.generation_status.in_(PENDING_STATUSES),
                )
            )
        )

    def invalidate_pending(self, session_id: uuid.UUID, now: datetime) -> None:
        """Switching, leaving, accusation or restart: pending rounds become STALE in the
        same business transaction; late results may only settle usage later."""
        for conversation in self.pending_rounds(session_id):
            self.stale_round(conversation, None, now)

    def expire_pending(
        self,
        session_id: uuid.UUID,
        now: datetime,
        *,
        grace: timedelta = timedelta(0),
        is_context_current: Callable[[Conversation], bool] | None = None,
    ) -> int:
        """Clear expired pending rounds past `deadline + grace`. Never resend."""
        cutoff = now - grace
        rounds = list(
            self._db.scalars(
                select(Conversation).where(
                    Conversation.session_id == session_id,
                    Conversation.generation_status.in_(PENDING_STATUSES),
                    Conversation.generation_deadline_at <= cutoff,
                )
            )
        )
        for conversation in rounds:
            attempt = (
                self._db.get(LlmAttempt, conversation.active_attempt_id)
                if conversation.active_attempt_id
                else None
            )
            if attempt is not None and attempt.status == "RESERVED":
                attempt.status = "CANCELLED_NOT_SENT"
                attempt.usage_status = "NOT_SENT"
                attempt.finished_at = now
            elif attempt is not None and attempt.status == "DISPATCHING":
                # It may have reached the provider; the reservation stays reserved.
                attempt.status = "UNKNOWN"
                attempt.usage_status = "UNKNOWN"
                attempt.finished_at = now
            if is_context_current is not None and not is_context_current(conversation):
                self.stale_round(conversation, None, now)
            else:
                self.fallback_round(conversation, "GENERATION_INTERRUPTED", None, now)
        return len(rounds)

    def sessions_with_expired_pending(
        self,
        now: datetime,
        *,
        grace: timedelta = timedelta(0),
        limit: int = 100,
    ) -> list[uuid.UUID]:
        """Sessions holding a pending round past `deadline + grace`, for zombie cleanup."""
        cutoff = now - grace
        return list(
            self._db.scalars(
                select(Conversation.session_id)
                .where(
                    Conversation.generation_status.in_(PENDING_STATUSES),
                    Conversation.generation_deadline_at <= cutoff,
                )
                .distinct()
                .limit(limit)
            )
        )

    # Round outcomes: the only writers of a round's terminal status and its NPC message.

    def complete_round(
        self, conversation: Conversation, text: str, attempt_id: uuid.UUID, now: datetime
    ) -> None:
        """The checked model reply replaces the fixed one."""
        conversation.generation_status = "COMPLETED"
        conversation.fallback_reason = None
        conversation.completed_at = now
        self._write_npc_reply(conversation, text, "LLM", attempt_id, now)

    def fallback_round(
        self,
        conversation: Conversation,
        reason: str,
        attempt_id: uuid.UUID | None,
        now: datetime,
    ) -> None:
        """The round ends with its fixed reply; `reason` is the public fallback reason."""
        conversation.generation_status = "FALLBACK"
        conversation.fallback_reason = reason
        conversation.completed_at = now
        self._write_npc_reply(conversation, conversation.fixed_reply, "FIXED", attempt_id, now)

    def stale_round(
        self, conversation: Conversation, attempt_id: uuid.UUID | None, now: datetime
    ) -> None:
        """The game moved on: the fixed reply stands and a late answer may only settle usage."""
        conversation.generation_status = "STALE"
        conversation.fallback_reason = "CONTEXT_CHANGED"
        conversation.completed_at = now
        self._write_npc_reply(conversation, conversation.fixed_reply, "FIXED", attempt_id, now)

    def _write_npc_reply(
        self,
        conversation: Conversation,
        content: str,
        origin: str,
        attempt_id: uuid.UUID | None,
        now: datetime,
    ) -> None:
        existing = self._db.scalar(
            select(ConversationMessage).where(
                ConversationMessage.conversation_id == conversation.conversation_id,
                ConversationMessage.sequence_no == 2,
            )
        )
        if existing is not None:
            existing.content = content
            existing.origin = origin
            existing.attempt_id = attempt_id
            existing.updated_at = now
            return
        self._db.add(
            ConversationMessage(
                message_id=uuid.uuid4(),
                session_id=conversation.session_id,
                conversation_id=conversation.conversation_id,
                sequence_no=2,
                speaker="NPC",
                content=content,
                origin=origin,
                validity="VALID",
                attempt_id=attempt_id,
                created_at=now,
                updated_at=now,
            )
        )
        self._db.flush()

    def history_rounds(
        self, session_id: uuid.UUID, character_id: str, before_seq: int, memory_epoch: int
    ) -> list[HistoryRound]:
        """Terminal rounds of this person in the given memory segment, oldest first.

        Rounds written before this schema carried no epoch in their response plan;
        they stay visible to the player but never re-enter a model context."""
        rows = list(
            self._db.scalars(
                select(Conversation)
                .where(
                    Conversation.session_id == session_id,
                    Conversation.character_id == character_id,
                    Conversation.conversation_seq < before_seq,
                    Conversation.generation_status.in_(("COMPLETED", "FALLBACK")),
                    Conversation.response_plan_json["memory_epoch"].astext.cast(Integer)
                    == memory_epoch,
                )
                .order_by(Conversation.conversation_seq.desc())
                .limit(500)
            )
        )
        rounds = []
        for conversation in reversed(rows):
            messages = list(
                self._db.scalars(
                    select(ConversationMessage)
                    .where(ConversationMessage.conversation_id == conversation.conversation_id)
                    .order_by(ConversationMessage.sequence_no)
                )
            )
            player_text = next((m.content for m in messages if m.sequence_no == 1), "")
            npc_text = next((m.content for m in messages if m.sequence_no == 2), "")
            player_id = next((m.message_id for m in messages if m.sequence_no == 1), None)
            npc_id = next((m.message_id for m in messages if m.sequence_no == 2), None)
            rounds.append(
                HistoryRound(
                    conversation_seq=conversation.conversation_seq,
                    npc_id=conversation.character_id or "",
                    player_text=player_text,
                    npc_text=npc_text,
                    status=conversation.generation_status,
                    memory_epoch=memory_epoch,
                    player_message_id=str(player_id) if player_id else "",
                    npc_message_id=str(npc_id) if npc_id else "",
                )
            )
        return rounds

    def find_memory_summary(
        self, session_id: uuid.UUID, character_id: str
    ) -> NpcMemorySummary | None:
        return self._db.get(NpcMemorySummary, (session_id, character_id))

    def store_memory_summary(
        self,
        session_id: uuid.UUID,
        template_id: uuid.UUID,
        character_id: str,
        memory_epoch: int,
        payload: dict,
        expected_revision: int,
        now: datetime,
    ) -> None:
        """Insert the first summary for this person, or replace the existing one only
        when its revision is unchanged. A lost race is accepted: the caller already
        holds the freshly computed summary and never retries the write."""
        existing = self.find_memory_summary(session_id, character_id)
        if existing is None:
            self._db.add(
                NpcMemorySummary(
                    session_id=session_id,
                    template_id=template_id,
                    character_id=character_id,
                    memory_epoch=memory_epoch,
                    summary_revision=1,
                    covered_through_seq=int(payload["covered_through_seq"]),
                    summary_json=payload,
                    updated_at=now,
                )
            )
            self._db.flush()
            return
        result: CursorResult = self._db.execute(  # type: ignore[assignment]
            update(NpcMemorySummary)
            .where(
                NpcMemorySummary.session_id == session_id,
                NpcMemorySummary.character_id == character_id,
                NpcMemorySummary.summary_revision == expected_revision,
            )
            .values(
                memory_epoch=memory_epoch,
                summary_revision=expected_revision + 1,
                covered_through_seq=int(payload["covered_through_seq"]),
                summary_json=payload,
                updated_at=now,
            )
        )
        self._db.flush()
        if result.rowcount == 0:
            # Invalidated or replaced meanwhile; the caller keeps the fresh summary
            # for this round only and the next round rebuilds from the row again.
            return

    def conversation_attempts(self, conversation: Conversation) -> list[LlmAttempt]:
        """Takes the row, not an id: callers reach it through a session-scoped lookup."""
        conversation_id = conversation.conversation_id
        return list(
            self._db.scalars(
                select(LlmAttempt)
                .where(LlmAttempt.conversation_id == conversation_id)
                .order_by(LlmAttempt.attempt_no)
            )
        )

    def has_other_pending(self, session_id: uuid.UUID, conversation_id: uuid.UUID) -> bool:
        return (
            self._db.scalar(
                select(Conversation.conversation_id).where(
                    Conversation.session_id == session_id,
                    Conversation.conversation_id != conversation_id,
                    Conversation.generation_status.in_(PENDING_STATUSES),
                )
            )
            is not None
        )

    def conversation_messages(self, conversation: Conversation) -> list[ConversationMessage]:
        conversation_id = conversation.conversation_id
        return list(
            self._db.scalars(
                select(ConversationMessage)
                .where(ConversationMessage.conversation_id == conversation_id)
                .order_by(ConversationMessage.sequence_no)
            )
        )

    def _with_request(self):
        # The composite foreign key guarantees every round's request row exists.
        return select(Conversation, ActionRequest).join(
            ActionRequest,
            (ActionRequest.session_id == Conversation.session_id)
            & (ActionRequest.action_id == Conversation.action_id),
        )

    def find_conversation(
        self, session_id: uuid.UUID, conversation_id: uuid.UUID
    ) -> tuple[Conversation, ActionRequest] | None:
        found = self._db.execute(
            self._with_request().where(
                Conversation.session_id == session_id,
                Conversation.conversation_id == conversation_id,
            )
        ).one_or_none()
        return (found[0], found[1]) if found else None

    def list_conversations(
        self,
        session_id: uuid.UUID,
        character_id: str,
        limit: int,
        before_seq: int | None,
    ) -> tuple[list[tuple[Conversation, ActionRequest]], int | None]:
        """Newest first, each round with the request that created it, one query."""
        query = (
            self._with_request()
            .where(
                Conversation.session_id == session_id,
                Conversation.character_id == character_id,
            )
            .order_by(Conversation.conversation_seq.desc())
        )
        if before_seq is not None:
            query = query.where(Conversation.conversation_seq < before_seq)
        rows = [(row[0], row[1]) for row in self._db.execute(query.limit(limit + 1))]
        next_before_seq = None
        if len(rows) > limit:
            rows = rows[:limit]
            next_before_seq = rows[-1][0].conversation_seq
        return rows, next_before_seq
