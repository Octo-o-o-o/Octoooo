"""本机只读 HTTP。默认只绑 127.0.0.1。"""

from __future__ import annotations

import argparse
import json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, unquote, urlparse

from .preview import HTML
from .protocol import ProtocolError, dumps
from .service import MonitorService
from .synthetic import SCENARIOS

DEFAULT_HOST = "127.0.0.1"
DEFAULT_PORT = 8791


def make_handler(service: MonitorService):
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, fmt: str, *args) -> None:
            return

        def _send(self, code: int, body: dict | str, content_type: str = "application/json; charset=utf-8") -> None:
            payload = body if isinstance(body, str) else dumps(body)
            data = payload.encode("utf-8")
            self.send_response(code)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(data)

        def do_OPTIONS(self) -> None:
            self.send_response(204)
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Access-Control-Allow-Methods", "GET,POST,OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "Content-Type")
            self.end_headers()

        def do_POST(self) -> None:
            parsed = urlparse(self.path)
            if parsed.path == "/admin/scenario":
                name = (parse_qs(parsed.query).get("name") or [""])[0]
                try:
                    service.set_scenario(name)
                except KeyError:
                    self._send(400, service.wrap("error", {"code": "bad_scenario", "message": f"unknown {name}", "retryable": False}))
                    return
                self._send(200, service.health())
                return
            if parsed.path.startswith("/v1/"):
                self._send(405, service.reject_write())
                return
            self._send(404, service.wrap("error", {"code": "not_found", "message": "no such path", "retryable": False}))

        def do_GET(self) -> None:
            parsed = urlparse(self.path)
            path = parsed.path
            query = parse_qs(parsed.query)
            cursor = (query.get("cursor") or [None])[0]
            try:
                if path in {"/", "/preview"}:
                    self._send(200, HTML, "text/html; charset=utf-8")
                    return
                if path == "/v1/health":
                    self._send(200, service.health())
                    return
                if path == "/v1/home":
                    self._send(200, service.home())
                    return
                if path == "/v1/inbox":
                    self._send(200, service.inbox(cursor))
                    return
                if path.startswith("/v1/inbox/"):
                    item_id = unquote(path[len("/v1/inbox/") :])
                    page = int((query.get("page") or ["0"])[0])
                    self._send(200, service.inbox_item(item_id, page))
                    return
                if path == "/v1/tasks":
                    self._send(200, service.tasks(cursor))
                    return
                if path.startswith("/v1/tasks/"):
                    self._send(200, service.task_item(unquote(path[len("/v1/tasks/") :])))
                    return
                if path == "/v1/quotas":
                    self._send(200, service.quotas(cursor))
                    return
                if path.startswith("/v1/quotas/"):
                    rest = unquote(path[len("/v1/quotas/") :]).split("/", 1)
                    if len(rest) != 2:
                        raise ProtocolError("not_found", "quota path needs account/window")
                    self._send(200, service.quota_item(rest[0], rest[1]))
                    return
                if path == "/v1/history":
                    self._send(200, service.history(cursor))
                    return
                if path.startswith("/v1/history/"):
                    self._send(200, service.history_item(unquote(path[len("/v1/history/") :])))
                    return
                if path == "/v1/scenarios":
                    self._send(200, service.wrap("health.status", {"scenarios": list(SCENARIOS)}))
                    return
            except ProtocolError as exc:
                self._send(400 if exc.code != "not_found" else 404, service.error(exc))
                return
            except ValueError as exc:
                self._send(400, service.wrap("error", {"code": "bad_request", "message": str(exc), "retryable": False}))
                return
            self._send(404, service.wrap("error", {"code": "not_found", "message": "no such path", "retryable": False}))

    return Handler


def serve(host: str = DEFAULT_HOST, port: int = DEFAULT_PORT, scenario: str = "pending_home") -> ThreadingHTTPServer:
    service = MonitorService(scenario)
    httpd = ThreadingHTTPServer((host, port), make_handler(service))
    return httpd


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="AI Monitor M1 只读合成服务")
    parser.add_argument("--host", default=DEFAULT_HOST, help="默认 127.0.0.1；真机 fetch 才需要局域网地址")
    parser.add_argument("--port", type=int, default=DEFAULT_PORT)
    parser.add_argument("--scenario", default="pending_home", choices=SCENARIOS)
    parser.add_argument("--lan", action="store_true", help="绑定 0.0.0.0，仍是合成数据")
    args = parser.parse_args(argv)
    host = "0.0.0.0" if args.lan else args.host
    httpd = serve(host, args.port, args.scenario)
    print(f"AI Monitor M1 http://127.0.0.1:{args.port}/preview scenario={args.scenario} readonly=1 g0=0", flush=True)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        httpd.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
