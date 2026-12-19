# Asistente Maruz · CRM Comercial con IA y Memoria por Cliente

Aplicación web comercial creada para **Inversora Maruz S.A.S.** (Carrera 17 con Calle 19 esquina, Barrio La Esperanza, Yopal, Casanare) bajo la matriz operativa del asesor **Jean Carlos**.

## Funcionalidades principales

- **Interfaz móvil estilo WhatsApp (PWA Android + gestos):**
  - **Botón flotante `+` buscador/creador:** escribe un número de celular; si ya existe abre su chat al instante, si es nuevo lo crea nombrado con su teléfono.
  - **Chat a pantalla completa con gestos Android:** desliza desde el borde izquierdo (o usa el botón atrás de Android) para volver a chats; desliza entre las 3 pestañas inferiores (**Chats · CRM Gantt · Notificaciones**).
  - **Mantener oprimido (long-press) en cualquier chat:** abre hoja inferior para cambiar etapa del embudo, agendar/editar fecha de cita o eliminar el chat.
  - **Priorización visual naranja → rojo:** los clientes urgentes (citas de hoy/mañana, citas vencidas, prontos de cierre o sin seguimiento) se fijan arriba coloreados de naranja a rojo; el resto se ordena por último mensaje arriba igual que WhatsApp.
  - **CRM Gantt en tiempo real:** visualiza tus etapas (`Contacto → Cita programada → Visita a terreno → Pronto de cierre → Cerrado ganado`), línea de tiempo con marcador **AHORA**, control de velocidad entre cita programada y visita cumplida, y lista prioritaria de quienes ya fueron a terreno.
  - **Campanita de notificaciones con puntito rojo y sonido:** te pregunta directamente el estado del cliente (*¿ya vino a oficina?, ¿ya le envió recordación de mañana?*), permitiendo responder con 1 toque o texto libre para actualizar automáticamente la memoria y etapa del cliente.
- **Memoria persistente por celular:** historial completo (incluye capturas de pantalla) en **IndexedDB** + respaldo JSON + sincronización opcional en **Cloudflare KV**.
- **IA flexible (3 modos):**
  1. **API Key propia (en Configuración):** soporta **Google Gemini** (con lectura visual de capturas de pantalla de WhatsApp), **OpenAI GPT-4o / 4o-mini** (con visión), **Groq** (Llama 3.3 / Scout Vision), **OpenRouter** o endpoint OpenAI-compatible.
  2. **Cloudflare Workers AI nativa (`worker.js`):** al desplegar en Cloudflare Workers, `/api/ai` ejecuta inferencia nativa sin requerir API Key externa.
  3. **Motor Comercial Nativo Maruz (inmediato / sin clave):** funciona desde el primer segundo incluso sin API Key ni backend.
- **Matriz Maestra de Inversora Maruz precargada y editable:**
  - Habla en primera persona como **Jean Carlos**, formal sin tutear (`usted`) y listo para copiar y pegar (sin preámbulos de "guía").
  - Flujo **RESPONDE → MOTIVA → CIERRA** con PNL, miopía de valor y los **14 cierres efectivos**.
  - **2 opciones de respuesta** por turno + **Mensaje de Recordación de cita** con horarios de urgencia (`8:00 a.m.`, `10:00 a.m.`, `2:00 p.m.`, `4:00 p.m.`), asignación de vehículo de la empresa (asumido 100% por la empresa) o vehículo propio, y cláusula de compromiso/puntualidad para ceder la oportunidad a otra familia en caso de eventualidad.
  - **Regla Markdown WhatsApp (`> `):** aplica automáticamente `> ` a todo bloque de más de 20 palabras para compactar la lectura en WhatsApp.
  - **Novedad Shalom actualizada:** contado \$12M − bono \$2M = **\$10M**; entrega inmediata inicial **\$2M** + saldo \$18M en **36 cuotas de \$500.000**; opción básica **\$30M** en **100 cuotas de \$300.000** (firma contrato con 1.ª cuota y entrega al acumular \$3.500.000).
  - **Portafolio completo de 24 proyectos** + enlaces directos a planos PDF, fotos aéreas, vistas 360°, videos y coordenadas de **`https://capacitacion.grok.me`** y el **Atlas Maruz**.
  - **Calibración de cierres:** registra resultados por respuesta (`Respondió`, `Agendó cita`, `Asistió`, `Cerró venta`, `Objeción`, `Sin respuesta`) para calcular el índice de respuesta y retroalimentar automáticamente las siguientes respuestas.

## Publicación en GitHub Pages y Cloudflare

### 1. GitHub Pages (`inversoramaruzsas/Asistente`)
Se publica automáticamente con `.github/workflows/pages.yml` en cada `push` a `main`.

### 2. Cloudflare Workers (con Workers AI nativo)
Tres formas equivalentes:
1. **Desde el panel de Cloudflare (1 clic):** *Workers & Pages → Create → Import a repository* → `inversoramaruzsas/Asistente` (detecta automáticamente `wrangler.jsonc` y `worker.js`).
2. **Automático desde GitHub Actions:** agrega los secrets `CLOUDFLARE_API_TOKEN` y `CLOUDFLARE_ACCOUNT_ID` en *Settings → Secrets and variables → Actions* de este repositorio (`.github/workflows/cloudflare.yml`).
3. **CLI local (Windows PowerShell o Node.js):** ejecuta `.\PUBLICAR.ps1` o `npx wrangler deploy`.

### Sincronización opcional entre celular y PC (Cloudflare KV)
```bash
npx wrangler kv namespace create MARUZ_KV
```
Luego descomenta `kv_namespaces` en `wrangler.jsonc` con el ID generado y vuelve a desplegar.
