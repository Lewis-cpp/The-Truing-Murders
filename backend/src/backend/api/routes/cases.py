from fastapi import APIRouter

from backend.api.dependencies import Service
from backend.api.schemas.responses import CaseList

router = APIRouter(prefix="/api/v1", tags=["cases"])


@router.get("/cases", response_model=CaseList)
def list_cases(game: Service) -> dict:
    return game.list_cases()
