/* Motor Comercial & IA Real Multiproveedor · Asistente Maruz (Jean Carlos)
 * Soporta:
 *  - Google Gemini API (visión múltiple de capturas + historial completo)
 *  - OpenAI GPT-4o / GPT-4o-mini (visión múltiple + historial completo)
 *  - Groq API (Llama 3.3 70B / Llama 4 Scout Vision)
 *  - OpenRouter / Endpoint OpenAI-compatible
 *  - Cloudflare Workers AI (/api/ai nativo o remoto por URL, Llama 3.3 70B + Llama 3.2 Vision)
 *  - Respaldo local transparente (solo si no hay IA real conectada, nunca disfrazado de IA)
 */

window.MARUZ_ENGINE = (() => {
  const DATA = window.MARUZ_DATA;

  function getYopalSchedule(nowDate = new Date()) {
    const fmt = new Intl.DateTimeFormat("es-CO", {
      timeZone: "America/Bogota",
      weekday: "long",
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false
    });
    const parts = Object.fromEntries(fmt.formatToParts(nowDate).map((p) => [p.type, p.value]));
    const hour = parseInt(parts.hour || "12", 10);
    const minute = parseInt(parts.minute || "0", 10);
    const totalMins = hour * 60 + minute;
    const weekday = (parts.weekday || "").toLowerCase();

    const timeDisplay = new Intl.DateTimeFormat("es-CO", {
      timeZone: "America/Bogota",
      hour: "numeric",
      minute: "2-digit",
      hour12: true
    }).format(nowDate);

    let greeting = "Buen día";
    if (hour >= 12 && hour < 19) greeting = "Buenas tardes";
    else if (hour >= 19 || hour < 5) greeting = "Buenas noches";

    let primaryPair = "hoy a las 4:00 p.m. o mañana a las 8:00 a.m.";
    let secondaryPair = "mañana a las 10:00 a.m. o a las 2:00 p.m.";
    let urgentSingle = "hoy a las 4:00 p.m.";
    let nextDayLabel = "mañana";
    let weekendHint = "o este fin de semana";

    if (weekday.includes("viernes")) {
      nextDayLabel = "mañana sábado";
      weekendHint = "o el sábado/domingo";
    } else if (weekday.includes("sábado") || weekday.includes("sabado")) {
      nextDayLabel = "mañana domingo";
      weekendHint = "o iniciando semana";
    }

    if (totalMins < 9 * 60 + 30) {
      primaryPair = "hoy a las 10:00 a.m. o a las 2:00 p.m.";
      secondaryPair = `hoy a las 4:00 p.m. o ${nextDayLabel} a las 8:00 a.m.`;
      urgentSingle = "hoy a las 10:00 a.m.";
    } else if (totalMins < 13 * 60 + 15) {
      primaryPair = "hoy a las 2:00 p.m. o a las 4:00 p.m.";
      secondaryPair = `${nextDayLabel} a las 8:00 a.m. o a las 10:00 a.m.`;
      urgentSingle = "hoy a las 2:00 p.m.";
    } else if (totalMins < 15 * 60 + 30) {
      primaryPair = `hoy a las 4:00 p.m. o ${nextDayLabel} a las 8:00 a.m.`;
      secondaryPair = `${nextDayLabel} a las 10:00 a.m. o a las 2:00 p.m.`;
      urgentSingle = "hoy a las 4:00 p.m.";
    } else {
      primaryPair = `${nextDayLabel} a las 8:00 a.m. o a las 10:00 a.m.`;
      secondaryPair = `${nextDayLabel} a las 2:00 p.m. o a las 4:00 p.m.`;
      urgentSingle = `${nextDayLabel} a las 8:00 a.m.`;
    }

    return {
      weekday: parts.weekday || "",
      dateLabel: `${parts.weekday || ""} ${parts.day || ""} ${parts.month || ""}`.trim(),
      timeDisplay,
      hour,
      greeting,
      primaryPair,
      secondaryPair,
      urgentSingle,
      nextDayLabel,
      weekendHint
    };
  }

  function countWords(line) {
    const clean = String(line || "")
      .replace(/^>\s*/, "")
      .replace(/[*_~`]/g, "")
      .trim();
    if (!clean) return 0;
    const matches = clean.match(/[A-Za-zÀ-ÿ0-9]+(?:[.,$%/:-][A-Za-zÀ-ÿ0-9]+)*/g);
    return matches ? matches.length : 0;
  }

  function applyQuoteRule(text, enabled = true) {
    if (!text) return "";
    if (!enabled) return text.trim();
    const lines = String(text).replace(/\r\n/g, "\n").split("\n");
    const processed = lines.map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return "";
      if (trimmed.startsWith("> ")) return trimmed;
      if (trimmed.startsWith(">")) return "> " + trimmed.slice(1).trim();
      if (countWords(trimmed) > 20) return `> ${trimmed}`;
      return trimmed;
    });
    return processed.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  }

  function analyzeQuoteRule(text) {
    const lines = String(text || "").split("\n");
    let longLines = 0;
    let quotedLongLines = 0;
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      if (countWords(trimmed) > 20) {
        longLines++;
        if (trimmed.startsWith("> ")) quotedLongLines++;
      }
    }
    return { longLines, quotedLongLines, compliant: longLines === quotedLongLines };
  }

  function formatMoney(n) {
    if (!n && n !== 0) return "";
    return "$" + Number(n).toLocaleString("es-CO");
  }

  function buildLearningSummary(clients) {
    const stats = {};
    let totalRated = 0;
    let totalPositive = 0;
    const recentLearnings = [];

    for (const c of clients || []) {
      for (const m of c.messages || []) {
        if (m.role === "assistant" && m.outcome) {
          totalRated++;
          const isPositive = ["respondio", "agendo", "asistio", "cerro"].includes(m.outcome);
          if (isPositive) totalPositive++;
          const tech = m.usedOption === 2 ? m.closingTechnique2 : m.closingTechnique1;
          if (tech) {
            if (!stats[tech]) stats[tech] = { total: 0, positive: 0, appointments: 0, closed: 0 };
            stats[tech].total++;
            if (isPositive) stats[tech].positive++;
            if (["agendo", "asistio", "cerro"].includes(m.outcome)) stats[tech].appointments++;
            if (m.outcome === "cerro") stats[tech].closed++;
          }
          if (m.feedbackNote) {
            recentLearnings.push(`[${c.projectId || "general"} · ${m.outcome}] ${m.feedbackNote}`);
          }
        }
      }
    }

    const ranked = Object.entries(stats)
      .map(([name, s]) => ({
        name,
        ...s,
        rate: s.total ? Math.round((s.positive / s.total) * 100) : 0
      }))
      .sort((a, b) => b.rate - a.rate || b.total - a.total);

    return {
      totalRated,
      totalPositive,
      responseIndex: totalRated ? Math.round((totalPositive / totalRated) * 100) : 0,
      ranked,
      recentLearnings: recentLearnings.slice(-8)
    };
  }

  function getWorkerApiBase(aiConfig) {
    const custom = String(aiConfig?.cloudflareWorkerUrl || "").trim().replace(/\/+$/, "");
    if (custom && /^https?:\/\//i.test(custom)) return custom;
    return "";
  }

  function resolveProvider(aiConfig, cloudflareAvailable) {
    const provider = aiConfig?.provider || "auto";
    const hasCustomCf = Boolean(getWorkerApiBase(aiConfig));
    const serverReady = Boolean(cloudflareAvailable || hasCustomCf);

    if (provider === "auto") {
      if (aiConfig?.apiKey && aiConfig?.keyProvider) return aiConfig.keyProvider;
      if (aiConfig?.apiKey) return "gemini";
      if (serverReady) return "cloudflare";
      return "native";
    }
    // Si el usuario eligió Gemini/OpenAI/Groq sin pegar clave en el navegador pero el Puente PC o Cloudflare ya tiene IA activa, úsala sin exigir clave
    if (["gemini", "openai", "groq", "openrouter", "custom"].includes(provider) && !aiConfig?.apiKey && serverReady) {
      return "cloudflare";
    }
    return provider;
  }

  function hasRealAiConfigured(aiConfig, cloudflareAvailable) {
    const eff = resolveProvider(aiConfig, cloudflareAvailable);
    if (eff === "native") return false;
    if (eff === "cloudflare") return Boolean(cloudflareAvailable || getWorkerApiBase(aiConfig));
    return Boolean(aiConfig?.apiKey);
  }

  /**
   * Construye el System Prompt completo enfatizando el análisis real del historial importado y capturas.
   */
  function buildSystemPrompt(matrix, project, client, schedule, learning) {
    const ofertasText = (project.ofertas || []).map((o) => `• ${o.label}: ${o.resumen}`).join("\n");
    const mediaLinks = [
      project.media?.planoPdf ? `Plano PDF: ${project.media.planoPdf}` : "Plano PDF: pendiente en web",
      project.media?.fotosAereas?.length ? `Fotos aéreas: ${project.media.fotosAereas.join(", ")}` : "Fotos aéreas: banco local",
      project.media?.vista360?.length ? `Vista 360°: ${project.media.vista360.join(", ")}` : "Vista 360°: no disponible",
      project.media?.videos?.length ? `Videos campo: ${project.media.videos.join(" | ")}` : "Videos campo: banco local"
    ].join("\n");

    const topClosingsText = learning.ranked.length
      ? learning.ranked
          .slice(0, 4)
          .map((r) => `- ${r.name}: ${r.rate}% respuesta (${r.positive}/${r.total}, ${r.appointments} citas)`)
          .join("\n")
      : "- Prioriza Doble Alternativa, Sentido de Urgencia, Miopía de Valor y Compromiso de Vehículo.";

    return `${matrix.masterRules}

INSTRUCCIÓN CRÍTICA DE ANÁLISIS REAL Y COHERENCIA:
- Analiza CADA mensaje del historial importado (.txt/.zip/.rar), las notas de voz transcritas ([Audio transcrito]), las notas de avance y TODAS las capturas de pantalla adjuntas antes de redactar.
- NUNCA respondas con una plantilla genérica: adapta el mensaje al detalle específico que preguntó u objetó este cliente.
- Si una sugerencia previa está marcada como [RESUELTO — YA ENVIADA AL CLIENTE] o si en el historial ya saludaste o compartiste precios, NO repitas ese saludo ni la tabla entera; continúa coherentemente con el siguiente paso.
- Si hay capturas de pantalla o audios transcritos, extrae explícitamente lo que dijo el cliente en ellos y menciónalo en "aiAnalysis".

DATOS OPERATIVOS ACTUALES:
- Asesor: ${matrix.advisorName} (${matrix.companyName})
- Oficina: ${matrix.officeAddress}
- Hora actual en Yopal, Casanare: ${schedule.dateLabel}, ${schedule.timeDisplay} (saludo: "${schedule.greeting}")
- Horarios sugeridos urgentes: ${schedule.primaryPair} (alternativa: ${schedule.secondaryPair} ${schedule.weekendHint})
- Capacitación y recursos: ${matrix.trainingUrl} | Atlas: ${matrix.atlasUrl}

${matrix.shalomHighlight}

PROYECTO ACTIVO: ${project.name} (${project.category} · ${project.vereda})
- Área: ${project.area} | Cuotas partes: ${project.cuotasPartes || "Ver plano"} | Distancia Yopal: ${project.distYopalKm ? project.distYopalKm + " km" : "Casanare"}
- Lectura del predio: ${project.lectura}
- Ofertas vigentes:
${ofertasText}
- Google Maps: ${project.mapsUrl || "Por confirmar"}
- Recursos en capacitacion.grok.me:
${mediaLinks}

PERFIL DEL CLIENTE ACTUAL:
- ID Celular: ${client.phone}
- Nombre: ${client.name || "Aún no confirmado (no inventar nombre, tratar de usted)"}
- Etapa actual: ${client.stage}${client.lastResolvedAt ? ` (última sugerencia enviada/resuelta: ${client.lastResolvedAt})` : ""}
- Transporte: ${client.transport || "Por definir"}
- Cita agendada: ${client.appointmentDate || "Sin fecha"} ${client.appointmentSlot || ""}
- Notas privadas: ${client.notes || "Sin notas"}

APRENDIZAJE CALIBRADO (ÍNDICE RESPUESTA ${learning.responseIndex}%):
${topClosingsText}

DEVUELVE ÚNICAMENTE JSON VÁLIDO CON ESTAS CLAVES EXACTAS:
{
  "aiAnalysis": "Resumen táctico en 2-3 frases explicando qué analizaste del historial real del cliente, sus audios y capturas, en qué punto exacto va la conversación y por qué elegiste este enfoque.",
  "option1": "Mensaje completo Opción 1 listo para copiar y pegar en WhatsApp (primera persona como Jean Carlos, trato de usted, sin escribir las palabras RESPONDE/MOTIVA/CIERRA, con > al inicio de todo párrafo de más de 20 palabras).",
  "closingTechnique1": "Nombre de la técnica de los 14 cierres aplicada en Opción 1",
  "option2": "Mensaje completo Opción 2 variando enfoque y cierre, también listo para copiar y pegar y con > en párrafos de más de 20 palabras.",
  "closingTechnique2": "Nombre de la técnica de los 14 cierres aplicada en Opción 2",
  "reminder": "Mensaje de recordación de cita personalizado (mencionando vehículo empresa/propio, oficina La Esperanza, 100% asumido sin costo y avisar ante eventualidad para ceder oportunidad a otra familia).",
  "graphicRecommendations": ["Recomendación gráfica concreta 1", "Recomendación gráfica concreta 2"],
  "grokmeTips": "Recurso específico de capacitacion.grok.me recomendado ahora.",
  "tacticalNote": "Siguiente micro-paso recomendado para Jean Carlos.",
  "suggestedStage": "contacto|resuelto|cita_programada|visita_terreno|pronto_cierre|cerrado|pausa"
}`;
  }

  /**
   * Construye el historial cronológico completo (hasta 38 turnos + resumen previo)
   * y recopila hasta 4 capturas recientes (importadas o nuevas) para Visión.
   */
  function buildConversationPayload(client, userInput, mode, currentImageDataUrl) {
    const allMsgs = client.messages || [];
    const olderCount = Math.max(0, allMsgs.length - 38);
    const recent = allMsgs.slice(-38);
    const turns = [];
    const collectedImages = [];

    if (olderCount > 0) {
      const olderSample = allMsgs
        .slice(0, olderCount)
        .filter((m) => m.text)
        .slice(-10)
        .map((m) => `[${m.role}]: ${String(m.text).slice(0, 140)}`)
        .join("\n");
      turns.push({
        role: "user",
        content: `[Resumen de ${olderCount} mensajes más antiguos del historial de este cliente]:\n${olderSample}`
      });
    }

    for (const m of recent) {
      if (m.imageDataUrl) {
        collectedImages.push(m.imageDataUrl);
      }

      if (m.role === "history_client") {
        turns.push({
          role: "user",
          content: `[Historial previo - Cliente${m.isAudio ? " (Nota de voz)" : ""} (${m.senderLabel || client.phone})]: ${m.text}`
        });
      } else if (m.role === "history_advisor") {
        turns.push({
          role: "assistant",
          content: `[Historial previo - Asesor (${m.senderLabel || "Jean Carlos"})]: ${m.text}`
        });
      } else if (m.role === "context") {
        turns.push({
          role: "user",
          content: `[Documento/Contexto cargado (${m.senderLabel || "archivo"})]:\n${m.text}`
        });
      } else if (m.role === "context_image") {
        turns.push({
          role: "user",
          content: `[Captura de pantalla cargada al historial (${m.senderLabel || "imagen"}) — analiza su contenido visual]`
        });
      } else if (m.role === "client") {
        turns.push({
          role: "user",
          content: `[Mensaje actual/previo del cliente${m.isAudio ? " (Nota de voz)" : ""}]: ${m.text || "(Adjuntó captura de pantalla)"}`
        });
      } else if (m.role === "feedback") {
        turns.push({
          role: "user",
          content: `[Nota de avance de Jean Carlos]: ${m.text}`
        });
      } else if (m.role === "assistant") {
        const chosen = m.usedOption === 2 ? m.option2 : m.option1;
        const resolvedTag = m.resolved ? "\n[RESUELTO — SUGERENCIA YA ENVIADA AL CLIENTE]" : "";
        turns.push({
          role: "assistant",
          content: `${chosen}${resolvedTag}${m.outcome ? `\n[Resultado: ${m.outcome}${m.feedbackNote ? " · " + m.feedbackNote : ""}]` : ""}`
        });
      }
    }

    if (currentImageDataUrl && !collectedImages.includes(currentImageDataUrl)) {
      collectedImages.push(currentImageDataUrl);
    }

    const modePrompt =
      mode === "reminder"
        ? "SOLICITUD: Genera el mensaje de RECORDACIÓN de cita personalizado y dos variaciones de confirmación coherentes con todo el historial."
        : mode === "feedback"
        ? "NUEVA RETROALIMENTACIÓN DEL ASESOR: Con base en todo el historial y este avance, genera las 2 mejores respuestas siguientes:"
        : "ANALIZA TODO EL HISTORIAL ANTERIOR Y LAS CAPTURAS, Y RESPONDE A ESTE NUEVO MENSAJE/ENCAJE DEL CLIENTE:";

    turns.push({
      role: "user",
      content: `${modePrompt}\n${userInput || "Analiza el último punto del historial y/o las capturas adjuntas para dar la mejor respuesta siguiente."}`
    });

    // Máximo 4 capturas más recientes para no saturar payload
    return { turns, images: collectedImages.slice(-4) };
  }

  function safeParseJson(rawText) {
    if (!rawText) throw new Error("Respuesta vacía del modelo.");
    let cleaned = String(rawText).trim();
    const fenced = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenced) cleaned = fenced[1].trim();
    const firstBrace = cleaned.indexOf("{");
    const lastBrace = cleaned.lastIndexOf("}");
    if (firstBrace !== -1 && lastBrace !== -1) {
      cleaned = cleaned.slice(firstBrace, lastBrace + 1);
    }
    return JSON.parse(cleaned);
  }

  function normalizeResult(parsed, project, quoteRuleEnabled, engineUsed, isRealAI) {
    return {
      aiAnalysis: parsed.aiAnalysis || "",
      option1: applyQuoteRule(parsed.option1 || "", quoteRuleEnabled),
      closingTechnique1: parsed.closingTechnique1 || "Doble Alternativa + Urgencia",
      option2: applyQuoteRule(parsed.option2 || "", quoteRuleEnabled),
      closingTechnique2: parsed.closingTechnique2 || "Miopía de Valor + Compromiso de Vehículo",
      reminder: applyQuoteRule(parsed.reminder || "", quoteRuleEnabled),
      graphicRecommendations:
        Array.isArray(parsed.graphicRecommendations) && parsed.graphicRecommendations.length
          ? parsed.graphicRecommendations
          : [project.media?.recomendacionGrafica || "Enviar fotos aéreas, plano y foto de oficina."],
      grokmeTips:
        parsed.grokmeTips ||
        `En capacitacion.grok.me abre la ficha de ${project.name} para descargar ${project.media?.planoPdf ? "el plano PDF y fotos aéreas" : "fotos aéreas y GPS"}.`,
      tacticalNote: parsed.tacticalNote || "Prioriza confirmación de horario y modalidad de vehículo.",
      suggestedStage: window.MARUZ_STORAGE
        ? window.MARUZ_STORAGE.migrateStage(parsed.suggestedStage || "contacto")
        : parsed.suggestedStage || "contacto",
      engineUsed,
      isRealAI: Boolean(isRealAI)
    };
  }

  /* ===================== PROVEEDORES DE IA REAL ===================== */

  async function callGemini({ apiKey, model, systemPrompt, turns, images }) {
    const selectedModel = model || "gemini-2.5-flash";
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(selectedModel)}:generateContent?key=${encodeURIComponent(apiKey)}`;

    const contents = turns.map((t, idx) => {
      const parts = [{ text: t.content }];
      if (idx === turns.length - 1 && images?.length) {
        for (const imgUrl of images) {
          const match = String(imgUrl).match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
          if (match) {
            parts.push({ inlineData: { mimeType: match[1], data: match[2] } });
          }
        }
      }
      return {
        role: t.role === "assistant" ? "model" : "user",
        parts
      };
    });

    const resp = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents,
        generationConfig: {
          temperature: 0.7,
          responseMimeType: "application/json"
        }
      })
    });

    if (!resp.ok) {
      const errBody = await resp.text();
      throw new Error(`Gemini (${resp.status}): ${errBody.slice(0, 220)}`);
    }
    const data = await resp.json();
    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    return safeParseJson(text);
  }

  async function callOpenAICompatible({ endpoint, apiKey, model, systemPrompt, turns, images, extraHeaders = {} }) {
    const messages = [{ role: "system", content: systemPrompt }];
    turns.forEach((t, idx) => {
      if (idx === turns.length - 1 && images?.length) {
        const contentParts = [{ type: "text", text: t.content }];
        for (const imgUrl of images) {
          contentParts.push({ type: "image_url", image_url: { url: imgUrl } });
        }
        messages.push({ role: "user", content: contentParts });
      } else {
        messages.push({ role: t.role, content: t.content });
      }
    });

    const body = { model, messages, temperature: 0.7 };
    if (!endpoint.includes("openrouter")) {
      body.response_format = { type: "json_object" };
    }

    const resp = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
        ...extraHeaders
      },
      body: JSON.stringify(body)
    });

    if (!resp.ok) {
      const errBody = await resp.text();
      throw new Error(`API (${resp.status}): ${errBody.slice(0, 220)}`);
    }
    const data = await resp.json();
    const text = data?.choices?.[0]?.message?.content;
    return safeParseJson(text);
  }

  async function callCloudflareWorkerAI({ workerBase, systemPrompt, turns, images }) {
    const endpoint = `${workerBase || ""}/api/ai`;
    const resp = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ systemPrompt, turns, images: images || [] })
    });
    if (!resp.ok) {
      const errBody = await resp.text();
      throw new Error(`Cloudflare AI (${resp.status}): ${errBody.slice(0, 200)}`);
    }
    const data = await resp.json();
    if (data.parsed) return { parsed: data.parsed, model: data.model, visionUsed: data.visionUsed };
    return { parsed: safeParseJson(data.text || JSON.stringify(data)), model: data.model, visionUsed: false };
  }

  /**
   * Prueba real de conexión contra el proveedor de IA seleccionado.
   */
  async function testConnection(aiConfig, cloudflareAvailable, serverApiBase = "") {
    const t0 = performance.now();
    const eff = resolveProvider(aiConfig, cloudflareAvailable);

    if (eff === "native") {
      return {
        ok: false,
        error: "No hay proveedor de IA real seleccionado ni API Key guardada. Pega tu API Key de Gemini/Groq/OpenAI o la URL de tu Cloudflare Worker."
      };
    }

    try {
      if (eff === "gemini") {
        if (!aiConfig.apiKey) throw new Error("Falta API Key de Gemini.");
        const model = aiConfig.model || "gemini-2.5-flash";
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(aiConfig.apiKey)}`;
        const r = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ role: "user", parts: [{ text: "Responde únicamente: IA Maruz conectada" }] }]
          })
        });
        if (!r.ok) throw new Error(`HTTP ${r.status}: ${(await r.text()).slice(0, 160)}`);
        const ms = Math.round(performance.now() - t0);
        return { ok: true, model: `Gemini (${model})`, latencyMs: ms };
      }

      if (eff === "cloudflare") {
        const base = serverApiBase || getWorkerApiBase(aiConfig);
        const r = await fetch(`${base}/api/ai`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ping: true })
        });
        if (!r.ok) throw new Error(`HTTP ${r.status}: ${(await r.text()).slice(0, 160)}`);
        const d = await r.json();
        const ms = Math.round(performance.now() - t0);
        return { ok: true, model: d.model || "IA Servidor", latencyMs: ms };
      }

      // OpenAI / Groq / OpenRouter / Custom
      if (!aiConfig.apiKey) throw new Error(`Falta API Key de ${eff}.`);
      const endpoint =
        eff === "openai"
          ? "https://api.openai.com/v1/chat/completions"
          : eff === "groq"
          ? "https://api.groq.com/openai/v1/chat/completions"
          : eff === "custom" && aiConfig.customEndpoint
          ? aiConfig.customEndpoint
          : "https://openrouter.ai/api/v1/chat/completions";
      const model =
        aiConfig.model ||
        (eff === "openai" ? "gpt-4o-mini" : eff === "groq" ? "llama-3.3-70b-versatile" : "google/gemini-2.5-flash");

      const r = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${aiConfig.apiKey}`
        },
        body: JSON.stringify({
          model,
          messages: [{ role: "user", content: "Responde solo: OK" }],
          max_tokens: 15
        })
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}: ${(await r.text()).slice(0, 160)}`);
      const ms = Math.round(performance.now() - t0);
      return { ok: true, model: `${eff.toUpperCase()} (${model})`, latencyMs: ms };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  }

  /* ===================== RESPALDO LOCAL TRANSPARENTE (CUANDO NO HAY IA CONECTADA) ===================== */

  function analyzeLocalHistory(client, userInput) {
    const msgs = client.messages || [];
    const importedTextCount = msgs.filter((m) => ["history_client", "history_advisor", "context"].includes(m.role)).length;
    const importedImgCount = msgs.filter((m) => m.imageDataUrl).length;
    const allAdvisorText = msgs
      .filter((m) => m.role === "history_advisor" || m.role === "assistant")
      .map((m) => m.text || m.option1 || "")
      .join("\n")
      .toLowerCase();
    const allClientText = [
      ...msgs.filter((m) => ["history_client", "client", "context", "feedback"].includes(m.role)).map((m) => m.text || ""),
      userInput || ""
    ]
      .join("\n");

    const alreadyGreeted = msgs.some((m) => m.role === "history_advisor" || m.role === "assistant");
    const alreadySentPrices = /(10\.000\.000|10 millones|300\.000|500\.000|2\.000\.000|contado|inicial)/.test(allAdvisorText);
    const lastClientEntry = [...msgs].reverse().find((m) => ["history_client", "client", "context"].includes(m.role) && m.text);

    return {
      importedTextCount,
      importedImgCount,
      alreadyGreeted,
      alreadySentPrices,
      lastClientText: (userInput || lastClientEntry?.text || "").trim(),
      allClientText
    };
  }

  function detectIntent(text, mode, hist) {
    if (mode === "reminder") return "reminder";
    const norm = (text || hist.lastClientText || "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");

    if (!norm.trim()) return hist.alreadyGreeted ? "followup_active" : "general_intro";
    if (/(recordat|recordac|confirmar cita|manana voy|hoy voy|ya voy|confirmo asistencia)/.test(norm)) return "reminder";
    if (/(caro|costoso|no tengo plata|sin dinero|muy alto|no me alcanza|inicial muy alta|presupuesto bajo)/.test(norm)) return "objection_price";
    if (/(pensar|consultar|esposa|esposo|pareja|familia|mas adelante|despues|luego le aviso|otro mes)/.test(norm)) return "objection_think";
    if (/(escritura|papel|legal|estafa|seguro|servicios|agua|energia|luz|gas|inund|permiso|licencia|contrato)/.test(norm)) return "objection_trust";
    if (/(visto|no respond|silencio|frio|reactiv|no contesta|seguimiento)/.test(norm)) return "followup_cold";
    if (/(precio|cuanto vale|cuota|contado|bono|inicial|financi|plan|valor|pagar|mensual)/.test(norm)) return "price";
    if (/(agendar|visita|ir a ver|conocer|vehiculo|carro|transporte|cita|oficina|hoy a las|manana a las|sabado|domingo|hora)/.test(norm)) return "schedule_visit";
    if (/(donde queda|ubicacion|direccion|lejos|kilometro|via|mapa|vereda|como llego)/.test(norm)) return "location";
    if (/shalom/.test(norm) && !hist.alreadySentPrices) return "price";
    return hist.alreadyGreeted ? "followup_active" : "general_intro";
  }

  function buildReminderMessage(client, project, matrix, schedule) {
    const clientSalutation = client.name ? `Estimado/a ${client.name}` : "Buen día";
    const fechaTxt = client.appointmentDate ? `el ${client.appointmentDate}` : schedule.nextDayLabel;
    const horaTxt = client.appointmentSlot || schedule.urgentSingle.replace(/^hoy a las |^mañana a las /, "");
    const transportTxt =
      client.transport === "propio"
        ? "en su vehículo propio, saliendo desde nuestra oficina o en punto coordinado"
        : client.transport === "oficina"
        ? `en nuestra oficina ubicada en ${matrix.officeAddress}`
        : `con vehículo de la empresa, conductor y equipo técnico calificado dispuesto especialmente para usted, saliendo desde nuestra oficina en ${matrix.officeAddress}`;

    return `${clientSalutation}, le saluda ${matrix.advisorName} de ${matrix.companyName} 🤝

Paso a recordarle con mucho gusto nuestra cita confirmada para conocer *${project.name}* (${project.vereda}), programada para *${fechaTxt} a las ${horaTxt}* ${transportTxt}.

✅ Su asesoría personalizada, el acompañamiento técnico en ruta y la logística son asumidos al 100% por Inversora Maruz, sin ningún costo para usted.

Para nosotros su puntualidad y compromiso son fundamentales, ya que tenemos personal calificado y logística reservados exclusivamente para su recorrido. En caso de presentarse alguna eventualidad que le impida asistir, le agradezco enormemente confirmarme con anticipación para poder brindarle esta gran oportunidad a otra familia y aprovechar de la mejor manera el tiempo y los recursos de nuestro equipo. 🙌

¿Me confirma por favor con un *"Sí, confirmado"* que seguimos firmes para las *${horaTxt}*?`;
  }

  function generateNativeResponse({ client, project, matrix, userInput, mode, quoteRuleEnabled, learning }) {
    const schedule = getYopalSchedule();
    const hist = analyzeLocalHistory(client, userInput);
    const intent = detectIntent(userInput, mode, hist);
    const greet = client.name ? `${schedule.greeting}, ${client.name}` : `${schedule.greeting}`;
    const introSelf = hist.alreadyGreeted
      ? `${greet}, continuando con lo que venimos conversando`
      : `${greet}, le saluda ${matrix.advisorName}, asesor de ${matrix.companyName}`;
    const isShalom = project.id === "shalom";

    const vehicleCommitmentParagraph = `Le brindo asesoría totalmente personalizada y, si lo desea, ponemos a su disposición un vehículo de la empresa con conductor y equipo técnico calificado para acompañarlo en la ruta (o si prefiere ir en su vehículo propio, no hay ningún inconveniente). Todo esto lo asume 100% Inversora Maruz sin ningún costo para usted; por eso le pido confirmar con seguridad su asistencia y, si surgiera alguna eventualidad, avisarnos a tiempo para darle la oportunidad a otra familia.`;

    const officeLine = `📍 Oficina: ${matrix.officeAddress}.`;

    const shalomPlanList = `🏡 *Proyecto ${project.name}* (${project.vereda} · 90 m² · a solo 6 km de Yopal):
• *Contado con bono:* Precio $12.000.000 menos *bono de $2.000.000* → le queda en *$10.000.000* 🔥
• *Entrega inmediata:* Inicial de *$2.000.000* + saldo de $18.000.000 en *36 cuotas de $500.000* 🔑
• *Opción básica:* Terreno en $30.000.000 con *100 cuotas de $300.000* (firma contrato desde la 1.ª cuota y se le entrega el terreno al acumular $3.500.000) ✅`;

    const otherPlanList =
      project.ofertas && project.ofertas.length
        ? `🏡 *Proyecto ${project.name}* (${project.vereda} · ${project.area}${project.distYopalKm ? ` · a ~${project.distYopalKm} km de Yopal` : ""}):\n` +
          project.ofertas.map((o) => `• *${o.label}:* ${o.resumen}`).join("\n")
        : `🏡 *Proyecto ${project.name}* (${project.vereda} · ${project.area}): condiciones preferenciales vigentes en asesoría personalizada.`;

    const planList = isShalom ? shalomPlanList : otherPlanList;

    let option1 = "";
    let option2 = "";
    let closingTechnique1 = "Doble Alternativa + Urgencia";
    let closingTechnique2 = "Miopía de Valor + Compromiso de Vehículo";
    let suggestedStage = client.stage || "contacto";
    let tacticalNote = "";
    const graphicRecommendations = [];

    if (intent === "price" || intent === "general_intro") {
      closingTechnique1 = "Doble Alternativa + Urgencia de Agenda";
      closingTechnique2 = "Cierre de Prueba + Compromiso de Vehículo";

      option1 = `${introSelf}. Con mucho gusto le comparto los valores vigentes de *${project.name}* para que elija la modalidad que mejor se ajuste a su meta patrimonial:

${planList}

${vehicleCommitmentParagraph}

${officeLine}

Tengo cupos prioritarios disponibles *${schedule.primaryPair}* (horarios oficiales 8:00 a.m., 10:00 a.m., 2:00 p.m. y 4:00 p.m.). ¿Cuál de los dos horarios le queda mejor para revisar el plano y reservar su visita?`;

      option2 = `${introSelf}. ¡Excelente momento para invertir en tierra propia en Casanare! 🌟

${isShalom
  ? `Hoy *Shalom* tiene la oportunidad más fuerte del portafolio: puede llevárselo de contado con bono en *$10.000.000*, recibir *entrega inmediata* con $2.000.000 de inicial y cuotas de $500.000, o iniciar hoy mismo con la primera cuota de *$300.000* firmando contrato.`
  : `${planList}`}

✨ Cuando usted conoce el proyecto directamente en terreno con nuestro equipo técnico, verifica vías, ubicación exacta y escoge los mejores lotes antes de que se agoten.

${vehicleCommitmentParagraph}

Cuénteme, ¿cuál de estas modalidades le llama más la atención y prefiere que nos veamos *${schedule.primaryPair}* (o si le queda mejor, *${schedule.secondaryPair} ${schedule.weekendHint}*)? ¿Vendría en vehículo propio o le asignamos vehículo de la empresa?`;

      graphicRecommendations.push(
        project.media?.recomendacionGrafica || `Enviar fotos aéreas y plano PDF de ${project.name}.`,
        "Adjuntar 1 foto de salida a terreno con vehículo y clientes o foto de atención en oficina La Esperanza."
      );
      tacticalNote = "Usa Opción 1 para empujar cita hoy/mañana o Opción 2 para calificar presupuesto y vehículo.";
    } else if (intent === "location") {
      closingTechnique1 = "Cierre Condicional + Doble Alternativa";
      closingTechnique2 = "Miopía de Valor + Prueba Social";

      option1 = `${greet}, con gusto le confirmo la ubicación exacta de *${project.name}*: está en *${project.vereda}*${project.distYopalKm ? `, a tan solo *~${project.distYopalKm} km de Yopal*` : ""}.

📌 ${project.lectura}

${officeLine}

${vehicleCommitmentParagraph}

Si le muestro hoy mismo el plano de vías y el punto exacto en pantalla, ¿le queda mejor que nos veamos en oficina o salgamos a conocerlo *${schedule.primaryPair}*?`;

      option2 = `${greet}, claro que sí. *${project.name}* se ubica en *${project.vereda}*${project.distYopalKm ? ` (~${project.distYopalKm} km desde Yopal)` : ""}, y nuestra oficina principal está aquí en *${matrix.officeAddress}* para atenderlo con total respaldo. 🗺️

✅ Nada reemplaza caminar el terreno, sentir la ubicación y ver las vías reales junto a nuestro equipo técnico sin ningún costo para usted.

¿Prefiere que le aparte cupo *${schedule.primaryPair}* o le resulta más cómodo *${schedule.secondaryPair} ${schedule.weekendHint}*? Indíqueme si viene en vehículo propio o le asignamos vehículo de la empresa.`;

      graphicRecommendations.push(
        `Enviar enlace directo de Google Maps (${project.mapsUrl || "ver Atlas Maruz"}) y plano PDF de ${project.name}.`,
        "Enviar foto de fachada de la oficina en Cra 17 con Cll 19 esquina, Barrio La Esperanza."
      );
      tacticalNote = "Combina mapa/fotos aéreas con invitación inmediata a visita sin costo.";
    } else if (intent === "schedule_visit") {
      suggestedStage = "cita_programada";
      closingTechnique1 = "Cierre Presuntivo + Compromiso de Vehículo";
      closingTechnique2 = "Doble Alternativa + Urgencia de Cupos";

      option1 = `${greet}, ¡excelente decisión! Conocer *${project.name}* en persona es el mejor paso para invertir con total seguridad. 🙌

Dejo priorizado su espacio en nuestra agenda oficial (8:00 a.m., 10:00 a.m., 2:00 p.m. o 4:00 p.m.) para *${schedule.primaryPair}*.

${vehicleCommitmentParagraph}

${officeLine}

Para confirmar su reserva ahora mismo, por favor indíqueme:
1️⃣ ¿Qué horario confirma: *${schedule.primaryPair}*?
2️⃣ ¿Nos acompaña en *vehículo propio* o le asignamos *vehículo de la empresa*?
3️⃣ ¿Su nombre completo y cuántas personas le acompañan?`;

      option2 = `${greet}, perfecto, me encanta esa determinación para avanzar en *${project.name}*. 🚗✨

En la cita recibirá asesoría 1 a 1 con plano en mano, verificación de vías y proyección de valorización, todo asumido al 100% por Inversora Maruz.

Como asignamos vehículo empresarial, conductor y equipo técnico especialmente para su ruta, le agradecemos confirmar con seguridad su horario; ante cualquier eventualidad, avisarnos con tiempo nos permite darle esa oportunidad a otra familia.

¿Confirmamos entonces *${schedule.primaryPair}*, o revisamos cupo para *${schedule.secondaryPair} ${schedule.weekendHint}*?`;

      graphicRecommendations.push(
        "Enviar foto real de salida a terreno con vehículo empresarial para elevar compromiso.",
        "Enviar pin de la oficina en Barrio La Esperanza y registrar la fecha de cita en el Gantt."
      );
      tacticalNote = "Cliente listo para agendar: fija hora exacta + transporte y pasa a 'Cita programada'.";
    } else if (intent === "objection_price") {
      closingTechnique1 = "Cierre por Rebote + Miopía de Valor";
      closingTechnique2 = "Cierre Benjamín Franklin + Doble Alternativa";

      option1 = `${greet}, le entiendo perfectamente y precisamente por eso diseñamos alternativas muy accesibles para que no tenga que descapitalizarse hoy. 🤝

En *Shalom* puede asegurar su terreno de 90 m² con nuestra *opción básica de $300.000 mensuales* (100 cuotas): firma contrato desde esa primera cuota de $300.000 y al completar $3.500.000 recibe la entrega del terreno. Y si dispone de $2.000.000 de inicial, tiene *entrega inmediata* con cuotas de $500.000.

💡 La clave es congelar precio hoy con una cuota cómoda mientras la tierra se valoriza mes a mes.

¿Nos reunimos 15 minutos en oficina (${matrix.officeAddress}) o hacemos una llamada rápida *${schedule.primaryPair}* para armar un plan a la medida de su flujo mensual?`;

      option2 = `${greet}, agradezco su sinceridad, porque así puedo presentarle exactamente lo que sí funciona para su bolsillo hoy. ✅

• Cuotas directas desde *$300.000 al mes* en Shalom firmando contrato desde el primer pago.
• Respaldo de ${matrix.companyName} con *24 proyectos en Casanare*.
• Asesoría y visita a terreno con vehículo empresarial 100% gratis.

${vehicleCommitmentParagraph}

¿Cuál opción revisamos juntos *${schedule.primaryPair}*: iniciar con $300.000/mes o aprovechar la entrega inmediata con $2.000.000?`;

      graphicRecommendations.push("Enviar gráfica comparativa de las 3 modalidades de Shalom destacando cuota de $300.000/mes.");
      tacticalNote = "Ancla en la cuota de $300.000/mes y quita fricción invitando a cita sin costo.";
    } else if (intent === "objection_think") {
      closingTechnique1 = "Cierre por Rebote + Oportunidad Perdida";
      closingTechnique2 = "Cierre de Micro-Acuerdo + Doble Alternativa";

      option1 = `${greet}, me parece muy responsable que quiera tomar esta decisión con calma y conversarlo bien en familia. 🤝

Precisamente para que puedan decidir con hechos reales y no solo con fotos, lo mejor es venir juntos a conocer el terreno y revisar el plano en persona, totalmente sin compromiso y sin costo.

${vehicleCommitmentParagraph}

Los lotes mejor ubicados y el bono vigente en *${project.name}* se mueven rápido cada semana. ¿Le queda mejor que los acompañemos *${schedule.primaryPair}* o coordinamos en familia *${schedule.secondaryPair} ${schedule.weekendHint}*?`;

      option2 = `${greet}, cuenta con todo mi respeto y apoyo para analizarlo con tranquilidad. ✨

Para ayudarle a tomar la mejor decisión, dígame con total confianza: ¿qué punto específico le gustaría aclarar primero (ubicación, forma de pago, entrega o documentos)?

¿Prefiere que conversemos 3 minutos por llamada *${schedule.primaryPair}* o le agendo un espacio tranquilo en oficina *${schedule.secondaryPair} ${schedule.weekendHint}*?`;

      graphicRecommendations.push(`Enviar foto aérea + plano PDF de ${project.name} para que lo comparta con su familia.`);
      tacticalNote = "Invita a la familia a la salida gratuita o destapa la objeción real.";
    } else if (intent === "objection_trust") {
      closingTechnique1 = "Cierre Benjamín Franklin + Respaldo Presencial";
      closingTechnique2 = "Cierre Puercoespín + Cita en Oficina";

      option1 = `${greet}, excelente pregunta; en finca raíz la transparencia y el respaldo son lo más importante. 🛡️

${matrix.companyName} cuenta con presencia física permanente aquí en Yopal (*${matrix.officeAddress}*) y *24 proyectos en Casanare* con avances verificables y entregas reales.

✅ En oficina revisamos directamente el contrato, el plano oficial de *${project.name}* y el esquema de entrega punto por punto.

${vehicleCommitmentParagraph}

¿Lo verificamos personalmente en oficina y salimos al terreno *${schedule.primaryPair}*?`;

      option2 = `${greet}, usted tiene todo el derecho de revisar cada documento y ver el terreno con sus propios ojos antes de dar un paso. 📋

Si revisamos juntos los soportes en nuestra oficina de Barrio La Esperanza y hacemos el recorrido guiado sin costo, ¿se sentiría con tranquilidad para elegir su lote?

Tengo agenda disponible *${schedule.primaryPair}* o *${schedule.secondaryPair} ${schedule.weekendHint}*. ¿Cuál horario reservamos?`;

      graphicRecommendations.push(
        "Enviar fotos de oficina Barrio La Esperanza + videos reales de obra en capacitacion.grok.me."
      );
      tacticalNote = "Lleva la objeción de confianza directo a la oficina física + recorrido verificable.";
    } else {
      closingTechnique1 = "Doble Alternativa + Compromiso de Vehículo";
      closingTechnique2 = "Cierre Directo + Miopía de Valor";

      option1 = `${introSelf}, sobre *${project.name}* quiero que avancemos de la manera más clara y práctica para usted. 🤝

${hist.alreadySentPrices
  ? `Como ya revisamos las condiciones de *${project.name}*, el paso clave ahora es que vea la ubicación exacta en terreno y escoja entre los lotes mejor ubicados antes de que se separen.`
  : isShalom
  ? `Recuerde que hoy en *Shalom* tiene 3 opciones claras: *$10.000.000* de contado con bono, *entrega inmediata* con $2.000.000 + 36 cuotas de $500.000, o cuota básica de *$300.000* firmando contrato.`
  : `En *${project.name}* (${project.vereda}) tenemos facilidades directas y excelente valorización.`}

${vehicleCommitmentParagraph}

¿Concretamos su cita en oficina (${matrix.officeAddress}) o salida a terreno *${schedule.primaryPair}*?`;

      option2 = `${greet}, para resolverle todo con precisión y que pueda elegir el mejor lote en *${project.name}*, lo ideal es revisar el plano juntos y hacer el recorrido guiado con nuestro equipo técnico sin ningún costo. 📍

Si no le es posible *${schedule.primaryPair}*, puedo organizarle un espacio *${schedule.secondaryPair} ${schedule.weekendHint}*. ¿Qué horario aparto a su nombre y vendría en vehículo propio o de la empresa?`;

      graphicRecommendations.push(project.media?.recomendacionGrafica || `Enviar plano y fotos aéreas de ${project.name}.`);
      tacticalNote = "Seguimiento coherente con historial: enfocado en cerrar fecha/hora y modalidad de vehículo.";
    }

    const reminder = buildReminderMessage(client, project, matrix, schedule);
    const grokmeTips = `En capacitacion.grok.me abre la ficha #${project.num} ${project.name} para descargar ${project.media?.planoPdf ? "el plano PDF y fotos aéreas" : "las fotos aéreas y ubicación GPS"}.`;

    const aiAnalysis = `⚡ Modo plantilla local (sin IA real conectada). Detecté ${hist.importedTextCount} mensajes previos y ${hist.importedImgCount} capturas en memoria${hist.alreadySentPrices ? " (precios ya enviados antes)" : ""}. Conecta Gemini, Groq, OpenAI o Cloudflare Workers AI en "Activar IA" para análisis profundo real y lectura visual de capturas.`;

    if (learning.ranked.length > 0) {
      tacticalNote += ` | Mejor cierre calibrado: "${learning.ranked[0].name}" (${learning.ranked[0].rate}%).`;
    }

    return normalizeResult(
      {
        aiAnalysis,
        option1,
        closingTechnique1,
        option2,
        closingTechnique2,
        reminder,
        graphicRecommendations,
        grokmeTips,
        tacticalNote,
        suggestedStage
      },
      project,
      quoteRuleEnabled,
      "Plantilla local (Sin IA conectada)",
      false
    );
  }

  /**
   * Punto de entrada principal para generar respuestas analizando TODO el historial + capturas.
   */
  async function generate({
    client,
    project,
    matrix,
    aiConfig,
    userInput,
    mode = "client",
    imageDataUrl = null,
    allClients = [],
    cloudflareAvailable = false,
    serverApiBase = ""
  }) {
    const schedule = getYopalSchedule();
    const learning = buildLearningSummary(allClients);
    const quoteRuleEnabled = aiConfig?.enforceQuoteRule !== false;
    const effectiveProvider = resolveProvider(aiConfig, cloudflareAvailable);

    if (effectiveProvider === "native") {
      return generateNativeResponse({
        client,
        project,
        matrix,
        userInput,
        mode,
        quoteRuleEnabled,
        learning
      });
    }

    const systemPrompt = buildSystemPrompt(matrix, project, client, schedule, learning);
    const { turns, images } = buildConversationPayload(client, userInput, mode, imageDataUrl);

    try {
      let parsed;
      let engineLabel = "";

      if (effectiveProvider === "gemini") {
        if (!aiConfig?.apiKey) throw new Error("Falta la API Key de Google Gemini.");
        const model = aiConfig.model || "gemini-2.5-flash";
        parsed = await callGemini({ apiKey: aiConfig.apiKey, model, systemPrompt, turns, images });
        engineLabel = `IA Real · Gemini (${model})${images.length ? ` + ${images.length} cap.` : ""}`;
      } else if (effectiveProvider === "openai") {
        if (!aiConfig?.apiKey) throw new Error("Falta la API Key de OpenAI.");
        const model = aiConfig.model || "gpt-4o-mini";
        parsed = await callOpenAICompatible({
          endpoint: "https://api.openai.com/v1/chat/completions",
          apiKey: aiConfig.apiKey,
          model,
          systemPrompt,
          turns,
          images
        });
        engineLabel = `IA Real · OpenAI (${model})${images.length ? ` + ${images.length} cap.` : ""}`;
      } else if (effectiveProvider === "groq") {
        if (!aiConfig?.apiKey) throw new Error("Falta la API Key de Groq.");
        const model = images.length
          ? "meta-llama/llama-4-scout-17b-16e-instruct"
          : aiConfig.model || "llama-3.3-70b-versatile";
        parsed = await callOpenAICompatible({
          endpoint: "https://api.groq.com/openai/v1/chat/completions",
          apiKey: aiConfig.apiKey,
          model,
          systemPrompt,
          turns,
          images
        });
        engineLabel = `IA Real · Groq (${model})`;
      } else if (effectiveProvider === "openrouter" || effectiveProvider === "custom") {
        if (!aiConfig?.apiKey) throw new Error("Falta la API Key del proveedor seleccionado.");
        const endpoint =
          effectiveProvider === "custom" && aiConfig.customEndpoint
            ? aiConfig.customEndpoint
            : "https://openrouter.ai/api/v1/chat/completions";
        const model = aiConfig.model || "google/gemini-2.5-flash";
        parsed = await callOpenAICompatible({
          endpoint,
          apiKey: aiConfig.apiKey,
          model,
          systemPrompt,
          turns,
          images,
          extraHeaders:
            effectiveProvider === "openrouter"
              ? { "HTTP-Referer": window.location.origin, "X-Title": "Asistente Maruz SAS" }
              : {}
        });
        engineLabel = `IA Real · ${effectiveProvider === "custom" ? "Custom" : "OpenRouter"} (${model})`;
      } else if (effectiveProvider === "cloudflare") {
        const cfOut = await callCloudflareWorkerAI({
          workerBase: serverApiBase || getWorkerApiBase(aiConfig),
          systemPrompt,
          turns,
          images
        });
        parsed = cfOut.parsed;
        engineLabel = `IA Real · ${cfOut.model || "Servidor IA"}${cfOut.visionUsed ? " + Visión" : ""}`;
      }

      return normalizeResult(parsed, project, quoteRuleEnabled, engineLabel, true);
    } catch (err) {
      const fallback = generateNativeResponse({
        client,
        project,
        matrix,
        userInput,
        mode,
        quoteRuleEnabled,
        learning
      });
      fallback.fallbackWarning = `No se pudo conectar con ${effectiveProvider} (${err.message}). Se usó plantilla local de respaldo; revisa tu API Key o Cloudflare Worker en "Activar IA".`;
      return fallback;
    }
  }

  async function transcribeAudio({ audioDataUrl, mimeType = "audio/ogg", aiConfig, bridgeBase = "", cloudflareAvailable = false }) {
    if (!audioDataUrl) return { ok: false, error: "Sin audio para transcribir." };
    const cleanMime = String(mimeType || "audio/ogg").split(";")[0].trim();

    // 1) Puente local PC (faster-whisper offline / Gemini local)
    if (bridgeBase !== null && bridgeBase !== undefined) {
      try {
        const resp = await fetch(`${bridgeBase}/api/bridge/transcribe`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ audioDataUrl, mimeType: cleanMime })
        });
        if (resp.ok) {
          const data = await resp.json();
          if (data.ok && data.transcript) {
            return { ok: true, transcript: data.transcript, audioUrl: data.audioUrl || "", engine: data.engine || "puente-local" };
          }
          if (data.ok && data.audioUrl) {
            // Quedó cacheado localmente; intentar nube/Gemini si no hubo whisper local
            var cachedAudioUrl = data.audioUrl;
          }
        }
      } catch {
        // continuar con siguiente motor
      }
    }

    // 2) Cloudflare Worker (/api/transcribe con @cf/openai/whisper o Gemini Secret)
    const workerBase = getWorkerApiBase(aiConfig);
    if (cloudflareAvailable || workerBase) {
      try {
        const b64 = String(audioDataUrl).includes(",") ? audioDataUrl.split(",")[1] : audioDataUrl;
        const resp = await fetch(`${workerBase || ""}/api/transcribe`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ audioBase64: b64, mimeType: cleanMime })
        });
        if (resp.ok) {
          const data = await resp.json();
          if (data.ok && data.transcript) {
            return { ok: true, transcript: data.transcript, audioUrl: cachedAudioUrl || "", engine: data.engine || "cloudflare-whisper" };
          }
        }
      } catch {
        // continuar con Gemini directo
      }
    }

    // 3) Gemini multimodal directo con API Key configurada
    if (aiConfig?.apiKey && (!aiConfig.keyProvider || aiConfig.keyProvider === "gemini" || aiConfig.apiKey.startsWith("AIza"))) {
      try {
        const b64 = String(audioDataUrl).includes(",") ? audioDataUrl.split(",")[1] : audioDataUrl;
        const model = aiConfig.model && aiConfig.model.includes("gemini") ? aiConfig.model : "gemini-2.5-flash";
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(aiConfig.apiKey)}`;
        const resp = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [
              {
                role: "user",
                parts: [
                  { text: "Transcribe fielmente en español esta nota de voz de WhatsApp de un cliente inmobiliario. Devuelve solo la transcripción." },
                  { inlineData: { mimeType: cleanMime, data: b64 } }
                ]
              }
            ],
            generationConfig: { temperature: 0.1 }
          })
        });
        if (resp.ok) {
          const data = await resp.json();
          const txt = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || "";
          if (txt) return { ok: true, transcript: txt, audioUrl: cachedAudioUrl || "", engine: `Gemini (${model})` };
        }
      } catch {
        // ignore
      }
    }

    return {
      ok: false,
      audioUrl: cachedAudioUrl || "",
      error: "No hay motor de transcripción activo aún (instala faster-whisper en el puente PC, despliega Cloudflare Worker o conecta Gemini). Igual puedes escuchar el audio aquí."
    };
  }

  return {
    getYopalSchedule,
    applyQuoteRule,
    analyzeQuoteRule,
    countWords,
    formatMoney,
    buildLearningSummary,
    buildReminderMessage,
    getWorkerApiBase,
    resolveProvider,
    hasRealAiConfigured,
    testConnection,
    transcribeAudio,
    generate
  };
})();
