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
BRIDGE_BIND_HOST = os.getenv("MARUZ_BRIDGE_BIND_HOST", "0.0.0.0")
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

# Sincronización en tiempo real 24/7 (Google Cloud Run + Firestore Enterprise por defecto; sobreescribible en .env)
DEFAULT_CLOUD_SYNC_URL = "https://asistente-maruz-sync-930526887208.us-west1.run.app"
CLOUDFLARE_WORKER_URL = os.getenv("CLOUDFLARE_WORKER_URL", DEFAULT_CLOUD_SYNC_URL).strip().rstrip("/") or DEFAULT_CLOUD_SYNC_URL
CLOUD_SYNC_PULL_SEC = float(os.getenv("MARUZ_CLOUD_PULL_SEC", "10.0"))
AUTO_UPDATE_ENABLED = os.getenv("MARUZ_AUTO_UPDATE", "1").strip() != "0"
AUTO_UPDATE_INTERVAL_SEC = float(os.getenv("MARUZ_AUTO_UPDATE_SEC", "90.0"))

# Modo SIN API KEY (anclado a Antigravity local + motor comercial nativo Maruz)
USE_ANTIGRAVITY_LOCAL = os.getenv("MARUZ_USE_ANTIGRAVITY_LOCAL", "1").strip() != "0"
USE_EXTERNAL_API_KEY = os.getenv("MARUZ_USE_API_KEY", "0").strip() == "1"
GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "").strip() if USE_EXTERNAL_API_KEY else ""
GROQ_API_KEY = os.getenv("GROQ_API_KEY", "").strip() if USE_EXTERNAL_API_KEY else ""
OPENAI_API_KEY = os.getenv("OPENAI_API_KEY", "").strip() if USE_EXTERNAL_API_KEY else ""
WHISPER_MODEL = os.getenv("MARUZ_WHISPER_MODEL", "base").strip() or "base"
AUTO_GENERATE_NEXT_STEP = os.getenv("MARUZ_AUTO_SUGGEST", "1").strip() != "0"

# Cadencia conservadora Opción B (solo lectura · NUNCA abre chats sin leer ni contesta llamadas)
CHATS_PER_CYCLE_MIN = int(os.getenv("MARUZ_CHATS_MIN", "1"))
CHATS_PER_CYCLE_MAX = int(os.getenv("MARUZ_CHATS_MAX", "5"))
MAX_CHATS_PER_CYCLE = CHATS_PER_CYCLE_MAX
POLL_INTERVAL_MIN_SEC = float(os.getenv("MARUZ_POLL_MIN_SEC", "17.0"))
POLL_INTERVAL_MAX_SEC = float(os.getenv("MARUZ_POLL_MAX_SEC", "97.0"))
REST_EVERY_MIN_CYCLES = int(os.getenv("MARUZ_REST_MIN_CYCLES", "3"))
REST_EVERY_MAX_CYCLES = int(os.getenv("MARUZ_REST_MAX_CYCLES", "8"))
REST_DURATION_MIN_SEC = float(os.getenv("MARUZ_REST_MIN_SEC", "31.0"))
REST_DURATION_MAX_SEC = float(os.getenv("MARUZ_REST_MAX_SEC", "138.0"))
CHAT_INSPECT_PAUSE_SEC = float(os.getenv("MARUZ_CHAT_PAUSE_SEC", "3.0"))
CHAT_COOLDOWN_SEC = float(os.getenv("MARUZ_CHAT_COOLDOWN_SEC", "1200.0"))
MAX_SCROLL_PASSES = int(os.getenv("MARUZ_MAX_SCROLL_PASSES", "3"))
AUTO_PLAY_AUDIO_ON_SCAN = os.getenv("MARUZ_AUTO_PLAY_AUDIO", "0").strip() == "1"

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
