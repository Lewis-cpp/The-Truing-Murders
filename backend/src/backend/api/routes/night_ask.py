"""Interpret a V1.10 follow-up. A suggestion alone never changes the investigation."""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Request
from pydantic import Field, StringConstraints

from backend.api.dependencies import Origin, VisitorId, idempotency_key
from backend.api.schemas import requests as rq
from backend.application.night_ask import NightInterviews, Reply

router = APIRouter(prefix="/api/v1/night", tags=["night"])


class Question(rq.Request):
    p: int = Field(ge=4, le=7)
    question: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]
    available: list[rq.LocalId] = Field(max_length=48)
    log: list[rq.LocalId] = Field(max_length=64)


@router.post("/ask", dependencies=[Origin])
def ask(
    request: Request,
    body: Question,
    visitor: VisitorId,
    key: Annotated[UUID, Depends(idempotency_key)],
) -> Reply:
    state = request.app.state
    interviews: NightInterviews = state.night_interviews
    return interviews.ask(
        visitor,
        key,
        state.llm_gateway,
        state.llm_config,
        body.p,
        body.question,
        body.available,
        body.log,
    )
