"""
Servidor Puente Local · Asistente Maruz S.A.S. (http://127.0.0.1:8765)
1. Persistencia SQLite automática (/api/sync) compartida entre TODOS los navegadores de tu PC (clientes + API Key cifrada).
2. Puente de Chrome aislado en modo SOLO LECTURA para WhatsApp Web:
   - NUNCA abre chats sin leer ni contesta llamadas.
   - Escanea conversaciones leídas completas + notas de voz (reproducción + transcripción).
   - Genera DE INMEDIATO el próximo paso sugerido al detectar novedades.
   - Sincroniza bidireccionalmente con tu app publicada en línea (si configuras CLOUDFLARE_WORKER_URL).
3. Sirve audios capturados en /api/bridge/audio/<archivo>, transcripción en /api/bridge/transcribe y sugerencias en /api/bridge/suggest.
"""

import base64
import json
import mimetypes
import re
import socket
import sys
import urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any, Dict

import audio_transcriber
import auto_suggester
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
                    "ai": bool(config.GEMINI_API_KEY),
                    "bridgeAi": True,
                    "kv": True,
                    "bridge": True,
                    "audioTranscribe": True,
                    "whisperAvailable": st["whisperAvailable"],
                    "cloudMirrorConfigured": st["cloudMirrorConfigured"],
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

        if path.startswith("/api/bridge/audio/"):
            fname = path.split("/api/bridge/audio/", 1)[1]
            self._serve_cached_audio(fname)
            return

        self._serve_static_file(path)

    def do_PUT(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        qs = urllib.parse.parse_qs(parsed.query)

        if path == "/api/sync":
            room = sanitize_room((qs.get("room") or [config.DEFAULT_SYNC_ROOM])[0])
            try:
                payload = self._read_json_body()
                saved = database.save_room_state(room, payload, merge_existing=True)
                if config.CLOUDFLARE_WORKER_URL:
                    _WORKER.sync_cloud_bidirectional(push_after=True)
                self._send_json({"ok": True, "kvConfigured": True, "storage": "sqlite-local", "updatedAt": saved["updatedAt"]})
            except Exception as err:
                self._send_json({"ok": False, "error": str(err)}, 400)
            return

        self._send_json({"ok": False, "error": "Ruta PUT no encontrada"}, 404)

    def do_POST(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path

        if path == "/api/ai":
            if not config.GEMINI_API_KEY:
                self._send_json({"ok": False, "error": "No hay GEMINI_API_KEY configurada en .env del puente PC."}, 503)
                return
            try:
                import urllib.request
                body = self._read_json_body()
                if body.get("ping"):
                    ping_payload = {
                        "contents": [{"role": "user", "parts": [{"text": "Responde únicamente: OK"}]}],
                        "generationConfig": {"temperature": 0.1},
                    }
                    last_err = ""
                    for model in ("gemini-2.5-flash", "gemini-2.0-flash", "gemini-flash-lite-latest"):
                        url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={config.GEMINI_API_KEY}"
                        req = urllib.request.Request(
                            url,
                            data=json.dumps(ping_payload).encode("utf-8"),
                            headers={"Content-Type": "application/json"},
                            method="POST",
                        )
                        try:
                            with urllib.request.urlopen(req, timeout=20) as resp:
                                if resp.status == 200:
                                    self._send_json({"ok": True, "model": f"Gemini PC ({model})", "pong": "OK"})
                                    return
                        except Exception as exc:
                            last_err = str(exc)
                    self._send_json({"ok": False, "error": last_err or "No respondió Gemini desde el puente PC."}, 502)
                    return

                system_prompt = str(body.get("systemPrompt") or "")[:28000]
                turns = body.get("turns") if isinstance(body.get("turns"), list) else []
                images = body.get("images") if isinstance(body.get("images"), list) else []

                contents = []
                for idx, t in enumerate(turns[-36:]):
                    parts: Any = [{"text": str(t.get("content") or "")[:6000]}]
                    if idx == len(turns[-36:]) - 1 and images:
                        for img_url in images[-4:]:
                            m = re.match(r"^data:(image/[a-zA-Z0-9.+-]+);base64,(.+)$", str(img_url or ""))
                            if m:
                                parts.append({"inlineData": {"mimeType": m.group(1), "data": m.group(2)}})
                    contents.append({"role": "model" if t.get("role") == "assistant" else "user", "parts": parts})

                gem_payload = {
                    "systemInstruction": {"parts": [{"text": system_prompt}]},
                    "contents": contents,
                    "generationConfig": {"temperature": 0.65, "responseMimeType": "application/json"},
                }
                last_err = ""
                for model in ("gemini-2.5-flash", "gemini-2.0-flash", "gemini-flash-lite-latest"):
                    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={config.GEMINI_API_KEY}"
                    req = urllib.request.Request(
                        url,
                        data=json.dumps(gem_payload).encode("utf-8"),
                        headers={"Content-Type": "application/json"},
                        method="POST",
                    )
                    try:
                        with urllib.request.urlopen(req, timeout=35) as resp:
                            data = json.loads(resp.read().decode("utf-8"))
                            raw_text = (
                                data.get("candidates", [{}])[0]
                                .get("content", {})
                                .get("parts", [{}])[0]
                                .get("text", "")
                            )
                            parsed_json = auto_suggester._extract_json_block(raw_text)
                            if parsed_json:
                                self._send_json(
                                    {
                                        "ok": True,
                                        "model": f"Gemini PC ({model})",
                                        "visionUsed": bool(images),
                                        "parsed": parsed_json,
                                    }
                                )
                                return
                    except Exception as exc:
                        last_err = str(exc)
                self._send_json({"ok": False, "error": last_err or "Gemini PC no devolvió JSON válido."}, 502)
            except Exception as err:
                self._send_json({"ok": False, "error": str(err)}, 500)
            return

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

        if path == "/api/bridge/transcribe":
            try:
                body = self._read_json_body()
                raw_b64 = str(body.get("audioBase64") or body.get("audioDataUrl") or "")
                mime = str(body.get("mimeType") or "audio/ogg")
                if raw_b64.startswith("data:"):
                    header, b64_part = raw_b64.split(",", 1)
                    m = re.match(r"data:([^;]+)", header)
                    if m:
                        mime = m.group(1)
                    raw_b64 = b64_part
                audio_bytes = base64.b64decode(raw_b64) if raw_b64 else b""
                if not audio_bytes:
                    self._send_json({"ok": False, "error": "Audio vacío"}, 400)
                    return
                res = audio_transcriber.transcribe_and_store_audio(
                    audio_bytes=audio_bytes,
                    mime_type=mime,
                    dom_transcript=str(body.get("domTranscript") or ""),
                )
                self._send_json(res)
            except Exception as err:
                self._send_json({"ok": False, "error": str(err)}, 400)
            return

        if path == "/api/bridge/suggest":
            try:
                body = self._read_json_body()
                client = body.get("client")
                if not isinstance(client, dict):
                    room = sanitize_room(body.get("room") or config.DEFAULT_SYNC_ROOM)
                    cid = str(body.get("clientId") or "")
                    state = database.get_room_state(room) or {}
                    client = next((c for c in (state.get("clients") or []) if c.get("id") == cid), None)
                if not client:
                    self._send_json({"ok": False, "error": "Cliente no encontrado"}, 404)
                    return
                suggestion = auto_suggester.generate_next_step(client)
                self._send_json({"ok": True, "suggestion": suggestion})
            except Exception as err:
                self._send_json({"ok": False, "error": str(err)}, 400)
            return

        if path == "/api/bridge/ingest":
            try:
                body = self._read_json_body()
                room = sanitize_room(body.get("room") or config.DEFAULT_SYNC_ROOM)
                audio_meta = None
                raw_audio = str(body.get("audioBase64") or body.get("audioDataUrl") or "")
                if raw_audio:
                    mime = str(body.get("audioMime") or "audio/ogg")
                    if raw_audio.startswith("data:"):
                        header, raw_audio = raw_audio.split(",", 1)
                        m = re.match(r"data:([^;]+)", header)
                        if m:
                            mime = m.group(1)
                    audio_meta = audio_transcriber.transcribe_and_store_audio(
                        audio_bytes=base64.b64decode(raw_audio),
                        mime_type=mime,
                        dom_transcript=str(body.get("domTranscript") or ""),
                    )

                msg_text = str(body.get("text") or "")
                if audio_meta and audio_meta.get("transcript") and not msg_text:
                    msg_text = f"🎙️ [Audio transcrito]: {audio_meta['transcript']}"

                res = database.correlate_whatsapp_message(
                    room_key=room,
                    raw_phone_or_title=body.get("phone") or body.get("contactName") or "",
                    contact_name=body.get("contactName") or "",
                    message_text=msg_text,
                    direction=body.get("direction") or "inbound",
                    history_messages=body.get("history") or None,
                    audio_meta=audio_meta,
                    unread_protected=bool(body.get("unreadProtected", False)),
                    auto_suggest=bool(body.get("autoSuggest", True)),
                )
                if res.get("inserted") and config.CLOUDFLARE_WORKER_URL:
                    _WORKER.sync_cloud_bidirectional(push_after=True)
                self._send_json({"ok": True, **res, "audio": audio_meta})
            except Exception as err:
                self._send_json({"ok": False, "error": str(err)}, 400)
            return

        self._send_json({"ok": False, "error": "Ruta POST no encontrada"}, 404)

    def _serve_cached_audio(self, filename: str) -> None:
        if not re.match(r"^[a-zA-Z0-9_.-]+$", filename) or ".." in filename:
            self.send_error(403, "Nombre de audio inválido")
            return
        file_path = (config.AUDIO_CACHE_DIR / filename).resolve()
        try:
            file_path.relative_to(config.AUDIO_CACHE_DIR.resolve())
        except ValueError:
            self.send_error(403, "Acceso denegado")
            return
        if not file_path.exists() or not file_path.is_file():
            self.send_error(404, "Audio no encontrado")
            return
        mime, _ = mimetypes.guess_type(str(file_path))
        if filename.endswith(".ogg") or filename.endswith(".opus"):
            mime = "audio/ogg"
        data = file_path.read_bytes()
        self.send_response(200)
        self._send_cors_headers()
        self.send_header("Content-Type", mime or "audio/ogg")
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def _serve_static_file(self, url_path: str) -> None:
        rel = "index.html" if url_path in ("", "/") else url_path.lstrip("/")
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
    config.AUDIO_CACHE_DIR.mkdir(parents=True, exist_ok=True)
    server = ThreadingHTTPServer((config.BRIDGE_HOST, config.BRIDGE_PORT), MaruzBridgeHandler)
    print("=" * 68)
    print("  ASISTENTE MARUZ · PUENTE LOCAL SQLITE + CHROME WHATSAPP WEB")
    print(f"  App local:      http://{config.BRIDGE_HOST}:{config.BRIDGE_PORT}")
    print(f"  Chrome CDP:     puerto {config.CHROME_CDP_PORT} (perfil asistente_chrome_profile)")
    print(f"  Base SQLite:    {config.DB_PATH}")
    print(f"  Audio/Whisper:  {'faster-whisper LOCAL OK' if audio_transcriber.is_faster_whisper_available() else 'Gemini/Nube o instalar faster-whisper'}")
    print(f"  Nube online:    {config.CLOUDFLARE_WORKER_URL or 'Solo local PC (configura CLOUDFLARE_WORKER_URL en .env para celular)'}")
    print("  Protecciones:   SOLO LECTURA | NO abre chats sin leer | NO contesta llamadas")
    print("=" * 68)
    sys.stdout.flush()

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n[Puente Maruz] Cerrando ordenadamente...")
        _WORKER.stop()
        server.shutdown()


if __name__ == "__main__":
    main()
