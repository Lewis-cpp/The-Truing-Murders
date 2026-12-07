"""Unit tests for process-level LLM quota/kill switch, LLMGateway.close(), and Nginx hardening."""

from __future__ import annotations

import re
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import httpx2
import pytest
from pydantic import ValidationError

from backend.api.routes import sessions as sessions_routes
from backend.api.routes import visitors as visitors_routes
from backend.config import Settings
from backend.infrastructure.llm_client import LLMCall, LLMGateway

pytestmark = [pytest.mark.unit]

BACKEND_ROOT = Path(__file__).resolve().parents[2]
NGINX_CONF = BACKEND_ROOT / "deploy/nginx.conf"
DEPLOY_COMPOSE = BACKEND_ROOT / "deploy/compose.yaml"

MESSAGES = (
    {"role": "system", "content": "你扮演沈砚。"},
    {"role": "user", "content": "停电时你在哪里？"},
)


@pytest.fixture(autouse=True)
def reset_global_llm_quota():
    LLMGateway.reset_global_quota()
    try:
        yield
    finally:
        LLMGateway.reset_global_quota()


def _make_settings(monkeypatch, **overrides: str) -> Settings:
    env = {
        "DATABASE_URL": "postgresql://u:p@127.0.0.1:1/x_test",
        "LLM_ENABLED": "true",
        "LLM_BASE_URL": "http://llm.invalid/v1",
        "LLM_MODEL": "fake-model",
        "LLM_API_KEY": "test-secret-key",
        "LLM_RESPONSE_FORMAT": "json_schema",
        "LLM_GLOBAL_CALL_LIMIT": "1000",
        "LLM_KILL_SWITCH": "false",
        **overrides,
    }
    for key, value in env.items():
        monkeypatch.setenv(key, value)
    return Settings()


def _ok_response(text: str = "我一直在休息区。") -> httpx2.Response:
    return httpx2.Response(
        200,
        json={
            "id": "chatcmpl-quota",
            "model": "fake-model",
            "choices": [
                {
                    "index": 0,
                    "finish_reason": "stop",
                    "message": {"role": "assistant", "content": f'{{"text": "{text}"}}'},
                }
            ],
            "usage": {"prompt_tokens": 50, "completion_tokens": 10},
        },
    )


def _call(seconds: float = 5.0) -> LLMCall:
    return LLMCall(messages=MESSAGES, max_output_tokens=200, deadline=time.monotonic() + seconds)


class CountingTransport(httpx2.BaseTransport):
    def __init__(self, respond=None, *, fail_on_close: bool = False):
        self._respond = respond or (lambda _req: _ok_response())
        self._fail_on_close = fail_on_close
        self._lock = threading.Lock()
        self.requests: list[httpx2.Request] = []
        self.close_calls = 0

    def handle_request(self, request: httpx2.Request) -> httpx2.Response:
        with self._lock:
            self.requests.append(request)
        return self._respond(request)

    def close(self) -> None:
        with self._lock:
            self.close_calls += 1
        if self._fail_on_close:
            raise RuntimeError("boom on close")


def test_settings_global_limit_and_kill_switch_defaults_and_validation(monkeypatch):
    monkeypatch.setenv("DATABASE_URL", "postgresql://u:p@127.0.0.1:1/x_test")
    monkeypatch.delenv("LLM_GLOBAL_CALL_LIMIT", raising=False)
    monkeypatch.delenv("LLM_KILL_SWITCH", raising=False)
    settings = Settings(_env_file=None)
    assert settings.llm_global_call_limit == 1000
    assert settings.llm_kill_switch is False

    zero_settings = _make_settings(monkeypatch, LLM_GLOBAL_CALL_LIMIT="0", LLM_KILL_SWITCH="true")
    assert zero_settings.llm_global_call_limit == 0
    assert zero_settings.llm_kill_switch is True

    with pytest.raises(ValidationError):
        _make_settings(monkeypatch, LLM_GLOBAL_CALL_LIMIT="-1")


def test_global_call_limit_blocks_after_cap_and_is_shared_process_wide(monkeypatch):
    settings = _make_settings(monkeypatch, LLM_GLOBAL_CALL_LIMIT="2")
    transport1 = CountingTransport()
    transport2 = CountingTransport()
    gw1 = LLMGateway(settings, transport=transport1)
    gw2 = LLMGateway(settings, transport=transport2)

    assert gw1.global_call_limit == 2
    assert gw1.remaining_global_calls() == 2
    assert gw1.is_budget_available() is True

    first = gw1.generate(_call())
    second = gw2.generate(_call())
    third = gw1.generate(_call())
    fourth = gw2.generate(_call())

    assert (first.text, first.error_code, first.sent) == ("我一直在休息区。", None, True)
    assert (second.text, second.error_code, second.sent) == ("我一直在休息区。", None, True)
    for blocked in (third, fourth):
        assert (blocked.text, blocked.error_code, blocked.sent, blocked.usage) == (
            None,
            "GENERATION_BUDGET_EXHAUSTED",
            False,
            None,
        )
    assert len(transport1.requests) == 1
    assert len(transport2.requests) == 1
    assert LLMGateway.global_call_count() == 2
    assert gw1.remaining_global_calls() == 0
    assert gw2.is_budget_available() is False


def test_zero_global_limit_blocks_all_calls_without_upstream_request(monkeypatch):
    settings = _make_settings(monkeypatch, LLM_GLOBAL_CALL_LIMIT="0")
    transport = CountingTransport()
    gw = LLMGateway(settings, transport=transport)

    assert gw.remaining_global_calls() == 0
    assert gw.is_budget_available() is False
    result = gw.generate(_call())
    assert (result.text, result.error_code, result.sent, result.usage) == (
        None,
        "GENERATION_BUDGET_EXHAUSTED",
        False,
        None,
    )
    assert transport.requests == []
    assert LLMGateway.global_call_count() == 0


def test_config_and_runtime_kill_switch_block_without_consuming_quota(monkeypatch):
    killed_settings = _make_settings(
        monkeypatch, LLM_GLOBAL_CALL_LIMIT="10", LLM_KILL_SWITCH="true"
    )
    killed_transport = CountingTransport()
    killed_gw = LLMGateway(killed_settings, transport=killed_transport)

    assert killed_gw.remaining_global_calls() == 0
    assert killed_gw.is_budget_available() is False
    blocked = killed_gw.generate(_call())
    assert (blocked.error_code, blocked.sent) == ("GENERATION_BUDGET_EXHAUSTED", False)
    assert killed_transport.requests == []
    assert LLMGateway.global_call_count() == 0

    normal_settings = _make_settings(
        monkeypatch, LLM_GLOBAL_CALL_LIMIT="10", LLM_KILL_SWITCH="false"
    )
    transport = CountingTransport()
    gw = LLMGateway(normal_settings, transport=transport)

    assert gw.generate(_call()).error_code is None
    assert LLMGateway.global_call_count() == 1

    LLMGateway.set_kill_switch(True)
    assert LLMGateway.is_kill_switch_enabled() is True
    assert gw.remaining_global_calls() == 0
    assert gw.is_budget_available() is False
    stopped = gw.generate(_call())
    assert (stopped.error_code, stopped.sent) == ("GENERATION_BUDGET_EXHAUSTED", False)
    assert len(transport.requests) == 1
    assert LLMGateway.global_call_count() == 1

    LLMGateway.set_kill_switch(False)
    assert LLMGateway.is_kill_switch_enabled() is False
    assert gw.remaining_global_calls() == 9
    assert gw.generate(_call()).error_code is None
    assert len(transport.requests) == 2
    assert LLMGateway.global_call_count() == 2


def test_global_call_limit_is_strictly_enforced_under_concurrency(monkeypatch):
    cap = 5
    workers = 24
    settings = _make_settings(monkeypatch, LLM_GLOBAL_CALL_LIMIT=str(cap))

    def slow_ok(_request: httpx2.Request) -> httpx2.Response:
        time.sleep(0.03)
        return _ok_response()

    transport = CountingTransport(slow_ok)
    gw = LLMGateway(settings, transport=transport)
    barrier = threading.Barrier(workers)

    def invoke(_index: int):
        barrier.wait()
        return gw.generate(_call())

    with ThreadPoolExecutor(max_workers=workers) as pool:
        results = list(pool.map(invoke, range(workers)))

    succeeded = [r for r in results if r.error_code is None]
    exhausted = [r for r in results if r.error_code == "GENERATION_BUDGET_EXHAUSTED"]
    assert len(succeeded) == cap
    assert len(exhausted) == workers - cap
    assert all(r.sent is True for r in succeeded)
    assert all(r.sent is False and r.text is None for r in exhausted)
    assert len(transport.requests) == cap
    assert LLMGateway.global_call_count() == cap
    assert gw.remaining_global_calls() == 0


def test_expired_deadline_does_not_consume_global_quota_while_upstream_error_does(monkeypatch):
    settings = _make_settings(monkeypatch, LLM_GLOBAL_CALL_LIMIT="1")

    def fail_connect(_request: httpx2.Request) -> httpx2.Response:
        raise httpx2.ConnectError("refused")

    transport = CountingTransport(fail_connect)
    gw = LLMGateway(settings, transport=transport)

    expired = gw.generate(_call(seconds=-1.0))
    assert (expired.error_code, expired.sent) == ("TIMEOUT", False)
    assert LLMGateway.global_call_count() == 0
    assert gw.remaining_global_calls() == 1

    failed = gw.generate(_call())
    assert (failed.error_code, failed.sent) == ("UNAVAILABLE", False)
    assert LLMGateway.global_call_count() == 1
    assert len(transport.requests) == 1

    blocked = gw.generate(_call())
    assert (blocked.error_code, blocked.sent) == ("GENERATION_BUDGET_EXHAUSTED", False)
    assert len(transport.requests) == 1


def test_close_is_idempotent_thread_safe_and_blocks_future_calls_without_using_quota(monkeypatch):
    settings = _make_settings(monkeypatch, LLM_GLOBAL_CALL_LIMIT="10")
    transport = CountingTransport()
    gw = LLMGateway(settings, transport=transport)

    assert gw.is_closed is False
    barrier = threading.Barrier(8)

    def close_concurrently(_index: int) -> None:
        barrier.wait()
        gw.close()

    with ThreadPoolExecutor(max_workers=8) as pool:
        list(pool.map(close_concurrently, range(8)))

    gw.close()
    assert gw.is_closed is True
    assert transport.close_calls == 1

    after = gw.generate(_call())
    assert (after.text, after.error_code, after.sent) == (None, "UNAVAILABLE", False)
    assert transport.requests == []
    assert LLMGateway.global_call_count() == 0


def test_close_swallows_transport_close_exception(monkeypatch):
    settings = _make_settings(monkeypatch)
    transport = CountingTransport(fail_on_close=True)
    gw = LLMGateway(settings, transport=transport)

    gw.close()
    gw.close()
    assert gw.is_closed is True
    assert transport.close_calls == 1


def test_nginx_conf_hardening_and_route_matching():
    compose_text = DEPLOY_COMPOSE.read_text(encoding="utf-8")
    assert "./nginx.conf:/etc/nginx/conf.d/default.conf:ro" in compose_text

    conf = NGINX_CONF.read_text(encoding="utf-8")
    assert "client_max_body_size 64k;" in conf
    assert "limit_req_status 429;" in conf
    assert "limit_req_zone $binary_remote_addr zone=visitors_limit:" in conf
    assert "limit_req_zone $write_key zone=sessions_write_limit:" in conf
    assert "limit_req_zone $binary_remote_addr zone=conversations_limit:" in conf
    assert "limit_req_zone $write_key zone=conversations_write_limit:" in conf

    # Extract regex locations and verify they match the exact FastAPI routes and nothing unrelated.
    regex_locations = re.findall(r"location\s+~\s+(\S+)\s*\{([^}]*)\}", conf, re.DOTALL)
    assert len(regex_locations) == 2

    visitors_pattern, visitors_block = regex_locations[0]
    conv_pattern, conv_block = regex_locations[1]

    visitors_re = re.compile(visitors_pattern)
    conv_re = re.compile(conv_pattern)

    assert visitors_re.search("/api/v1/visitors")
    assert visitors_re.search("/api/v1/visitors/")
    assert not visitors_re.search("/api/v1/visitors/extra")
    assert not visitors_re.search("/api/v1/sessions")
    assert "limit_req zone=visitors_limit" in visitors_block

    sid = "11111111-1111-1111-1111-111111111111"
    cid = "22222222-2222-2222-2222-222222222222"
    for path in (
        f"/api/v1/sessions/{sid}/npcs/NPC01/conversations",
        f"/api/v1/sessions/{sid}/npcs/NPC01/conversations/",
        f"/api/v1/sessions/{sid}/conversations/{cid}",
        f"/api/v1/sessions/{sid}/conversations/{cid}/",
        f"/api/v1/sessions/{sid}/conversations/{cid}/reply-retries",
        f"/api/v1/sessions/{sid}/conversations/{cid}/reply-retries/",
    ):
        assert conv_re.search(path), f"expected conversation rate-limit location to match {path}"

    for non_conv_path in (
        "/api/v1/health",
        "/api/v1/ready",
        "/api/v1/cases",
        "/api/v1/sessions",
        f"/api/v1/sessions/{sid}/scenes",
        f"/api/v1/sessions/{sid}/npcs/NPC01",
        "/assets/app.js",
    ):
        assert not conv_re.search(non_conv_path), f"unexpected match on {non_conv_path}"

    # Verify dynamically against every registered FastAPI route in visitors.py and sessions.py.
    sample_params = {
        "session_id": sid,
        "conversation_id": cid,
        "npc_id": "NPC01",
        "scene_id": "S01",
        "evidence_id": "E01",
        "request_id": "33333333-3333-3333-3333-333333333333",
    }
    matched_visitors = 0
    matched_conversations = 0
    for route in (*visitors_routes.router.routes, *sessions_routes.router.routes):
        concrete = route.path.format(**sample_params)
        if route.path == "/api/v1/visitors":
            assert visitors_re.search(concrete), f"visitors regex missed {concrete}"
            matched_visitors += 1
        elif "/conversations" in route.path or "/evidence-presentations" in route.path:
            assert conv_re.search(concrete), f"conversations regex missed {concrete}"
            matched_conversations += 1
        else:
            assert not visitors_re.search(concrete), f"visitors regex over-matched {concrete}"
            assert not conv_re.search(concrete), f"conversations regex over-matched {concrete}"
    assert matched_visitors == 1
    assert matched_conversations == 5

    assert "limit_req zone=conversations_limit" in conv_block
    assert "limit_req zone=conversations_write_limit" in conv_block

    # Every API location preserves proxy_pass, headers, and proxy_buffering off.
    api_prefix_match = re.search(r"location\s+/api/v1/\s*\{([^}]*)\}", conf, re.DOTALL)
    assert api_prefix_match is not None
    for block in (visitors_block, conv_block, api_prefix_match.group(1)):
        assert "proxy_pass http://api:8000;" in block
        assert "proxy_http_version 1.1;" in block
        assert "proxy_set_header Host $host;" in block
        assert "proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;" in block
        assert "proxy_set_header X-Forwarded-Proto $scheme;" in block
        assert "proxy_buffering off;" in block
