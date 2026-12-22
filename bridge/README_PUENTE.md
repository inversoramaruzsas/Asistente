# Puente Local Windows 11 · Asistente Maruz S.A.S.

Todo opera en **un solo Chrome con perfil dedicado** (`bridge\asistente_chrome_profile`, puerto CDP `9335`) — **nunca abre Edge** ni toca tu Chrome personal ni tu bot de Meta (`9333`):

- **Pestaña 1:** App Asistente Maruz (`http://127.0.0.1:8765`, con sonido activo para escuchar audios).
- **App en línea 24/7 (cualquier dispositivo / 4G / 5G):** https://inversoramaruzsas.github.io/Asistente/ se sincroniza **en tiempo real (~1 s)** con tu PC vía **Google Cloud Run + Firestore** (`asistente-maruz-sync`) sin configurar nada.
- **Otros dispositivos (mismo Wi-Fi):** también puedes abrir `Celular Wi-Fi: http://<IP-DE-TU-PC>:8765`.
- **Auto-actualización en caliente:** revisa cambios nuevos en GitHub cada 90 s y los aplica automáticamente **sin cerrar Chrome ni perder la sesión QR de WhatsApp**.
- **Pestaña 2:** WhatsApp Web oficial (silenciada automáticamente por JS, solo lectura).
- **Candados exclusivos:** `59335` (puente) y `59336` (atajo de teclado) — sin conflicto con `auto_responder_finca_raiz` (`59333` / `59334`).
- **Base de datos SQLite:** `bridge\asistente_maruz.db` + caché de audios en `bridge\audio_cache\`.
- **Sin API Key:** usa Antigravity Local + motor comercial nativo Maruz.

## Reglas estrictas del puente
1. **Solo lectura en WhatsApp Web:** jamás escribe ni envía mensajes en WhatsApp Business.
2. **NO abre chats sin leer:** deja intactos los chats no leídos y solo captura su vista previa lateral.
3. **NO contesta llamadas:** ignora llamadas/videollamadas entrantes sin pulsar ningún botón.
4. **Prioridad de escaneo:** 1) chats **nuevos**, 2) chats marcados como **`Resuelto`** en el app (si el cliente respondió, retroalimenta el mismo ID y **quita la etiqueta `Resuelto`**), 3) resto de chats recientes, generando opciones de respuesta al instante chat por chat.
5. **Ritmo conservador (Opción B):** procesa entre **1 y 5 chats por ciclo**, hace pausas entre pasadas de **17 a 97 s**, y cada **3 a 8 pasadas** realiza un descanso largo de **31 a 138 s**; además aplica un **enfriamiento de 20 min** por chat sin cambios (si llega novedad en la vista previa se atiende de inmediato) y **captura pasiva de audios** (sin pulsar *Play* automáticamente).
6. **Trabajo productivo durante pausas:** mientras WhatsApp Web está en pausa (cero tráfico hacia WhatsApp), el puente revisa internamente los chats propios guardados en la app (SQLite) para detectar proyectos Maruz y completar recomendaciones pendientes.

## Arranque bajo demanda (NO se ejecuta al iniciar Windows)
- **Atajo global:** **`Ctrl + Shift (izquierdo) + Alt + S`**
  - Ejecuta `bridge\activar_atajo_ctrl_shift_alt_s.bat` para activar el escuchador ligero (`pythonw.exe`, 0% CPU).
  - Asistente Maruz y su Chrome dedicado **NO arrancan solos al encender Windows**; solo se abren cuando presionas **`Ctrl + Shift (izquierdo) + Alt + S`** (y si ya están abiertos, trae la ventana al frente).
- También puedes iniciarlo manualmente cuando quieras haciendo doble clic en `bridge\iniciar_puente.bat`.
