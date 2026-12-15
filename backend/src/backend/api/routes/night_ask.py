"""Interpret a V1.10 follow-up. A suggestion alone never changes the investigation."""

from typing import Annotated, NotRequired, TypedDict
from uuid import UUID

from fastapi import APIRouter, Depends, Request
from pydantic import Field, StringConstraints

from backend.api.dependencies import Origin, VisitorId, idempotency_key
from backend.api.schemas import requests as rq
from backend.application.night_ask import NightInterviews

router = APIRouter(prefix="/api/v1/night", tags=["night"])


class Question(rq.Request):
    p: int = Field(ge=4, le=7)
    question: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]
    available: list[rq.LocalId] = Field(max_length=48)
    log: list[rq.LocalId] = Field(max_length=64)
    recent: list[rq.LocalId] = Field(default_factory=list, max_length=2)


class Answer(TypedDict):
    action: str | None
    text: str | None
    ai: bool
    focus: NotRequired[str]
    direction: NotRequired[str]


@router.post("/ask", dependencies=[Origin])
def ask(
    request: Request,
    body: Question,
    visitor: VisitorId,
    key: Annotated[UUID, Depends(idempotency_key)],
) -> Answer:
    state = request.app.state
    interviews: NightInterviews = state.night_interviews
    reply = interviews.ask(
        visitor,
        key,
        state.llm_gateway,
        state.llm_config,
        body.p,
        body.question,
        body.available,
        body.log,
        tuple(body.recent),
    )
    result = Answer(action=reply.action, text=reply.text, ai=reply.ai)
    if reply.focus:
        result["focus"] = reply.focus
    if reply.direction:
        result["direction"] = reply.direction
    return result
