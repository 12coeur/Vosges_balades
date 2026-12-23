import json
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent
TARGET = ROOT / "VidéoSpots.json"

class Handler(SimpleHTTPRequestHandler):
    def do_POST(self):
        if self.path != "/__save_spots":
            self.send_error(404)
            return
        raw = self.rfile.read(int(self.headers.get("Content-Length", 0)))
        data = json.loads(raw.decode("utf-8"))
        TARGET.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(b'{"ok":true}')

ThreadingHTTPServer(("127.0.0.1", 8000), Handler).serve_forever()