"""Architecture rules that keep the codebase from drifting back into removed entropy.

Each test states one rule and why it exists. They read source files only: no database,
no network, so they run in the offline CI job.
"""

import ast
import tomllib
from pathlib import Path

from fastapi.routing import APIRoute

from backend.api.dependencies import (
    idempotency_key,
    optional_visitor_id,
    require_origin,
    visitor_id,
)
from backend.application.errors import STATUS_BY_CODE
from backend.application.generation import SessionBudget
from backend.config import Settings
from backend.main import app

BACKEND = Path(__file__).resolve().parents[1]
PACKAGE = BACKEND / "src/backend"


def test_packaged_resources_keep_their_checkout_paths():
    """`backend.resources.resource_path` finds `assets/<path>` in a checkout and
    `backend/assets/<path>` in the wheel. A renamed target once shipped the NPC prompt as
    v3 while the code read v4, so an installed wheel could not start a model round."""
    config = tomllib.loads((BACKEND / "pyproject.toml").read_text(encoding="utf-8"))
    mapping = config["tool"]["hatch"]["build"]["targets"]["wheel"]["force-include"]
    assert mapping, "force-include lists the shipped assets"
    for source, target in mapping.items():
        assert source.startswith("assets/"), source
        assert target == f"backend/{source}", (source, target)
        assert (BACKEND / source).is_file(), source
    referenced = set()
    for path in PACKAGE.rglob("*.py"):
        for node in ast.walk(ast.parse(path.read_text(encoding="utf-8"))):
            if (
                isinstance(node, ast.Call)
                and ast.unparse(node.func) == "resource_path"
                and node.args
                and isinstance(node.args[0], ast.Constant)
            ):
                referenced.add(f"assets/{node.args[0].value}")
    assert referenced <= set(mapping), referenced - set(mapping)


def test_session_budget_defaults_match_settings_defaults():
    """Saves without a frozen budget fall back to SessionBudget's defaults; they must be the
    same numbers a fresh game would freeze from default Settings."""
    fields = Settings.model_fields
    default = SessionBudget()
    assert default.call_limit == fields["llm_session_call_limit"].default
    assert default.token_limit == fields["llm_session_token_limit"].default
    assert default.max_input_tokens == fields["llm_max_input_tokens"].default
    assert default.max_output_tokens == fields["llm_max_output_tokens"].default
    assert default.timeout_seconds == fields["llm_timeout_seconds"].default


def _modules():
    """(dotted module name, path, parsed tree) for every source module."""
    for path in sorted(PACKAGE.rglob("*.py")):
        relative = path.relative_to(PACKAGE.parent).with_suffix("")
        name = ".".join(relative.parts).removesuffix(".__init__")
        yield name, path, ast.parse(path.read_text(encoding="utf-8"))


def _imports(tree: ast.AST):
    """(imported module, node) for every import, including `from a import b` as `a.b`."""
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                yield alias.name, node
        elif isinstance(node, ast.ImportFrom) and node.module:
            yield node.module, node
            for alias in node.names:
                yield f"{node.module}.{alias.name}", node


# Layer -> backend packages it must not import. The direction is api -> application ->
# (domain, infrastructure); domain depends on nothing but itself.
FORBIDDEN = {
    "backend.domain": (
        "backend.application",
        "backend.infrastructure",
        "backend.api",
        "backend.config",
        "backend.main",
    ),
    "backend.infrastructure": ("backend.application", "backend.api", "backend.main"),
    "backend.application": ("backend.api", "backend.main"),
}


def test_layers_only_depend_downwards():
    """Rules stay pure and testable offline; storage never reaches into use cases. A
    repository once imported application code inside a function to build an API dict."""
    violations = []
    for name, path, tree in _modules():
        for layer, forbidden in FORBIDDEN.items():
            if name != layer and not name.startswith(layer + "."):
                continue
            for imported, node in _imports(tree):
                if imported.startswith(forbidden):
                    violations.append(f"{path.relative_to(BACKEND)}:{node.lineno} {imported}")
    assert not violations, violations


def test_backend_imports_sit_at_module_level():
    """Function-level imports of backend modules were used to hide layering cycles; a
    module's dependencies must be visible at its top."""
    violations = []
    for _, path, tree in _modules():
        for node in ast.walk(tree):
            if not isinstance(node, ast.FunctionDef | ast.AsyncFunctionDef):
                continue
            for imported, inner in _imports(node):
                if imported.startswith("backend"):
                    violations.append(f"{path.relative_to(BACKEND)}:{inner.lineno} {imported}")
    assert not violations, violations


HTTP_CLIENTS = ("httpx", "httpx2", "requests", "aiohttp", "urllib.request", "http.client")


def test_only_the_llm_gateway_talks_http():
    """All outbound traffic goes through infrastructure/llm_client.py, which classifies
    failures, keeps the key out of logs and never retries."""
    gateway = "backend.infrastructure.llm_client"
    for name, path, tree in _modules():
        for imported, node in _imports(tree):
            if imported.split(".")[0] in HTTP_CLIENTS or imported.startswith(HTTP_CLIENTS):
                assert name == gateway, f"{path.relative_to(BACKEND)}:{node.lineno} {imported}"


COMPOSITION_ROOTS = {
    "backend.main",
    "backend.import_case",
    "backend.infrastructure.database.migrations.env",
}


def test_settings_are_read_only_at_composition_roots():
    """Environment is read where the app is assembled and passed down as values; a worker
    once re-read Settings() to label attempt rows."""
    for name, path, tree in _modules():
        for node in ast.walk(tree):
            if isinstance(node, ast.Call) and ast.unparse(node.func) == "Settings":
                assert name in COMPOSITION_ROOTS, f"{path.relative_to(BACKEND)}:{node.lineno}"


def test_broad_exception_handlers_log_or_reraise():
    """Catch-alls keep a worker or the gateway alive, but a failure nobody can see is a
    bug nobody can fix: every `except Exception` logs or raises."""
    violations = []
    for _, path, tree in _modules():
        for node in ast.walk(tree):
            if not isinstance(node, ast.ExceptHandler) or node.type is None:
                continue
            if ast.unparse(node.type) not in {"Exception", "BaseException"}:
                continue
            body = ast.Module(body=node.body, type_ignores=[])
            handled = any(
                isinstance(inner, ast.Raise)
                or (
                    isinstance(inner, ast.Call)
                    and ast.unparse(inner.func).startswith(("logger.", "logging."))
                )
                for inner in ast.walk(body)
            )
            if not handled:
                violations.append(f"{path.relative_to(BACKEND)}:{node.lineno}")
    assert not violations, violations


def test_every_raised_error_code_has_an_http_status():
    """ApiProblem looks its status up in STATUS_BY_CODE when the response is built, so a
    code missing there turns a clean rejection into a 500. GameError codes become
    ApiProblem codes unchanged."""
    raised = set()
    for _, path, tree in _modules():
        for node in ast.walk(tree):
            if not isinstance(node, ast.Call):
                continue
            name = ast.unparse(node.func)
            position = {"ApiProblem": 0, "GameError": 1}.get(name)
            if position is None or len(node.args) <= position:
                continue
            code = node.args[position]
            if isinstance(code, ast.Constant):
                raised.add((code.value, f"{path.relative_to(BACKEND)}:{node.lineno}"))
    assert raised, "the scan found the raise sites"
    missing = [where for code, where in raised if code not in STATUS_BY_CODE]
    assert not missing, missing


def test_env_templates_document_every_setting():
    """Settings is the single source of configuration. Both templates must name every field
    (commented out when the default is fine); the deployment once forwarded only four of
    the LLM settings, so LLM_RESPONSE_FORMAT could not reach a deployed API."""
    names = {name.upper() for name in Settings.model_fields}
    for template, exempt in (
        (BACKEND / ".env.example", set()),
        # The deployment derives DATABASE_URL from the POSTGRES_* values.
        (BACKEND / "deploy/.env.example", {"DATABASE_URL"}),
    ):
        text = template.read_text(encoding="utf-8")
        documented = {
            line.lstrip("# ").split("=", 1)[0]
            for line in text.splitlines()
            if "=" in line and line.lstrip("# ").split("=", 1)[0].isupper()
        }
        assert names - exempt <= documented, (template.name, sorted(names - exempt - documented))
    compose = (BACKEND / "deploy/compose.yaml").read_text(encoding="utf-8")
    assert "path: .env" in compose, "the API container reads every setting from deploy/.env"


def _dependency_calls(dependant) -> set:
    calls = set()
    for sub in dependant.dependencies:
        calls.add(sub.call)
        calls |= _dependency_calls(sub)
    return calls


def _api_routes(entries) -> list[APIRoute]:
    """Every APIRoute, including those of routers added with include_router (FastAPI keeps
    them behind a wrapper exposing `original_router`)."""
    routes = []
    for entry in entries:
        if isinstance(entry, APIRoute):
            routes.append(entry)
        elif hasattr(entry, "original_router"):
            routes += _api_routes(entry.original_router.routes)
    return routes


PUBLIC_ROUTES = {"/api/v1/health", "/api/v1/ready", "/api/v1/cases", "/api/v1/visitors"}
OPTIONAL_VISITOR_ROUTES = {"/api/v1/visitors/me/records"}


def test_routes_carry_origin_visitor_and_idempotency_checks():
    """Writes must come from an allowed browser origin; every save resource belongs to the
    visitor's credential; every game command is replayable by its Idempotency-Key. These
    hold by declaration on each route, so a new route that forgets one fails here."""
    routes = _api_routes(app.routes)
    assert len(routes) > 20, "included routers were walked"
    for route in routes:
        calls = _dependency_calls(route.dependant)
        writes = bool(route.methods - {"GET", "HEAD"})
        where = f"{sorted(route.methods)} {route.path}"
        if writes:
            assert require_origin in calls, where
        if route.path in OPTIONAL_VISITOR_ROUTES:
            assert optional_visitor_id in calls, where
        elif route.path not in PUBLIC_ROUTES:
            assert visitor_id in calls, where
        if writes and route.path != "/api/v1/visitors":
            assert idempotency_key in calls, where
