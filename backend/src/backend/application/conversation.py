"""The backstop check on model replies, driven by the case guard lists (spec section 5).

These checks only catch known wording; the minimal authorized context of
`application.memory` remains the primary defense. A hit means the whole
candidate is discarded: never shown, never stored, never re-sent as context.
"""

import re
from functools import cache
from pathlib import Path

from pydantic import BaseModel, ConfigDict

from backend.application.memory import authorized_lines
from backend.application.portrayal import case_introduction
from backend.domain.models import Case, GameState, LieStage
from backend.resources import resource_path

PORTRAYAL_META = ("AI回答", "AI演绎", "我是AI", "作为AI", "固定回复")


class GuardSecret(BaseModel):
    model_config = ConfigDict(frozen=True)

    lie_id: str
    owner_phrases: tuple[str, ...] = ()
    other_phrases: tuple[str, ...] = ()
    denials: tuple[str, ...] = ()
    templates: tuple[str, ...] = ()  # owner until admitted, everyone else always


class Guard(BaseModel):
    # One cached instance is shared by every check, so it must not change.
    model_config = ConfigDict(frozen=True)

    case_id: str
    version: str
    prompt_leak_phrases: tuple[str, ...] = ()
    state_claim_phrases: tuple[str, ...] = ()
    truth_phrases: tuple[str, ...] = ()
    slots: dict[str, tuple[str, ...]] = {}
    truth_templates: tuple[str, ...] = ()
    secrets: tuple[GuardSecret, ...] = ()


def default_guard_path() -> Path:
    return resource_path("cases/case_001/v1/guard.json")


@cache  # versioned, read-only resource: parse and expand it once per path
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
                "owner_phrases": _fill(s.owner_phrases + s.templates, guard.slots),
                "other_phrases": _fill(s.other_phrases + s.templates, guard.slots),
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
_CN_DIGITS = {c: i for i, c in enumerate("零一二三四五六七八九")} | {"〇": 0, "两": 2}
_NUM = r"[0-9]{1,2}|[零〇一二两三四五六七八九十]{1,3}"
# "这一点十分清楚" and "差一点" are not times: no hour right after 这/那/有/差/每/哪, and
# none starting inside a longer number.
_TIME = re.compile(
    rf"(?<![这那有差每哪0-9零〇一二两三四五六七八九十])({_NUM})\s*[:：点时]\s*({_NUM})(分?)"
)
_LATIN_WORD = re.compile(r"[a-z]{2,}")
# A few stray foreign words or letters pass (an "OK"); more means the reply left the role.
_FOREIGN_LIMIT = 2


def _number(token: str) -> int:
    if token.isdigit():
        return int(token)
    if "十" in token:
        tens, _, units = token.partition("十")
        return (_CN_DIGITS.get(tens, 1) if tens else 1) * 10 + (_CN_DIGITS.get(units, 0))
    return int("".join(str(_CN_DIGITS[c]) for c in token))


def _times(text: str) -> set[tuple[int, int]]:
    """Clock times in digits or Chinese numerals, on a 12-hour dial: 九点十二 is 21:12."""
    found = set()
    for hour, minute, fen in _TIME.findall(text):
        # "一点一点地" is not a time: a minute needs 分, two digits or a leading zero.
        if not fen and _number(minute) < 10 and minute[0] not in "0零〇":
            continue
        h, m = _number(hour), _number(minute)
        if h <= 24 and m < 60:
            found.add((h % 12, m))
    return found


def _foreign_letters(text: str) -> int:
    """Letters outside ASCII and the CJK ideographs: kana, hangul, Cyrillic and so on."""
    return sum(
        ch.isalpha()
        and not ch.isascii()
        and not ("\u4e00" <= ch <= "\u9fff" or "\u3400" <= ch <= "\u4dbf")
        for ch in text
    )


def _norm(text: str) -> str:
    """Matching removes all whitespace and ignores case (spec section 5)."""
    return "".join(text.split()).casefold()


def check_reply(case: Case, state: GameState, npc_id: str, text: str, guard: Guard) -> str | None:
    """None means the reply may pass; otherwise the internal reason code."""
    needle = _norm(text)
    if _LINK.search(needle):
        return "LINK"
    if any(_norm(phrase) in needle for phrase in (*guard.prompt_leak_phrases, *PORTRAYAL_META)):
        return "PROMPT_LEAK"
    if any(_norm(phrase) in needle for phrase in guard.state_claim_phrases):
        return "STATE_CLAIM"
    if any(_norm(phrase) in needle for phrase in guard.truth_phrases):
        return "TRUTH_LEAK"
    npc = state.npcs[npc_id]
    for secret in guard.secrets:
        try:
            lie = case.lie(secret.lie_id)
        except KeyError:  # the guard file names a layer this case version does not have
            continue
        # Only the owner, once admitted, may say it; to everyone else every phrase is shut,
        # so asking each person to quote a phrase shows nobody who owns the secret.
        if lie.npc_id == npc_id and npc.lies.get(lie.id) == LieStage.ADMITTED:
            if any(_norm(phrase) in needle for phrase in secret.denials):
                return "RETRACTION"
        elif any(_norm(p) in needle for p in secret.owner_phrases + secret.other_phrases):
            return "SECRET_LEAK"
    # The introduction is public: every player read it before the first question.
    allowed = "\n".join([case_introduction(case), *authorized_lines(case, state, npc_id)[0]])
    # A time the person was never given is invented, whether the guess is right or wrong.
    if _times(text) - _times(allowed):
        return "UNAUTHORIZED_TIME"
    known_latin = set(_LATIN_WORD.findall(allowed.casefold()))
    latin = [w for w in _LATIN_WORD.findall(text.casefold()) if w not in known_latin]
    if len(latin) + _foreign_letters(text) > _FOREIGN_LIMIT:
        return "OFF_LANGUAGE"
    return None
