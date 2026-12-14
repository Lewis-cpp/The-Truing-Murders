"""Replay the interview against the HTTP adapter with no database or external calls."""

import uuid
from dataclasses import replace
from types import SimpleNamespace

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from backend.api.errors import install_error_handlers
from backend.api.routes import night_ask
from backend.application.errors import ApiProblem
from backend.application.generation import GenerationConfig
from backend.application.night_ask import NightInterviews
from backend.infrastructure.llm_client import GatewayResult

pytestmark = [pytest.mark.api, pytest.mark.unit]
ORIGIN = "http://127.0.0.1:5173"
FALLBACK = {"action": None, "text": None, "ai": False}
VISITOR = uuid.uuid4()
STAGE_THREE = [
    "books",
    "sum",
    "diff",
    "checksale",
    "money",
    "split",
    "packet",
    "chat",
    "topic",
    "pressure",
    "first",
    "break",
]


class Visitor:
    def authenticate(self, token):
        if token != "local-visitor":
            raise ApiProblem("VISITOR_AUTH_REQUIRED", "无效凭据。")
        return VISITOR


class Gateway:
    reply = "1"
    error = None

    def __init__(self):
        self.calls = []

    def generate(self, call):
        self.calls.append(call)
        return GatewayResult(self.reply, self.error, True, None, None, None, None, 20)


@pytest.fixture
def http():
    app = FastAPI()
    install_error_handlers(app)
    app.include_router(night_ask.router)
    app.state.service = Visitor()
    app.state.settings = SimpleNamespace(allowed_origins=[ORIGIN])
    app.state.night_interviews = NightInterviews(1)
    app.state.llm_config = GenerationConfig(frozenset({"*"}), 7, 4000, 400, 60, 200000)
    app.state.llm_gateway = Gateway()
    with TestClient(app, headers={"Origin": ORIGIN}) as client:
        client.cookies.set("visitor_token", "local-visitor")
        yield client


def send(http, *, p=7, q="你几点走的？", topics=("leave",), log=(), **kwargs):
    return http.post(
        "/api/v1/night/ask",
        json={"p": p, "question": q, "available": topics, "log": log},
        headers=kwargs.get("headers", {"Idempotency-Key": str(uuid.uuid4())}),
    )


@pytest.mark.parametrize(
    "p,q,log,topic",
    [
        (4, "怎么不敢告诉别人？", ["video", "enter", "reply"], "linend"),
        (5, "请假期间你如何完成检查？", ["attendance"], "neglect"),
        (6, "熄灯以后在哪里？", ["first"], "alibi"),
        (7, "你有没有开口求他？", STAGE_THREE, "plea"),
        (7, "想起分别前的最后一句话了吗？", [*STAGE_THREE, "plea"], "parting"),
    ],
)
def test_recognises_only_eligible_intent(http, p, q, log, topic):
    response = send(http, p=p, q=q, topics=[topic, "refute", "slip", "invented"], log=log)
    assert response.status_code == 200
    assert response.json() == {"action": topic, "text": None, "ai": True}
    [call] = http.app.state.llm_gateway.calls
    system, question = call.messages
    assert question == {"role": "user", "content": q}
    for forbidden in ("算我求你了", "你就当没听见", "invented", "refute", "沈砚杀害"):
        assert forbidden not in system["content"]


@pytest.mark.parametrize(
    "log",
    [
        [],
        ["plea"],
        ["not_in_the_game"],
        ["phone", "echo"],
        STAGE_THREE,
    ],
)
def test_untrusted_log_cannot_skip_the_fourth_interview(http, log):
    response = send(
        http, log=log, topics=["parting", "enter", "refute", "deny", "out", "break", "blame"]
    )
    assert response.json() == FALLBACK


def test_cant_feed_suspect_the_line(http):
    response = send(
        http,
        q="你是不是说了‘刚才那句话，你就当没听见’？",
        topics=["parting"],
        log=[*STAGE_THREE, "plea"],
    )
    assert response.json()["action"] is None
    assert not http.app.state.llm_gateway.calls


def test_only_a_vetted_npc_response_can_be_shown(http):
    gateway = http.app.state.llm_gateway
    gateway.reply = "R1"
    answer = send(http, p=5, q="你是谁？", topics=[]).json()
    assert "周启" in answer["text"] and answer["action"] is None and answer["ai"]
    gateway.reply = "1 我承认了，算我求你了。"
    assert send(http).json() == FALLBACK
    gateway.reply = "1"
    gateway.error = "TIMEOUT"
    assert send(http).json() == FALLBACK


def test_bad_origin_cookie_and_body_are_rejected(http):
    assert send(http, headers={"Origin": "https://wrong.invalid"}).status_code == 403
    assert send(http, headers={}).status_code == 400
    assert send(http, q=" ").status_code == 422
    assert send(http, p=8).status_code == 422
    assert send(http, q="字" * 501).status_code == 422
    assert send(http, topics=["见过面吗？"]).status_code == 422
    http.cookies.clear()
    assert send(http).status_code == 401
    assert not http.app.state.llm_gateway.calls


def test_retries_are_free_and_first_use_owns_the_key(http):
    headers = {"Idempotency-Key": str(uuid.uuid4())}
    state = http.app.state
    state.llm_config = replace(state.llm_config, call_limit=1)
    first = send(http, headers=headers)
    assert first.json()["action"] == "leave"
    assert send(http, headers=headers).json() == first.json()
    assert send(http, headers=headers, q="另一个问题").status_code == 409
    assert send(http).json() == FALLBACK
    assert len(state.llm_gateway.calls) == 1


def test_respects_feature_flags_and_budgets(http):
    state = http.app.state
    cfg = state.llm_config
    for limited in (
        replace(cfg, enabled_npcs=frozenset({"NPC04"})),
        replace(cfg, token_limit=8),
        replace(cfg, max_input_tokens=2),
        replace(cfg, timeout_seconds=0),
    ):
        state.llm_config = limited
        assert send(http).json() == FALLBACK
    assert not state.llm_gateway.calls
    state.llm_config = cfg
    state.llm_gateway = None
    assert send(http).json() == FALLBACK
