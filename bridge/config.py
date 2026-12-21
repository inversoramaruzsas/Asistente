"""
Configuración del Puente Local Asistente Maruz (Windows 11 / Linux)
- Aislado completamente de auto_responder_finca_raiz (usa CDP 9335 y lock 59335 en lugar de 9333 / 59333).
- Solo lectura de WhatsApp Web oficial: nunca envía mensajes automáticamente.
"""

import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
APP_ROOT = BASE_DIR.parent


def load_dotenv_file(env_path: Path):
    """Carga variables desde .env sin sobrescribir variables ya definidas ni modificar el archivo."""
    if not env_path.exists():
        return
    try:
        for raw_line in env_path.read_text(encoding="utf-8").splitlines():
            line = raw_line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, val = line.split("=", 1)
            key = key.strip()
            val = val.strip().strip('"').strip("'")
            if key and key not in os.environ:
                os.environ[key] = val
    except Exception:
        pass


load_dotenv_file(BASE_DIR / ".env")

# Puertos exclusivos (sin colisión con el bot Meta en 9333 / 59333 / 59334)
BRIDGE_HOST = os.getenv("MARUZ_BRIDGE_HOST", "127.0.0.1")
BRIDGE_PORT = int(os.getenv("MARUZ_BRIDGE_PORT", "8765"))
CHROME_CDP_PORT = int(os.getenv("MARUZ_CHROME_CDP_PORT", "9335"))
LOCK_PORT = int(os.getenv("MARUZ_BRIDGE_LOCK_PORT", "59335"))
HOTKEY_LOCK_PORT = int(os.getenv("MARUZ_HOTKEY_LOCK_PORT", "59336"))
AUTO_START_CHROME = os.getenv("MARUZ_AUTO_START_CHROME", "1").strip() != "0"

# Rutas locales
CHROME_PROFILE_DIR = BASE_DIR / "asistente_chrome_profile"
DB_PATH = BASE_DIR / "asistente_maruz.db"
AUDIO_CACHE_DIR = BASE_DIR / "audio_cache"
WHATSAPP_WEB_URL = "https://web.whatsapp.com"

# Clave de sala de sincronización por defecto
DEFAULT_SYNC_ROOM = os.getenv("MARUZ_SYNC_ROOM", "maruz-jeancarlos-principal")

# Opcional: URL de tu Worker Cloudflare para mantener el app en línea 24/7 entre PC y otros dispositivos
CLOUDFLARE_WORKER_URL = os.getenv("CLOUDFLARE_WORKER_URL", "").strip().rstrip("/")
CLOUD_SYNC_PULL_SEC = float(os.getenv("MARUZ_CLOUD_PULL_SEC", "12.0"))

# Modo SIN API KEY (anclado a Antigravity local + motor comercial nativo Maruz)
USE_ANTIGRAVITY_LOCAL = os.getenv("MARUZ_USE_ANTIGRAVITY_LOCAL", "1").strip() != "0"
USE_EXTERNAL_API_KEY = os.getenv("MARUZ_USE_API_KEY", "0").strip() == "1"
GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "").strip() if USE_EXTERNAL_API_KEY else ""
GROQ_API_KEY = os.getenv("GROQ_API_KEY", "").strip() if USE_EXTERNAL_API_KEY else ""
OPENAI_API_KEY = os.getenv("OPENAI_API_KEY", "").strip() if USE_EXTERNAL_API_KEY else ""
WHISPER_MODEL = os.getenv("MARUZ_WHISPER_MODEL", "base").strip() or "base"
AUTO_GENERATE_NEXT_STEP = os.getenv("MARUZ_AUTO_SUGGEST", "1").strip() != "0"

# Cadencia prudente de observación (solo lectura, prioriza últimos chats, NUNCA abre chats sin leer ni contesta llamadas)
POLL_INTERVAL_MIN_SEC = float(os.getenv("MARUZ_POLL_MIN_SEC", "8.0"))
POLL_INTERVAL_MAX_SEC = float(os.getenv("MARUZ_POLL_MAX_SEC", "15.0"))
CHAT_INSPECT_PAUSE_SEC = float(os.getenv("MARUZ_CHAT_PAUSE_SEC", "2.5"))
MAX_CHATS_PER_CYCLE = int(os.getenv("MARUZ_MAX_CHATS_PER_CYCLE", "6"))
MAX_SCROLL_PASSES = int(os.getenv("MARUZ_MAX_SCROLL_PASSES", "4"))
IDLE_REST_EVERY_CYCLES = int(os.getenv("MARUZ_IDLE_EVERY_CYCLES", "10"))
IDLE_REST_SEC = float(os.getenv("MARUZ_IDLE_REST_SEC", "20.0"))

# Rutas probables de Chrome en Windows 11 / Linux
CHROME_CANDIDATES = [
    os.getenv("CHROME_PATH", "").strip(),
    r"C:\Program Files\Google\Chrome\Application\chrome.exe",
    r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
    os.path.expandvars(r"%LOCALAPPDATA%\Google\Chrome\Application\chrome.exe"),
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
]
