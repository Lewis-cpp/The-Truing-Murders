"""Versioned data files shipped with the code, found the same way in a checkout and a wheel.

The wheel carries `backend/assets/<path>` (see `force-include` in pyproject.toml, which
tests/test_architecture.py keeps in step); an editable checkout reads `backend/assets/<path>`.
"""

from pathlib import Path

_PACKAGE_ASSETS = Path(__file__).resolve().parent / "assets"
_CHECKOUT_ASSETS = Path(__file__).resolve().parents[2] / "assets"


def resource_path(relative: str) -> Path:
    packaged = _PACKAGE_ASSETS / relative
    return packaged if packaged.is_file() else _CHECKOUT_ASSETS / relative
