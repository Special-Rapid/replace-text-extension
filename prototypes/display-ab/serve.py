"""人工fixtureだけをlocalhostへ配信する開発用server。"""
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from urllib.parse import urlsplit

HERE = Path(__file__).resolve().parent
FILES = {
    "/prototypes/display-ab/": (HERE / "index.html", "text/html; charset=utf-8"),
    "/prototypes/display-ab/style.css": (HERE / "style.css", "text/css; charset=utf-8"),
    "/prototypes/display-ab/prototype.js": (HERE / "prototype.js", "text/javascript; charset=utf-8"),
    "/src/shared/text-replacer.js": (HERE.parent.parent / "src/shared/text-replacer.js", "text/javascript; charset=utf-8"),
}


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        entry = FILES.get(urlsplit(self.path).path)
        if entry is None:
            self.send_error(404)
            return
        path, content_type = entry
        data = path.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Security-Policy", "default-src 'self'; connect-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'")
        self.end_headers()
        self.wfile.write(data)


if __name__ == "__main__":
    print("http://127.0.0.1:8798/prototypes/display-ab/", flush=True)
    HTTPServer(("127.0.0.1", 8798), Handler).serve_forever()
