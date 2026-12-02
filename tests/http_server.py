"""Local HTTP server + test driver: `python http_server.py <mmplayer> <script.js>`.

Starts a ThreadingHTTPServer on an ephemeral port, runs mmplayer with
MM_HTTP_BASE set, tears the server down and exits with mmplayer's exit code.
"""
import json
import os
import subprocess
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse


class H(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, *a):
        pass

    def _send(self, code, body=b"", ctype="text/plain", extra=()):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("X-Test", "yes")
        for k, v in extra:
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def _route(self):
        path = urlparse(self.path).path
        n = int(self.headers.get("Content-Length") or 0)
        body = self.rfile.read(n) if n else b""
        if path == "/hello":
            self._send(200, b"hello mmplayer")
        elif path == "/bin":
            self._send(200, bytes(range(256)), "application/octet-stream")
        elif path == "/echo":
            out = {"method": self.command, "body": body.decode(), "x_custom": self.headers.get("X-Custom")}
            self._send(200, json.dumps(out).encode(), "application/json")
        elif path == "/redirect":
            self._send(302, b"", extra=[("Location", "/hello")])
        elif path == "/slow":
            time.sleep(5)
            try:
                self._send(200, b"late")
            except OSError:
                pass
        else:
            self._send(404, b"nope")

    do_GET = do_POST = do_HEAD = _route


def main():
    exe, script = sys.argv[1], sys.argv[2]
    srv = ThreadingHTTPServer(("127.0.0.1", 0), H)
    srv.daemon_threads = True
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    env = dict(os.environ, MM_HTTP_BASE="http://127.0.0.1:%d" % srv.server_address[1])
    env.setdefault("SDL_VIDEODRIVER", "dummy")
    try:
        rc = subprocess.run([exe, script], env=env, timeout=90).returncode
    except subprocess.TimeoutExpired:
        print("mmplayer timed out")
        rc = 124
    srv.shutdown()
    sys.exit(rc)


if __name__ == "__main__":
    main()
