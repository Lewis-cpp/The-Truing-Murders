#!/usr/bin/env python3
"""Cross-platform zero-dependency launcher for The Truing Murders Noir Presentation.

Supports HTTP Range requests (206 Partial Content) so the intro MP4 video
streams and scrubs smoothly in Chrome, Edge, Safari, and Firefox.

Usage:
    python presentation-noir/serve.py
    python3 presentation-noir/serve.py 4180
"""

from __future__ import annotations

import functools
import http.server
import os
import re
import socketserver
import sys
import threading
import webbrowser
from pathlib import Path

RANGE_RE = re.compile(r"bytes=(\d*)-(\d*)")


class RangeHTTPRequestHandler(http.server.SimpleHTTPRequestHandler):
    def send_head(self):  # type: ignore[override]
        path = self.translate_path(self.path)
        if os.path.isdir(path) or not os.path.exists(path):
            return super().send_head()

        range_header = self.headers.get("Range")
        if not range_header:
            return super().send_head()

        match = RANGE_RE.match(range_header.strip())
        if not match:
            return super().send_head()

        file_size = os.path.getsize(path)
        start_str, end_str = match.groups()
        start = int(start_str) if start_str else 0
        end = int(end_str) if end_str else file_size - 1
        if start >= file_size or start > end:
            self.send_error(416, "Requested Range Not Satisfiable")
            return None
        end = min(end, file_size - 1)
        length = end - start + 1

        f = open(path, "rb")
        f.seek(start)
        self.send_response(206)
        self.send_header("Content-Type", self.guess_type(path))
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Content-Range", f"bytes {start}-{end}/{file_size}")
        self.send_header("Content-Length", str(length))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self._range_remaining = length
        return f

    def copyfile(self, source, outputfile) -> None:  # type: ignore[override]
        remaining = getattr(self, "_range_remaining", None)
        try:
            if remaining is None:
                super().copyfile(source, outputfile)
                return
            self._range_remaining = None
            bufsize = 64 * 1024
            while remaining > 0:
                chunk = source.read(min(bufsize, remaining))
                if not chunk:
                    break
                outputfile.write(chunk)
                remaining -= len(chunk)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def end_headers(self) -> None:
        if "Accept-Ranges" not in str(self._headers_buffer):
            self.send_header("Accept-Ranges", "bytes")
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


class ThreadedTCPServer(socketserver.ThreadingMixIn, socketserver.TCPServer):
    daemon_threads = True
    allow_reuse_address = True


def main() -> None:
    args = [a for a in sys.argv[1:] if a != "--no-open"]
    no_open = "--no-open" in sys.argv[1:]
    port = int(args[0]) if args else 4180

    pres_dir = Path(__file__).resolve().parent
    repo_root = pres_dir.parent
    url = f"http://127.0.0.1:{port}/presentation-noir/"

    handler = functools.partial(RangeHTTPRequestHandler, directory=str(repo_root))

    with ThreadedTCPServer(("127.0.0.1", port), handler) as httpd:
        print("=" * 66)
        print("《图灵谋杀案》Dark Noir 互动课堂汇报已启动")
        print(f"  访问地址：{url}")
        print("  开场视频：Space/点击 有声播放 · P 暂停 · → 随时切入片头")
        print("  汇报操控：Space/→ 推进 · ← 回退 · O 全景 · 1-4 问答 · N 提词 · F 全屏")
        print("  按 Ctrl+C 停止服务")
        print("=" * 66)
        if not no_open:
            threading.Timer(0.6, lambda: webbrowser.open(url)).start()
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            print("\n已停止演示服务。")


if __name__ == "__main__":
    main()
