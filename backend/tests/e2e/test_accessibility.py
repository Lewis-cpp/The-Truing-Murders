"""v1.0 acceptance: viewports, zoom, keyboard, contrast and reduced motion in a real browser."""

from pathlib import Path

import pytest

pytestmark = pytest.mark.e2e

AXE = Path(__file__).resolve().parents[3] / "frontend/node_modules/axe-core/axe.min.js"
VIEWPORTS = [(1366, 768), (1920, 1080), (390, 844)]


def no_horizontal_scroll(page) -> bool:
    return page.evaluate(
        "document.documentElement.scrollWidth <= document.documentElement.clientWidth"
    )


def done_selector(action: str) -> str:
    """The 3D survey updates the action button; the 2D room page updates its card."""
    return (
        f'[data-testid="action-{action}"][data-completed="true"], '
        f'[data-testid="room-card-{action}"][data-state="done"]'
    )


def open_survey(page) -> bool:
    """Returns True on the live 3D floor (its survey list lives in the [M] floorplan).
    Without WebGL the 2D map only shows rooms, so open the first one for its survey."""
    page.get_by_test_id("start-game").click()
    page.get_by_test_id("prologue-skip").click()
    toggle = page.get_by_test_id("open-floorplan")
    fallback = page.get_by_test_id("webgl-use-2d")
    toggle.or_(fallback).wait_for()
    if toggle.is_visible():
        toggle.click()
        return True
    fallback.click()
    page.get_by_test_id("room-S01").click()
    page.get_by_test_id("room-backdrop").wait_for()
    return False


def survey(page, action: str):
    """Opens the inspection shell and completes one action from the survey list."""
    page.get_by_test_id(f"action-{action}").click()
    page.get_by_test_id("inspect-overlay").wait_for()
    page.get_by_test_id("inspect-complete").click()
    page.locator(done_selector(action)).wait_for(state="attached")
    page.get_by_test_id("inspect-close").click()


def start_and_open_scene(page):
    world = open_survey(page)
    survey(page, "A01")
    page.get_by_test_id("evidence-E01").wait_for(state="attached")
    return world


@pytest.mark.parametrize(("width", "height"), VIEWPORTS)
def test_layouts_fit_without_horizontal_scrolling(page, width, height):
    page.set_viewport_size({"width": width, "height": height})
    start_and_open_scene(page)
    assert no_horizontal_scroll(page)
    page.get_by_test_id("action-A02").wait_for()


def test_two_hundred_percent_zoom_keeps_everything_usable(page):
    page.set_viewport_size({"width": 683, "height": 384})  # 1366x768 at 200%
    start_and_open_scene(page)
    assert no_horizontal_scroll(page)
    survey(page, "A02")
    page.get_by_test_id("evidence-E02").wait_for(state="attached")


def test_core_path_with_the_keyboard_only(page):
    def tab_to(test_id, limit=200):
        for _ in range(limit):
            page.keyboard.press("Tab")
            if page.evaluate(
                "(id) => document.activeElement?.closest(`[data-testid='${id}']`) !== null", test_id
            ):
                return
        raise AssertionError(f"could not reach {test_id} with Tab")

    if page.get_by_test_id("boot-screen").count():
        page.keyboard.press("Escape")
    tab_to("start-game")
    page.keyboard.press("Enter")
    page.get_by_test_id("prologue-skip").wait_for()
    tab_to("prologue-skip")
    page.keyboard.press("Enter")
    toggle = page.get_by_test_id("open-floorplan")
    toggle.or_(page.get_by_test_id("webgl-use-2d")).wait_for()
    world = toggle.is_visible()
    if world:
        # Back in the 3D view (nothing focused) Tab opens the dossier; Esc closes it.
        page.evaluate("document.activeElement?.blur()")
        page.keyboard.press("Tab")
        page.locator("#dossier").wait_for()
        page.keyboard.press("Escape")
        page.locator("#dossier").wait_for(state="hidden")
        # The survey lives behind [M]. Use the documented shortcut so the empty-stage
        # Tab handler cannot reopen the drawer while focus moves into the list.
        page.keyboard.press("m")
        page.locator("#floorplan").wait_for()
    else:
        tab_to("webgl-use-2d")
        page.keyboard.press("Enter")
        tab_to("room-S01")
        page.keyboard.press("Enter")
        page.get_by_test_id("room-backdrop").wait_for()
    for action, evidence in (("A01", "E01"), ("A02", "E02")):
        tab_to(f"action-{action}")
        page.keyboard.press("Enter")
        page.get_by_test_id("inspect-overlay").wait_for()
        tab_to("inspect-complete")
        page.keyboard.press("Enter")
        page.locator(done_selector(action)).wait_for(state="attached")
        page.get_by_test_id(f"evidence-{evidence}").wait_for(state="attached")
        page.keyboard.press("Escape")
        page.get_by_test_id("inspect-overlay").wait_for(state="detached")
    if world:
        page.keyboard.press("Escape")
        page.locator("#floorplan").wait_for(state="hidden")
    page.keyboard.press("b")
    page.locator("#dossier").wait_for()
    if world:
        tab_to("dossier-suspects")
        page.keyboard.press("Enter")
    tab_to("talk-NPC01")
    page.keyboard.press("Enter")
    page.get_by_test_id("interrogation-panel").wait_for()
    # Evidence is presented from the dossier rail (E), then reviewed in the backlog (H).
    page.keyboard.press("e")
    tab_to("present-E01")
    page.keyboard.press("Enter")
    page.get_by_test_id("present-card").wait_for()
    page.keyboard.press("h")
    page.get_by_test_id("backlog").wait_for()
    page.get_by_test_id("conversation-log").filter(has_text="出示证据：E01").wait_for()
    page.keyboard.press("Escape")
    tab_to("leave-interrogation")
    page.keyboard.press("Enter")
    page.get_by_test_id("interrogation-panel").wait_for(state="detached")
    if world:
        page.keyboard.press("f")  # 3D shortcut for the accusation form
    else:
        tab_to("board-accusation-submit", limit=400)
        page.keyboard.press("Enter")
    page.get_by_test_id("accusation-form").wait_for()
    status = page.locator('[role="status"]').first
    assert status.get_attribute("aria-live") in ("polite", None)


def test_no_serious_accessibility_violations(page):
    assert AXE.is_file(), "install axe-core in frontend/ (npm ci)"
    start_and_open_scene(page)
    page.add_script_tag(path=str(AXE))
    result = page.evaluate("async () => await axe.run(document, {resultTypes: ['violations']})")
    serious = [
        (v["id"], [node["target"] for node in v["nodes"]])
        for v in result["violations"]
        if v["impact"] in ("serious", "critical")
    ]
    assert serious == [], f"serious/critical axe violations: {serious}"


def test_reduced_motion_turns_motion_off(servers, db):
    from playwright.sync_api import sync_playwright

    with sync_playwright() as playwright:
        browser = playwright.chromium.launch()
        context = browser.new_context(reduced_motion="reduce")
        page = context.new_page()
        page.goto(servers)
        duration = page.evaluate(
            "getComputedStyle(document.documentElement).getPropertyValue('--tm-motion-duration').trim()"
        )
        assert duration in ("0ms", "0s")
        browser.close()
