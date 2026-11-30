"""Architecture rules that keep the codebase from drifting back into removed entropy.

Each test states one rule and why it exists. They read source files only: no database,
no network, so they run in the offline CI job.
"""

import ast
import tomllib
from pathlib import Path

from backend.application.generation import SessionBudget
from backend.config import Settings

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
