import json
import traceback
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent
TARGET = ROOT / "VideoSpots.json"


class Handler(SimpleHTTPRequestHandler):
    # --- Gestion des erreurs ---
    def _send_json(self, status, payload):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    # --- Pré-vol CORS (si le front est servi sur un autre port) ---
    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()

    # --- Pas de cache : la réactualisation voit toujours les fichiers frais ---
    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def do_GET(self):
        path = self.path.split("?", 1)[0]
        if path == "/__ping":
            self._send_json(200, {"ok": True, "cible": str(TARGET)})
            return
        super().do_GET()

    # --- Enregistrement / réactualisation ---
    def do_POST(self):
        # Nettoyage éventuel de l'URL (ex: /__save_spots?x=1)
        path = self.path.split("?", 1)[0]

        if path == "/__refresh":
            # Réactualise le serveur local : relit la base et renvoie son état.
            # Les fichiers sont servis sans cache (voir end_headers), le front
            # recharge ensuite les spots depuis VideoSpots.json.
            try:
                data = json.loads(TARGET.read_text(encoding="utf-8"))
                n = len(data.get("spotsvideo", []))
            except Exception as e:
                self._send_json(500, {"ok": False, "error": f"Base illisible: {e}"})
                return
            self._send_json(200, {"ok": True, "spots": n})
            return

        if path != "/__save_spots":
            self._send_json(404, {"ok": False, "error": f"Route inconnue: {path}"})
            return

        try:
            length = int(self.headers.get("Content-Length", 0))
            raw = self.rfile.read(length)
            data = json.loads(raw.decode("utf-8"))
        except Exception as e:
            traceback.print_exc()
            self._send_json(400, {"ok": False, "error": f"JSON invalide: {e}"})
            return

        try:
            TARGET.write_text(
                json.dumps(data, ensure_ascii=False, indent=2) + "\n",
                encoding="utf-8"
            )
        except Exception as e:
            traceback.print_exc()
            self._send_json(500, {"ok": False, "error": f"Écriture impossible: {e}"})
            return

        self._send_json(200, {"ok": True})


if __name__ == "__main__":
    print(f"Serveur admin démarré sur http://127.0.0.1:8000")
    print(f"Base cible : {TARGET}")
    ThreadingHTTPServer(("127.0.0.1", 8000), Handler).serve_forever()