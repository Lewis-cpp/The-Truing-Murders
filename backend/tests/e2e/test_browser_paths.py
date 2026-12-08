"""v0.6 acceptance: real browser paths over the built frontend, fixed replies only."""

import pytest

pytestmark = pytest.mark.e2e

ACTIONS = [f"A{i:02d}" for i in range(1, 13)]
CORRECT_LINKS = [
    ("P_ENTER", "E01"),
    ("P_ENTER", "E11"),
    ("P_ATTACK", "E02"),
    ("P_STAGE", "E03"),
    ("P_STAGE", "E08"),
]


def done_selector(action: str) -> str:
    """The 3D survey updates the action button; the 2D room page updates its card."""
    return (
        f'[data-testid="action-{action}"][data-completed="true"], '
        f'[data-testid="room-card-{action}"][data-state="done"]'
    )


def open_survey(page) -> bool:
    """Returns True on the live 3D floor (survey in the [M] floorplan). Without WebGL the
    2D map only shows rooms, so open the first one for its survey."""
    toggle = page.get_by_test_id("open-floorplan")
    fallback = page.get_by_test_id("webgl-use-2d")
    toggle.or_(fallback).wait_for()
    if fallback.is_visible():
        fallback.click()
        page.get_by_test_id("room-S01").click()
        page.get_by_test_id("room-backdrop").wait_for()
        return False
    if toggle.get_attribute("aria-expanded") != "true":
        toggle.click()
    page.get_by_test_id("action-A01").wait_for()
    return True


def open_dossier_tab(page, tab, world):
    """The drawer holds suspects and the case board in both views; the 2D board also
    mirrors them inline, but the board tab keeps the timeline labels the test asserts."""
    # Leaving an interrogation is async: wait for the scene to come back before touching
    # the stage, so the 2D fallback prompt (which appears with the scene) is settled.
    page.get_by_test_id("interrogation-panel").wait_for(state="detached")
    fallback = page.get_by_test_id("webgl-use-2d")
    if fallback.count() and fallback.is_visible():
        fallback.click()
    if world and page.get_by_test_id("close-floorplan").is_visible():
        page.get_by_test_id("close-floorplan").click()
        page.locator("#floorplan").wait_for(state="hidden")
    if not page.locator("#dossier").is_visible():
        page.keyboard.press("b")
        page.locator("#dossier").wait_for()
    page.get_by_test_id(f"dossier-{tab}").click()


def survey(page, action):
    page.get_by_test_id(f"action-{action}").click()
    page.get_by_test_id("inspect-overlay").wait_for()
    page.get_by_test_id("inspect-complete").click()
    page.locator(done_selector(action)).wait_for(state="attached")
    page.get_by_test_id("inspect-close").click()


def start(page) -> bool:
    page.get_by_test_id("start-game").click()
    page.get_by_test_id("prologue-skip").click()
    return open_survey(page)


def show_room_of(page, action, world):
    """The stage shows one room at a time: switch to the room that owns the action."""
    if world:
        room = page.locator(f'[data-testid^="scene-S"]:has([data-testid="action-{action}"])')
        scene_id = room.get_attribute("data-testid").removeprefix("scene-")
        page.get_by_test_id(f"scene-tab-{scene_id}").click()
        return
    if not page.get_by_test_id("room-backdrop").count():
        page.get_by_test_id("room-S01").click()
        page.get_by_test_id("room-backdrop").wait_for()
    title = page.get_by_test_id("room-page-title")
    for _ in range(4):
        if page.get_by_test_id(f"action-{action}").count():
            return
        before = title.inner_text()
        page.get_by_test_id("next-room").click()
        page.wait_for_function(
            "(prev) => document.querySelector('[data-testid=room-page-title]')"
            ".textContent.trim() !== prev",
            arg=before,
        )
    raise AssertionError(f"no room page offers {action}")


def investigate(page, world, actions=ACTIONS):
    for action in actions:
        show_room_of(page, action, world)
        survey(page, action)
        # The bag lives in the closed dossier: the item is there, not on screen.
        page.get_by_test_id(f"evidence-E{action[1:]}").wait_for(state="attached")
    if not world:
        page.get_by_test_id("close-room").click()
        page.get_by_test_id("room-backdrop").wait_for(state="detached")


def open_rail(page):
    panel = page.get_by_test_id("dossier-panel")
    if not panel.is_visible():
        page.get_by_test_id("dossier-toggle").click()
        panel.wait_for()


def present(page, evidence):
    open_rail(page)
    page.get_by_test_id(f"present-{evidence}").click()
    card = page.get_by_test_id("present-card")
    card.wait_for(state="attached")
    # The card sequence also closes the rail; let it finish before reopening for the next
    # evidence, otherwise the second click races the closing animation.
    card.wait_for(state="detached")


def accuse(page, world, culprit, weapon, motive, steps, links):
    page.get_by_test_id("dock-accusation" if world else "board-accusation-submit").click()
    form = page.get_by_test_id("accusation-form")
    form.wait_for()
    for option in (culprit, weapon, motive):
        page.get_by_test_id(f"option-{option}").click()
    for step in steps:
        page.get_by_test_id(f"step-{step}").click()
    for evidence in sorted({e for _, e in links}):
        page.get_by_test_id(f"cite-check-{evidence}").click()
    for step, evidence in links:
        page.get_by_test_id(f"link-{step}-{evidence}").click()
    page.get_by_test_id("confirm-accusation").click()
    page.get_by_test_id("submit-accusation").click()
    page.get_by_test_id("review-panel").wait_for()


def test_no_confession_path_scores_full_marks(page):
    world = start(page)
    investigate(page, world)
    assert "深入调查" in page.get_by_test_id("phase").inner_text()
    accuse(
        page, world, "NPC01", "W01", "M01", ["P_ENTER", "P_ATTACK", "P_STAGE"], CORRECT_LINKS
    )
    assert page.get_by_test_id("verdict-category").inner_text().strip() == "正确"
    assert "100.00" in page.get_by_test_id("verdict-score").inner_text()
    assert "21:12" in page.get_by_test_id("review-panel").inner_text()
    page.get_by_test_id("finish-review").click()
    page.get_by_test_id("phase").filter(has_text="已结束").wait_for()


@pytest.mark.parametrize(
    ("culprit", "weapon", "motive", "steps", "category", "score"),
    [
        ("NPC01", "W02", "M03", ["P_CUT_POWER"], "部分正确", "30.00"),
        ("NPC03", "W01", "M01", ["P_ENTER", "P_ATTACK", "P_STAGE"], "错误", "70.00"),
    ],
)
def test_partial_and_wrong_verdicts(page, culprit, weapon, motive, steps, category, score):
    world = start(page)
    investigate(page, world)
    links = CORRECT_LINKS if category == "错误" else []
    accuse(page, world, culprit, weapon, motive, steps, links)
    assert page.get_by_test_id("verdict-category").inner_text().strip() == category
    assert score in page.get_by_test_id("verdict-score").inner_text()


def test_two_layer_confession_with_fixed_replies_and_reload(page):
    world = start(page)
    investigate(page, world)
    open_dossier_tab(page, "suspects", world)
    page.get_by_test_id("talk-NPC01").click()
    panel = page.get_by_test_id("interrogation-panel")
    panel.wait_for()
    for evidence in ("E01", "E03"):
        present(page, evidence)
    panel.filter(has_text="我只承认去过").wait_for()
    page.reload()
    page.get_by_test_id("continue-game").click()
    page.get_by_test_id("interrogation-panel").filter(has_text="我只承认去过").wait_for()
    for evidence in ("E02", "E08"):
        present(page, evidence)
    page.get_by_test_id("interrogation-panel").filter(has_text="用镇纸打了陆衡").wait_for()
    page.get_by_test_id("backlog-open").click()
    page.get_by_test_id("conversation-log").filter(has_text="出示证据：E08").wait_for()
    page.get_by_test_id("backlog-close").click()
    page.get_by_test_id("leave-interrogation").click()
    open_dossier_tab(page, "board", world)
    timeline = page.locator("#dossier").get_by_test_id("timeline-T07")
    timeline.wait_for()
    assert "时间未知" in timeline.inner_text()


def test_inspection_and_backpack_release_and_restore_first_person_lock(page):
    from playwright.sync_api import TimeoutError as BrowserTimeout

    page.goto(f"{page.url.rstrip('/')}/?debug3d")
    page.get_by_test_id("start-game").click()
    page.get_by_test_id("prologue-skip").click()
    try:
        page.wait_for_function("() => !!window.__tm3d", timeout=5000)
    except BrowserTimeout:
        pytest.skip("WebGL is unavailable")

    page.evaluate("window.__tm3d.place(-5.4, -3.4, 0, 1.05)")
    page.locator("canvas.world3d").click()
    page.wait_for_function("() => document.pointerLockElement?.classList.contains('world3d')")
    page.evaluate(
        """() => {
            window.__tm3d.place(-4.2, -3.64, 0);
            return window.__tm3d.aimAt('prop:A01');
        }"""
    )
    page.wait_for_function("() => window.__tm3d.state().target === 'prop:A01'")
    page.keyboard.press("e")
    overlay = page.get_by_test_id("inspect-overlay")
    overlay.wait_for()
    page.wait_for_function("() => !document.pointerLockElement")
    page.keyboard.press("e")
    assert overlay.get_by_test_id("inspect-step-1").is_disabled()
    overlay.get_by_test_id("inspect-step-0").click()
    overlay.get_by_test_id("inspect-step-1").click()
    overlay.filter(has_text="E01 · 备用门禁记录").wait_for()
    overlay.get_by_test_id("inspect-close").click()
    overlay.wait_for(state="detached")
    page.wait_for_function("() => !!document.pointerLockElement")

    for close_key in ("b", "Escape"):
        page.keyboard.press("b")
        page.locator("#dossier").wait_for()
        page.wait_for_function("() => !document.pointerLockElement")
        page.keyboard.press(close_key)
        page.locator("#dossier").wait_for(state="hidden")
        page.wait_for_function("() => !!document.pointerLockElement")