"""Exercise the default 2D entry with provider access disabled in the shared fixture."""

import pytest
from playwright.sync_api import expect

pytestmark = pytest.mark.e2e


def test_free_question_and_three_tangents(browser_page, servers):
    page = browser_page
    page.goto(servers)
    button = page.get_by_test_id
    page.keyboard.press("Escape")
    for step in ("new-game", "enter-office", "room-back", "board-talk-7", "question-hint"):
        button(step).click()
    samples = page.locator("#sample-questions button")
    expect(samples).to_have_count(4)
    samples.filter(has_text="合照").click()
    box = page.get_by_role("textbox", name="自由追问")
    expect(box).to_have_value("说说合照上那张桌子的事吧。")
    box.fill("说说合照中的桌子吧")
    box.press("Enter")
    expect(page.locator('article[data-action="photo"]')).to_have_count(1)
    for question in ("你喜欢喝奶茶吗？", "今天的天气如何？", "加个微信？"):
        box.fill(question)
        box.press("Enter")
        expect(page.locator("article.latest .me")).to_contain_text(question)
    expect(page.locator(".end-talk")).to_be_visible()
    expect(box).to_have_count(0)
    expect(button("murder-board")).to_be_visible(timeout=9000)
    button("board-talk-7").click()
    expect(box).to_be_enabled()
    expect(page.locator('article[data-action="photo"]')).to_have_count(1)
