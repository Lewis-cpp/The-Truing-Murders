"""v0.6 acceptance: real browser paths over the built frontend, fixed replies only."""

import pytest

pytestmark = pytest.mark.e2e

ACTIONS = [f"A{i:02d}" for i in range(1, 13)]


def open_survey(page):
    """With WebGL the survey list lives in the [M] floorplan; without it, it is always shown."""
    toggle = page.get_by_test_id("open-floorplan")
    fallback = page.get_by_test_id("webgl-use-2d")
    toggle.or_(fallback).wait_for()
    if fallback.is_visible():
        fallback.click()
    elif toggle.get_attribute("aria-expanded") != "true":
        toggle.click()
    page.get_by_test_id("action-A01").wait_for()


def open_dossier_tab(page, tab):
    """The HUD dock opens the dossier; its remaining tabs live inside the drawer."""
    trigger = page.get_by_test_id("dock-evidence")
    if trigger.get_attribute("aria-pressed") != "true":
        trigger.click()
    page.get_by_test_id(f"dossier-{tab}").click()


def survey(page, action):
    """Investigates one action from the survey list. On the 3D floor the list opens the
    inspection shell, finished with its 「直接完成勘验」 shortcut; without WebGL it is immediate."""
    page.get_by_test_id(f"action-{action}").click()
    done = f'[data-testid="action-{action}"][data-completed="true"]'
    page.wait_for_selector(f'[data-testid="inspect-overlay"], {done}', state="attached")
    if page.get_by_test_id("inspect-overlay").count():
        page.get_by_test_id("inspect-complete").click()
        page.locator(done).wait_for(state="attached")
        page.get_by_test_id("inspect-close").click()


def start(page):
    page.get_by_test_id("start-game").click()
    page.get_by_test_id("prologue-skip").click()
    open_survey(page)


def show_room_of(page, action):
    """The stage shows one room at a time: switch to the room that owns the action."""
    room = page.locator(f'[data-testid^="scene-S"]:has([data-testid="action-{action}"])')
    scene_id = room.get_attribute("data-testid").removeprefix("scene-")
    page.get_by_test_id(f"scene-tab-{scene_id}").click()


def investigate(page, actions=ACTIONS):
    for action in actions:
        show_room_of(page, action)
        survey(page, action)
        page.locator(f'[data-testid="action-{action}"][data-completed="true"]').wait_for()
        # The bag lives in the closed dossier: the item is there, not on screen.
        page.get_by_test_id(f"evidence-E{action[1:]}").wait_for(state="attached")


def present(page, evidence):
    question = f"{evidence} 这份材料你怎么解释？"
    page.get_by_test_id("chat-input").fill(question)
    page.get_by_test_id("chat-send").click()
    page.get_by_test_id("conversation-log").filter(has_text=question).wait_for()


def accuse(page, culprit, weapon, motive, steps):
    # The dock owns accusation in 3D; the 2D board carries the same CTA as a section.
    dock = page.get_by_test_id("dock-accusation")
    board = page.get_by_test_id("board-accusation-submit")
    if dock.count() and dock.is_visible():
        dock.click()
    elif board.count() and board.is_visible():
        board.click()
    else:
        page.get_by_test_id("open-accusation").click()
    form = page.get_by_test_id("accusation-form")
    form.wait_for()
    for option in (culprit, weapon, motive):
        page.get_by_test_id(f"option-{option}").click()
    for step in steps:
        page.get_by_test_id(f"step-{step}").click()
    page.get_by_test_id("confirm-accusation").click()
    page.get_by_test_id("submit-accusation").click()
    page.get_by_test_id("review-panel").wait_for()


def test_no_confession_path_scores_full_marks(page):
    start(page)
    investigate(page)
    assert "深入调查" in page.get_by_test_id("phase").inner_text()
    accuse(page, "NPC01", "W01", "M01", ["P_ENTER", "P_ATTACK", "P_STAGE"])
    assert page.get_by_test_id("verdict-category").inner_text().strip() == "正确"
    assert "100.00" in page.get_by_test_id("verdict-score").inner_text()
    assert "21:12" in page.get_by_test_id("review-panel").inner_text()
    page.get_by_test_id("finish-review").click()
    page.get_by_test_id("phase").filter(has_text="已结束").wait_for()
    # 结案复盘结束后有明确的出口，回到案件目录。
    page.get_by_test_id("return-home").click()
    page.get_by_test_id("case-menu").wait_for()


@pytest.mark.parametrize(
    ("culprit", "weapon", "motive", "steps", "category", "score"),
    [
        ("NPC01", "W02", "M03", ["P_CUT_POWER"], "部分正确", "40.00"),
        ("NPC03", "W01", "M01", ["P_ENTER", "P_ATTACK", "P_STAGE"], "错误", "60.00"),
    ],
)
def test_partial_and_wrong_verdicts(page, culprit, weapon, motive, steps, category, score):
    start(page)
    investigate(page)
    accuse(page, culprit, weapon, motive, steps)
    assert page.get_by_test_id("verdict-category").inner_text().strip() == category
    assert score in page.get_by_test_id("verdict-score").inner_text()


def test_two_layer_confession_with_fixed_replies_and_reload(page):
    start(page)
    investigate(page)
    open_dossier_tab(page, "suspects")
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
    assert "E08 这份材料你怎么解释？" in page.get_by_test_id("conversation-log").inner_text()
    page.get_by_test_id("leave-interrogation").click()
    open_dossier_tab(page, "board")
    page.get_by_test_id("timeline-T07").wait_for()
    assert "时间未知" in page.get_by_test_id("timeline-T07").inner_text()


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
