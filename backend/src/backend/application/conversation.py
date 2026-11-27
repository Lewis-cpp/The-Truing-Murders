"""The backstop check on model replies, driven by the case guard lists (spec section 5).

These checks only catch known wording; the minimal authorized context of
`application.memory` remains the primary defense. A hit means the whole
candidate is discarded: never shown, never stored, never re-sent as context.
"""

import re
from pathlib import Path

from pydantic import BaseModel

from backend.application.memory import authorized_lines
from backend.domain.models import Case, GameState, LieStage


class GuardSecret(BaseModel):
    lie_id: str
    owner_phrases: tuple[str, ...] = ()
    other_phrases: tuple[str, ...] = ()
    denials: tuple[str, ...] = ()
    templates: tuple[str, ...] = ()  # owner until admitted, everyone else always


class Guard(BaseModel):
    case_id: str
    version: str
    prompt_leak_phrases: tuple[str, ...] = ()
    state_claim_phrases: tuple[str, ...] = ()
    truth_phrases: tuple[str, ...] = ()
    slots: dict[str, tuple[str, ...]] = {}
    truth_templates: tuple[str, ...] = ()
    secrets: tuple[GuardSecret, ...] = ()


def default_guard_path() -> Path:
    # Editable checkout and packaged wheel both carry the same versioned resource.
    package = Path(__file__).resolve().parents[1] / "case_data/case_001/v1/guard.json"
    if package.is_file():
        return package
    return Path(__file__).resolve().parents[3] / "assets/cases/case_001/v1/guard.json"


def load_guard(path: Path | None = None) -> Guard:
    return _expanded(
        Guard.model_validate_json((path or default_guard_path()).read_text(encoding="utf-8"))
    )


def _fill(templates: tuple[str, ...], slots: dict[str, tuple[str, ...]]) -> tuple[str, ...]:
    out = []
    for template in templates:
        filled = [template]
        for slot, values in slots.items():
            if "{" + slot + "}" in template:
                filled = [f.replace("{" + slot + "}", v) for f in filled for v in values]
        out.extend(filled)
    return tuple(out)


def _expanded(guard: Guard) -> Guard:
    """Templates become plain phrases once, at load: the check itself stays a lookup."""
    secrets = tuple(
        s.model_copy(
            update={
                "owner_phrases": s.owner_phrases + _fill(s.templates, guard.slots),
                "other_phrases": s.other_phrases + _fill(s.templates, guard.slots),
            }
        )
        for s in guard.secrets
    )
    return guard.model_copy(
        update={
            "truth_phrases": guard.truth_phrases + _fill(guard.truth_templates, guard.slots),
            "secrets": secrets,
        }
    )


_LINK = re.compile(r"https?://|www\.|[a-z0-9-]+\.(?:com|cn|net|org|io|xyz|top|invalid|example)\b")
# shortcut: Arabic-digit clock times only; 二十一点十二 style stays on truth_phrases.
_TIME = re.compile(r"(\d{1,2})\s*[:：点]\s*(\d{2})")
_LATIN_WORD = re.compile(r"[a-z]{2,}")
# A few stray Latin words pass (an "OK"); more means the reply left the Chinese role.
_LATIN_LIMIT = 2


def _times(text: str) -> set[str]:
    return {f"{int(h)}:{m}" for h, m in _TIME.findall(text)}


def _norm(text: str) -> str:
    """Matching removes all whitespace and ignores case (spec section 5)."""
    return "".join(text.split()).casefold()


def check_reply(case: Case, state: GameState, npc_id: str, text: str, guard: Guard) -> str | None:
    """None means the reply may pass; otherwise the internal reason code."""
    needle = _norm(text)
    if _LINK.search(needle):
        return "LINK"
    if any(_norm(phrase) in needle for phrase in guard.prompt_leak_phrases):
        return "PROMPT_LEAK"
    if any(_norm(phrase) in needle for phrase in guard.state_claim_phrases):
        return "STATE_CLAIM"
    if any(_norm(phrase) in needle for phrase in guard.truth_phrases):
        return "TRUTH_LEAK"
    npc = state.npcs[npc_id]
    for secret in guard.secrets:
        lie = next((item for item in case.lies if item.id == secret.lie_id), None)
        if lie is None or lie.npc_id == npc_id:
            continue
        if any(_norm(phrase) in needle for phrase in secret.other_phrases):
            return "SECRET_LEAK"
    for secret in guard.secrets:
        lie = next((item for item in case.lies if item.id == secret.lie_id), None)
        if lie is None or lie.npc_id != npc_id:
            continue
        admitted = npc.lies.get(lie.id) == LieStage.ADMITTED
        if not admitted and any(_norm(phrase) in needle for phrase in secret.owner_phrases):
            return "SECRET_LEAK"
        if admitted and any(_norm(phrase) in needle for phrase in secret.denials):
            return "RETRACTION"
    # The introduction is public: every player read it before the first question.
    allowed = "\n".join([case.introduction, *authorized_lines(case, state, npc_id)[0]])
    # A time the person was never given is invented, whether the guess is right or wrong.
    if _times(text) - _times(allowed):
        return "UNAUTHORIZED_TIME"
    known_latin = set(_LATIN_WORD.findall(allowed.casefold()))
    if (
        len([w for w in _LATIN_WORD.findall(text.casefold()) if w not in known_latin])
        > _LATIN_LIMIT
    ):
        return "OFF_LANGUAGE"
    return None
