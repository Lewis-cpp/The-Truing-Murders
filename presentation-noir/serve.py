#!/usr/bin/env python3
"""Cross-platform zero-dependency launcher for The Truing Murders Noir Presentation.

Works identically on Windows, macOS, and Linux:
    python presentation-noir/serve.py
    python3 presentation-noir/serve.py 4180
"""

from __future__ import annotations

import functools
import http.server
import socketserver
import sys
import threading
import webbrowser
from pathlib import Path


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self) -> None:
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


def main() -> None:
    args = [a for a in sys.argv[1:] if a != "--no-open"]
    no_open = "--no-open" in sys.argv[1:]
    port = int(args[0]) if args else 4180

    pres_dir = Path(__file__).resolve().parent
    repo_root = pres_dir.parent
    url = f"http://127.0.0.1:{port}/presentation-noir/"

    handler = functools.partial(QuietHandler, directory=str(repo_root))
    socketserver.TCPServer.allow_reuse_address = True

    with socketserver.TCPServer(("127.0.0.1", port), handler) as httpd:
        print("=" * 64)
        print("《图灵谋杀案》Dark Noir 互动课堂汇报已启动")
        print(f"  访问地址：{url}")
        print("  快捷键：Space/→ 推进 · ← 回退 · O 全景 · 1-4 问答 · N 提词 · M 音效 · F 全屏")
        print("  按 Ctrl+C 停止服务")
        print("=" * 64)
        if not no_open:
            threading.Timer(0.6, lambda: webbrowser.open(url)).start()
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            print("\n已停止演示服务。")


if __name__ == "__main__":
    main()
