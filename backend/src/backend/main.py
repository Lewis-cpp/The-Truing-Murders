import logging
import uuid
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from sqlalchemy import create_engine, text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import sessionmaker

from backend.api.errors import error_response, install_error_handlers
from backend.api.routes import cases, night_ask, night_game, sessions, visitors
from backend.application.errors import ApiProblem
from backend.application.generation import (
    ZOMBIE_REAPER_INTERVAL_SECONDS,
    GenerationConfig,
    GenerationRuntime,
    ThreadDispatcher,
    ZombieRoundReaper,
    close_gateway,
)
from backend.application.night_ask import NightInterviews
from backend.application.sessions import GameService
from backend.config import Settings
from backend.infrastructure.llm_client import LLMGateway

logger = logging.getLogger(__name__)

MAX_BODY_BYTES = 64 * 1024
SHUTDOWN_WAIT_SECONDS = 2.0
SHUTDOWN_SETTLE_SECONDS = 2.0


def _unique_objects(*objects: object | None) -> list[object]:
    seen: set[int] = set()
    unique: list[object] = []
    for obj in objects:
        if obj is None:
            continue
        ident = id(obj)
        if ident not in seen:
            seen.add(ident)
            unique.append(obj)
    return unique


def _shutdown_generation(
    app: FastAPI,
    initial_dispatcher: ThreadDispatcher,
    initial_gateway: LLMGateway | None,
    reaper: ZombieRoundReaper,
) -> None:
    """Stop background work, let short tasks settle, close gateways, then release the engine."""
    reaper.stop(timeout=SHUTDOWN_SETTLE_SECONDS)

    current_gateway = getattr(app.state, "llm_gateway", None)
    current_dispatcher = getattr(app.state, "generation_dispatcher", None)
    gateways = _unique_objects(current_gateway, initial_gateway)
    dispatchers = _unique_objects(current_dispatcher, initial_dispatcher)

    def close_all_gateways() -> None:
        for gateway in gateways:
            close_gateway(gateway)

    for dispatcher in dispatchers:
        if isinstance(dispatcher, ThreadDispatcher):
            dispatcher.shutdown(
                wait=True,
                timeout=SHUTDOWN_WAIT_SECONDS,
                cancel_futures=True,
                on_timeout=close_all_gateways,
                settle_timeout=SHUTDOWN_SETTLE_SECONDS,
            )
            continue
        shutdown = getattr(dispatcher, "shutdown", None)
        if callable(shutdown):
            try:
                shutdown()
            except Exception:  # noqa: BLE001 - teardown must continue to close gateway & DB
                logger.warning("Failed to shut down custom generation dispatcher", exc_info=True)

    close_all_gateways()


@asynccontextmanager
async def lifespan(app: FastAPI):
    # A nested client re-enters this lifespan while the outer one is still running;
    # that re-entry keeps the running gateway, dispatcher and any test replacements.
    # Sequential starts (a new client after the previous one closed) initialize again.
    depth = getattr(app.state, "_lifespan_depth", 0)
    app.state._lifespan_depth = depth + 1
    try:
        if depth > 0:
            yield
            return
        settings = Settings()
        engine = create_engine(
            str(settings.database_url), pool_pre_ping=True, connect_args={"connect_timeout": 3}
        )
        session_factory = sessionmaker(engine, expire_on_commit=False)
        app.state.settings = settings
        app.state.engine = engine
        # Injection points (spec 6.1): the gateway exists only when generation is enabled;
        # both live on app.state and are read per request, so tests may replace them.
        gateway = LLMGateway(settings) if settings.llm_enabled else None
        app.state.llm_gateway = gateway
        app.state.llm_config = GenerationConfig.from_settings(settings)
        app.state.night_interviews = NightInterviews(settings.llm_concurrency)
        dispatcher = ThreadDispatcher(max_workers=settings.llm_concurrency)
        app.state.generation_dispatcher = dispatcher
        reaper = ZombieRoundReaper(session_factory, interval_seconds=ZOMBIE_REAPER_INTERVAL_SECONDS)
        app.state.zombie_reaper = reaper
        reaper.start()
        # Case import is an explicit offline step; startup never writes definitions.
        app.state.service = GameService(
            session_factory,
            generation=lambda: GenerationRuntime(
                app.state.llm_config, app.state.llm_gateway, app.state.generation_dispatcher
            ),
        )
        try:
            yield
        finally:
            try:
                _shutdown_generation(app, dispatcher, gateway, reaper)
            finally:
                engine.dispose()
    finally:
        app.state._lifespan_depth = depth


app = FastAPI(title="The Truing Murders", version="0.2.0", lifespan=lifespan)
install_error_handlers(app)
app.include_router(visitors.router)
app.include_router(night_game.router)
app.include_router(night_ask.router)
app.include_router(cases.router)
app.include_router(sessions.router)


@app.middleware("http")
async def protocol_guard(request: Request, call_next):
    request.state.trace_id = str(uuid.uuid4())
    # shortcut: chunked bodies carry no Content-Length and skip both checks; fine while the
    # server binds 127.0.0.1, enforce the limit on the read body before any public deployment.
    length = request.headers.get("content-length")
    problem = None
    if length and length.isdecimal() and int(length) > MAX_BODY_BYTES:
        problem = ApiProblem("PAYLOAD_TOO_LARGE", "请求体超过 64 KiB。")
    elif (
        request.method in {"POST", "PUT", "PATCH"}
        and length not in (None, "0")
        and request.headers.get("content-type", "").split(";")[0].strip() != "application/json"
    ):
        problem = ApiProblem("UNSUPPORTED_MEDIA_TYPE", "请求体必须是 application/json。")
    response = error_response(request, problem) if problem else await call_next(request)
    response.headers["X-Trace-ID"] = request.state.trace_id
    # Saves and verdicts are private to one visitor; never let a shared cache keep them.
    response.headers["Cache-Control"] = "no-store"
    return response


@app.get("/api/v1/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/api/v1/ready")
def ready(request: Request) -> JSONResponse:
    try:
        with request.app.state.engine.connect() as connection:
            connection.execute(text("SELECT 1"))
    except SQLAlchemyError:
        return JSONResponse(
            {"status": "unavailable", "database": "unavailable"},
            status_code=503,
            headers={"Cache-Control": "no-store"},
        )
    return JSONResponse({"status": "ok", "database": "ok"}, headers={"Cache-Control": "no-store"})
