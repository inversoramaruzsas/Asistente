# Puente Local Asistente Maruz (Windows 11)

Este módulo local acompaña a **Asistente Maruz** con dos funciones simultáneas:

1. **Base de datos SQLite compartida (`asistente_maruz.db`) en `http://127.0.0.1:8765`:**
   - Todos los navegadores de tu PC (Chrome, Edge, Brave, Opera) y la versión de GitHub Pages en el mismo PC sincronizan automáticamente **clientes, historiales, embudo Gantt y tu API Key cifrada (AES-GCM)**.
2. **Chrome aislado en puerto CDP `9335` (`asistente_chrome_profile`) para WhatsApp Web oficial (SOLO LECTURA):**
   - Totalmente independiente de `auto_responder_finca_raiz` (que usa CDP `9333` y lock `59333`).
   - Muestra el **QR oficial de `https://web.whatsapp.com`** directamente dentro de Asistente Maruz (*Menú `⋮` → Conectar WhatsApp Web (QR)*).
   - Mientras la sesión esté activa, observa en **modo solo lectura** (nunca envía mensajes automáticamente en WhatsApp), correlaciona cada novedad por número de celular dentro de Asistente Maruz y dispara alertas en **Notificaciones** con sugerencias listas para copiar.

## Inicio rápido en Windows 11
1. Descarga o haz `git pull` del repositorio `inversoramaruzsas/Asistente`.
2. Ejecuta doble clic en `bridge\iniciar_puente.bat`.
3. Se abrirá automáticamente `http://127.0.0.1:8765` (o abre `https://inversoramaruzsas.github.io/Asistente/` en el mismo PC: detectará el puente local solo).
4. En el menú **`⋮` → `📱 Conectar WhatsApp Web (QR)`**, pulsa **Iniciar Chrome Puente** y escanea el QR oficial desde *WhatsApp Business → Dispositivos vinculados*.

## Sincronización opcional con tu celular (Cloudflare KV)
Crea un archivo `bridge\.env` (nunca se sube a Git) con:
```env
CLOUDFLARE_WORKER_URL=https://asistente-maruz.tu-subdominio.workers.dev
MARUZ_SYNC_ROOM=maruz-jeancarlos-principal
```
Así cada mensaje capturado por el puente en tu PC también aparecerá en tu celular Android.
