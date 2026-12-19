/**
 * Cloudflare Worker · Asistente Maruz S.A.S.
 * - Sirve los archivos estáticos de la app (env.ASSETS)
 * - Expone /api/health con CORS (permite conectarlo también desde GitHub Pages)
 * - Expone /api/ai usando Cloudflare Workers AI:
 *     * Si hay capturas de pantalla (images[]), las lee primero con Llama 3.2 Vision
 *     * Analiza todo el historial + transcripciones con Llama 3.3 70B Instruct
 * - Expone /api/sync para sincronizar memoria de clientes entre celular y PC si MARUZ_KV está enlazado
 */

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization"
};

const JSON_HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
  ...CORS_HEADERS
};

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), { status, headers: JSON_HEADERS });
}

function sanitizeRoomKey(raw) {
  const cleaned = String(raw || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, "");
  return cleaned.length >= 6 ? cleaned.slice(0, 64) : null;
}

function extractJsonBlock(rawText) {
  if (!rawText) return null;
  let cleaned = String(rawText).trim();
  const fenced = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) cleaned = fenced[1].trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start !== -1 && end !== -1) {
    cleaned = cleaned.slice(start, end + 1);
  }
  try {
    return JSON.parse(cleaned);
  } catch {
    return null;
  }
}

function dataUrlToByteArray(dataUrl) {
  const match = String(dataUrl || "").match(/^data:image\/[a-zA-Z0-9.+-]+;base64,(.+)$/);
  if (!match) return null;
  const bin = atob(match[1]);
  const arr = new Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return arr;
}

async function transcribeScreenshotsWithVision(env, images) {
  const notes = [];
  const slice = (images || []).slice(-3);
  for (let i = 0; i < slice.length; i++) {
    try {
      const bytes = dataUrlToByteArray(slice[i]);
      if (!bytes) continue;
      const visionOut = await env.AI.run("@cf/meta/llama-3.2-11b-vision-instruct", {
        image: bytes,
        prompt:
          "Transcribe con exactitud esta captura de chat de WhatsApp de un cliente inmobiliario en español. Indica qué dijo el cliente (izquierda) y qué dijo el asesor (derecha), precios, fechas, objeciones y proyecto mencionado.",
        max_tokens: 450
      });
      const text =
        typeof visionOut === "string"
          ? visionOut
          : visionOut?.description || visionOut?.response || "";
      if (text.trim()) {
        notes.push(`[Lectura visual captura #${i + 1}]: ${text.trim()}`);
      }
    } catch {
      // Si el modelo de visión no está disponible en la cuenta, sigue con el texto
    }
  }
  return notes.join("\n\n");
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === "OPTIONS" && url.pathname.startsWith("/api/")) {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    // 1) Estado de capacidades del Worker
    if (url.pathname === "/api/health" && request.method === "GET") {
      return jsonResponse({
        ok: true,
        platform: "cloudflare-workers",
        ai: Boolean(env.AI),
        vision: Boolean(env.AI),
        kv: Boolean(env.MARUZ_KV),
        model: "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
        timestamp: new Date().toISOString()
      });
    }

    // 2) Inferencia real con Cloudflare Workers AI (+ Visión para capturas)
    if (url.pathname === "/api/ai" && request.method === "POST") {
      if (!env.AI) {
        return jsonResponse(
          { error: "Binding de Cloudflare Workers AI (env.AI) no configurado en este despliegue." },
          503
        );
      }

      try {
        const body = await request.json();

        // Modo prueba rápida de conexión
        if (body.ping) {
          const pingOut = await env.AI.run("@cf/meta/llama-3.1-8b-instruct", {
            messages: [{ role: "user", content: "Responde solo: OK" }],
            max_tokens: 10
          });
          return jsonResponse({
            ok: true,
            model: "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
            pong: typeof pingOut === "string" ? pingOut : pingOut?.response || "OK"
          });
        }

        const systemPrompt = String(body.systemPrompt || "").slice(0, 28000);
        const turns = Array.isArray(body.turns) ? body.turns.slice(-36) : [];
        const images = Array.isArray(body.images) ? body.images : [];

        let visionTranscript = "";
        if (images.length > 0) {
          visionTranscript = await transcribeScreenshotsWithVision(env, images);
        }

        const messages = [
          { role: "system", content: systemPrompt },
          ...turns.map((t) => ({
            role: t.role === "assistant" ? "assistant" : "user",
            content: String(t.content || "").slice(0, 6000)
          }))
        ];

        if (visionTranscript && messages.length > 1) {
          const last = messages[messages.length - 1];
          last.content += `\n\n[CONTENIDO EXTRAÍDO DE CAPTURAS DE PANTALLA POR IA DE VISIÓN]:\n${visionTranscript}`;
        }

        const models = [
          "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
          "@cf/meta/llama-3.1-8b-instruct"
        ];

        let aiOutput = null;
        let usedModel = models[0];
        let lastError = null;

        for (const model of models) {
          try {
            usedModel = model;
            aiOutput = await env.AI.run(model, {
              messages,
              temperature: 0.65,
              max_tokens: 2100
            });
            if (aiOutput) break;
          } catch (err) {
            lastError = err;
          }
        }

        if (!aiOutput) {
          return jsonResponse(
            { error: `No se pudo ejecutar Workers AI: ${lastError?.message || "error desconocido"}` },
            502
          );
        }

        const rawText =
          typeof aiOutput === "string"
            ? aiOutput
            : aiOutput.response || aiOutput?.choices?.[0]?.message?.content || "";
        const parsed = extractJsonBlock(rawText);

        if (!parsed) {
          return jsonResponse({ error: "Workers AI no devolvió JSON estructurado.", rawText }, 502);
        }

        return jsonResponse({ ok: true, model: usedModel, visionUsed: Boolean(visionTranscript), parsed });
      } catch (err) {
        return jsonResponse({ error: err.message || "Error procesando /api/ai" }, 500);
      }
    }

    // 3) Sincronización opcional de clientes y memoria con Cloudflare KV
    if (url.pathname === "/api/sync") {
      if (!env.MARUZ_KV) {
        return jsonResponse(
          {
            ok: false,
            kvConfigured: false,
            error: "Cloudflare KV (MARUZ_KV) no está activado aún. Tus datos siguen seguros localmente y puedes exportar/importar JSON."
          },
          501
        );
      }

      const roomKey = sanitizeRoomKey(url.searchParams.get("room"));
      if (!roomKey) {
        return jsonResponse(
          { ok: false, error: "Clave de sincronización inválida (usa mínimo 6 caracteres alfanuméricos)." },
          400
        );
      }

      const kvKey = `maruz_sync:${roomKey}`;

      if (request.method === "GET") {
        const stored = await env.MARUZ_KV.get(kvKey, "json");
        return jsonResponse({ ok: true, kvConfigured: true, data: stored || null });
      }

      if (request.method === "PUT") {
        try {
          const payload = await request.json();
          const record = {
            updatedAt: new Date().toISOString(),
            clients: Array.isArray(payload.clients) ? payload.clients : [],
            matrix: payload.matrix || null
          };
          await env.MARUZ_KV.put(kvKey, JSON.stringify(record));
          return jsonResponse({ ok: true, kvConfigured: true, updatedAt: record.updatedAt });
        } catch (err) {
          return jsonResponse({ ok: false, error: err.message || "Error guardando en KV" }, 400);
        }
      }

      return jsonResponse({ error: "Método no permitido" }, 405);
    }

    // 4) Archivos estáticos del frontend
    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }
    return new Response("Asistente Maruz Worker activo", { status: 200, headers: CORS_HEADERS });
  }
};
