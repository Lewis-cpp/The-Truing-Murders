"""Browser end-to-end fixtures: a real uvicorn on the test database and `vite preview`.

Run with: uv run pytest tests/e2e -m e2e   (needs `npm run build` and Playwright Chromium)
"""

import os
import shutil
import socket
import subprocess
import sys
import time
from pathlib import Path

import pytest

FRONTEND = Path(__file__).resolve().parents[3] / "frontend"
BACKEND = Path(__file__).resolve().parents[2]
WEB = "http://127.0.0.1:4173"


def wait_for(port: int, process: subprocess.Popen, seconds: float = 30) -> None:
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        if process.poll() is not None:
            raise RuntimeError(f"process exited early with {process.returncode}")
        with socket.socket() as probe:
            if probe.connect_ex(("127.0.0.1", port)) == 0:
                return
        time.sleep(0.2)
    raise RuntimeError(f"port {port} did not open")


@pytest.fixture(scope="session")
def servers(migrated_url):
    assert (FRONTEND / "dist/index.html").is_file(), "run `npm run build` in frontend/ first"
    env = {
        **os.environ,
        "DATABASE_URL": migrated_url,
        "LLM_ENABLED": "false",
        "ALLOWED_ORIGINS": f'["{WEB}"]',
        "COOKIE_SECURE": "false",
    }
    api = subprocess.Popen(
        [
            sys.executable,
            "-m",
            "uvicorn",
            "backend.main:app",
            "--host",
            "127.0.0.1",
            "--port",
            "8000",
        ],
        cwd=BACKEND,
        env=env,
    )
    # Start the Vite CLI through node directly: on Windows the .cmd launcher is a wrapper
    # whose child outlives `terminate()` and holds the preview port for the next run.
    vite = FRONTEND / "node_modules/vite/bin/vite.js"
    web = subprocess.Popen(
        [shutil.which("node") or "node", str(vite), "preview", "--port", "4173", "--strictPort"],
        cwd=FRONTEND,
    )
    try:
        wait_for(8000, api)
        wait_for(4173, web)
        yield WEB
    finally:
        for process in (web, api):
            process.terminate()
            try:
                process.wait(timeout=10)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait(timeout=10)


@pytest.fixture
def browser_page(servers, db):
    from playwright.sync_api import sync_playwright

    with sync_playwright() as playwright:
        browser = playwright.chromium.launch()
        context = browser.new_context(viewport={"width": 1366, "height": 768})
        page = context.new_page()
        page.set_default_timeout(10_000)
        yield page
        browser.close()


@pytest.fixture
def page(browser_page, servers):
    """Keep the original 3D and dossier checks on the classic entry point."""
    browser_page.goto(f"{servers}/classic/")
    return browser_page
