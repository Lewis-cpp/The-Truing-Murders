"""Phase 4 acceptance: enriched CaseSummary metadata + GET /api/v1/visitors/me/records."""

import copy
import json
import uuid
from datetime import UTC, datetime, timedelta
from decimal import Decimal

import pytest
from api.test_multi_case import write_second_bundle
from api.test_no_leaks import FORBIDDEN_KEYS, SECRETS, keys
from conftest import ORIGIN
from fastapi.testclient import TestClient
from player import CASE_VERSION, CORRECT, Player
from sqlalchemy import func, select, text

from backend.application.case import content_hash, default_case_path, load_case, parse_case
from backend.application.catalog import import_case
from backend.application.views import format_score, score_rating, visitor_records_view
from backend.infrastructure.database.models import CaseTemplate, Visitor
from backend.infrastructure.database.repositories.session_repository import VisitorRecordRow
from backend.resources import resource_path

EMPTY_RECORDS = {
    "solved_count": 0,
    "total_finished": 0,
    "best_score": None,
    "best_max_score": None,
    "best_rating": None,
    "records": [],
}


# --- Unit tests (no database required) ---


@pytest.mark.unit
def test_case_metadata_parsing_and_backward_compatible_fallback():
    case_001 = load_case()
    assert case_001.difficulty == 4
    assert case_001.estimated_minutes == 45
    assert case_001.location == "澄明研究所"
    assert case_001.tags == ("3D现场", "AI审讯", "密室推理")

    case_002 = load_case(resource_path("cases/case_002/v1/case.json"))
    assert case_002.difficulty == 3
    assert case_002.estimated_minutes == 30
    assert case_002.location == "K79次列车"
    assert case_002.tags == ("2D本格", "AI审讯", "列车密室")

    raw = json.loads(default_case_path().read_text(encoding="utf-8"))
    for field in ("difficulty", "estimated_minutes", "location", "tags"):
        raw.pop(field, None)
    without_meta = parse_case(json.dumps(raw, ensure_ascii=False))
    assert without_meta.difficulty is None
    assert without_meta.estimated_minutes is None
    assert without_meta.location is None
    assert without_meta.tags == ()
    # Optional presentation metadata never alters canonical content_hash.
    assert content_hash(without_meta) == content_hash(case_001)


@pytest.mark.unit
@pytest.mark.parametrize(
    ("field", "value"),
    [
        ("difficulty", 0),
        ("difficulty", 6),
        ("difficulty", "4"),
        ("estimated_minutes", 0),
        ("estimated_minutes", -15),
        ("location", ""),
        ("tags", [""]),
    ],
)
def test_case_metadata_rejects_invalid_values(field, value):
    raw = json.loads(default_case_path().read_text(encoding="utf-8"))
    raw[field] = value
    with pytest.raises(ValueError):
        parse_case(json.dumps(raw, ensure_ascii=False))


@pytest.mark.unit
@pytest.mark.parametrize(
    ("score", "max_score", "expected"),
    [
        ("100.00", "100.00", "S"),
        ("90.00", "100.00", "S"),
        ("89.99", "100.00", "A"),
        ("75.00", "100.00", "A"),
        ("74.99", "100.00", "B"),
        ("60.00", "100.00", "B"),
        ("59.99", "100.00", "C"),
        ("0.00", "100.00", "C"),
        ("27.00", "30.00", "S"),
        ("0.00", "0.00", "C"),
    ],
)
def test_score_rating_boundaries(score, max_score, expected):
    assert score_rating(Decimal(score), Decimal(max_score)) == expected


@pytest.mark.unit
@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("100.00", "100"),
        ("90.00", "90"),
        ("0.00", "0"),
        ("85.50", "85.5"),
        ("92.25", "92.25"),
    ],
)
def test_format_score_normalizes_without_scientific_notation(raw, expected):
    assert format_score(Decimal(raw)) == expected


@pytest.mark.unit
def test_visitor_records_view_aggregates_counts_best_and_timestamps():
    assert visitor_records_view([]) == EMPTY_RECORDS

    now = datetime(2026, 12, 6, 10, 0, 0, tzinfo=UTC)
    s1, s2, s3 = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
    rows = [
        VisitorRecordRow(
            session_id=s3,
            case_id="case_002",
            title="夜行列车",
            verdict_category="CORRECT",
            score=Decimal("90.00"),
            max_score=Decimal("100.00"),
            closed_at=now,
            finished_at=now + timedelta(minutes=2),
            submitted_at=now,
        ),
        VisitorRecordRow(
            session_id=s2,
            case_id="case_001",
            title="停电之夜",
            verdict_category="PARTIALLY_CORRECT",
            score=Decimal("75.00"),
            max_score=Decimal("100.00"),
            closed_at=now - timedelta(hours=1),
            finished_at=None,
            submitted_at=now - timedelta(hours=1),
        ),
        VisitorRecordRow(
            session_id=s1,
            case_id="case_001",
            title="停电之夜",
            verdict_category="INCORRECT",
            score=Decimal("30.00"),
            max_score=Decimal("100.00"),
            closed_at=now - timedelta(hours=2),
            finished_at=now - timedelta(hours=2),
            submitted_at=now - timedelta(hours=2),
        ),
    ]
    summary = visitor_records_view(rows)
    assert summary["solved_count"] == 1
    assert summary["total_finished"] == 3
    assert summary["best_score"] == "90"
    assert summary["best_max_score"] == "100"
    assert summary["best_rating"] == "S"
    assert [r["rating"] for r in summary["records"]] == ["S", "A", "C"]
    # REVIEW-only session falls back cleanly to closed_at.
    assert summary["records"][1]["finished_at"] == "2026-12-06T09:00:00Z"
    assert summary["records"][0]["finished_at"] == "2026-12-06T10:02:00Z"


# --- API & database integration tests ---


@pytest.mark.api
@pytest.mark.integration
def test_cases_endpoint_returns_enriched_metadata_and_omitted_fallback(db, client, tmp_path):
    # Import official case_002 (with metadata) and synthetic second case (without metadata).
    assert import_case(db, resource_path("cases/case_002/v1/case.json")).created is True
    second_path = write_second_bundle(tmp_path)
    assert import_case(db, second_path).created is True

    response = client.get("/api/v1/cases")
    assert response.status_code == 200
    body = response.json()
    by_id = {item["case_id"]: item for item in body["items"]}

    assert by_id["case_001"] == {
        "case_id": "case_001",
        "case_version": "4-full",
        "title": "停电之夜",
        "synopsis": by_id["case_001"]["synopsis"],
        "difficulty": 4,
        "estimated_minutes": 45,
        "location": "澄明研究所",
        "tags": ["3D现场", "AI审讯", "密室推理"],
    }
    assert by_id["case_002"] == {
        "case_id": "case_002",
        "case_version": "2-full",
        "title": "夜行列车",
        "synopsis": by_id["case_002"]["synopsis"],
        "difficulty": 3,
        "estimated_minutes": 30,
        "location": "K79次列车",
        "tags": ["2D本格", "AI审讯", "列车密室"],
    }
    assert by_id["case_second"]["difficulty"] is None
    assert by_id["case_second"]["estimated_minutes"] is None
    assert by_id["case_second"]["location"] is None
    assert by_id["case_second"]["tags"] == []

    # Zero-spoiler check on CaseSummary payload.
    assert not FORBIDDEN_KEYS & set(keys(body))
    text_body = json.dumps(body, ensure_ascii=False)
    for secret in SECRETS:
        assert secret not in text_body


@pytest.mark.integration
def test_reimport_backfills_null_metadata_and_rejects_mutated_metadata(db, tmp_path):
    with db() as session, session.begin():
        session.execute(
            text("UPDATE case_template SET metadata_json = NULL WHERE case_id = 'case_001'")
        )
    with db() as session:
        before = session.scalar(select(CaseTemplate).where(CaseTemplate.case_id == "case_001"))
        assert before is not None and before.metadata_json is None

    # Re-importing backfills NULL metadata on an already-published version.
    result = import_case(db, default_case_path())
    assert result.created is False
    with db() as session:
        after = session.scalar(select(CaseTemplate).where(CaseTemplate.case_id == "case_001"))
        assert after is not None and after.metadata_json == {
            "difficulty": 4,
            "estimated_minutes": 45,
            "location": "澄明研究所",
            "tags": ["3D现场", "AI审讯", "密室推理"],
        }

    # Changing metadata after publication on the same version is rejected.
    mutated = copy.deepcopy(json.loads(default_case_path().read_text(encoding="utf-8")))
    mutated["difficulty"] = 5
    mutated_dir = tmp_path / "mutated_meta"
    mutated_dir.mkdir()
    (mutated_dir / "case.json").write_text(
        json.dumps(mutated, ensure_ascii=False), encoding="utf-8"
    )
    (mutated_dir / "guard.json").write_text(
        (default_case_path().parent / "guard.json").read_text(encoding="utf-8"),
        encoding="utf-8",
    )
    with pytest.raises(ValueError, match="已发布且元数据不同"):
        import_case(db, mutated_dir / "case.json")


@pytest.mark.api
@pytest.mark.integration
def test_visitor_records_empty_for_anonymous_unknown_and_in_progress(db, client):
    # 1. No cookie at all -> empty summary, no visitor row created.
    anon = client.get("/api/v1/visitors/me/records")
    assert anon.status_code == 200
    assert anon.json() == EMPTY_RECORDS
    assert anon.headers["cache-control"] == "no-store"
    with db() as session:
        assert session.scalar(select(func.count()).select_from(Visitor)) == 0

    # 2. Unknown cookie -> empty summary, still side-effect free.
    with TestClient(client.app, base_url=ORIGIN, headers={"Origin": ORIGIN}) as bogus:
        bogus.cookies.set("visitor_token", "nonexistent-visitor-token")
        resp = bogus.get("/api/v1/visitors/me/records")
        assert resp.status_code == 200
        assert resp.json() == EMPTY_RECORDS
    with db() as session:
        assert session.scalar(select(func.count()).select_from(Visitor)) == 0

    # 3. Registered visitor with only an in-progress session -> empty summary.
    player = Player(client)
    player.start()
    player.investigate("A01")
    in_progress = client.get("/api/v1/visitors/me/records")
    assert in_progress.status_code == 200
    assert in_progress.json() == EMPTY_RECORDS


@pytest.mark.api
@pytest.mark.integration
def test_visitor_records_multiple_finished_sessions_stats_and_isolation(db, client):
    assert import_case(db, resource_path("cases/case_002/v1/case.json")).created is True

    player = Player(client)

    # Session 1: case_001 INCORRECT (0 / 100 -> C), finished review.
    player.start()
    s1 = player.session_id
    player.accuse()
    wrong = {
        **CORRECT,
        "suspect_character_id": "NPC02",
        "weapon_option_id": "W02",
        "motive_option_id": "M02",
        "ordered_process_step_ids": ["P_CUT_POWER"],
        "cited_evidence_ids": [],
        "step_evidence_links": [],
    }
    r1 = player.submit(wrong)
    assert r1.status_code == 201
    assert r1.json()["data"]["verdict"]["category"] == "INCORRECT"
    assert player.finish().status_code == 201

    # Session 2: case_001 PARTIALLY_CORRECT (80 / 100 -> A), stays in REVIEW (closed_at set).
    restart1 = player.write(
        "POST",
        "/api/v1/sessions",
        {
            "case_id": "case_001",
            "case_version": CASE_VERSION,
            "replaces_session_id": s1,
            "confirm_restart": True,
        },
        version=player.version,
    )
    assert restart1.status_code == 201
    player.session_id = restart1.json()["session_id"]
    player.version = restart1.json()["result_state_version"]
    s2 = player.session_id
    player.accuse()
    guess = {
        **CORRECT,
        "ordered_process_step_ids": ["P_ATTACK", "P_ENTER", "P_STAGE"],
        "cited_evidence_ids": [],
        "step_evidence_links": [],
    }
    r2 = player.submit(guess)
    assert r2.status_code == 201
    assert r2.json()["data"]["verdict"]["category"] == "PARTIALLY_CORRECT"
    assert r2.json()["data"]["verdict"]["score"] == "80.00"

    # Session 3: case_002 CORRECT (100 / 100 -> S), finished review.
    restart2 = player.write(
        "POST",
        "/api/v1/sessions",
        {
            "case_id": "case_002",
            "case_version": "2-full",
            "replaces_session_id": s2,
            "confirm_restart": True,
        },
        version=player.version,
    )
    assert restart2.status_code == 201
    player.session_id = restart2.json()["session_id"]
    player.version = restart2.json()["result_state_version"]
    s3 = player.session_id
    for action_id, scene_id in (
        ("A01", "CAR_01"),
        ("A02", "CAR_01"),
        ("A03", "CAR_01"),
        ("A04", "CAR_02"),
        ("A05", "CAR_02"),
        ("A06", "CAR_02"),
        ("A07", "CAR_03"),
        ("A08", "CAR_03"),
    ):
        assert player.investigate(action_id, scene_id=scene_id).status_code == 201
    assert player.accuse().status_code == 201
    r3 = player.submit(
        {
            "suspect_character_id": "NPC02",
            "weapon_option_id": "W01",
            "motive_option_id": "M01",
            "ordered_process_step_ids": ["P_ENTER", "P_ATTACK", "P_STAGE"],
            "cited_evidence_ids": ["E01", "E02", "E03", "E06", "E08"],
            "step_evidence_links": [
                {"step_id": "P_ENTER", "evidence_id": "E01"},
                {"step_id": "P_ENTER", "evidence_id": "E06"},
                {"step_id": "P_ATTACK", "evidence_id": "E02"},
                {"step_id": "P_STAGE", "evidence_id": "E03"},
                {"step_id": "P_STAGE", "evidence_id": "E08"},
            ],
            "explanation": "完整物证闭环。",
        }
    )
    assert r3.status_code == 201
    assert r3.json()["data"]["verdict"]["category"] == "CORRECT"
    assert player.finish().status_code == 201

    # Query records for this visitor.
    resp = client.get("/api/v1/visitors/me/records")
    assert resp.status_code == 200
    body = resp.json()
    assert body["solved_count"] == 1
    assert body["total_finished"] == 3
    assert body["best_score"] == "100"
    assert body["best_max_score"] == "100"
    assert body["best_rating"] == "S"

    records = body["records"]
    assert [r["session_id"] for r in records] == [s3, s2, s1]
    assert [r["case_id"] for r in records] == ["case_002", "case_001", "case_001"]
    assert [r["title"] for r in records] == ["夜行列车", "停电之夜", "停电之夜"]
    assert [r["verdict_category"] for r in records] == [
        "CORRECT",
        "PARTIALLY_CORRECT",
        "INCORRECT",
    ]
    assert [r["score"] for r in records] == ["100", "80", "0"]
    assert [r["max_score"] for r in records] == ["100", "100", "100"]
    assert [r["rating"] for r in records] == ["S", "A", "C"]
    assert all(r["finished_at"] is not None for r in records)
    expected_keys = {
        "session_id",
        "case_id",
        "title",
        "verdict_category",
        "score",
        "max_score",
        "rating",
        "finished_at",
    }
    assert all(set(r) == expected_keys for r in records)

    # Zero-spoiler check: never leak truth/culprit/review fields.
    assert not FORBIDDEN_KEYS & set(keys(body))
    text_body = json.dumps(body, ensure_ascii=False)
    for secret in SECRETS:
        assert secret not in text_body

    # Visitor isolation: another visitor sees empty records, never player's records.
    with TestClient(client.app, base_url=ORIGIN, headers={"Origin": ORIGIN}) as other_client:
        Player(other_client)
        other_resp = other_client.get("/api/v1/visitors/me/records")
        assert other_resp.status_code == 200
        assert other_resp.json() == EMPTY_RECORDS
