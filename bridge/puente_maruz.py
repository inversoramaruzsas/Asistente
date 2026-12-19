"""
Servidor Puente Local · Asistente Maruz S.A.S. (http://127.0.0.1:8765)
1. Persistencia SQLite automática (/api/sync) compartida entre TODOS los navegadores de tu PC (clientes + API Key cifrada).
2. Puente de Chrome aislado en modo solo lectura para escanear el QR oficial de WhatsApp Web (/api/bridge/qr, /api/bridge/status).
3. Sirve también la app web directamente en http://127.0.0.1:8765 y acepta llamadas CORS/Private-Network desde GitHub Pages.
"""

import json
import mimetypes
import socket
import sys
import urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any, Dict

import config
import database
from whatsapp_reader import WhatsAppBridgeWorker

_LOCK_SOCKET = None
_WORKER = WhatsAppBridgeWorker(room_key=config.DEFAULT_SYNC_ROOM)


def acquire_single_instance_lock() -> bool:
    global _LOCK_SOCKET
    s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    try:
        s.bind(("127.0.0.1", config.LOCK_PORT))
        s.listen(1)
        _LOCK_SOCKET = s
        return True
    except OSError:
        s.close()
        return False


def sanitize_room(raw: str) -> str:
    cleaned = "".join(ch for ch in str(raw or "").strip().lower() if ch.isalnum() or ch in ("_", "-"))
    return cleaned[:64] if len(cleaned) >= 6 else config.DEFAULT_SYNC_ROOM


class MaruzBridgeHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt: str, *args: Any) -> None:
        # Log limpio y compacto en consola
        sys.stdout.write(f"[Puente Maruz] {self.command} {self.path}\n")
        sys.stdout.flush()

    def _send_cors_headers(self) -> None:
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, PUT, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, Authorization")
        self.send_header("Access-Control-Allow-Private-Network", "true")
        self.send_header("Cache-Control", "no-store")

    def _send_json(self, payload: Dict[str, Any], status: int = 200) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self._send_cors_headers()
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _read_json_body(self) -> Dict[str, Any]:
        length = int(self.headers.get("Content-Length", "0") or "0")
        if length <= 0:
            return {}
        raw = self.rfile.read(length)
        return json.loads(raw.decode("utf-8"))

    def do_OPTIONS(self) -> None:
        self.send_response(204)
        self._send_cors_headers()
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_GET(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        qs = urllib.parse.parse_qs(parsed.query)

        if path == "/api/health":
            st = _WORKER.get_status()
            self._send_json(
                {
                    "ok": True,
                    "platform": "local-bridge",
                    "ai": False,
                    "kv": True,
                    "bridge": True,
                    "whatsappStatus": st["status"],
                    "cdpPort": config.CHROME_CDP_PORT,
                }
            )
            return

        if path == "/api/sync":
            room = sanitize_room((qs.get("room") or [config.DEFAULT_SYNC_ROOM])[0])
            data = database.get_room_state(room)
            self._send_json({"ok": True, "kvConfigured": True, "storage": "sqlite-local", "data": data})
            return

        if path == "/api/bridge/status":
            self._send_json(_WORKER.get_status())
            return

        if path == "/api/bridge/qr":
            self._send_json(_WORKER.get_qr())
            return

        # Servir el frontend estático de Asistente Maruz desde ../
        self._serve_static_file(path)

    def do_PUT(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        qs = urllib.parse.parse_qs(parsed.query)

        if path == "/api/sync":
            room = sanitize_room((qs.get("room") or [config.DEFAULT_SYNC_ROOM])[0])
            try:
                payload = self._read_json_body()
                saved = database.save_room_state(room, payload)
                self._send_json({"ok": True, "kvConfigured": True, "storage": "sqlite-local", "updatedAt": saved["updatedAt"]})
            except Exception as err:
                self._send_json({"ok": False, "error": str(err)}, 400)
            return

        self._send_json({"ok": False, "error": "Ruta PUT no encontrada"}, 404)

    def do_POST(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path

        if path == "/api/bridge/start":
            body = self._read_json_body()
            room = sanitize_room(body.get("room") or config.DEFAULT_SYNC_ROOM)
            self._send_json(_WORKER.start(room_key=room))
            return

        if path == "/api/bridge/stop":
            self._send_json(_WORKER.stop())
            return

        if path == "/api/bridge/scan-now":
            self._send_json(_WORKER.trigger_scan_now())
            return

        # Endpoint auxiliar para pruebas o webhooks locales hacia el mismo SQLite
        if path == "/api/bridge/ingest":
            try:
                body = self._read_json_body()
                room = sanitize_room(body.get("room") or config.DEFAULT_SYNC_ROOM)
                res = database.correlate_whatsapp_message(
                    room_key=room,
                    raw_phone_or_title=body.get("phone") or body.get("contactName") or "",
                    contact_name=body.get("contactName") or "",
                    message_text=body.get("text") or "",
                    direction=body.get("direction") or "inbound",
                    history_messages=body.get("history") or None,
                )
                self._send_json({"ok": True, **res})
            except Exception as err:
                self._send_json({"ok": False, "error": str(err)}, 400)
            return

        self._send_json({"ok": False, "error": "Ruta POST no encontrada"}, 404)

    def _serve_static_file(self, url_path: str) -> None:
        rel = "index.html" if url_path in ("", "/") else url_path.lstrip("/")
        # Bloquea lectura de archivos internos del servidor/puente
        if rel.startswith(("bridge/", ".git", "worker.js", "wrangler.jsonc")) or ".." in rel:
            self.send_error(403, "Acceso denegado")
            return
        file_path = (config.APP_ROOT / rel).resolve()
        try:
            file_path.relative_to(config.APP_ROOT.resolve())
        except ValueError:
            self.send_error(403, "Acceso denegado")
            return
        if not file_path.exists() or not file_path.is_file():
            self.send_error(404, "No encontrado")
            return

        mime, _ = mimetypes.guess_type(str(file_path))
        data = file_path.read_bytes()
        self.send_response(200)
        self._send_cors_headers()
        self.send_header("Content-Type", mime or "application/octet-stream")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


def main() -> None:
    if not acquire_single_instance_lock():
        print(f"[Puente Maruz] Ya existe una instancia activa en http://{config.BRIDGE_HOST}:{config.BRIDGE_PORT}")
        sys.exit(0)

    database.init_db()
    server = ThreadingHTTPServer((config.BRIDGE_HOST, config.BRIDGE_PORT), MaruzBridgeHandler)
    print("=" * 64)
    print("  ASISTENTE MARUZ · PUENTE LOCAL SQLITE + CHROME WHATSAPP WEB")
    print(f"  App local:    http://{config.BRIDGE_HOST}:{config.BRIDGE_PORT}")
    print(f"  Chrome CDP:   puerto {config.CHROME_CDP_PORT} (perfil aislado asistente_chrome_profile)")
    print(f"  Base SQLite:  {config.DB_PATH}")
    print("  Modo:         SOLO LECTURA en WhatsApp Web (nunca envía mensajes)")
    print("=" * 64)
    sys.stdout.flush()

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n[Puente Maruz] Cerrando ordenadamente...")
        _WORKER.stop()
        server.shutdown()


if __name__ == "__main__":
    main()
