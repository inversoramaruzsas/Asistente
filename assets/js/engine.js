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

  function buildFullPortfolioSummary() {
    const groups = [
      { key: "Terrenos", icon: "🏡", title: "TERRENOS (90 m² a 200 m²)" },
      { key: "Parcelas", icon: "🌱", title: "PARCELAS PRODUCTIVAS (300 m² a 1.000 m²)" },
      { key: "Campestre", icon: "🌳", title: "VIVIENDA CAMPESTRE (500 m² a 2.000+ m²)" }
    ];
    return groups
      .map((g) => {
        const items = (DATA.PROJECTS || []).filter((p) => p.category === g.key);
        const lines = items.map((p) => {
          const km = p.distYopalKm ? `~${p.distYopalKm} km de Yopal` : "Casanare";
          const offer = p.ofertas?.[0]?.resumen || "Consultar en asesoría";
          return `  - ${p.name} | ${p.vereda} (${km}) | ${p.area} | ${offer}${p.mapsUrl ? ` | GPS: ${p.mapsUrl}` : ""}`;
        });
        return `${g.icon} ${g.title}:\n${lines.join("\n")}`;
      })
      .join("\n\n");
  }

  /**
   * Construye el System Prompt completo con los 24 proyectos reales de Inversora Maruz,
   * análisis del historial/capturas y formato corto RESPONDE -> MOTIVA -> CIERRA con CTA.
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

    const alreadyGreeted = (client.messages || []).some(
      (m) => m.role === "history_advisor" || m.role === "assistant"
    );
    const fullPortfolioText = buildFullPortfolioSummary();

    return `${matrix.masterRules}

INSTRUCCIONES CRÍTICAS DE CUMPLIMIENTO OBLIGATORIO:
1) PORTAFOLIO REAL DE 24 PROYECTOS (NUNCA TE ENCIERRES SOLO EN SHALOM):
   - El "Proyecto referencial del chat" (${project.name}) es solo una etiqueta inicial. Tienes abajo los 24 proyectos reales de Inversora Maruz S.A.S. en Casanare.
   - Si el cliente pide información, precios o ubicación de "todos los lotes", "todos los proyectos", "qué opciones tienen" o compara zonas/tamaños, RESPONDE DE VERDAD con un resumen bien organizado de los proyectos reales del portafolio (agrupados en 🏡 Terrenos, 🌱 Parcelas y 🌳 Campestres con vereda, km de Yopal, áreas/precios clave y enlace del Atlas ${matrix.atlasUrl}) — ¡NUNCA respondas solo con Shalom ni evadas la pregunta!
   - Si pregunta por un proyecto específico distinto a Shalom (ej. Cristo Santo, Pentecostés, Tierra Prometida, Jireh, Samara, Elohim, Yeshua, Baruc, Asiel, Abiel, etc.), contesta con los datos exactos de ESE proyecto.
2) ESTRUCTURA OBLIGATORIA EN CADA OPCIÓN: RESPONDE → MOTIVA → CIERRA (sin escribir las palabras "Responde", "Motiva" o "Cierra"):
   - RESPONDE: contesta de forma directa, concreta y útil lo que pidió el cliente, usando saltos de línea, viñetas claras y emojis (📍 🏡 🌱 🌳 💰 ✨ 🚗). Si pide información detallada o ubicación de todos los lotes, entrega los proyectos reales del portafolio de forma clara y agrupada.
   - MOTIVA: 1 bloque breve (1–2 líneas con emoji ✨) destacando valorización, respaldo de 24 proyectos en Casanare y asesoría + vehículo empresarial sin costo.
   - CIERRA (CTA CLARO PARA EL SIGUIENTE PASO): termina SIEMPRE con 1 pregunta concreta que active el siguiente paso (elegir qué proyecto/zona prefiere para enviarle plano PDF + GPS, o confirmar cita en doble alternativa *${schedule.primaryPair}* en vehículo propio o de la empresa).
3) RESPUESTAS MÁS CORTAS, AIREADAS Y CON SALUDO EXACTO:
   - Cero bloques largos ni relleno repetitivo. Escribe líneas cortas y aireadas (idealmente 8 a 18 palabras por línea) separadas con saltos de línea. En consultas puntuales: 55 a 90 palabras máximo en 3 bloques cortos. En consultas de "todos los lotes/proyectos": viñetas compactas y escaneables + 1 línea motivacional + 1 CTA directo.
   - SALUDO SEGÚN HORA REAL DE YOPAL: Ahora en Yopal es ${schedule.timeDisplay} → el saludo correcto es ÚNICAMENTE "${schedule.greeting}" (PROHIBIDO decir "Buenos días" si es tarde/noche).
   - ${alreadyGreeted ? 'YA hubo mensajes previos en este chat: NO repitas saludo ni presentación completa ("le saluda Jean Carlos, asesor de..."); entra directo a responder con cordialidad.' : `Primer contacto: preséntate breve ("${schedule.greeting}, le saluda ${matrix.advisorName} de ${matrix.companyName}").`}
4) ANÁLISIS REAL DEL HISTORIAL Y CAPTURAS:
   - Analiza cada mensaje previo, audio transcrito y captura adjunta para no repetir información ya enviada ([RESUELTO — YA ENVIADA AL CLIENTE]) y adaptar el siguiente paso al detalle exacto del cliente.

DATOS OPERATIVOS ACTUALES:
- Asesor: ${matrix.advisorName} (${matrix.companyName})
- Oficina: ${matrix.officeAddress}
- Hora actual en Yopal, Casanare: ${schedule.dateLabel}, ${schedule.timeDisplay} (saludo obligatorio: "${schedule.greeting}")
- Horarios sugeridos urgentes: ${schedule.primaryPair} (alternativa: ${schedule.secondaryPair} ${schedule.weekendHint})
- Capacitación y planos: ${matrix.trainingUrl} | Atlas interactivo con mapas de los 24 proyectos: ${matrix.atlasUrl}

${matrix.shalomHighlight}

PORTAFOLIO COMPLETO INVERSORA MARUZ (24 PROYECTOS REALES EN CASANARE):
${fullPortfolioText}

PROYECTO REFERENCIAL DEL CHAT: ${project.name} (${project.category} · ${project.vereda})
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
  "aiAnalysis": "Resumen táctico en 1-2 frases explicando qué pidió el cliente, qué proyectos del portafolio aplican y por qué elegiste este enfoque.",
  "option1": "Mensaje Opción 1 listo para WhatsApp: corto/escaneable, con saltos de línea y emojis, flujo RESPONDE -> MOTIVA -> CIERRA (CTA claro para el siguiente paso), primera persona como Jean Carlos, trato de usted, saludo exacto '${schedule.greeting}' (sin repetir si ya saludó), sin escribir RESPONDE/MOTIVA/CIERRA, y con > solo si alguna línea supera 20 palabras.",
  "closingTechnique1": "Nombre de la técnica de los 14 cierres aplicada en Opción 1",
  "option2": "Mensaje Opción 2 más breve o con enfoque alternativo (ej. por presupuesto/cercanía), también con saltos de línea, emojis y CTA directo de cierre.",
  "closingTechnique2": "Nombre de la técnica de los 14 cierres aplicada en Opción 2",
  "reminder": "Mensaje corto de recordación de cita (máximo 55-75 palabras, con saltos de línea, emojis, vehículo sin costo, oficina La Esperanza y aviso previo para ceder el cupo a otra familia).",
  "graphicRecommendations": ["Recomendación gráfica concreta 1", "Recomendación gráfica concreta 2"],
  "grokmeTips": "Recurso específico de capacitacion.grok.me o Atlas Maruz recomendado ahora.",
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
    if (/(todos los lotes|todos los proyectos|todos sus lotes|todos sus proyectos|ubicacion de todos|donde estan todos|que proyectos|cuales proyectos|otros proyectos|mas proyectos|catalogo|portafolio|lista de proyectos|que lotes tienen|opciones de lotes|todos los terrenos)/.test(norm)) {
      return "portfolio_all";
    }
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
    const clientSalutation = client.name ? `Estimado/a ${client.name}` : schedule.greeting;
    const fechaTxt = client.appointmentDate ? `el ${client.appointmentDate}` : schedule.nextDayLabel;
    const horaTxt = client.appointmentSlot || schedule.urgentSingle.replace(/^hoy a las |^mañana a las /, "");
    const transportTxt =
      client.transport === "propio"
        ? "en su vehículo propio"
        : client.transport === "oficina"
        ? `en nuestra oficina (${matrix.officeAddress})`
        : `con vehículo y equipo técnico de la empresa sin costo desde nuestra oficina (${matrix.officeAddress})`;

    return `${clientSalutation}, le saluda ${matrix.advisorName} de ${matrix.companyName} 🤝

📅 Le recuerdo nuestra cita para conocer *${project.name}* *${fechaTxt} a las ${horaTxt}* ${transportTxt}.

✨ Todo el acompañamiento es 100% sin costo; si surge alguna eventualidad, le agradezco avisarnos con tiempo para ceder el cupo a otra familia 🙌

¿Me confirma con *"Sí, confirmado"* para las *${horaTxt}*?`;
  }

  function generateNativeResponse({ client, project, matrix, userInput, mode, quoteRuleEnabled, learning }) {
    const schedule = getYopalSchedule();
    const hist = analyzeLocalHistory(client, userInput);
    const intent = detectIntent(userInput, mode, hist);
    const greet = client.name ? `${schedule.greeting}, ${client.name}` : `${schedule.greeting}`;
    const introSelf = hist.alreadyGreeted
      ? `${greet}`
      : `${greet}, le saluda ${matrix.advisorName} de ${matrix.companyName}`;
    const isShalom = project.id === "shalom";

    const vehicleShort = `🚗 Visita guiada en vehículo de la empresa 100% sin costo (o propio), confirmando puntualidad.`;
    const officeLine = `📍 Oficina: ${matrix.officeAddress}.`;

    const shalomPlanList = `🏡 *Shalom* (La Pedrera · 90 m² · 6 km de Yopal):
• *Contado:* $10.000.000 (con bono $2M) 🔥
• *Entrega inmediata:* $2M inicial + 36 cuotas de $500.000 🔑
• *Básica:* 100 cuotas de $300.000 (entrega al acumular $3.5M) ✅`;

    const otherPlanList =
      project.ofertas && project.ofertas.length
        ? `🏡 *${project.name}* (${project.vereda} · ${project.area}${project.distYopalKm ? ` · ~${project.distYopalKm} km de Yopal` : ""}):\n` +
          project.ofertas.map((o) => `• *${o.label}:* ${o.resumen}`).join("\n")
        : `🏡 *${project.name}* (${project.vereda} · ${project.area}): condiciones vigentes en asesoría personalizada.`;

    const planList = isShalom ? shalomPlanList : otherPlanList;

    let option1 = "";
    let option2 = "";
    let closingTechnique1 = "Doble Alternativa + Urgencia";
    let closingTechnique2 = "Miopía de Valor + Compromiso de Vehículo";
    let suggestedStage = client.stage || "contacto";
    let tacticalNote = "";
    const graphicRecommendations = [];

    if (intent === "portfolio_all") {
      closingTechnique1 = "Cierre de Prueba + Doble Alternativa";
      closingTechnique2 = "Miopía de Valor + Micro-Acuerdo";

      option1 = `${hist.alreadyGreeted ? "¡Con mucho gusto! Le" : `${introSelf} 🤝 Le`} comparto la ubicación de nuestros *24 proyectos* en Casanare 📍

🏡 *Terrenos urbanos/cercanos (90 a 200 m²):*
• *Cristo Santo:* La Guafilla (~1,8 km)
• *Samara* (~3 km) y *Pentecostés* (~8 km): San Rafael de Morichal
• *Shalom:* La Pedrera (~6 km · desde $10M o $300k/mes)
• *Elohim:* Tilodirán (~35 km · 200 m²) y *Luz de Horizonte*

🌱 *Parcelas productivas (300 a 1.000 m²):*
• *Tierra Prometida* (Yopitos, ~18 km · entrega inmediata)
• *Asiel* y *Abiel* (Tiestal, ~19–21 km)
• *Santa Gracia* (Tacarimena, ~24 km) y *Leche Miel* (La Alemania)

🌳 *Vivienda Campestre (500 a 2.000 m²):*
• *Jireh* (El Caimán, ~7 km) y *Yeshua* (Manantiales, ~13 km)
• *Ian*, *Baruc*, *Shekinah*, *Shaddai* y *Yahve* (Sirivana, 10–17 km)
• *Milagros* (Picón), *Yannis* (Yopitos) y *Rey de Reyes* (Tacarimena)
• *Peña de Horeb* (Patimena), *Edén* (Quebradaseca) y *Adonay*

🗺️ Mapa interactivo: ${matrix.atlasUrl}

✨ Respaldo de *24 desarrollos en Casanare* y salida en vehículo empresarial 100% sin costo.

¿Cuál tipo prefiere (*terreno 90 m², parcela o campestre*) para enviarle plano + GPS y agendar *${schedule.primaryPair}*?`;

      option2 = `${hist.alreadyGreeted ? "¡Claro que sí!" : `${introSelf} 🌟`} Tenemos *24 proyectos en Casanare* según su meta:

📍 *Más cerca a Yopal (90 m²):* *Cristo Santo* (1,8 km), *Samara* (3 km), *Shalom* (6 km) y *Pentecostés* (8 km).
💰 *Mayor economía:* *Shalom* ($10M contado o $300k/mes) y *Elohim* (200 m² en $10M).
🌳 *Parcelas y Campestres:* *Jireh* (7 km), *Baruc* / *Ian* / *Shekinah* (Sirivana), *Yeshua*, *Tierra Prometida*, *Asiel*, *Abiel* y *Santa Gracia*.

🚗 Visitamos los que prefiera en vehículo de la empresa sin costo (o vehículo propio).

¿Qué zona o presupuesto le interesa para pasarle ubicación exacta y reservar *${schedule.primaryPair}*?`;

      graphicRecommendations.push(
        `Compartir el Atlas interactivo de los 24 proyectos (${matrix.atlasUrl}) + 2 fotos aéreas de las zonas que prefiera el cliente.`,
        "Adjuntar foto de salida a terreno con vehículo empresarial para incentivar visita."
      );
      tacticalNote = "Cliente pidió todos los lotes: usa Opción 1 (mapa completo de los 24 proyectos) u Opción 2 (agrupado por cercanía/presupuesto) para filtrar su favorito y agendar.";
    } else if (intent === "price" || intent === "general_intro") {
      closingTechnique1 = "Doble Alternativa + Urgencia de Agenda";
      closingTechnique2 = "Cierre de Prueba + Compromiso de Vehículo";
      const introClean = introSelf.replace(/\.+$/, "");

      option1 = `${introClean}. Le comparto las condiciones vigentes de *${project.name}* 👇

${planList}

✨ Respaldo de *24 proyectos en Casanare* y asesoría personalizada sin costo.
${vehicleShort}

📍 ¿Agendamos revisión del plano y visita *${schedule.primaryPair}*?`;

      option2 = `${introClean}. ¡Excelente momento para invertir en tierra propia! 🌟

${isShalom
  ? `🔥 En *Shalom* tiene 3 puertas: *$10M de contado*, *entrega inmediata* con $2M + cuotas de $500.000, o iniciar firmando desde *$300.000/mes*.\n💡 También contamos con otros *23 proyectos* (urbanos desde 1,8 km, parcelas 1.000 m² y campestres).`
  : `${planList}`}

🚗 Vamos a conocerlo en vehículo de la empresa sin costo (o vehículo propio).

¿Qué plan le llama más la atención y nos vemos *${schedule.primaryPair}* o *${schedule.secondaryPair}*?`;

      graphicRecommendations.push(
        project.media?.recomendacionGrafica || `Enviar fotos aéreas y plano PDF de ${project.name}.`,
        "Adjuntar 1 foto de salida a terreno con vehículo o atención en oficina La Esperanza."
      );
      tacticalNote = "Usa Opción 1 para empujar cita hoy/mañana o Opción 2 para calificar plan y ofrecer portafolio.";
    } else if (intent === "location") {
      closingTechnique1 = "Cierre Condicional + Doble Alternativa";
      closingTechnique2 = "Miopía de Valor + Prueba Social";

      option1 = `${hist.alreadyGreeted ? "Con gusto 👇" : `${introSelf.replace(/\.+$/, "")}.`} *${project.name}* queda en *${project.vereda}*${project.distYopalKm ? ` (~${project.distYopalKm} km de Yopal)` : ""}, zona de alta valorización 📍
${project.mapsUrl ? `🗺️ GPS: ${project.mapsUrl}` : ""}

${officeLine}
${vehicleShort}

¿Revisamos el plano y salimos a conocerlo *${schedule.primaryPair}*?`;

      option2 = `${greet}, *${project.name}* está en *${project.vereda}*${project.distYopalKm ? ` (~${project.distYopalKm} km de Yopal)` : ""} 🗺️

✨ Nada reemplaza caminar el terreno y ver vías reales junto a nuestro equipo técnico sin costo (y si desea, también le muestro otras zonas de nuestros *24 proyectos*).

¿Apartamos *${schedule.primaryPair}* o *${schedule.secondaryPair}*, en carro propio o de la empresa?`;

      graphicRecommendations.push(
        `Enviar enlace directo de Google Maps (${project.mapsUrl || matrix.atlasUrl}) y plano PDF de ${project.name}.`,
        "Enviar foto de fachada de la oficina en Barrio La Esperanza."
      );
      tacticalNote = "Combina mapa/fotos aéreas con CTA corto a visita sin costo.";
    } else if (intent === "schedule_visit") {
      suggestedStage = "cita_programada";
      closingTechnique1 = "Cierre Presuntivo + Compromiso de Vehículo";
      closingTechnique2 = "Doble Alternativa + Urgencia de Cupos";

      option1 = `${greet}, ¡excelente decisión! Conocer *${project.name}* en persona le dará total seguridad 🙌

${officeLine}
${vehicleShort}

Para confirmar su cupo ahora mismo, indíqueme:
1️⃣ ¿*${schedule.primaryPair}*?
2️⃣ ¿Vehículo propio o de la empresa?
3️⃣ Su nombre completo.`;

      option2 = `${greet}, con gusto reservo su recorrido guiado a *${project.name}* sin costo 🚗✨

${vehicleShort}

¿Confirmamos *${schedule.primaryPair}* o *${schedule.secondaryPair} ${schedule.weekendHint}*?`;

      graphicRecommendations.push(
        "Enviar foto real de salida a terreno con vehículo empresarial para elevar compromiso.",
        "Enviar pin de la oficina en Barrio La Esperanza y registrar fecha en el Gantt."
      );
      tacticalNote = "Cliente listo para agendar: fija hora + transporte y pasa a 'Cita programada'.";
    } else if (intent === "objection_price") {
      closingTechnique1 = "Cierre por Rebote + Miopía de Valor";
      closingTechnique2 = "Cierre Benjamín Franklin + Doble Alternativa";

      option1 = `${greet}, le entiendo perfectamente; por eso tenemos planes sin descapitalizarse 🤝

💰 En *Shalom* inicia firmando contrato desde *$300.000/mes* (entrega al acumular $3.5M), o en *Elohim* (200 m²) desde *$500.000* de inicial y cuotas de $350.000.

✨ Lo clave es congelar precio hoy mientras la tierra se valoriza.

¿Revisamos en 10 min qué plan se ajusta a su flujo *${schedule.primaryPair}*?`;

      option2 = `${greet}, gracias por su sinceridad ✅

• Cuotas directas desde *$250.000 a $300.000/mes*.
• Respaldo de *24 proyectos en Casanare*.
• Asesoría y visita con vehículo empresarial 100% gratis.

¿Revisamos *${schedule.primaryPair}* opciones de cuota baja o entrega inmediata?`;

      graphicRecommendations.push("Enviar gráfica comparativa de planes de cuota baja ($250k–$300k/mes).");
      tacticalNote = "Ancla en cuota baja y quita fricción invitando a revisión rápida sin costo.";
    } else if (intent === "objection_think") {
      closingTechnique1 = "Cierre por Rebote + Oportunidad Perdida";
      closingTechnique2 = "Cierre de Micro-Acuerdo + Doble Alternativa";

      option1 = `${greet}, muy responsable conversarlo en familia 🤝

✨ Para decidir con hechos reales, vengan juntos a conocer el terreno y plano sin compromiso ni costo.
${vehicleShort}

¿Los acompañamos *${schedule.primaryPair}* o *${schedule.secondaryPair} ${schedule.weekendHint}*?`;

      option2 = `${greet}, cuenta con todo mi apoyo para analizarlo con calma ✨

¿Qué punto puntual le gustaría aclarar primero (*ubicación, forma de pago o documentos*)?

¿Hablamos 3 minutos *${schedule.primaryPair}* o nos vemos en oficina *${schedule.secondaryPair}*?`;

      graphicRecommendations.push(`Enviar foto aérea + plano PDF de ${project.name} para que lo comparta con su familia.`);
      tacticalNote = "Invita a la familia a la salida gratuita o destapa la objeción real.";
    } else if (intent === "objection_trust") {
      closingTechnique1 = "Cierre Benjamín Franklin + Respaldo Presencial";
      closingTechnique2 = "Cierre Puercoespín + Cita en Oficina";

      option1 = `${greet}, excelente pregunta; el respaldo es lo primero 🛡️

🏢 ${matrix.companyName} tiene oficina permanente en Yopal (*${matrix.officeAddress}*) y *24 proyectos en Casanare* verificables. En oficina revisamos contrato y plano punto por punto.

🚗 Salida a terreno con vehículo empresarial sin costo.

¿Verificamos todo personalmente *${schedule.primaryPair}*?`;

      option2 = `${greet}, está en todo su derecho de revisar documentos y terreno con sus propios ojos 📋

✨ Si revisamos los soportes en nuestra oficina de La Esperanza y hacemos el recorrido sin costo, ¿se sentiría tranquilo para elegir su lote?

¿Agendamos *${schedule.primaryPair}* o *${schedule.secondaryPair}*?`;

      graphicRecommendations.push(
        "Enviar fotos de oficina Barrio La Esperanza + videos reales de obra en capacitacion.grok.me."
      );
      tacticalNote = "Lleva la objeción de confianza directo a la oficina física + recorrido verificable.";
    } else {
      closingTechnique1 = "Doble Alternativa + Compromiso de Vehículo";
      closingTechnique2 = "Cierre Directo + Miopía de Valor";

      option1 = `${introSelf}, avancemos de forma práctica con su inversión 🤝

${hist.alreadySentPrices
  ? `📍 El siguiente paso ideal es conocer la ubicación real en terreno y elegir el mejor lote disponible.`
  : isShalom
  ? `🏡 En *Shalom* tiene 3 opciones: *$10M* contado con bono, *$2M* entrega inmediata + cuotas de $500k, o *$300k/mes* (además de nuestros otros 23 proyectos en Casanare).`
  : `🏡 En *${project.name}* (${project.vereda}) tenemos facilidades directas y excelente valorización.`}

${vehicleShort}

¿Agendamos visita u oficina *${schedule.primaryPair}*?`;

      option2 = `${greet}, para ayudarle a elegir el mejor lote entre nuestros *24 proyectos*, lo ideal es revisar el plano juntos y hacer el recorrido sin costo 📍

¿Apartamos *${schedule.primaryPair}* o *${schedule.secondaryPair} ${schedule.weekendHint}*, en vehículo propio o de la empresa?`;

      graphicRecommendations.push(project.media?.recomendacionGrafica || `Enviar plano y fotos aéreas de ${project.name}.`);
      tacticalNote = "Seguimiento corto con saltos de línea, emojis y CTA directo.";
    }

    const reminder = buildReminderMessage(client, project, matrix, schedule);
    const grokmeTips =
      intent === "portfolio_all"
        ? `Comparte el Atlas interactivo (${matrix.atlasUrl}) y abre capacitacion.grok.me para fotos/planos del proyecto que elija el cliente.`
        : `En capacitacion.grok.me abre la ficha #${project.num} ${project.name} para descargar ${project.media?.planoPdf ? "el plano PDF y fotos aéreas" : "las fotos aéreas y ubicación GPS"}.`;

    const aiAnalysis = `⚡ Modo plantilla local (${intent === "portfolio_all" ? "Portafolio 24 proyectos" : project.name}). Detecté ${hist.importedTextCount} mensajes previos y ${hist.importedImgCount} capturas${hist.alreadySentPrices ? " (precios ya enviados)" : ""}.`;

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
