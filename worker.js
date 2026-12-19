/**
 * Cloudflare Worker · Asistente Maruz S.A.S.
 * - Sirve los archivos estáticos de la app (env.ASSETS)
 * - Expone /api/health para autodetección de capacidades en la nube
 * - Expone /api/ai usando Cloudflare Workers AI de forma nativa (sin API key externa)
 * - Expone /api/sync para sincronizar memoria de clientes entre celular y PC si MARUZ_KV está enlazado
 */

const JSON_HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store"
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

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // 1) Estado de capacidades del Worker
    if (url.pathname === "/api/health" && request.method === "GET") {
      return jsonResponse({
        ok: true,
        platform: "cloudflare-workers",
        ai: Boolean(env.AI),
        kv: Boolean(env.MARUZ_KV),
        timestamp: new Date().toISOString()
      });
    }

    // 2) Inferencia nativa con Cloudflare Workers AI
    if (url.pathname === "/api/ai" && request.method === "POST") {
      if (!env.AI) {
        return jsonResponse(
          { error: "Binding de Cloudflare Workers AI (env.AI) no configurado en este despliegue." },
          503
        );
      }

      try {
        const body = await request.json();
        const systemPrompt = String(body.systemPrompt || "").slice(0, 24000);
        const turns = Array.isArray(body.turns) ? body.turns.slice(-14) : [];
        const messages = [
          { role: "system", content: systemPrompt },
          ...turns.map((t) => ({
            role: t.role === "assistant" ? "assistant" : "user",
            content: String(t.content || "").slice(0, 6000)
          }))
        ];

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
              max_tokens: 1800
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

        return jsonResponse({ ok: true, model: usedModel, parsed });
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
    return new Response("Asistente Maruz Worker activo", { status: 200 });
  }
};
