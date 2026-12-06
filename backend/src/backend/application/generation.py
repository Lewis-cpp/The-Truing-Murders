"""Generation orchestration for NPC01: reserve, dispatch, settle, fall back.

The business transaction commits the fixed result and the PREPARING round first;
the model is called outside any transaction and its output has no write path
into game state. Every task step re-checks that the round is still the current
one before writing (v0.4 spec section 6).
"""

import concurrent.futures
import logging
import threading
import time
import uuid
from collections.abc import Callable
from concurrent.futures import Future, ThreadPoolExecutor
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Protocol

from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from backend.application.catalog import CaseCatalog
from backend.application.conversation import Guard, check_reply
from backend.application.memory import (
    PROMPT_VERSION,
    ContextBudget,
    ContextOverBudget,
    build_context,
    summarize,
    summary_from_json,
    summary_is_valid,
    summary_to_json,
)
from backend.config import Settings
from backend.domain.models import Case, GameState, Phase
from backend.infrastructure.database.models import (
    CaseTemplate,
    Conversation,
    ConversationMessage,
    GameSession,
    LlmAttempt,
    NpcState,
    Visitor,
)
from backend.infrastructure.database.repositories.conversation_repository import (
    PENDING_STATUSES,
    ConversationRepository,
)
from backend.infrastructure.database.repositories.session_repository import SessionRepository
from backend.infrastructure.llm_client import GatewayResult, LLMCall

logger = logging.getLogger(__name__)

# Public fallback reasons; internal codes stay on llm_attempt.error_code.
FALLBACK_REASONS = {
    "TIMEOUT": "MODEL_TIMEOUT",
    "RATE_LIMITED": "MODEL_RATE_LIMITED",
    "UNAVAILABLE": "MODEL_UNAVAILABLE",
    "AUTH_FAILED": "MODEL_UNAVAILABLE",
    "CONTEXT_TOO_LONG": "CONTEXT_BUDGET_EXCEEDED",
    "PROTOCOL_INVALID": "MODEL_OUTPUT_REJECTED",
    "REFUSED": "MODEL_OUTPUT_REJECTED",
    "TRUNCATED": "MODEL_OUTPUT_REJECTED",
    "CONTEXT_BUDGET_EXCEEDED": "CONTEXT_BUDGET_EXCEEDED",
    "GENERATION_INTERRUPTED": "GENERATION_INTERRUPTED",
    "GENERATION_DISABLED": "GENERATION_DISABLED",
    "GENERATION_BUDGET_EXHAUSTED": "GENERATION_BUDGET_EXHAUSTED",
}

# Rounds with these public reasons may be retried explicitly; MODEL_OUTPUT_REJECTED
# is retryable only when the internal code is a format problem, not a content one.
RETRYABLE_REASONS = {"MODEL_TIMEOUT", "MODEL_UNAVAILABLE", "MODEL_RATE_LIMITED"}
RETRYABLE_INTERNAL = {"PROTOCOL_INVALID", "TRUNCATED"}
MAX_ATTEMPTS = 3
# Grace window past generation_deadline_at before polling or the background reaper
# treats a pending round as an orphaned zombie. Gives a live worker time to finish
# settling MODEL_TIMEOUT while recovering before the frontend stops polling (4 * 1.5s).
ZOMBIE_RECOVERY_GRACE_SECONDS = 3.0
ZOMBIE_REAPER_INTERVAL_SECONDS = 15.0


@dataclass(frozen=True)
class GenerationConfig:
    enabled_npcs: frozenset[str]
    timeout_seconds: float
    max_input_tokens: int
    max_output_tokens: int
    call_limit: int
    token_limit: int
    # Recorded on every attempt row.
    provider: str = "openai-compatible"
    model: str = "unknown"

    @classmethod
    def from_settings(cls, settings: Settings) -> "GenerationConfig":
        return cls(
            provider=settings.llm_provider,
            model=settings.llm_model or "unknown",
            enabled_npcs=frozenset(settings.llm_enabled_npcs),
            timeout_seconds=settings.llm_timeout_seconds,
            max_input_tokens=settings.llm_max_input_tokens,
            max_output_tokens=settings.llm_max_output_tokens,
            call_limit=settings.llm_session_call_limit,
            token_limit=settings.llm_session_token_limit,
        )


class Gateway(Protocol):
    """infrastructure.llm_client.LLMGateway, or a test double."""

    def generate(self, call: LLMCall) -> GatewayResult: ...


class Dispatcher(Protocol):
    """Runs a generation task after the business transaction commits."""

    def submit(self, task: Callable[[], None]) -> None: ...


@dataclass(frozen=True)
class GenerationRuntime:
    """What one request may use; read from app.state per request, never captured at startup."""

    config: GenerationConfig
    gateway: Gateway | None
    dispatcher: Dispatcher | None

    def mode_for(self, npc_id: str | None) -> str:
        """DISABLED keeps the v0.3 fixed mode; READY rounds go through the gateway."""
        if self.gateway is None or npc_id is None:
            return "DISABLED"
        if "*" not in self.config.enabled_npcs and npc_id not in self.config.enabled_npcs:
            return "DISABLED"
        return "READY"


def close_gateway(gateway: object | None) -> None:
    """Close a gateway's HTTP client if it exposes close(); safe for None and test doubles."""
    if gateway is None:
        return
    close = getattr(gateway, "close", None)
    if not callable(close):
        return
    try:
        close()
    except Exception:  # noqa: BLE001 - teardown must never fail on gateway close
        logger.warning("Failed to close LLM gateway during shutdown", exc_info=True)


def gateway_budget_available(gateway: object | None) -> bool:
    """Whether a gateway still has process-level/global budget available.

    Returns True when gateway is None or is a test double without `is_budget_available()`.
    """
    if gateway is None:
        return True
    check = getattr(gateway, "is_budget_available", None)
    if not callable(check):
        return True
    return bool(check())


class ThreadDispatcher:
    """Bounded in-process dispatcher; tests replace it with a manual one."""

    def __init__(self, max_workers: int):
        self._executor = ThreadPoolExecutor(
            max_workers=max(1, max_workers), thread_name_prefix="llm"
        )
        self._lock = threading.Lock()
        self._pending: set[Future[None]] = set()
        self._closed = False

    def submit(self, task: Callable[[], None]) -> None:
        with self._lock:
            if self._closed:
                return
            future = self._executor.submit(task)
            self._pending.add(future)
        future.add_done_callback(self._discard)

    def _discard(self, future: Future[None]) -> None:
        with self._lock:
            self._pending.discard(future)

    def pending_count(self) -> int:
        with self._lock:
            return sum(1 for future in self._pending if not future.done())

    def shutdown(
        self,
        wait: bool = True,
        *,
        timeout: float | None = None,
        cancel_futures: bool = False,
        on_timeout: Callable[[], None] | None = None,
        settle_timeout: float = 0.0,
    ) -> bool:
        """Stop accepting new tasks and wait (optionally bounded) for active tasks.

        Returns True when all tracked tasks finished before returning.
        """
        with self._lock:
            self._closed = True
            futures = tuple(self._pending)
        if cancel_futures:
            for future in futures:
                future.cancel()
        if not wait:
            self._executor.shutdown(wait=False, cancel_futures=cancel_futures)
            return not any(not future.done() for future in futures)
        if timeout is None:
            self._executor.shutdown(wait=True, cancel_futures=cancel_futures)
            return True
        active = {future for future in futures if not future.done()}
        if active:
            _, active = concurrent.futures.wait(active, timeout=max(0.0, timeout))
        if active and on_timeout is not None:
            on_timeout()
            if settle_timeout > 0:
                _, active = concurrent.futures.wait(active, timeout=settle_timeout)
        if not active:
            self._executor.shutdown(wait=True, cancel_futures=cancel_futures)
            return True
        logger.warning(
            "Generation dispatcher timed out with %d task(s) still running during shutdown",
            len(active),
        )
        self._executor.shutdown(wait=False, cancel_futures=True)
        return False


def _utcnow() -> datetime:
    return datetime.now(UTC)


@dataclass(frozen=True)
class SessionBudget:
    """The per-game model budget, frozen into game_session.llm_budget_json at game start.

    Every limit check reads this, never the live settings, so a running game keeps the terms
    it started with. The defaults (the spec's, equal to Settings' defaults) fill saves
    written without a budget."""

    call_limit: int = 60
    token_limit: int = 200000
    max_input_tokens: int = 4000
    max_output_tokens: int = 400
    timeout_seconds: float = 30.0

    @classmethod
    def of(cls, row: GameSession) -> "SessionBudget":
        stored = row.llm_budget_json if isinstance(row.llm_budget_json, dict) else {}
        default = cls()
        return cls(
            call_limit=int(stored.get("session_call_limit", default.call_limit)),
            token_limit=int(stored.get("session_token_limit", default.token_limit)),
            max_input_tokens=int(stored.get("max_input_tokens", default.max_input_tokens)),
            max_output_tokens=int(stored.get("max_output_tokens", default.max_output_tokens)),
            timeout_seconds=float(stored.get("timeout_seconds", default.timeout_seconds)),
        )

    @classmethod
    def from_config(cls, config: GenerationConfig | None) -> "SessionBudget":
        if config is None:
            return cls()
        return cls(
            call_limit=config.call_limit,
            token_limit=config.token_limit,
            max_input_tokens=config.max_input_tokens,
            max_output_tokens=config.max_output_tokens,
            timeout_seconds=config.timeout_seconds,
        )

    def to_json(self) -> dict:
        return {
            "session_call_limit": self.call_limit,
            "session_token_limit": self.token_limit,
            "max_input_tokens": self.max_input_tokens,
            "max_output_tokens": self.max_output_tokens,
            "timeout_seconds": self.timeout_seconds,
        }

    def admits(self, usage: tuple[int, int], reserve: int = 0) -> bool:
        """Whether one more call fits, given (calls, tokens) from ConversationRepository.usage
        and the tokens this call reserves. Without a reservation a spent token budget refuses
        the call."""
        calls, tokens = usage
        if reserve:
            return calls < self.call_limit and tokens + reserve <= self.token_limit
        return calls < self.call_limit and tokens < self.token_limit


def _lock_session(db: Session, session_id: uuid.UUID) -> GameSession | None:
    """Acquire the GameSession row lock first to serialize session state and LLM budget."""
    return db.scalar(
        select(GameSession).where(GameSession.session_id == session_id).with_for_update()
    )


def _lock_session_for_conversation(db: Session, conversation_id: uuid.UUID) -> GameSession | None:
    """Resolve the immutable session_id and lock GameSession before reading mutable rows."""
    session_id = db.scalar(
        select(Conversation.session_id).where(Conversation.conversation_id == conversation_id)
    )
    if session_id is None:
        return None
    return _lock_session(db, session_id)


def _context_current(
    db: Session, conversation: Conversation, row: GameSession | None = None
) -> bool:
    """The round still belongs to the game as it is: same interrogation, same version, and
    the save is still the visitor's current one."""
    session_row = row if row is not None else db.get_one(GameSession, conversation.session_id)
    if (
        session_row.phase != Phase.INTERROGATION
        or session_row.active_npc_id != conversation.character_id
    ):
        return False
    if session_row.state_version != conversation.source_state_version:
        return False
    visitor = db.get_one(Visitor, session_row.visitor_id)
    return visitor is not None and visitor.current_session_id == session_row.session_id


@dataclass(frozen=True)
class _Plan:
    case: Case
    guard: Guard
    state: GameState
    npc_id: str
    messages: tuple[dict, ...]
    digest: str
    refs: tuple[str, ...]
    estimated_input_tokens: int
    max_output_tokens: int
    deadline_at: datetime
    memory_epoch: int
    # The rebuilt summary to cache in npc_memory_summary during the reserve step.
    summary_write: dict | None
    expected_revision: int


def _build_plan(db: Session, catalog: CaseCatalog, conversation: Conversation) -> _Plan:
    """Step 1: read committed state and assemble the authorized context. Read-only."""
    npc_id = conversation.character_id
    assert npc_id is not None, "interaction rounds always name their NPC"
    row = db.get_one(GameSession, conversation.session_id)
    template = db.get_one(CaseTemplate, row.template_id)
    case = catalog.load(db, template)
    guard = catalog.guard(db, template)
    assert guard is not None, "READY rounds require a template with guard_json"
    saved = SessionRepository(db).load(row, case)
    repository = ConversationRepository(db)
    npc_row = db.get_one(NpcState, (row.session_id, npc_id))
    memory_epoch = npc_row.memory_epoch if npc_row else 0
    history = repository.history_rounds(
        conversation.session_id,
        npc_id,
        conversation.conversation_seq,
        memory_epoch,
    )
    player_message = db.scalar(
        select(ConversationMessage.content).where(
            ConversationMessage.conversation_id == conversation.conversation_id,
            ConversationMessage.sequence_no == 1,
        )
    )
    budget = SessionBudget.of(row)
    # The stored summary is used only when it re-derives exactly from the current
    # messages; otherwise it is rebuilt now and cached during the reserve step.
    summary = None
    summary_write = None
    expected_revision = 0
    try:
        summary_row = repository.find_memory_summary(row.session_id, npc_id)
    except Exception:  # noqa: BLE001 - a broken cache must not block generation
        logger.warning("Memory summary unreadable; rebuilding it", exc_info=True)
        summary_row = None
    if summary_row is not None:
        expected_revision = summary_row.summary_revision
        stored = summary_from_json(summary_row.summary_json)
        if stored is not None and summary_is_valid(
            stored, str(row.session_id), npc_id, memory_epoch, history
        ):
            summary = stored
    if summary is None:
        summary = summarize(str(row.session_id), npc_id, memory_epoch, history)
        summary_write = summary_to_json(summary) if summary is not None else None
    context = build_context(
        case,
        saved.state,
        npc_id,
        history,
        player_message or "",
        conversation.fixed_reply,
        ContextBudget(
            max_input_tokens=budget.max_input_tokens, max_output_tokens=budget.max_output_tokens
        ),
        memory_epoch=memory_epoch,
        summary=summary,
    )
    return _Plan(
        case=case,
        guard=guard,
        state=saved.state,
        npc_id=npc_id,
        messages=context.messages,
        digest=context.context_digest,
        refs=context.included_refs,
        estimated_input_tokens=context.estimated_input_tokens,
        max_output_tokens=budget.max_output_tokens,
        deadline_at=conversation.generation_deadline_at or _utcnow(),
        memory_epoch=memory_epoch,
        summary_write=summary_write,
        expected_revision=expected_revision,
    )


def run_generation_task(
    sessions: sessionmaker[Session],
    catalog: CaseCatalog,
    conversation_id: uuid.UUID,
    runtime: GenerationRuntime,
    request_action_id: uuid.UUID,
) -> None:
    """The whole task: build, reserve, dispatch once, settle. Never raises.

    `request_action_id` is the command that triggered this attempt (the original
    chat/presentation or the explicit retry); llm_attempt records it uniquely.
    """
    try:
        with sessions() as db:
            conversation = db.get_one(Conversation, conversation_id)
            if conversation is None or conversation.generation_status != "PREPARING":
                return
            try:
                plan = _build_plan(db, catalog, conversation)
            except ContextOverBudget:
                plan = None
            status = conversation.generation_status
        if plan is None:
            if status == "PREPARING":
                _degrade_without_attempt(sessions, conversation_id, "CONTEXT_BUDGET_EXCEEDED")
            return
        reservation = _reserve(sessions, conversation_id, plan, request_action_id, runtime.config)
        if reservation is None:
            return
        attempt_id, deadline_at = reservation
        if not _mark_dispatched(sessions, attempt_id):
            return
        assert runtime.gateway is not None, "tasks exist only for READY rounds"
        result = runtime.gateway.generate(
            LLMCall(
                messages=plan.messages,
                max_output_tokens=plan.max_output_tokens,
                deadline=time.monotonic() + max(0.0, (deadline_at - _utcnow()).total_seconds()),
            )
        )
        _settle(sessions, catalog, conversation_id, attempt_id, plan, result)
    except Exception:  # noqa: BLE001 - a task must never take the process down
        # The round stays pending until its deadline, then falls back as interrupted.
        logger.exception("Generation task failed for conversation %s", conversation_id)


def _degrade_without_attempt(sessions: sessionmaker[Session], conversation_id, reason: str) -> None:
    """Step 1 failure: fall back with the fixed reply, no attempt, no call."""
    with sessions() as db, db.begin():
        row = _lock_session_for_conversation(db, conversation_id)
        if row is None:
            return
        conversation = db.get(Conversation, conversation_id)
        if conversation is not None and conversation.generation_status == "PREPARING":
            ConversationRepository(db).fallback_round(conversation, reason, None, _utcnow())


def _reserve(
    sessions: sessionmaker[Session],
    conversation_id: uuid.UUID,
    plan: _Plan,
    request_action_id: uuid.UUID,
    config: GenerationConfig,
) -> tuple[uuid.UUID, datetime] | None:
    """Step 2: re-verify under the session lock, reserve budget, mark GENERATING."""
    with sessions() as db, db.begin():
        # Lock GameSession first (matching GameService._execute lock order) before loading
        # mutable Conversation or usage rows so concurrent workers cannot race on budgets.
        row = _lock_session_for_conversation(db, conversation_id)
        if row is None:
            return None
        now = _utcnow()
        repository = ConversationRepository(db)
        conversation = db.get(Conversation, conversation_id)
        if conversation is None or conversation.generation_status != "PREPARING":
            return None
        if not _context_current(db, conversation, row):
            repository.stale_round(conversation, conversation.active_attempt_id, now)
            return None
        if (
            conversation.generation_deadline_at is not None
            and now >= conversation.generation_deadline_at
        ):
            repository.fallback_round(conversation, "GENERATION_INTERRUPTED", None, now)
            return None
        reserved = plan.estimated_input_tokens + plan.max_output_tokens
        if not SessionBudget.of(row).admits(repository.usage(row.session_id), reserved):
            repository.fallback_round(conversation, "GENERATION_BUDGET_EXHAUSTED", None, now)
            return None
        highest = db.scalar(
            select(LlmAttempt.attempt_no)
            .where(LlmAttempt.conversation_id == conversation_id)
            .order_by(LlmAttempt.attempt_no.desc())
            .limit(1)
        )
        attempt = LlmAttempt(
            attempt_id=uuid.uuid4(),
            session_id=conversation.session_id,
            conversation_id=conversation_id,
            request_action_id=request_action_id,
            attempt_no=(highest or 0) + 1,
            status="RESERVED",
            usage_status="RESERVED",
            validation_status="PENDING",
            provider=config.provider,
            model=config.model,
            prompt_version=PROMPT_VERSION,
            context_digest=plan.digest,
            context_refs_json={"included_refs": list(plan.refs)},
            estimated_input_tokens=plan.estimated_input_tokens,
            count_is_exact=False,
            max_output_tokens=plan.max_output_tokens,
            reserved_tokens=reserved,
            created_at=now,
            deadline_at=conversation.generation_deadline_at or now,
        )
        if plan.summary_write is not None:
            try:
                repository.store_memory_summary(
                    row.session_id,
                    row.template_id,
                    plan.npc_id,
                    plan.memory_epoch,
                    plan.summary_write,
                    plan.expected_revision,
                    now,
                )
            except Exception:  # noqa: BLE001 - the summary is a cache, never a requirement
                logger.warning("Memory summary not cached", exc_info=True)
        db.add(attempt)
        db.flush()
        conversation.generation_status = "GENERATING"
        conversation.active_attempt_id = attempt.attempt_id
        return attempt.attempt_id, conversation.generation_deadline_at or now


def _mark_dispatched(sessions: sessionmaker[Session], attempt_id: uuid.UUID) -> bool:
    """Step 3: only the winner under the session lock may call the provider."""
    with sessions() as db, db.begin():
        session_id = db.scalar(
            select(LlmAttempt.session_id).where(LlmAttempt.attempt_id == attempt_id)
        )
        if session_id is None:
            return False
        row = _lock_session(db, session_id)
        if row is None:
            return False
        now = _utcnow()
        attempt = db.get(LlmAttempt, attempt_id)
        if attempt is None or attempt.status != "RESERVED":
            return False
        conversation = db.get(Conversation, attempt.conversation_id)
        if (
            conversation is None
            or conversation.generation_status != "GENERATING"
            or conversation.active_attempt_id != attempt_id
        ):
            attempt.status = "CANCELLED_NOT_SENT"
            attempt.usage_status = "NOT_SENT"
            attempt.finished_at = now
            return False
        attempt.status = "DISPATCHING"
        attempt.dispatch_started_at = now
        return True


def _settle(
    sessions: sessionmaker[Session],
    catalog: CaseCatalog,
    conversation_id: uuid.UUID,
    attempt_id: uuid.UUID,
    plan: _Plan,
    result: GatewayResult,
) -> None:
    """Steps 5+6: settle usage first under the session lock, then COMPLETED / FALLBACK / STALE."""
    # Guard validation is pure CPU/in-memory; compute it before taking the DB row lock.
    rejection = (
        check_reply(plan.case, plan.state, plan.npc_id, result.text, plan.guard)
        if result.text is not None
        else None
    )
    with sessions() as db, db.begin():
        row = _lock_session_for_conversation(db, conversation_id)
        if row is None:
            return
        now = _utcnow()
        repository = ConversationRepository(db)
        conversation = db.get(Conversation, conversation_id)
        attempt = db.get(LlmAttempt, attempt_id)
        if conversation is None or attempt is None:
            return
        if result.usage is not None:
            attempt.usage_status = "KNOWN"
            attempt.input_tokens = result.usage.input_tokens
            attempt.output_tokens = result.usage.output_tokens
            attempt.billable_tokens = result.usage.input_tokens + result.usage.output_tokens
        elif result.sent:
            attempt.usage_status = "UNKNOWN"
        else:
            attempt.usage_status = "NOT_SENT"
        attempt.latency_ms = result.latency_ms
        attempt.finished_at = now
        if result.retry_after is not None:
            # The supplier's cooldown hint is kept with the attempt it came from.
            attempt.usage_json = {"retry_after_seconds": result.retry_after}

        still_valid = (
            conversation.active_attempt_id == attempt_id
            and conversation.generation_status == "GENERATING"
            and _context_current(db, conversation, row)
        )
        expired = (
            conversation.generation_deadline_at is not None
            and now >= conversation.generation_deadline_at
        )
        if still_valid and not expired and result.text is not None and rejection is None:
            attempt.status = "SUCCEEDED"
            attempt.validation_status = "ACCEPTED"
            attempt.error_code = None
            repository.complete_round(conversation, result.text, attempt_id, now)
            return
        if still_valid:
            # The call finished but the candidate is unusable: the fixed reply wins.
            internal = rejection or result.error_code or ("TIMEOUT" if expired else None)
            attempt.status = "FAILED" if result.error_code is not None else "SUCCEEDED"
            attempt.validation_status = "REJECTED" if rejection is not None else "NOT_APPLICABLE"
            attempt.error_code = internal
            repository.fallback_round(
                conversation,
                FALLBACK_REASONS.get(internal or "", "MODEL_OUTPUT_REJECTED"),
                attempt_id,
                now,
            )
            return
        # The round is no longer the current one (or already recovered): usage is kept,
        # the text is not, and an already-terminal or superseded round is never overwritten.
        attempt.status = "SUCCEEDED" if result.error_code is None else "FAILED"
        attempt.validation_status = "STALE"
        attempt.error_code = attempt.error_code or result.error_code
        if (
            conversation.generation_status in PENDING_STATUSES
            and conversation.active_attempt_id == attempt_id
        ):
            repository.stale_round(conversation, conversation.active_attempt_id, now)


def is_zombie_round(
    conversation: Conversation,
    now: datetime,
    grace: timedelta = timedelta(seconds=ZOMBIE_RECOVERY_GRACE_SECONDS),
) -> bool:
    """True when a pending round has outlived its deadline plus recovery grace."""
    return bool(
        conversation.generation_status in PENDING_STATUSES
        and conversation.generation_deadline_at is not None
        and now >= conversation.generation_deadline_at + grace
    )


def recover_expired_rounds(
    sessions: sessionmaker[Session],
    session_id: uuid.UUID,
    *,
    grace: timedelta = timedelta(seconds=ZOMBIE_RECOVERY_GRACE_SECONDS),
    now: datetime | None = None,
) -> int:
    """Idempotently recover expired/zombie pending rounds for one session under row lock.

    Returns the number of rounds transitioned to a terminal state.
    """
    with sessions() as db, db.begin():
        row = _lock_session(db, session_id)
        if row is None:
            return 0
        current_now = now or _utcnow()
        repository = ConversationRepository(db)
        recovered = repository.expire_pending(
            session_id,
            current_now,
            grace=grace,
            is_context_current=lambda conversation: _context_current(db, conversation, row),
        )
    if recovered:
        logger.info(
            "Recovered %d expired pending generation round(s) for session %s",
            recovered,
            session_id,
        )
    return recovered


def recover_all_expired_rounds(
    sessions: sessionmaker[Session],
    *,
    grace: timedelta = timedelta(seconds=ZOMBIE_RECOVERY_GRACE_SECONDS),
    now: datetime | None = None,
    limit: int = 100,
) -> int:
    """Sweep and recover zombie pending rounds across sessions, locking one session at a time."""
    current_now = now or _utcnow()
    with sessions() as db:
        session_ids = ConversationRepository(db).sessions_with_expired_pending(
            current_now, grace=grace, limit=limit
        )
    total = 0
    for session_id in session_ids:
        total += recover_expired_rounds(sessions, session_id, grace=grace, now=current_now)
    return total


class ZombieRoundReaper:
    """Periodic background sweep for orphaned pending rounds left by crashes/restarts."""

    def __init__(
        self,
        sessions: sessionmaker[Session],
        *,
        interval_seconds: float = ZOMBIE_REAPER_INTERVAL_SECONDS,
        grace_seconds: float = ZOMBIE_RECOVERY_GRACE_SECONDS,
    ):
        self._sessions = sessions
        self._interval = max(0.05, interval_seconds)
        self._grace = timedelta(seconds=max(0.0, grace_seconds))
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None

    def start(self) -> None:
        if self._thread is not None and self._thread.is_alive():
            return
        self._stop.clear()
        self._thread = threading.Thread(target=self._run, name="llm-zombie-reaper", daemon=True)
        self._thread.start()

    def stop(self, timeout: float = 2.0) -> None:
        self._stop.set()
        thread = self._thread
        if thread is not None and thread.is_alive():
            thread.join(timeout=max(0.0, timeout))
        self._thread = None

    def _run(self) -> None:
        while not self._stop.wait(self._interval):
            try:
                recover_all_expired_rounds(self._sessions, grace=self._grace)
            except Exception:  # noqa: BLE001 - background reaper must never crash the process
                logger.warning("Zombie round reaper sweep failed", exc_info=True)


def retry_allowed(
    repository: ConversationRepository,
    conversation: Conversation,
    state: GameState | None,
    is_current: bool,
    now: datetime,
) -> bool:
    """Whether the player may explicitly retry this round (spec 6.5): a retryable fallback,
    attempts left, the supplier's cooldown over, and the game still where the round began."""
    if conversation.generation_status != "FALLBACK":
        return False
    attempts = repository.conversation_attempts(conversation)
    if len(attempts) >= MAX_ATTEMPTS:
        return False
    latest = attempts[-1] if attempts else None
    reason = conversation.fallback_reason
    retryable = reason in RETRYABLE_REASONS or (
        reason == "MODEL_OUTPUT_REJECTED"
        and latest is not None
        and latest.error_code in RETRYABLE_INTERNAL
    )
    if not retryable or state is None or not is_current:
        return False
    if state.phase != Phase.INTERROGATION or state.active_npc_id != conversation.character_id:
        return False
    if state.version != conversation.source_state_version:
        return False
    retry_after = (latest.usage_json or {}).get("retry_after_seconds") if latest else None
    if retry_after and latest is not None and latest.finished_at is not None:
        if now < latest.finished_at + timedelta(seconds=retry_after):
            return False
    return True
