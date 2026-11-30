"""Architecture rules that keep the codebase from drifting back into removed entropy.

Each test states one rule and why it exists. They read source files only: no database,
no network, so they run in the offline CI job.
"""

import ast
import tomllib
from pathlib import Path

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
