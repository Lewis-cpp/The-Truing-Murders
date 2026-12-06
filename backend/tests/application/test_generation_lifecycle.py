"""Unit tests for generation lifecycle helpers: dispatcher, gateway guards, and zombie checks."""

import threading
import time
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace

import pytest
from support.fakes import FakeGateway

from backend.application.generation import (
    ZOMBIE_RECOVERY_GRACE_SECONDS,
    ThreadDispatcher,
    close_gateway,
    gateway_budget_available,
    is_zombie_round,
)

pytestmark = pytest.mark.unit


def test_thread_dispatcher_waits_for_short_tasks_and_rejects_after_shutdown():
    dispatcher = ThreadDispatcher(max_workers=2)
    finished = threading.Event()
    late_ran = threading.Event()

    def short_task() -> None:
        time.sleep(0.08)
        finished.set()

    dispatcher.submit(short_task)
    assert dispatcher.shutdown(wait=True, timeout=1.0, cancel_futures=True) is True
    assert finished.is_set()
    assert dispatcher.pending_count() == 0

    dispatcher.submit(late_ran.set)
    time.sleep(0.05)
    assert not late_ran.is_set()


def test_thread_dispatcher_cancels_queued_and_settles_after_on_timeout():
    dispatcher = ThreadDispatcher(max_workers=1)
    started = threading.Event()
    aborted = threading.Event()
    settled = threading.Event()
    queued_ran = threading.Event()
    events: list[str] = []

    def hung_http_then_settle() -> None:
        started.set()
        aborted.wait(timeout=5.0)
        time.sleep(0.05)
        events.append("settled")
        settled.set()

    def trigger_abort() -> None:
        events.append("on_timeout")
        aborted.set()

    dispatcher.submit(hung_http_then_settle)
    assert started.wait(timeout=1.0)
    dispatcher.submit(queued_ran.set)

    completed = dispatcher.shutdown(
        wait=True,
        timeout=0.05,
        cancel_futures=True,
        on_timeout=trigger_abort,
        settle_timeout=1.0,
    )
    assert completed is True
    assert settled.is_set()
    assert events == ["on_timeout", "settled"]
    assert not queued_ran.is_set()


def test_thread_dispatcher_shutdown_is_bounded_when_task_ignores_abort():
    dispatcher = ThreadDispatcher(max_workers=1)
    started = threading.Event()
    release = threading.Event()

    def stubborn() -> None:
        started.set()
        release.wait(timeout=5.0)

    try:
        dispatcher.submit(stubborn)
        assert started.wait(timeout=1.0)
        begin = time.monotonic()
        completed = dispatcher.shutdown(
            wait=True,
            timeout=0.05,
            cancel_futures=True,
            on_timeout=lambda: None,
            settle_timeout=0.05,
        )
        elapsed = time.monotonic() - begin
        assert completed is False
        assert elapsed < 1.0
    finally:
        release.set()


def test_close_gateway_and_budget_helpers_handle_none_fakes_and_errors():
    close_gateway(None)
    close_gateway(FakeGateway())

    closed = []

    class Closable:
        def close(self) -> None:
            closed.append(True)

        def is_budget_available(self) -> bool:
            return False

    class FailingClose:
        def close(self) -> None:
            raise RuntimeError("boom")

    closable = Closable()
    close_gateway(closable)
    assert closed == [True]
    close_gateway(FailingClose())

    assert gateway_budget_available(None) is True
    assert gateway_budget_available(FakeGateway()) is True
    assert gateway_budget_available(closable) is False


@pytest.mark.parametrize("status", ["PREPARING", "GENERATING"])
def test_is_zombie_round_respects_grace_period(status: str):
    now = datetime.now(UTC)
    grace = timedelta(seconds=ZOMBIE_RECOVERY_GRACE_SECONDS)

    fresh = SimpleNamespace(
        generation_status=status,
        generation_deadline_at=now + timedelta(seconds=5),
    )
    within_grace = SimpleNamespace(
        generation_status=status,
        generation_deadline_at=now - timedelta(seconds=0.5),
    )
    past_grace = SimpleNamespace(
        generation_status=status,
        generation_deadline_at=now - grace - timedelta(seconds=0.1),
    )

    assert is_zombie_round(fresh, now, grace) is False  # type: ignore[arg-type]
    assert is_zombie_round(within_grace, now, grace) is False  # type: ignore[arg-type]
    assert is_zombie_round(past_grace, now, grace) is True  # type: ignore[arg-type]


@pytest.mark.parametrize("status", ["COMPLETED", "FALLBACK", "STALE"])
def test_terminal_rounds_are_never_zombies(status: str):
    now = datetime.now(UTC)
    terminal = SimpleNamespace(
        generation_status=status,
        generation_deadline_at=now - timedelta(minutes=5),
    )
    assert is_zombie_round(terminal, now) is False  # type: ignore[arg-type]
