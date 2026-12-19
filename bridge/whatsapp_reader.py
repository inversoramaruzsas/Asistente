"""
Observador Solo Lectura de WhatsApp Web en Chrome Aislado (CDP 9335).
- Lanza un perfil Chrome dedicado (asistente_chrome_profile) sin interferir con Chrome normal ni con el bot Meta (9333).
- Captura el QR oficial de https://web.whatsapp.com para mostrarlo dentro de Asistente Maruz.
- Mientras la sesión esté activa, lee conversaciones nuevas en modo SOLO LECTURA (nunca escribe ni envía nada en WhatsApp)
  y las correlaciona en SQLite (asistente_maruz.db) + opcionalmente en Cloudflare KV.
"""

import base64
import json
import os
import random
import subprocess
import threading
import time
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

import config
import database

try:
    from playwright.sync_api import sync_playwright
    PLAYWRIGHT_AVAILABLE = True
except Exception:
    sync_playwright = None
    PLAYWRIGHT_AVAILABLE = False


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def _find_chrome_executable() -> Optional[str]:
    for cand in config.CHROME_CANDIDATES:
        if cand and Path(cand).exists():
            return cand
    return None


def _cdp_is_alive(port: int) -> bool:
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/json/version", timeout=1.5) as resp:
            return resp.status == 200
    except Exception:
        return False


def _launch_isolated_chrome() -> bool:
    if _cdp_is_alive(config.CHROME_CDP_PORT):
        return True
    exe = _find_chrome_executable()
    if not exe:
        return False
    config.CHROME_PROFILE_DIR.mkdir(parents=True, exist_ok=True)
    cmd = [
        exe,
        f"--remote-debugging-port={config.CHROME_CDP_PORT}",
        f"--user-data-dir={config.CHROME_PROFILE_DIR}",
        "--no-first-run",
        "--no-default-browser-check",
        "--disable-background-timer-throttling",
        "--window-size=1120,820",
        config.WHATSAPP_WEB_URL,
    ]
    creationflags = 0
    if os.name == "nt":
        creationflags = getattr(subprocess, "DETACHED_PROCESS", 0) | getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0)
    subprocess.Popen(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, creationflags=creationflags)
    for _ in range(25):
        if _cdp_is_alive(config.CHROME_CDP_PORT):
            return True
        time.sleep(0.5)
    return False


class WhatsAppBridgeWorker:
    def __init__(self, room_key: str = config.DEFAULT_SYNC_ROOM):
        self.room_key = room_key
        self._lock = threading.RLock()
        self._stop_event = threading.Event()
        self._scan_now_event = threading.Event()
        self._thread: Optional[threading.Thread] = None

        self.status: str = "stopped"  # stopped | starting | awaiting_qr | connected | error
        self.status_detail: str = "Puente Chrome detenido. Toca 'Iniciar Puente Chrome' para cargar el QR oficial."
        self.qr_data_url: Optional[str] = None
        self.qr_updated_at: Optional[str] = None
        self.last_scan_at: Optional[str] = None
        self.messages_synced: int = 0
        self.cycle_count: int = 0

    def get_status(self) -> Dict[str, Any]:
        with self._lock:
            return {
                "ok": True,
                "status": self.status,
                "detail": self.status_detail,
                "playwrightAvailable": PLAYWRIGHT_AVAILABLE,
                "chromeFound": bool(_find_chrome_executable()),
                "cdpPort": config.CHROME_CDP_PORT,
                "hasQr": bool(self.qr_data_url),
                "qrUpdatedAt": self.qr_updated_at,
                "lastScanAt": self.last_scan_at,
                "messagesSynced": self.messages_synced,
                "roomKey": self.room_key,
                "recentEvents": database.get_recent_whatsapp_events(12),
            }

    def get_qr(self) -> Dict[str, Any]:
        with self._lock:
            return {
                "ok": True,
                "status": self.status,
                "detail": self.status_detail,
                "qrDataUrl": self.qr_data_url,
                "qrUpdatedAt": self.qr_updated_at,
            }

    def start(self, room_key: Optional[str] = None) -> Dict[str, Any]:
        with self._lock:
            if room_key:
                self.room_key = room_key
            if self._thread and self._thread.is_alive():
                return self.get_status()
            if not PLAYWRIGHT_AVAILABLE:
                self.status = "error"
                self.status_detail = "Falta instalar Playwright en Python. Ejecuta: pip install playwright"
                return self.get_status()
            self._stop_event.clear()
            self.status = "starting"
            self.status_detail = f"Abriendo Chrome aislado (puerto CDP {config.CHROME_CDP_PORT}) en WhatsApp Web..."
            self._thread = threading.Thread(target=self._run_loop, name="MaruzWABridge", daemon=True)
            self._thread.start()
            return self.get_status()

    def stop(self) -> Dict[str, Any]:
        with self._lock:
            self._stop_event.set()
            self._scan_now_event.set()
            self.status = "stopped"
            self.qr_data_url = None
            self.status_detail = "Observador detenido. Tus datos locales SQLite siguen sincronizados."
            return self.get_status()

    def trigger_scan_now(self) -> Dict[str, Any]:
        self._scan_now_event.set()
        return self.get_status()

    def _set_state(self, status: str, detail: str, qr_data_url: Optional[str] = None) -> None:
        with self._lock:
            self.status = status
            self.status_detail = detail
            if qr_data_url is not None:
                self.qr_data_url = qr_data_url
                self.qr_updated_at = _utc_now()
            elif status != "awaiting_qr":
                self.qr_data_url = None

    def _mirror_to_cloudflare_if_configured(self) -> None:
        if not config.CLOUDFLARE_WORKER_URL:
            return
        state = database.get_room_state(self.room_key)
        if not state:
            return
        try:
            url = f"{config.CLOUDFLARE_WORKER_URL}/api/sync?room={self.room_key}"
            data = json.dumps(state, ensure_ascii=False).encode("utf-8")
            req = urllib.request.Request(
                url,
                data=data,
                headers={"Content-Type": "application/json"},
                method="PUT",
            )
            with urllib.request.urlopen(req, timeout=6):
                pass
        except Exception:
            pass

    def _capture_qr_screenshot(self, page) -> Optional[str]:
        selectors = [
            "canvas[aria-label*='Scan']",
            "canvas[aria-label*='Escanea']",
            "canvas[aria-label*='QR']",
            "div[data-ref] canvas",
            "div[data-testid='qrcode'] canvas",
            "canvas",
        ]
        for sel in selectors:
            try:
                loc = page.locator(sel).first
                if loc.is_visible(timeout=400):
                    box = loc.bounding_box()
                    if box and box["width"] >= 140 and box["height"] >= 140:
                        png_bytes = loc.screenshot(type="png")
                        return "data:image/png;base64," + base64.b64encode(png_bytes).decode("ascii")
            except Exception:
                continue
        return None

    def _read_visible_chat_rows(self, page) -> List[Dict[str, Any]]:
        """Lee los encabezados visibles en #pane-side sin enviar nada ni alterar mensajes."""
        script = """
        () => {
          const pane = document.querySelector('#pane-side');
          if (!pane) return [];
          const rows = Array.from(pane.querySelectorAll('[role="listitem"], [role="row"]'));
          return rows.slice(0, 18).map((row, idx) => {
            const titleEl = row.querySelector('span[dir="auto"][title], span[title]');
            const title = titleEl ? (titleEl.getAttribute('title') || titleEl.textContent || '').trim() : '';
            const spans = Array.from(row.querySelectorAll('span[dir="ltr"], span[dir="auto"]'))
              .map(s => (s.textContent || '').trim())
              .filter(Boolean);
            const preview = spans.length > 1 ? spans[spans.length - 1] : '';
            const unreadBadge = row.querySelector('[aria-label*="no leído"], [aria-label*="unread"], [data-testid="icon-unread-count"]');
            const hasUnread = Boolean(unreadBadge);
            return { idx, title, preview, hasUnread };
          }).filter(r => r.title);
        }
        """
        try:
            return page.evaluate(script) or []
        except Exception:
            return []

    def _read_open_conversation(self, page) -> Dict[str, Any]:
        """Extrae el título/teléfono y los últimos mensajes visibles del hilo abierto (solo lectura)."""
        script = """
        () => {
          const main = document.querySelector('#main');
          if (!main) return null;
          const headerTitleEl = main.querySelector('header span[dir="auto"][title], header span[title], header [data-testid="conversation-info-header-chat-title"]');
          const headerTitle = headerTitleEl ? (headerTitleEl.getAttribute('title') || headerTitleEl.textContent || '').trim() : '';
          const msgNodes = Array.from(main.querySelectorAll('div.message-in, div.message-out')).slice(-16);
          const messages = msgNodes.map((node) => {
            const isOut = node.classList.contains('message-out');
            const pre = node.querySelector('[data-pre-plain-text]');
            const meta = pre ? (pre.getAttribute('data-pre-plain-text') || '') : '';
            const textEl = node.querySelector('span.selectable-text');
            const text = textEl ? (textEl.innerText || textEl.textContent || '').trim() : '';
            return { direction: isOut ? 'outbound' : 'inbound', meta, text };
          }).filter(m => m.text);
          return { headerTitle, messages };
        }
        """
        try:
            return page.evaluate(script) or {}
        except Exception:
            return {}

    def _run_loop(self) -> None:
        if not _launch_isolated_chrome():
            self._set_state(
                "error",
                "No se encontró Google Chrome instalado o no respondió en el puerto CDP 9335. Verifica CHROME_PATH en bridge/.env.",
            )
            return

        try:
            with sync_playwright() as p:
                browser = p.chromium.connect_over_cdp(f"http://127.0.0.1:{config.CHROME_CDP_PORT}")
                context = browser.contexts[0] if browser.contexts else browser.new_context()
                page = None
                for pg in context.pages:
                    if "web.whatsapp.com" in (pg.url or ""):
                        page = pg
                        break
                if page is None:
                    page = context.new_page()
                    page.goto(config.WHATSAPP_WEB_URL, wait_until="domcontentloaded", timeout=45000)

                while not self._stop_event.is_set():
                    try:
                        pane_visible = page.locator("#pane-side").is_visible(timeout=800)
                    except Exception:
                        pane_visible = False

                    if not pane_visible:
                        qr = self._capture_qr_screenshot(page)
                        if qr:
                            self._set_state(
                                "awaiting_qr",
                                "Escanea este QR oficial desde WhatsApp Business → Dispositivos vinculados → Vincular dispositivo.",
                                qr_data_url=qr,
                            )
                        else:
                            self._set_state("starting", "Cargando WhatsApp Web en Chrome aislado...")
                        self._wait_interruptible(2.5)
                        continue

                    # Sesión activa: observar conversaciones en modo solo lectura
                    self._set_state(
                        "connected",
                        "Sesión WhatsApp Web conectada (solo lectura). Correlacionando novedades con Asistente Maruz.",
                    )
                    self._scan_once(page)

                    self.cycle_count += 1
                    wait_sec = random.uniform(config.POLL_INTERVAL_MIN_SEC, config.POLL_INTERVAL_MAX_SEC)
                    if self.cycle_count % max(1, config.IDLE_REST_EVERY_CYCLES) == 0:
                        wait_sec = max(wait_sec, config.IDLE_REST_SEC)
                    self._wait_interruptible(wait_sec)

                try:
                    browser.close()
                except Exception:
                    pass
        except Exception as err:
            self._set_state("error", f"Error en puente Chrome: {err}")

    def _scan_once(self, page) -> None:
        rows = self._read_visible_chat_rows(page)
        changed = False

        # Priorizar chats con indicador de no leídos (y revisar también el hilo que esté abierto)
        open_conv = self._read_open_conversation(page)
        if open_conv and open_conv.get("headerTitle") and open_conv.get("messages"):
            msgs = open_conv["messages"]
            last = msgs[-1]
            res = database.correlate_whatsapp_message(
                room_key=self.room_key,
                raw_phone_or_title=open_conv["headerTitle"],
                contact_name=open_conv["headerTitle"],
                message_text=last["text"],
                direction=last["direction"],
                history_messages=msgs[:-1],
            )
            if res.get("inserted"):
                self.messages_synced += 1
                changed = True

        # Registrar novedades visibles directamente desde la lista (solo lectura, sin forzar cambios en la sesión)
        prioritized = [r for r in rows if r.get("hasUnread")] or rows[: config.MAX_CHATS_PER_CYCLE]
        for row in prioritized[: config.MAX_CHATS_PER_CYCLE]:
            if self._stop_event.is_set():
                break
            title = row.get("title", "")
            preview = row.get("preview", "")
            if not title or not preview:
                continue
            # Evita marcar mensajes propios ("Tú: ...") como entrantes
            is_out = preview.lower().startswith(("tú:", "tu:", "you:"))
            clean_preview = preview.split(":", 1)[1].strip() if is_out and ":" in preview else preview
            res = database.correlate_whatsapp_message(
                room_key=self.room_key,
                raw_phone_or_title=title,
                contact_name=title,
                message_text=clean_preview,
                direction="outbound" if is_out else "inbound",
            )
            if res.get("inserted"):
                self.messages_synced += 1
                changed = True
            time.sleep(min(0.6, config.CHAT_INSPECT_PAUSE_SEC / 4.0))

        with self._lock:
            self.last_scan_at = _utc_now()

        if changed:
            self._mirror_to_cloudflare_if_configured()

    def _wait_interruptible(self, seconds: float) -> None:
        self._scan_now_event.clear()
        deadline = time.time() + max(0.5, seconds)
        while time.time() < deadline and not self._stop_event.is_set():
            if self._scan_now_event.wait(timeout=0.5):
                self._scan_now_event.clear()
                break
