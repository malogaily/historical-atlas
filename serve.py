"""Local development server for the Historical Atlas.

Usage:  python serve.py [port]      (default port 8080)
Then open http://127.0.0.1:8080
Caching is disabled so edits show up on reload.
"""
import http.server
import socketserver
import sys
from pathlib import Path


class NoCacheHandler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map,
                      ".js": "text/javascript", ".json": "application/json",
                      ".geojson": "application/geo+json", ".svg": "image/svg+xml",
                      ".webmanifest": "application/manifest+json", ".woff2": "font/woff2"}

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(Path(__file__).parent), **kwargs)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8080
    socketserver.ThreadingTCPServer.allow_reuse_address = True
    with socketserver.ThreadingTCPServer(("127.0.0.1", port), NoCacheHandler) as httpd:
        print(f"Historical Atlas running at http://127.0.0.1:{port}")
        httpd.serve_forever()
