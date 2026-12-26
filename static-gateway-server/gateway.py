"""本地同源网关：开发环境替代 Nginx 的静态托管 + API 代理

  /            → 托管 static-v2 静态文件
  /api/*       → 反向代理到 Spring Boot（默认 127.0.0.1:8081，可用 API_PORT 覆盖）
  /ws/*        → WebSocket 隧道到 Spring Boot（/ws/ai 连 OpenClaw 代理）

启动：python3 static-gateway-server/gateway.py 8080
生产环境请使用 Nginx，配置见 deploy/nginx.conf。
"""
import http.client
import os
import select
import socket
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, unquote

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", "static-v2"))
API_HOST = os.environ.get("API_HOST", "127.0.0.1")
API_PORT = int(os.environ.get("API_PORT", "8081"))
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8080

MIME = {
    ".html": "text/html; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".gif": "image/gif",
    ".svg": "image/svg+xml",
    ".ico": "image/x-icon",
    ".woff2": "font/woff2",
    ".map": "application/json",
}


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    server_version = "DentalGateway/1.0"

    def log_message(self, fmt, *args):
        sys.stderr.write("[gw] %s - %s\n" % (self.address_string(), fmt % args))

    # ---------- WebSocket 隧道 ----------
    def _tunnel_ws(self):
        """把 /ws/* 的 Upgrade 请求原样转给后端，然后双向转发字节（等价 nginx proxy_pass + Upgrade）"""
        upstream = socket.create_connection((API_HOST, API_PORT), timeout=10)
        lines = [f"{self.command} {self.path} HTTP/1.1"]
        for k, v in self.headers.items():
            if k.lower() in ("connection", "host"):
                continue
            lines.append(f"{k}: {v}")
        lines.append(f"Host: {API_HOST}:{API_PORT}")
        lines.append("Connection: Upgrade")
        lines.append("")
        lines.append("")
        upstream.sendall("\r\n".join(lines).encode("latin-1"))

        client = self.connection
        client.setblocking(False)
        upstream.setblocking(False)
        sockets = [client, upstream]
        try:
            while True:
                readable, _, errored = select.select(sockets, [], sockets, 120)
                if errored or not readable:
                    break
                for s in readable:
                    try:
                        data = s.recv(65536)
                    except Exception:
                        data = b""
                    if not data:
                        return
                    (upstream if s is client else client).sendall(data)
        except Exception:
            pass
        finally:
            try:
                upstream.close()
            except Exception:
                pass
            self.close_connection = True

    # ---------- 静态 ----------
    def _serve_static(self, path):
        rel = unquote(path.split("?", 1)[0]).lstrip("/")
        if rel == "" or rel.endswith("/"):
            rel = os.path.join(rel, "index.html")
        target = os.path.abspath(os.path.join(ROOT, rel))
        if not target.startswith(ROOT) or not os.path.isfile(target):
            return self._not_found()
        ext = os.path.splitext(target)[1].lower()
        with open(target, "rb") as f:
            body = f.read()
        self.send_response(200)
        self.send_header("Content-Type", MIME.get(ext, "application/octet-stream"))
        self.send_header("Content-Length", str(len(body)))
        # 开发网关：页面与自己的 css/js 一律协商缓存，改完刷新即生效
        if ext in (".html", ".css", ".js") and "/vendor/" not in target:
            self.send_header("Cache-Control", "no-cache, must-revalidate")
        elif "/vendor/" in target or ext in (".png", ".svg", ".webp", ".ico"):
            self.send_header("Cache-Control", "public, max-age=604800")
        else:
            self.send_header("Cache-Control", "public, max-age=3600")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def _not_found(self):
        page = os.path.join(ROOT, "error.html")
        body = b"404 Not Found"
        if os.path.isfile(page):
            with open(page, "rb") as f:
                body = f.read()
        self.send_response(404)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    # ---------- 代理 ----------
    def _proxy(self):
        length = int(self.headers.get("Content-Length", "0") or 0)
        payload = self.rfile.read(length) if length else None
        conn = http.client.HTTPConnection(API_HOST, API_PORT, timeout=30)
        headers = {k: v for k, v in self.headers.items() if k.lower() not in ("host", "connection")}
        headers["X-Forwarded-For"] = self.address_string()
        headers["X-Forwarded-Proto"] = "http"
        try:
            conn.request(self.command, self.path, body=payload, headers=headers)
            resp = conn.getresponse()
            data = resp.read()
            self.send_response(resp.status)
            for k, v in resp.getheaders():
                if k.lower() in ("transfer-encoding", "connection", "content-length"):
                    continue
                self.send_header(k, v)
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            if self.command != "HEAD":
                self.wfile.write(data)
        except Exception as e:
            body = ('{"code":50200,"msg":"上游服务不可用：%s"}' % e).encode()
            self.send_response(502)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
        finally:
            conn.close()

    def _dispatch(self):
        path = urlparse(self.path).path
        if path.startswith("/ws/"):
            return self._tunnel_ws()
        if path.startswith("/api/"):
            return self._proxy()
        if self.command in ("GET", "HEAD"):
            return self._serve_static(self.path)
        return self._not_found()

    do_GET = _dispatch
    do_HEAD = _dispatch
    do_POST = _dispatch
    do_PUT = _dispatch
    do_DELETE = _dispatch

    def do_OPTIONS(self):
        if urlparse(self.path).path.startswith("/api/"):
            return self._proxy()
        self.send_response(204)
        self.send_header("Content-Length", "0")
        self.end_headers()


if __name__ == "__main__":
    if not os.path.isdir(ROOT):
        sys.exit(f"静态目录不存在：{ROOT}")
    srv = ThreadingHTTPServer(("0.0.0.0", PORT), Handler)
    print(f"网关已启动：http://127.0.0.1:{PORT}  （静态 {ROOT} → /api 代理 {API_HOST}:{API_PORT}）")
    srv.serve_forever()
