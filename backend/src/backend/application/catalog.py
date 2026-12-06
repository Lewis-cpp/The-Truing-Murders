"""Offline case import and read-only access to published definitions."""

import json
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path

from sqlalchemy.orm import Session, sessionmaker

from backend.application.case import content_hash, load_case, validate_case
from backend.application.conversation import Guard, compile_guard, validate_guard
from backend.domain.models import Case
from backend.domain.rules import RULE_EXECUTION_VERSION
from backend.infrastructure.database.models import CaseTemplate
from backend.infrastructure.database.repositories.case_repository import (
    CaseRepository,
    case_metadata_json,
)


class CaseIntegrityError(RuntimeError):
    """A stored definition no longer matches its published identity."""


def is_supported(template: CaseTemplate) -> bool:
    """Whether this server can run the version; older ones stay stored but are not offered."""
    return template.rule_execution_version == RULE_EXECUTION_VERSION


@dataclass(frozen=True)
class ImportResult:
    template_id: str
    case_id: str
    version: str
    content_hash: str
    created: bool


def _reject_duplicate_guard_keys(pairs: list[tuple[str, object]]) -> dict:
    keys = [key for key, _ in pairs]
    duplicates = sorted({key for key in keys if keys.count(key) > 1})
    if duplicates:
        raise ValueError(f"护栏文件含有重复的 JSON 键：{', '.join(duplicates)}")
    return dict(pairs)


def _load_raw_guard(path: Path) -> dict:
    try:
        text = path.read_text(encoding="utf-8")
    except OSError as error:
        raise ValueError(f"护栏文件读取失败：{error}") from error
    try:
        raw = json.loads(text, object_pairs_hook=_reject_duplicate_guard_keys)
    except json.JSONDecodeError as error:
        raise ValueError(f"护栏文件结构校验失败：{error}") from error
    if not isinstance(raw, dict):
        raise ValueError("护栏文件根节点必须是 JSON 对象。")
    return raw


def import_case(sessions: sessionmaker[Session], path: Path) -> ImportResult:
    """Validate a reviewed case file and its sibling guard.json, publishing in one transaction."""
    case = load_case(path)
    raw_guard = _load_raw_guard(path.parent / "guard.json")
    validate_guard(case, raw_guard)
    digest = content_hash(case)
    incoming_metadata = case_metadata_json(case)
    now = datetime.now(UTC)
    with sessions() as db, db.begin():
        repository = CaseRepository(db)
        existing = repository.find(case.case_id, case.version)
        # The draft below is published in this transaction, so a stored version is never a draft.
        if existing is not None:
            if existing.content_hash != digest:
                raise ValueError(
                    f"{case.case_id} {case.version} 已发布且内容不同；修订请使用新的版本号。"
                )
            if existing.guard_json is None:
                existing.guard_json = raw_guard
            elif existing.guard_json != raw_guard:
                raise ValueError(
                    f"{case.case_id} {case.version} 已发布且护栏不同；修订请使用新的版本号。"
                )
            if existing.metadata_json is None:
                existing.metadata_json = incoming_metadata
            elif existing.metadata_json != incoming_metadata:
                raise ValueError(
                    f"{case.case_id} {case.version} 已发布且元数据不同；修订请使用新的版本号。"
                )
            return ImportResult(
                str(existing.template_id), case.case_id, case.version, digest, False
            )
        template = repository.insert_draft(case, RULE_EXECUTION_VERSION, now, guard_json=raw_guard)
        # Publishing checks that the tables reproduce exactly the reviewed definition.
        reloaded = repository.load_case(template)
        if content_hash(reloaded) != digest or case_metadata_json(reloaded) != incoming_metadata:
            raise ValueError("导入后的数据库定义与案件文件不一致。")
        template.status = "PUBLISHED"
        template.content_hash = digest
        template.published_at = now
        return ImportResult(str(template.template_id), case.case_id, case.version, digest, True)


class CaseCatalog:
    """Caches immutable published definitions and compiled guards by template and content hash."""

    def __init__(self):
        self._cache: dict[tuple, Case] = {}
        self._guards: dict[tuple, Guard] = {}

    def load(self, db: Session, template: CaseTemplate) -> Case:
        key = (template.template_id, template.content_hash)
        if key not in self._cache:
            if template.status == "DRAFT" or not is_supported(template):
                raise CaseIntegrityError("案件版本未发布或规则执行版本不受支持。")
            case = CaseRepository(db).load_case(template)
            validate_case(case)
            if content_hash(case) != template.content_hash:
                raise CaseIntegrityError("案件定义与发布摘要不一致。")
            self._cache[key] = case
        return self._cache[key]

    def guard(self, db: Session, template: CaseTemplate) -> Guard | None:
        if template.guard_json is None:
            return None
        key = (template.template_id, template.content_hash)
        if key not in self._guards:
            case = self.load(db, template)
            try:
                validate_guard(case, template.guard_json)
                self._guards[key] = compile_guard(case, template.guard_json)
            except ValueError as error:
                raise CaseIntegrityError(f"案件护栏定义无效：{error}") from error
        return self._guards[key]
