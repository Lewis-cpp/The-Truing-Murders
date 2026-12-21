"""Idempotent replay/assessment for the 2D investigation."""

from typing import Any

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field

from backend.api.dependencies import Origin, idempotency_key, visitor_id
from backend.application.errors import ApiProblem
from backend.application.night_case import grade, project, replay

router = APIRouter(
    prefix="/api/v1/night", dependencies=[Origin, Depends(visitor_id), Depends(idempotency_key)]
)


class Play(BaseModel):
    choices: list[str] = Field(max_length=48)


class Verdict(Play):
    answers: list[int] = Field(min_length=7, max_length=7)
    proof: list[list[int]] = Field(min_length=4, max_length=4)


@router.post("/state")
def state(body: Play) -> dict[str, Any]:
    try:
        return project(body.choices)
    except ValueError as err:
        raise ApiProblem("SAVE_VERSION_UNSUPPORTED", str(err)) from err


@router.post("/verdict")
def verdict(body: Verdict) -> dict[str, Any]:
    try:
        log, _ = replay(body.choices)
    except ValueError as err:
        raise ApiProblem("ACTION_NOT_ALLOWED", str(err)) from err
    return grade(log, body.answers, body.proof)
