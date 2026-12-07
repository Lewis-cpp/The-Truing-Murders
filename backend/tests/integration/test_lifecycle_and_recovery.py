"""Integration tests for GameSession row locks, graceful shutdown, and zombie round recovery."""

import json
import threading
import time
import uuid
from datetime import UTC, datetime, timedelta

import httpx2
import pytest
from conftest import ORIGIN, make_client
from fastapi.testclient import TestClient
from player import Player, error_code
from sqlalchemy import text
from support.fakes import LLM_ENV, FakeGateway, ManualDispatcher, failed, install, ok

import backend.main as main_module
from backend.application.catalog import CaseCatalog
from backend.application.generation import (
    GenerationConfig,
    ThreadDispatcher,
    ZombieRoundReaper,
    _build_plan,
    _mark_dispatched,
    _reserve,
    _settle,
    recover_all_expired_rounds,
)
from backend.config import Settings
from backend.infrastructure.database.models import Conversation
from backend.infrastructure.llm_client import LLMGateway

pytestmark = [pytest.mark.integration, pytest.mark.agent]

DENIAL = "停电时我一直在休息区，没有去过档案室。"


def _start_interrogation(client, gateway, dispatcher=None, npc_id="NPC01"):
    active_dispatcher = install(client, gateway, dispatcher)
    player = Player(client)
    player.start()
    player.investigate_all()
    assert player.talk(npc_id).status_code == 201
    return player, active_dispatcher


def _backdate_deadline(db, conversation_id: str, seconds_ago: float) -> None:
    target = datetime.now(UTC) - timedelta(seconds=seconds_ago)
    with db.begin() as session:
        session.execute(
            text(
                "UPDATE conversation SET generation_deadline_at = :deadline"
                " WHERE conversation_id = :cid"
            ),
            {"deadline": target, "cid": uuid.UUID(conversation_id)},
        )


def _fetch_attempts(db, conversation_id: str) -> list[dict]:
    with db() as session:
        return [
            dict(row._mapping)
            for row in session.execute(
                text(
                    "SELECT attempt_id, attempt_no, status, usage_status, validation_status,"
                    " error_code, input_tokens, output_tokens, finished_at"
                    " FROM llm_attempt WHERE conversation_id = :cid ORDER BY attempt_no"
                ),
                {"cid": uuid.UUID(conversation_id)},
            )
        ]


def _load_plan(db, conversation_id: uuid.UUID):
    catalog = CaseCatalog()
    with db() as session:
        conversation = session.get_one(Conversation, conversation_id)
        return catalog, _build_plan(session, catalog, conversation)


# 1. Row locks in _reserve() and _settle()


def test_reserve_blocks_on_game_session_row_lock(db, migrated_url, monkeypatch):
    for key, value in LLM_ENV.items():
        monkeypatch.setenv(key, value)
    with make_client(monkeypatch, migrated_url) as client:
        player, _dispatcher = _start_interrogation(client, FakeGateway(ok("嗯。")))
        cid = uuid.UUID(player.chat("停电时你在哪里？").json()["data"]["conversation_id"])
        session_id = uuid.UUID(player.session_id)
        _catalog, plan = _load_plan(db, cid)
        config = client.app.state.llm_config
        with db() as session:
            action_id = session.execute(
                text("SELECT action_id FROM conversation WHERE conversation_id = :cid"),
                {"cid": cid},
            ).scalar_one()

        lock_acquired = threading.Event()
        release_lock = threading.Event()
        reserve_done = threading.Event()
        result_holder: list[object] = []

        def hold_session_lock() -> None:
            with db.begin() as locker:
                locker.execute(
                    text("SELECT session_id FROM game_session WHERE session_id = :sid FOR UPDATE"),
                    {"sid": session_id},
                )
                lock_acquired.set()
                release_lock.wait(timeout=5.0)

        def run_reserve() -> None:
            result_holder.append(_reserve(db, cid, plan, action_id, config))
            reserve_done.set()

        locker_thread = threading.Thread(target=hold_session_lock)
        locker_thread.start()
        assert lock_acquired.wait(timeout=2.0)

        reserve_thread = threading.Thread(target=run_reserve)
        reserve_thread.start()
        try:
            # While GameSession FOR UPDATE is held, _reserve MUST block waiting for it.
            assert not reserve_done.wait(timeout=0.15)
        finally:
            release_lock.set()
            locker_thread.join(timeout=5.0)
            reserve_thread.join(timeout=5.0)

        assert reserve_done.is_set()
        assert result_holder[0] is not None
        view = player.get(f"/conversations/{cid}").json()["data"]
        assert view["generation_status"] == "GENERATING"


def test_settle_blocks_on_game_session_row_lock(db, migrated_url, monkeypatch):
    for key, value in LLM_ENV.items():
        monkeypatch.setenv(key, value)
    with make_client(monkeypatch, migrated_url) as client:
        player, _dispatcher = _start_interrogation(client, FakeGateway(ok("嗯。")))
        cid = uuid.UUID(player.chat("停电时你在哪里？").json()["data"]["conversation_id"])
        session_id = uuid.UUID(player.session_id)
        catalog, plan = _load_plan(db, cid)
        config = client.app.state.llm_config
        with db() as session:
            action_id = session.execute(
                text("SELECT action_id FROM conversation WHERE conversation_id = :cid"),
                {"cid": cid},
            ).scalar_one()
        reservation = _reserve(db, cid, plan, action_id, config)
        assert reservation is not None
        attempt_id, _ = reservation
        assert _mark_dispatched(db, attempt_id) is True

        lock_acquired = threading.Event()
        release_lock = threading.Event()
        settle_done = threading.Event()

        def hold_session_lock() -> None:
            with db.begin() as locker:
                locker.execute(
                    text("SELECT session_id FROM game_session WHERE session_id = :sid FOR UPDATE"),
                    {"sid": session_id},
                )
                lock_acquired.set()
                release_lock.wait(timeout=5.0)

        def run_settle() -> None:
            _settle(db, catalog, cid, attempt_id, plan, ok("我需要核对一下。"))
            settle_done.set()

        locker_thread = threading.Thread(target=hold_session_lock)
        locker_thread.start()
        assert lock_acquired.wait(timeout=2.0)

        settle_thread = threading.Thread(target=run_settle)
        settle_thread.start()
        try:
            # While GameSession FOR UPDATE is held, _settle MUST block waiting for it.
            assert not settle_done.wait(timeout=0.15)
        finally:
            release_lock.set()
            locker_thread.join(timeout=5.0)
            settle_thread.join(timeout=5.0)

        assert settle_done.is_set()
        view = player.get(f"/conversations/{cid}").json()["data"]
        assert view["generation_status"] == "COMPLETED"
        assert view["messages"][1]["content"] == "我需要核对一下。"


def test_concurrent_reserve_calls_serialize_under_row_lock(db, migrated_url, monkeypatch):
    for key, value in LLM_ENV.items():
        monkeypatch.setenv(key, value)
    with make_client(monkeypatch, migrated_url) as client:
        player, _dispatcher = _start_interrogation(client, FakeGateway(ok("嗯。")))
        cid = uuid.UUID(player.chat("停电时你在哪里？").json()["data"]["conversation_id"])
        _catalog, plan = _load_plan(db, cid)
        config = client.app.state.llm_config
        with db() as session:
            action_id = session.execute(
                text("SELECT action_id FROM conversation WHERE conversation_id = :cid"),
                {"cid": cid},
            ).scalar_one()

        barrier = threading.Barrier(2)
        results: list[object] = [None, None]
        errors: list[BaseException] = []

        def worker(index: int) -> None:
            try:
                barrier.wait()
                results[index] = _reserve(db, cid, plan, action_id, config)
            except BaseException as exc:  # noqa: BLE001
                errors.append(exc)

        threads = [threading.Thread(target=worker, args=(idx,)) for idx in range(2)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join(timeout=5.0)

        assert errors == []
        winners = [res for res in results if res is not None]
        assert len(winners) == 1
        assert len(_fetch_attempts(db, str(cid))) == 1


# 2. Graceful shutdown ordering in main.py


def test_lifespan_shutdown_waits_for_short_task_and_closes_gateway_before_engine_dispose(
    db, migrated_url, monkeypatch
):
    for key, value in LLM_ENV.items():
        monkeypatch.setenv(key, value)
    events: list[str] = []
    entered = threading.Event()

    class ShortTaskGateway:
        def generate(self, call):
            entered.set()
            time.sleep(0.15)
            events.append("gateway.generate_done")
            return ok("我在休息区核对清单。")

        def close(self) -> None:
            events.append("gateway.close")

    with make_client(monkeypatch, migrated_url) as client:
        gateway = ShortTaskGateway()
        dispatcher = ThreadDispatcher(max_workers=2)
        client.app.state.llm_gateway = gateway
        client.app.state.generation_dispatcher = dispatcher

        original_dispose = client.app.state.engine.dispose

        def tracked_dispose() -> None:
            events.append("engine.dispose")
            original_dispose()

        client.app.state.engine.dispose = tracked_dispose

        player = Player(client)
        player.start()
        player.investigate_all()
        player.talk("NPC01")
        conversation_id = player.chat("你在哪里？").json()["data"]["conversation_id"]
        assert entered.wait(timeout=2.0)
        # Exit the TestClient lifespan WHILE the short generation task is still in-flight!

    # The short task must finish and settle BEFORE gateway.close() and engine.dispose().
    assert events == ["gateway.generate_done", "gateway.close", "engine.dispose"]
    with db() as session:
        row = session.execute(
            text(
                "SELECT generation_status, fallback_reason FROM conversation"
                " WHERE conversation_id = :cid"
            ),
            {"cid": uuid.UUID(conversation_id)},
        ).one()
        assert (row.generation_status, row.fallback_reason) == ("COMPLETED", None)


def test_lifespan_shutdown_closes_hung_gateway_and_allows_settle_before_engine_dispose(
    db, migrated_url, monkeypatch
):
    for key, value in LLM_ENV.items():
        monkeypatch.setenv(key, value)
    monkeypatch.setattr(main_module, "SHUTDOWN_WAIT_SECONDS", 0.08)
    monkeypatch.setattr(main_module, "SHUTDOWN_SETTLE_SECONDS", 1.5)

    events: list[str] = []
    in_http_call = threading.Event()
    closed_signal = threading.Event()

    class HungGateway:
        def generate(self, call):
            in_http_call.set()
            closed_signal.wait(timeout=5.0)
            events.append("gateway.generate_aborted")
            return failed("UNAVAILABLE", sent=False)

        def close(self) -> None:
            events.append("gateway.close")
            closed_signal.set()

    begin = 0.0
    with make_client(monkeypatch, migrated_url) as client:
        client.app.state.llm_gateway = HungGateway()
        client.app.state.generation_dispatcher = ThreadDispatcher(max_workers=2)
        original_dispose = client.app.state.engine.dispose

        def tracked_dispose() -> None:
            events.append("engine.dispose")
            original_dispose()

        client.app.state.engine.dispose = tracked_dispose

        player = Player(client)
        player.start()
        player.investigate_all()
        player.talk("NPC01")
        conversation_id = player.chat("停电时你在哪里？").json()["data"]["conversation_id"]
        assert in_http_call.wait(timeout=2.0)
        begin = time.monotonic()

    elapsed = time.monotonic() - begin
    # Bounded shutdown: did not hang for the 5s wait; closed gateway before engine.dispose().
    assert elapsed < 2.0
    assert events.index("gateway.close") < events.index("engine.dispose")
    assert events.index("gateway.generate_aborted") < events.index("engine.dispose")
    with db() as session:
        row = session.execute(
            text(
                "SELECT generation_status, fallback_reason FROM conversation"
                " WHERE conversation_id = :cid"
            ),
            {"cid": uuid.UUID(conversation_id)},
        ).one()
        assert (row.generation_status, row.fallback_reason) == ("FALLBACK", "MODEL_UNAVAILABLE")


def test_lifespan_shutdown_handles_none_gateway_fake_gateway_and_nested_lifespan(
    db, migrated_url, monkeypatch
):
    # Case 1: LLM disabled (llm_gateway is None)
    with make_client(monkeypatch, migrated_url) as client:
        assert client.app.state.llm_gateway is None
        assert client.get("/api/v1/health").status_code == 200

    # Case 2: FakeGateway without close() + nested TestClient lifespan
    for key, value in LLM_ENV.items():
        monkeypatch.setenv(key, value)
    close_calls = 0

    class TrackingGateway:
        def generate(self, call):
            return ok("嗯。")

        def close(self) -> None:
            nonlocal close_calls
            close_calls += 1

    with make_client(monkeypatch, migrated_url) as outer:
        outer.app.state.llm_gateway = TrackingGateway()
        with TestClient(outer.app, base_url=ORIGIN, headers={"Origin": ORIGIN}) as inner:
            assert inner.get("/api/v1/health").status_code == 200
        # Inner exit must NOT close outer gateway or dispose engine.
        assert close_calls == 0
        assert outer.get("/api/v1/ready").status_code == 200
        # Swap to FakeGateway (no close method) before outer exit too.
        outer.app.state.llm_gateway = FakeGateway(ok("嗯。"))

    # Outer exit completed cleanly without error.
    assert close_calls == 0


# 3. Zombie round recovery on polling and background reaper


def test_polling_recovers_zombie_preparing_round_idempotently(db, migrated_url, monkeypatch):
    for key, value in LLM_ENV.items():
        monkeypatch.setenv(key, value)
    with make_client(monkeypatch, migrated_url) as client:
        player, dispatcher = _start_interrogation(client, FakeGateway(ok("嗯。")))
        cid = player.chat("没人处理的僵尸轮次").json()["data"]["conversation_id"]
        dispatcher.tasks.clear()  # simulate lost worker / crash before _reserve

        # Within grace period (0.5s past deadline): still PREPARING with deadline_exceeded=True.
        _backdate_deadline(db, cid, seconds_ago=0.5)
        within = player.get(f"/conversations/{cid}").json()["data"]
        assert within["generation_status"] == "PREPARING"
        assert within["deadline_exceeded"] is True

        # Past deadline + grace (10s past deadline): polling recovers immediately to FALLBACK.
        _backdate_deadline(db, cid, seconds_ago=10.0)
        recovered = player.get(f"/conversations/{cid}").json()["data"]
        assert (recovered["generation_status"], recovered["fallback_reason"]) == (
            "FALLBACK",
            "GENERATION_INTERRUPTED",
        )
        assert recovered["deadline_exceeded"] is False
        assert recovered["can_retry_reply"] is False
        assert (recovered["messages"][1]["origin"], recovered["messages"][1]["content"]) == (
            "FIXED",
            DENIAL,
        )
        assert player.load()["pending_conversations"] == []

        # Re-polling is completely idempotent and creates no extra messages or attempts.
        again = player.get(f"/conversations/{cid}").json()["data"]
        assert again == recovered
        assert _fetch_attempts(db, cid) == []


def test_polling_recovers_zombie_generating_round_and_blocks_late_worker_overwrite(
    db, migrated_url, monkeypatch
):
    for key, value in LLM_ENV.items():
        monkeypatch.setenv(key, value)
    with make_client(monkeypatch, migrated_url) as client:
        player, _dispatcher = _start_interrogation(client, FakeGateway(ok("嗯。")))
        cid_str = player.chat("发出去后卡死的轮次").json()["data"]["conversation_id"]
        cid = uuid.UUID(cid_str)
        catalog, plan = _load_plan(db, cid)
        config = client.app.state.llm_config
        with db() as session:
            action_id = session.execute(
                text("SELECT action_id FROM conversation WHERE conversation_id = :cid"),
                {"cid": cid},
            ).scalar_one()

        reservation = _reserve(db, cid, plan, action_id, config)
        assert reservation is not None
        attempt_id, _ = reservation
        assert _mark_dispatched(db, attempt_id) is True

        # Expire past deadline + grace while attempt is DISPATCHING.
        _backdate_deadline(db, cid_str, seconds_ago=10.0)
        recovered = player.get(f"/conversations/{cid_str}").json()["data"]
        assert (recovered["generation_status"], recovered["fallback_reason"]) == (
            "FALLBACK",
            "GENERATION_INTERRUPTED",
        )
        assert (recovered["messages"][1]["origin"], recovered["messages"][1]["content"]) == (
            "FIXED",
            DENIAL,
        )
        [attempt_before] = _fetch_attempts(db, cid_str)
        assert (attempt_before["status"], attempt_before["usage_status"]) == ("UNKNOWN", "UNKNOWN")
        assert attempt_before["finished_at"] is not None

        # A late worker finishes and calls _settle(): it MUST NOT overwrite the recovered round.
        _settle(
            db,
            catalog,
            cid,
            attempt_id,
            plan,
            ok("迟到的模型回复，绝不能覆盖已恢复轮次。", input_tokens=321, output_tokens=19),
        )
        after = player.get(f"/conversations/{cid_str}").json()["data"]
        assert (after["generation_status"], after["fallback_reason"]) == (
            "FALLBACK",
            "GENERATION_INTERRUPTED",
        )
        assert (after["messages"][1]["origin"], after["messages"][1]["content"]) == (
            "FIXED",
            DENIAL,
        )
        assert "迟到的模型回复" not in json.dumps(after, ensure_ascii=False)

        # Late worker's real usage is settled on the attempt with STALE validation.
        [attempt_after] = _fetch_attempts(db, cid_str)
        assert (attempt_after["usage_status"], attempt_after["validation_status"]) == (
            "KNOWN",
            "STALE",
        )
        assert (attempt_after["input_tokens"], attempt_after["output_tokens"]) == (321, 19)


def test_conversation_page_and_session_views_recover_zombie_rounds_on_refresh(
    db, migrated_url, monkeypatch
):
    for key, value in LLM_ENV.items():
        monkeypatch.setenv(key, value)
    with make_client(monkeypatch, migrated_url) as client:
        player, dispatcher = _start_interrogation(client, FakeGateway(ok("嗯。")))
        cid1 = player.chat("刷新列表前卡住的轮次").json()["data"]["conversation_id"]
        dispatcher.tasks.clear()
        _backdate_deadline(db, cid1, seconds_ago=10.0)

        page = player.get("/npcs/NPC01/conversations").json()["data"]["items"]
        assert page[0]["conversation_id"] == cid1
        assert (page[0]["generation_status"], page[0]["fallback_reason"]) == (
            "FALLBACK",
            "GENERATION_INTERRUPTED",
        )
        assert page[0]["messages"][1]["content"] == DENIAL

        # Also verify GET /sessions/current recovers a zombie round.
        cid2 = player.chat("重进页面前卡住的轮次").json()["data"]["conversation_id"]
        dispatcher.tasks.clear()
        _backdate_deadline(db, cid2, seconds_ago=10.0)

        current = client.get("/api/v1/sessions/current").json()
        assert current["session"]["pending_conversations"] == []
        round2 = player.get(f"/conversations/{cid2}").json()["data"]
        assert (round2["generation_status"], round2["fallback_reason"]) == (
            "FALLBACK",
            "GENERATION_INTERRUPTED",
        )


def test_concurrent_pollers_recover_zombie_round_cleanly(db, migrated_url, monkeypatch):
    for key, value in LLM_ENV.items():
        monkeypatch.setenv(key, value)
    with make_client(monkeypatch, migrated_url) as client:
        player, dispatcher = _start_interrogation(client, FakeGateway(ok("嗯。")))
        cid = player.chat("并发轮询恢复测试").json()["data"]["conversation_id"]
        dispatcher.tasks.clear()
        _backdate_deadline(db, cid, seconds_ago=10.0)

        service = client.app.state.service
        with db() as session:
            visitor_id = session.execute(text("SELECT visitor_id FROM visitor")).scalar_one()
        session_id = uuid.UUID(player.session_id)
        conv_uuid = uuid.UUID(cid)

        barrier = threading.Barrier(4)
        responses: list[dict | None] = [None] * 4
        errors: list[BaseException] = []

        def poll(index: int) -> None:
            try:
                barrier.wait()
                responses[index] = service.conversation_detail(visitor_id, session_id, conv_uuid)
            except BaseException as exc:  # noqa: BLE001
                errors.append(exc)

        threads = [threading.Thread(target=poll, args=(i,)) for i in range(4)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join(timeout=5.0)

        assert errors == []
        for resp in responses:
            assert resp is not None
            assert (
                resp["data"]["generation_status"],
                resp["data"]["fallback_reason"],
            ) == ("FALLBACK", "GENERATION_INTERRUPTED")
            assert len(resp["data"]["messages"]) == 2


def test_recover_all_expired_rounds_and_zombie_reaper(db, migrated_url, monkeypatch):
    for key, value in LLM_ENV.items():
        monkeypatch.setenv(key, value)
    with make_client(monkeypatch, migrated_url) as client:
        player, dispatcher = _start_interrogation(client, FakeGateway(ok("嗯。")))
        cid = player.chat("后台清理测试").json()["data"]["conversation_id"]
        dispatcher.tasks.clear()
        _backdate_deadline(db, cid, seconds_ago=10.0)

        assert recover_all_expired_rounds(db) == 1
        assert recover_all_expired_rounds(db) == 0
        view = player.get(f"/conversations/{cid}").json()["data"]
        assert (view["generation_status"], view["fallback_reason"]) == (
            "FALLBACK",
            "GENERATION_INTERRUPTED",
        )

        # Verify background reaper recovers orphaned rounds automatically and stops cleanly.
        cid2 = player.chat("定时清理测试").json()["data"]["conversation_id"]
        dispatcher.tasks.clear()
        _backdate_deadline(db, cid2, seconds_ago=10.0)
        reaper = ZombieRoundReaper(db, interval_seconds=0.05, grace_seconds=3.0)
        reaper.start()
        try:
            deadline = time.monotonic() + 2.0
            while time.monotonic() < deadline:
                with db() as session:
                    status = session.execute(
                        text(
                            "SELECT generation_status FROM conversation WHERE conversation_id = :c"
                        ),
                        {"c": uuid.UUID(cid2)},
                    ).scalar_one()
                if status == "FALLBACK":
                    break
                time.sleep(0.05)
            assert status == "FALLBACK"
        finally:
            reaper.stop(timeout=2.0)


# 4. Integration with @security-quota global LLM budget exhaustion & LLMGateway.close()


def test_global_budget_exhausted_from_gateway_settles_cleanly_without_retry(
    db, migrated_url, monkeypatch
):
    for key, value in LLM_ENV.items():
        monkeypatch.setenv(key, value)
    with make_client(monkeypatch, migrated_url) as client:
        gateway = FakeGateway(failed("GENERATION_BUDGET_EXHAUSTED", sent=False))
        player, dispatcher = _start_interrogation(client, gateway)
        cid = player.chat("全局额度耗尽测试").json()["data"]["conversation_id"]
        assert dispatcher.run_all() == 1

        view = player.get(f"/conversations/{cid}").json()["data"]
        assert (view["generation_status"], view["fallback_reason"]) == (
            "FALLBACK",
            "GENERATION_BUDGET_EXHAUSTED",
        )
        assert view["can_retry_reply"] is False
        assert (view["messages"][1]["origin"], view["messages"][1]["content"]) == ("FIXED", DENIAL)
        [attempt] = _fetch_attempts(db, cid)
        assert (attempt["status"], attempt["usage_status"], attempt["error_code"]) == (
            "FAILED",
            "NOT_SENT",
            "GENERATION_BUDGET_EXHAUSTED",
        )
        retry = player.write("POST", player.path(f"/conversations/{cid}/reply-retries"), {})
        assert (retry.status_code, error_code(retry)) == (409, "REPLY_RETRY_NOT_ALLOWED")


def test_real_llm_gateway_global_limit_and_close_on_lifespan_teardown(
    db, migrated_url, monkeypatch
):
    LLMGateway.reset_global_quota()
    for key, value in {**LLM_ENV, "LLM_GLOBAL_CALL_LIMIT": "1"}.items():
        monkeypatch.setenv(key, value)
    upstream_hits = 0

    def handler(_request: httpx2.Request) -> httpx2.Response:
        nonlocal upstream_hits
        upstream_hits += 1
        return httpx2.Response(
            200,
            json={
                "id": "chatcmpl-test",
                "model": "fake-model",
                "choices": [
                    {
                        "message": {"content": json.dumps({"text": "我当时确实在休息区。"})},
                        "finish_reason": "stop",
                    }
                ],
                "usage": {"prompt_tokens": 120, "completion_tokens": 12},
            },
        )

    real_gateway: LLMGateway | None = None
    try:
        with make_client(monkeypatch, migrated_url) as client:
            settings = Settings()
            real_gateway = LLMGateway(settings, transport=httpx2.MockTransport(handler))
            dispatcher = ManualDispatcher()
            client.app.state.llm_gateway = real_gateway
            client.app.state.generation_dispatcher = dispatcher
            client.app.state.llm_config = GenerationConfig.from_settings(settings)

            player = Player(client)
            player.start()
            player.investigate_all()
            player.talk("NPC01")

            first_cid = player.chat("第一个问题").json()["data"]["conversation_id"]
            assert dispatcher.run_all() == 1
            first = player.get(f"/conversations/{first_cid}").json()["data"]
            assert first["generation_status"] == "COMPLETED"
            assert upstream_hits == 1
            assert player.load()["session"]["generation_available"] is False

            # Second question sees global budget exhausted and falls back without hitting upstream.
            second = player.chat("第二个问题").json()["conversation"]
            assert (second["generation_status"], second["fallback_reason"]) == (
                "FALLBACK",
                "GENERATION_BUDGET_EXHAUSTED",
            )
            assert second["can_retry_reply"] is False
            assert dispatcher.tasks == []
            assert upstream_hits == 1
            assert real_gateway.is_closed is False

        # Lifespan exit must have closed the real LLMGateway cleanly.
        assert real_gateway is not None
        assert real_gateway.is_closed is True
    finally:
        LLMGateway.reset_global_quota()
