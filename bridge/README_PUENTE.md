# Puente Local Windows 11 · Asistente Maruz S.A.S.

Este puente corre en tu PC Windows 11 con la misma arquitectura de perfil aislado de `auto_responder_finca_raiz`, pero completamente separado para evitar conflictos:

- **Puerto servidor local + SQLite:** `http://127.0.0.1:8765`
- **Puerto Chrome CDP dedicado:** `9335` (tu bot Meta usa `9333`)
- **Candado instancia única:** `59335` (tu bot Meta usa `59333` / `59334`)
- **Perfil Chrome aislado:** `bridge\asistente_chrome_profile`
- **Base de datos SQLite:** `bridge\asistente_maruz.db`
- **Caché de notas de voz:** `bridge\audio_cache\`

## Reglas estrictas del puente
1. **Solo lectura en WhatsApp Web:** jamás escribe ni envía mensajes en WhatsApp Business.
2. **NO abre chats sin leer:** si una fila en WhatsApp Web tiene badge de no leído, el puente NO hace clic en ella (la deja intacta como no leída) y únicamente registra la vista previa lateral.
3. **NO contesta llamadas:** si entra una llamada o videollamada en WhatsApp Business, la ignora sin tocar ningún botón.
4. **Escaneo completo + Audios + Próximo paso inmediato:** en los últimos chats ya leídos, entra, escanea la conversación completa, extrae notas de voz (para escucharlas y transcribirlas dentro del app) y genera de inmediato la recomendación lista para copiar y pegar.
5. **Etapa `Resuelto` sincronizada:** cuando tú (desde el PC o desde otro dispositivo en la app en línea) marcas un chat como **Resuelto**, el sistema sabe que esa sugerencia ya fue enviada al cliente y no la repite.

## Instalación rápida (Windows 11)

```bat
pip install -r bridge\requirements.txt
:: Opcional para transcribir audios 100% offline en español sin API Key:
pip install faster-whisper
```

Si deseas que el puente en tu PC sincronice en línea con tu celular u otros dispositivos (sin necesidad de escanear WhatsApp en el celular), crea `bridge\.env` con la URL de tu Cloudflare Worker:

```env
CLOUDFLARE_WORKER_URL=https://asistente-maruz.tu-usuario.workers.dev
```

*(Si ya tienes `GEMINI_API_KEY` en `auto_responder_finca_raiz\.env`, el puente la lee en modo solo lectura automáticamente sin modificar ese archivo.)*

## Arranque

Haz doble clic en `bridge\iniciar_puente.bat` y luego abre la app en tu navegador (GitHub Pages o `http://127.0.0.1:8765`).
