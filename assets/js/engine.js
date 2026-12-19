/* Motor Comercial & IA Multiproveedor · Asistente Maruz (Jean Carlos)
 * Soporta: Google Gemini (con visión de capturas), OpenAI (con visión), Groq, OpenRouter/Custom,
 * Cloudflare Workers AI (/api/ai) y Motor Comercial Nativo Maruz (100% funcional sin API key).
 */

window.MARUZ_ENGINE = (() => {
  const DATA = window.MARUZ_DATA;

  /**
   * Obtiene la hora actual en Yopal, Casanare (America/Bogota, UTC-5)
   * y calcula horarios urgentes dentro de la grilla oficial: 8 a.m., 10 a.m., 2 p.m., 4 p.m.
   */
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

  /**
   * Aplica la regla de Markdown WhatsApp:
   * Todo bloque/párrafo que supere las 20 palabras debe iniciar con "> " (sin comillas)
   * para compactar visualmente el cuerpo del mensaje.
   */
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
      const words = countWords(trimmed);
      if (words > 20) {
        return `> ${trimmed}`;
      }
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
      const w = countWords(trimmed);
      if (w > 20) {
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

  /**
   * Construye el resumen de calibración global basado en resultados marcados por el asesor.
   */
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

  /**
   * Construye el System Prompt completo + Contexto del cliente para modelos de IA reales.
   */
  function buildSystemPrompt(matrix, project, client, schedule, learning) {
    const ofertasText = (project.ofertas || [])
      .map((o) => `• ${o.label}: ${o.resumen}`)
      .join("\n");

    const mediaLinks = [
      project.media?.planoPdf ? `Plano PDF: ${project.media.planoPdf}` : "Plano PDF: pendiente en web (usar captura de oficina o Atlas)",
      project.media?.fotosAereas?.length ? `Fotos aéreas: ${project.media.fotosAereas.join(", ")}` : "Fotos aéreas: usar banco local de salidas a terreno",
      project.media?.vista360?.length ? `Vista 360°: ${project.media.vista360.join(", ")}` : "Vista 360°: no disponible",
      project.media?.videos?.length ? `Videos campo: ${project.media.videos.join(" | ")}` : "Videos campo: usar videos propios de obra/salidas"
    ].join("\n");

    const topClosingsText = learning.ranked.length
      ? learning.ranked
          .slice(0, 4)
          .map((r) => `- ${r.name}: ${r.rate}% respuesta (${r.positive}/${r.total}, ${r.appointments} citas)`)
          .join("\n")
      : "- Aún sin suficientes calificaciones: prioriza Doble Alternativa, Sentido de Urgencia, Miopía de Valor y Compromiso de Vehículo.";

    const recentFeedbackText = learning.recentLearnings.length
      ? learning.recentLearnings.join("\n")
      : "Sin notas previas globales todavía.";

    return `${matrix.masterRules}

DATOS ACTUALES Y CONTEXTO OPERATIVO:
- Asesor: ${matrix.advisorName} (${matrix.companyName})
- Oficina: ${matrix.officeAddress}
- Hora actual en Yopal, Casanare: ${schedule.dateLabel}, ${schedule.timeDisplay} (saludo apropiado: "${schedule.greeting}")
- Horarios sugeridos inmediatos (según hora actual): ${schedule.primaryPair} (alternativa: ${schedule.secondaryPair} ${schedule.weekendHint})
- Sitio de capacitación y recursos: ${matrix.trainingUrl}
- Atlas interactivo Maruz (24 proyectos): ${matrix.atlasUrl}

${matrix.shalomHighlight}

PROYECTO ACTIVO DEL CLIENTE: ${project.name} (${project.category} · ${project.vereda})
- Área tipo: ${project.area} | Cuotas partes: ${project.cuotasPartes || "Ver plano"} | Distancia Yopal: ${project.distYopalKm ? project.distYopalKm + " km" : "Casanare"}
- Lectura del predio: ${project.lectura}
- Ofertas vigentes:
${ofertasText}
- Coordenadas Google Maps: ${project.mapsUrl || "Por confirmar"}
- Recursos gráficos en capacitacion.grok.me:
${mediaLinks}

PERFIL Y MEMORIA DEL CLIENTE ACTUAL:
- ID Celular: ${client.phone}
- Nombre: ${client.name || "Aún no confirmado (tratar de usted con cortesía sin inventar nombre)"}
- Etapa actual: ${client.stage}
- Preferencia de transporte: ${client.transport || "Por definir (ofrecer vehículo de la empresa sin costo o vehículo propio)"}
- Cita agendada: ${client.appointmentDate || "Sin fecha confirmada"} ${client.appointmentSlot || ""}
- Plan de interés: ${client.budgetNote || "Por definir"}
- Notas de seguimiento del asesor: ${client.notes || "Sin notas adicionales"}

APRENDIZAJE CALIBRADO DEL ASESOR (ÍNDICE GLOBAL DE RESPUESTA: ${learning.responseIndex}%):
${topClosingsText}
Observaciones recientes del asesor:
${recentFeedbackText}

FORMATO DE SALIDA OBLIGATORIO (JSON PURO SIN MARKDOWN EXTERNO):
Devuelve ÚNICAMENTE un objeto JSON válido con estas claves exactas:
{
  "option1": "Mensaje completo Opción 1 listo para copiar y pegar en WhatsApp (en primera persona como Jean Carlos, sin tutear, aplicando RESPONDE + MOTIVA + CIERRA de forma natural sin escribir las palabras guía, con > al inicio de todo párrafo de más de 20 palabras).",
  "closingTechnique1": "Nombre exacto de la técnica de los 14 cierres usada en Opción 1",
  "option2": "Mensaje completo Opción 2 variando enfoque/cierre/ángulo (ideal para comparar o si falta contexto), también 100% listo para copiar y pegar y aplicando > en párrafos de más de 20 palabras.",
  "closingTechnique2": "Nombre exacto de la técnica de los 14 cierres usada en Opción 2",
  "reminder": "Mensaje de recordación de cita/salida personalizado para este cliente (confirmando hora/oficina o salida con vehículo de la empresa/propio, cero costo asumido por la empresa y solicitando avisar ante eventualidad para ceder la oportunidad a otra familia, aplicando > en párrafos >20 palabras).",
  "graphicRecommendations": ["Recomendación gráfica concreta 1", "Recomendación gráfica concreta 2", "Recomendación gráfica concreta 3"],
  "grokmeTips": "Anotación práctica indicando qué recurso exacto de capacitacion.grok.me (plano PDF, foto aérea, vista 360°, video o captura) usar ahora con este cliente.",
  "tacticalNote": "Nota breve para Jean Carlos (1-2 frases) sobre estrategia de seguimiento, temperatura del cliente y cómo calibrar el siguiente paso.",
  "suggestedStage": "contacto|cita_programada|visita_terreno|pronto_cierre|cerrado|pausa"
}`;
  }

  /**
   * Construye el historial de mensajes del cliente para coherencia total en la conversación.
   */
  function buildConversationMessages(client, userInput, mode) {
    const history = (client.messages || []).slice(-12);
    const turns = [];
    for (const m of history) {
      if (m.role === "client") {
        turns.push({
          role: "user",
          content: `[Mensaje/Encaje del cliente]: ${m.text || "(Captura de pantalla enviada)"}${m.imageDataUrl ? " [Incluyó captura de pantalla del chat]" : ""}`
        });
      } else if (m.role === "feedback") {
        turns.push({
          role: "user",
          content: `[Retroalimentación de Jean Carlos sobre avance con este cliente]: ${m.text}`
        });
      } else if (m.role === "assistant") {
        const chosen = m.usedOption === 2 ? m.option2 : m.option1;
        turns.push({
          role: "assistant",
          content: `[Respuesta enviada previamente por Jean Carlos (${m.usedOption ? "Opción " + m.usedOption : "Opción 1"})]:\n${chosen}${m.outcome ? `\n[Resultado registrado: ${m.outcome}${m.feedbackNote ? " · " + m.feedbackNote : ""}]` : ""}`
        });
      }
    }

    const modePrefix =
      mode === "reminder"
        ? "SOLICITUD ACTUAL: Genera especialmente el MENSAJE DE RECORDACIÓN de cita/salida (y dos variaciones de confirmación/reconfirmación en option1 y option2) para este cliente:"
        : mode === "feedback"
        ? "RETROALIMENTACIÓN ACTUAL DEL ASESOR (actualiza estrategia y genera las 2 mejores respuestas de seguimiento coherentes con todo el historial):"
        : "MENSAJE / ENCAJE ACTUAL DEL CLIENTE (analiza también la captura si se adjunta y genera las 2 opciones + recordación + anotaciones gráficas):";

    turns.push({
      role: "user",
      content: `${modePrefix}\n${userInput || "El cliente envió una captura de pantalla o requiere respuesta inicial / seguimiento."}`
    });
    return turns;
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

  function normalizeResult(parsed, project, quoteRuleEnabled, engineUsed) {
    return {
      option1: applyQuoteRule(parsed.option1 || "", quoteRuleEnabled),
      closingTechnique1: parsed.closingTechnique1 || "Doble Alternativa + Urgencia",
      option2: applyQuoteRule(parsed.option2 || "", quoteRuleEnabled),
      closingTechnique2: parsed.closingTechnique2 || "Miopía de Valor + Compromiso de Vehículo",
      reminder: applyQuoteRule(parsed.reminder || "", quoteRuleEnabled),
      graphicRecommendations: Array.isArray(parsed.graphicRecommendations) && parsed.graphicRecommendations.length
        ? parsed.graphicRecommendations
        : [project.media?.recomendacionGrafica || "Enviar fotos aéreas, plano y fotos de atención en oficina."],
      grokmeTips:
        parsed.grokmeTips ||
        `En capacitacion.grok.me abre la ficha de ${project.name} para descargar ${project.media?.planoPdf ? "el plano PDF y las fotos aéreas" : "las fotos aéreas y ubicación GPS"}.`,
      tacticalNote: parsed.tacticalNote || "Prioriza confirmación de hora exacta y modalidad de transporte para asegurar puntualidad.",
      suggestedStage: window.MARUZ_STORAGE ? window.MARUZ_STORAGE.migrateStage(parsed.suggestedStage || "contacto") : (parsed.suggestedStage || "contacto"),
      engineUsed
    };
  }

  /* ===================== PROVEEDORES DE IA REAL ===================== */

  async function callGemini({ apiKey, model, systemPrompt, turns, imageDataUrl }) {
    const selectedModel = model || "gemini-2.5-flash";
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(selectedModel)}:generateContent?key=${encodeURIComponent(apiKey)}`;

    const contents = turns.map((t, idx) => {
      const parts = [{ text: t.content }];
      if (idx === turns.length - 1 && imageDataUrl) {
        const match = imageDataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
        if (match) {
          parts.push({
            inlineData: { mimeType: match[1], data: match[2] }
          });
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
          temperature: 0.72,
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

  async function callOpenAICompatible({ endpoint, apiKey, model, systemPrompt, turns, imageDataUrl, extraHeaders = {} }) {
    const messages = [{ role: "system", content: systemPrompt }];
    turns.forEach((t, idx) => {
      if (idx === turns.length - 1 && imageDataUrl) {
        messages.push({
          role: "user",
          content: [
            { type: "text", text: t.content },
            { type: "image_url", image_url: { url: imageDataUrl } }
          ]
        });
      } else {
        messages.push({ role: t.role, content: t.content });
      }
    });

    const body = {
      model,
      messages,
      temperature: 0.72
    };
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

  async function callCloudflareWorkerAI({ systemPrompt, turns }) {
    const resp = await fetch("/api/ai", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ systemPrompt, turns })
    });
    if (!resp.ok) {
      const errBody = await resp.text();
      throw new Error(`Cloudflare AI (${resp.status}): ${errBody.slice(0, 200)}`);
    }
    const data = await resp.json();
    if (data.parsed) return data.parsed;
    return safeParseJson(data.text || JSON.stringify(data));
  }

  /* ===================== MOTOR COMERCIAL NATIVO MARUZ (SIN API KEY) ===================== */

  function detectIntent(text, mode, client) {
    if (mode === "reminder") return "reminder";
    const norm = (text || "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");

    if (!norm.trim()) return "screenshot_or_blank";
    if (/(recordat|recordac|confirmar cita|manana voy|hoy voy|ya voy|confirmo asistencia)/.test(norm)) return "reminder";
    if (/(caro|costoso|no tengo plata|sin dinero|muy alto|no me alcanza|inicial muy alta|presupuesto bajo)/.test(norm)) return "objection_price";
    if (/(pensar|consultar|esposa|esposo|pareja|familia|mas adelante|despues|luego le aviso|otro mes)/.test(norm)) return "objection_think";
    if (/(escritura|papel|legal|estafa|seguro|servicios|agua|energia|luz|gas|inund|permiso|licencia|contrato)/.test(norm)) return "objection_trust";
    if (/(visto|no respond|silencio|frio|reactiv|no contesta|seguimiento)/.test(norm)) return "followup_cold";
    if (/(precio|cuanto vale|cuota|contado|bono|inicial|financi|plan|valor|pagar|mensual)/.test(norm)) return "price";
    if (/(agendar|visita|ir a ver|conocer|vehiculo|carro|transporte|cita|oficina|hoy a las|manana a las|sabado|domingo|hora)/.test(norm)) return "schedule_visit";
    if (/(donde queda|ubicacion|direccion|lejos|kilometro|via|mapa|vereda|como llego)/.test(norm)) return "location";
    if (/shalom/.test(norm)) return "price";
    return (client.messages || []).length > 0 ? "followup_active" : "general_intro";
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

  function generateNativeResponse({ client, project, matrix, userInput, mode, hasImage, quoteRuleEnabled, learning }) {
    const schedule = getYopalSchedule();
    const intent = detectIntent(userInput, mode, client);
    const greet = client.name ? `${schedule.greeting}, ${client.name}` : `${schedule.greeting}`;
    const isShalom = project.id === "shalom";
    const priorAssistantTurns = (client.messages || []).filter((m) => m.role === "assistant").length;
    const alreadyQuoted = priorAssistantTurns > 0 && ["cita_programada", "visita_terreno", "pronto_cierre"].includes(client.stage);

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
        : `🏡 *Proyecto ${project.name}* (${project.vereda} · ${project.area}): condiciones preferenciales vigentes directamente en asesoría personalizada.`;

    const planList = isShalom ? shalomPlanList : otherPlanList;

    let option1 = "";
    let option2 = "";
    let closingTechnique1 = "Doble Alternativa + Sentido de Urgencia";
    let closingTechnique2 = "Miopía de Valor + Compromiso de Vehículo";
    let suggestedStage = client.stage || "contacto";
    let tacticalNote = "";
    const graphicRecommendations = [];

    if (intent === "price" || intent === "general_intro" || intent === "screenshot_or_blank") {
      suggestedStage = client.stage && client.stage !== "contacto" ? client.stage : "contacto";
      closingTechnique1 = "Doble Alternativa + Urgencia de Agenda";
      closingTechnique2 = "Cierre de Prueba + Compromiso de Vehículo";

      option1 = `${greet}, le saluda ${matrix.advisorName}, asesor de ${matrix.companyName} Con mucho gusto le comparto los valores vigentes de *${project.name}* para que elija la modalidad que mejor se ajuste a su meta patrimonial:

${planList}

${vehicleCommitmentParagraph}

${officeLine}

Tengo cupos prioritarios disponibles *${schedule.primaryPair}* (horarios oficiales 8:00 a.m., 10:00 a.m., 2:00 p.m. y 4:00 p.m.). ¿Cuál de los dos horarios le queda mejor para revisar el plano y reservar su visita?`;

      option2 = `${greet}, habla con ${matrix.advisorName} de ${matrix.companyName} ¡Excelente momento para invertir en tierra propia en Casanare! 🌟

${isShalom
  ? `Hoy *Shalom* tiene la oportunidad más fuerte del portafolio: puede llevárselo de contado con bono en *$10.000.000*, recibir *entrega inmediata* con $2.000.000 de inicial y cuotas de $500.000, o iniciar hoy mismo con la primera cuota de *$300.000* firmando contrato.`
  : `${planList}`}

✨ Cuando usted conoce el proyecto directamente en terreno con nuestro equipo técnico, verifica vías, ubicación exacta y escoge los mejores lotes antes de que se agoten.

${vehicleCommitmentParagraph}

Cuénteme, ¿cuál de estas modalidades le llama más la atención y prefiere que nos veamos *${schedule.primaryPair}* (o si le queda mejor, *${schedule.secondaryPair} ${schedule.weekendHint}*)? ¿Vendría en vehículo propio o le asignamos vehículo de la empresa?`;

      graphicRecommendations.push(
        project.media?.recomendacionGrafica || `Enviar fotos aéreas y plano PDF de ${project.name}.`,
        "Adjuntar 1 foto de salida a terreno con vehículo y clientes o foto de atención en la oficina de Barrio La Esperanza.",
        isShalom
          ? "Si pregunta por facilidades, enviar imagen comparativa de las 3 modalidades de Shalom ($10M contado / $2M inicial entrega inmediata / $300k cuota básica)."
          : "Enviar captura del mapa de ubicación respecto a Yopal para que visualice la cercanía."
      );
      tacticalNote = hasImage
        ? "Se procesó contexto de captura de pantalla. Opción 1 va directo a precios + cita urgente; Opción 2 indaga modalidad preferida + vehículo."
        : "Lead en etapa informativa/precio. Usa Opción 1 para empujar cita hoy/mañana o Opción 2 para calificar presupuesto + vehículo.";
    } else if (intent === "location") {
      suggestedStage = alreadyQuoted ? client.stage : "contacto";
      closingTechnique1 = "Cierre Condicional + Doble Alternativa";
      closingTechnique2 = "Miopía de Valor + Prueba Social";

      option1 = `${greet}, con gusto le confirmo la ubicación exacta de *${project.name}*: está ubicado en *${project.vereda}*${project.distYopalKm ? `, a tan solo *~${project.distYopalKm} km de Yopal*` : ""}.

📌 ${project.lectura}

${officeLine}

${vehicleCommitmentParagraph}

Si le muestro hoy mismo el plano de vías y el punto exacto en pantalla, ¿le queda mejor que nos veamos en oficina o salgamos a conocerlo *${schedule.primaryPair}*?`;

      option2 = `${greet}, claro que sí. *${project.name}* se encuentra en un sector de excelente proyección en *${project.vereda}*${project.distYopalKm ? ` (~${project.distYopalKm} km desde Yopal)` : ""}, y además nuestra oficina principal está aquí en *${matrix.officeAddress}* para recibirlo con total respaldo. 🗺️

✅ Le puedo compartir el plano y fotos aéreas, pero nada reemplaza caminar el terreno, sentir la ubicación y ver las vías reales junto a nuestro equipo técnico sin ningún costo para usted.

Muchos clientes que venían solo a revisar la ubicación terminaron separando su lote esa misma semana al ver el potencial del sector y aprovechar las condiciones vigentes.

¿Prefiere que le aparte cupo *${schedule.primaryPair}* o le resulta más cómodo *${schedule.secondaryPair} ${schedule.weekendHint}*? Indíqueme por favor si requiere vehículo de la empresa o viene en vehículo propio.`;

      graphicRecommendations.push(
        `Enviar enlace directo de Google Maps (${project.mapsUrl || "ver Atlas Maruz"}) y plano PDF de ${project.name}.`,
        project.media?.vista360?.length
          ? `Compartir Vista 360° interactiva de ${project.name} desde capacitacion.grok.me.`
          : `Enviar 2 fotos aéreas de ${project.name} mostrando vías y entorno.`,
        "Enviar foto de la fachada de la oficina en Cra 17 con Cll 19 esquina, Barrio La Esperanza."
      );
      tacticalNote = "El cliente valida ubicación y cercanía: combina mapa/fotos aéreas con invitación inmediata a visita sin costo.";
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

      option2 = `${greet}, perfecto, me encanta esa determinación para avanzar con su proyecto propio en *${project.name}*. 🚗✨

En la cita recibirá asesoría 1 a 1 con plano en mano, verificación real de vías y proyección de valorización, todo asumido al 100% por Inversora Maruz.

Como asignamos vehículo empresarial, conductor y equipo técnico calificado especialmente para su ruta, le agradecemos confirmar con total seguridad su horario; en caso de presentarse cualquier eventualidad, avisarnos con tiempo nos permite ceder esa valiosa oportunidad a otra familia.

¿Confirmamos entonces *${schedule.primaryPair}*, o prefiere que revisemos cupo para *${schedule.secondaryPair} ${schedule.weekendHint}*?`;

      graphicRecommendations.push(
        "Enviar foto real de salida a terreno con equipo técnico/vehículo para generar confianza y compromiso.",
        "Enviar ubicación exacta de la oficina (Carrera 17 con Calle 19 esquina, Barrio La Esperanza, Yopal).",
        "Al confirmar fecha y hora, registra la fecha de Cita para activar el seguimiento rápido en el Gantt y recordación automática."
      );
      tacticalNote = "Cliente caliente listo para agendar. Fija hora exacta + transporte y pasa a 'Cita programada'.";
    } else if (intent === "objection_price") {
      suggestedStage = client.stage || "contacto";
      closingTechnique1 = "Cierre por Rebote + Miopía de Valor";
      closingTechnique2 = "Cierre Benjamín Franklin + Doble Alternativa";

      option1 = `${greet}, le entiendo perfectamente y precisamente por eso diseñamos alternativas muy accesibles para que no tenga que descapitalizarse hoy. 🤝

${isShalom
  ? `En *Shalom* usted puede asegurar su terreno de 90 m² con nuestra *opción básica de $300.000 mensuales* (100 cuotas): firma contrato desde esa primera cuota de $300.000 y al completar $3.500.000 recibe la entrega del terreno. Y si dispone de $2.000.000 de inicial, tiene *entrega inmediata* con cuotas de $500.000.`
  : `Además de *${project.name}*, hoy tenemos la novedad de *Shalom* (a 6 km de Yopal) donde puede iniciar firmando contrato desde *$300.000 mensuales*, entrega inmediata con *$2.000.000* de inicial, o contado con bono en *$10.000.000*.`}

💡 La clave no es esperar a tener todo el dinero reunido, sino congelar precio hoy con una cuota cómoda mientras la tierra se valoriza mes a mes.

¿Le parece si nos reunimos 15 minutos en nuestra oficina (${matrix.officeAddress}) o hacemos una llamada rápida *${schedule.primaryPair}* para armar un plan a la medida de su flujo mensual?`;

      option2 = `${greet}, agradezco su sinceridad, porque así puedo presentarle exactamente lo que sí funciona para su bolsillo hoy. ✅

Mire estas tres ventajas reales que tiene con ${matrix.companyName}:
• Cuotas directas desde *$300.000 al mes* en Shalom sin complicaciones bancarias.
• Firma de contrato desde la primera cuota y respaldo de una empresa con *24 proyectos en Casanare*.
• Asesoría y visita a terreno con vehículo de la empresa 100% gratis para que decida viendo hechos reales.

${vehicleCommitmentParagraph}

¿Cuál opción se le hace más cómoda revisar juntos *${schedule.primaryPair}*: iniciar con cuota de $300.000 o revisar cómo acceder al bono de $2.000.000 de contado?`;

      graphicRecommendations.push(
        "Enviar captura clara de las 3 facilidades de pago de Shalom destacando la entrada con 1.ª cuota de $300.000.",
        "Enviar video corto de avances reales (Pentecostés o Cristo Santo en capacitacion.grok.me) para justificar valorización y respaldo."
      );
      tacticalNote = "Objeción de presupuesto: ancla en la cuota de $300.000/mes de Shalom y quita fricción ofreciendo cita/llamada sin costo.";
    } else if (intent === "objection_think") {
      suggestedStage = client.stage || "contacto";
      closingTechnique1 = "Cierre por Rebote + Oportunidad Perdida";
      closingTechnique2 = "Cierre de Micro-Acuerdo + Doble Alternativa";

      option1 = `${greet}, me parece muy responsable que quiera tomar esta decisión con calma y conversarlo bien en familia. 🤝

Precisamente para que puedan decidir con hechos reales y no solo con fotos, la mejor herramienta es venir juntos a conocer el terreno y revisar el plano en persona, totalmente sin compromiso y sin costo.

${vehicleCommitmentParagraph}

Los lotes mejor ubicados y los cupos del bono vigente en *${project.name}* se mueven rápido cada semana. ¿Le queda mejor que los acompañemos *${schedule.primaryPair}* o coordinamos en familia para *${schedule.secondaryPair} ${schedule.weekendHint}*?`;

      option2 = `${greet}, cuenta con todo mi respeto y apoyo para analizarlo con tranquilidad. ✨

Para ayudarle a tomar la mejor decisión, dígame con total confianza: ¿qué punto específico le gustaría aclarar primero (ubicación, forma de pago, entrega o documentos)?

Así le preparo el resumen exacto y lo revisamos en una llamada breve de 3 minutos o directamente en nuestra oficina en *${matrix.officeAddress}*.

¿Prefiere que conversemos *${schedule.primaryPair}* o le agendo un espacio tranquilo *${schedule.secondaryPair} ${schedule.weekendHint}*?`;

      graphicRecommendations.push(
        `Enviar foto aérea + plano PDF de ${project.name} para que lo muestre a su pareja/familia.`,
        "Enviar 1 video de entrega o avances de obra para eliminar dudas familiares y reforzar confianza."
      );
      tacticalNote = "Objeción 'lo voy a pensar': invita a la pareja/familia a la visita sin costo (Opción 1) o destapa la duda real con micro-acuerdo (Opción 2).";
    } else if (intent === "objection_trust") {
      suggestedStage = client.stage || "contacto";
      closingTechnique1 = "Cierre Benjamín Franklin + Respaldo Presencial";
      closingTechnique2 = "Cierre Puercoespín + Cita en Oficina";

      option1 = `${greet}, excelente pregunta; en finca raíz la transparencia y el respaldo son lo más importante. 🛡️

${matrix.companyName} cuenta con presencia física permanente aquí en Yopal (*${matrix.officeAddress}*) y un portafolio sólido de *24 proyectos en Casanare* con avances verificables, vías abiertas y entregas reales.

✅ En oficina revisamos directamente el contrato, el plano oficial del proyecto *${project.name}*, el esquema de entrega${isShalom ? " (entrega inmediata con $2.000.000 de inicial o al acumular $3.500.000 en la opción básica)" : ""} y despejamos cada inquietud punto por punto.

${vehicleCommitmentParagraph}

¿Le parece si lo verificamos personalmente en oficina y salimos al terreno *${schedule.primaryPair}*?`;

      option2 = `${greet}, claro que sí, usted tiene todo el derecho de revisar cada documento y ver el terreno con sus propios ojos antes de dar un paso. 📋

${project.lectura}

Si revisamos juntos los soportes en nuestra oficina de Barrio La Esperanza y realizamos el recorrido guiado sin costo, ¿se sentiría con total tranquilidad para elegir su lote?

Tengo agenda disponible *${schedule.primaryPair}* o *${schedule.secondaryPair} ${schedule.weekendHint}*. ¿Cuál horario reservamos para atenderlo personalmente?`;

      graphicRecommendations.push(
        "Enviar fotos reales de oficina en Barrio La Esperanza + firmas de contrato/entregas de clientes.",
        "Enviar videos de obra y construcciones reales (Pentecostés sep 2026 o Jireh oct 2026 en capacitacion.grok.me) como prueba tangible del respaldo de Maruz."
      );
      tacticalNote = "Objeción de confianza/documentos: lleva el cierre a la oficina física (Cra 17 con Cll 19) + recorrido presencial verificable.";
    } else if (intent === "followup_cold") {
      suggestedStage = "pausa";
      closingTechnique1 = "Cierre de Oportunidad + Doble Alternativa";
      closingTechnique2 = "Cierre de Micro-Acuerdo (Reactivación Suave)";

      option1 = `${greet}, le saluda nuevamente ${matrix.advisorName} de ${matrix.companyName} 🤝

Paso a saludarlo porque esta semana siguen vigentes las condiciones especiales en *${project.name}*${isShalom ? " (bono de $2.000.000 de contado en $10M, entrega inmediata con $2M o cuota básica de $300.000)" : ""} y se liberaron dos cupos para salida guiada a terreno.

${vehicleCommitmentParagraph}

¿Seguimos adelante con su proyecto propio esta semana? ¿Le reservo cupo *${schedule.primaryPair}* o prefiere *${schedule.secondaryPair} ${schedule.weekendHint}*?`;

      option2 = `${greet}, ¿cómo ha estado? Le escribe ${matrix.advisorName} de ${matrix.companyName} 🌟

Quería confirmar si todavía está evaluando invertir en terreno en Yopal o si prefiere que le envíe el nuevo plano y un video corto de avances de *${project.name}* para retomarlo cuando le quede mejor.

Si le parece, podemos conversar solo 3 minutos por llamada *${schedule.primaryPair}* y le cuento las mejores ubicaciones disponibles hoy. ¿A cuál hora le marco?`;

      graphicRecommendations.push(
        `Enviar 1 foto nueva o video corto de avances de ${project.name} (evita enviar solo texto en reactivación).`,
        "Si el cliente no respondió al precio, enviar foto de una entrega reciente para reactivar interés emocional."
      );
      tacticalNote = "Reactivación de cliente sin respuesta: combina novedad/escasez de cupos (Opción 1) o pregunta suave de micro-acuerdo (Opción 2).";
    } else {
      suggestedStage = client.stage || "contacto";
      closingTechnique1 = "Doble Alternativa + Compromiso de Vehículo";
      closingTechnique2 = "Cierre Directo + Miopía de Valor";

      option1 = `${greet}, gracias por responderme. Con base en lo que venimos conversando sobre *${project.name}*, quiero que avancemos de la forma más práctica y transparente para usted. 🤝

${isShalom
  ? `Recuerde que hoy en *Shalom* tiene las 3 puertas abiertas: *$10.000.000* de contado con bono de $2M, *entrega inmediata* con $2.000.000 de inicial + 36 cuotas de $500.000, o cuota básica de *$300.000* firmando contrato de inmediato.`
  : `En *${project.name}* (${project.vereda}) tenemos una ubicación estratégica de gran valorización y facilidades directas con Inversora Maruz.`}

${vehicleCommitmentParagraph}

¿Qué le parece si concretamos su cita en oficina (${matrix.officeAddress}) o salida a terreno *${schedule.primaryPair}*?`;

      option2 = `${greet}, excelente punto el que me comparte. Para resolverle todo en detalle y que pueda escoger la mejor ubicación disponible en *${project.name}*, lo ideal es que revisemos el plano y hagamos el recorrido guiado con nuestro equipo técnico. 📍

✨ Recuerde que no tiene ningún costo para usted: Inversora Maruz asume el vehículo, conductor y acompañamiento personalizado.

Si no le es posible *${schedule.primaryPair}*, puedo organizarle un espacio *${schedule.secondaryPair} ${schedule.weekendHint}*. ¿Cuál horario aparto a su nombre y vendría en vehículo propio o de la empresa?`;

      graphicRecommendations.push(
        project.media?.recomendacionGrafica || `Enviar plano y fotos aéreas de ${project.name}.`,
        "Complementar con foto de atención en oficina o salida a terreno para acelerar el agendamiento."
      );
      tacticalNote = `Seguimiento activo (turno #${priorAssistantTurns + 1}). Mantén foco en concretar fecha/hora exacta y confirmar vehículo.`;
    }

    const reminder = buildReminderMessage(client, project, matrix, schedule);

    const grokmeResources = [];
    if (project.media?.planoPdf) grokmeResources.push(`Plano PDF oficial (${project.media.planoPdf})`);
    if (project.media?.fotosAereas?.length) grokmeResources.push(`${project.media.fotosAereas.length} fotos aéreas de ${project.name}`);
    if (project.media?.vista360?.length) grokmeResources.push(`Vista 360° interactiva`);
    if (project.media?.videos?.length) grokmeResources.push(`${project.media.videos[0]}`);

    const grokmeTips = grokmeResources.length
      ? `Desde capacitacion.grok.me (ficha #${project.num} ${project.name}) puedes sacar directamente: ${grokmeResources.join(" · ")}. También puedes tomar una captura del mapa georreferenciado mostrando la distancia a Yopal.`
      : `En capacitacion.grok.me puedes tomar una captura del mapa general de Casanare y complementar con el Atlas Maruz (${DATA.ATLAS_URL}#proyecto=${project.id}).`;

    if (learning.ranked.length > 0) {
      tacticalNote += ` | Tu mejor cierre calibrado hasta hoy: "${learning.ranked[0].name}" (${learning.ranked[0].rate}% respuesta).`;
    }

    return normalizeResult(
      {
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
      "Motor Comercial Nativo Maruz"
    );
  }

  /**
   * Punto de entrada principal para generar respuestas con coherencia de memoria.
   */
  async function generate({ client, project, matrix, aiConfig, userInput, mode = "client", imageDataUrl = null, allClients = [], cloudflareAvailable = false }) {
    const schedule = getYopalSchedule();
    const learning = buildLearningSummary(allClients);
    const quoteRuleEnabled = aiConfig?.enforceQuoteRule !== false;
    const provider = aiConfig?.provider || "auto";

    const systemPrompt = buildSystemPrompt(matrix, project, client, schedule, learning);
    const turns = buildConversationMessages(client, userInput, mode);

    // Resolver proveedor efectivo
    let effectiveProvider = provider;
    if (provider === "auto") {
      if (aiConfig?.apiKey && aiConfig?.keyProvider) {
        effectiveProvider = aiConfig.keyProvider;
      } else if (aiConfig?.apiKey) {
        effectiveProvider = "gemini";
      } else if (cloudflareAvailable) {
        effectiveProvider = "cloudflare";
      } else {
        effectiveProvider = "native";
      }
    }

    if (effectiveProvider === "native") {
      return generateNativeResponse({
        client,
        project,
        matrix,
        userInput,
        mode,
        hasImage: Boolean(imageDataUrl),
        quoteRuleEnabled,
        learning
      });
    }

    try {
      let parsed;
      let engineLabel = "";

      if (effectiveProvider === "gemini") {
        if (!aiConfig?.apiKey) throw new Error("Falta la API Key de Google Gemini.");
        const model = aiConfig.model || "gemini-2.5-flash";
        parsed = await callGemini({ apiKey: aiConfig.apiKey, model, systemPrompt, turns, imageDataUrl });
        engineLabel = `Google Gemini (${model})`;
      } else if (effectiveProvider === "openai") {
        if (!aiConfig?.apiKey) throw new Error("Falta la API Key de OpenAI.");
        const model = aiConfig.model || "gpt-4o-mini";
        parsed = await callOpenAICompatible({
          endpoint: "https://api.openai.com/v1/chat/completions",
          apiKey: aiConfig.apiKey,
          model,
          systemPrompt,
          turns,
          imageDataUrl
        });
        engineLabel = `OpenAI (${model})`;
      } else if (effectiveProvider === "groq") {
        if (!aiConfig?.apiKey) throw new Error("Falta la API Key de Groq.");
        const model = imageDataUrl ? "meta-llama/llama-4-scout-17b-16e-instruct" : (aiConfig.model || "llama-3.3-70b-versatile");
        parsed = await callOpenAICompatible({
          endpoint: "https://api.groq.com/openai/v1/chat/completions",
          apiKey: aiConfig.apiKey,
          model,
          systemPrompt,
          turns,
          imageDataUrl
        });
        engineLabel = `Groq (${model})`;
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
          imageDataUrl,
          extraHeaders:
            effectiveProvider === "openrouter"
              ? { "HTTP-Referer": window.location.origin, "X-Title": "Asistente Maruz SAS" }
              : {}
        });
        engineLabel = `${effectiveProvider === "custom" ? "IA Custom" : "OpenRouter"} (${model})`;
      } else if (effectiveProvider === "cloudflare") {
        parsed = await callCloudflareWorkerAI({ systemPrompt, turns });
        engineLabel = "Cloudflare Workers AI (Nativa)";
      }

      return normalizeResult(parsed, project, quoteRuleEnabled, engineLabel);
    } catch (err) {
      // Fallback elegante al motor nativo avisando al asesor del motivo exacto
      const fallback = generateNativeResponse({
        client,
        project,
        matrix,
        userInput,
        mode,
        hasImage: Boolean(imageDataUrl),
        quoteRuleEnabled,
        learning
      });
      fallback.fallbackWarning = `No se pudo conectar con ${effectiveProvider} (${err.message}). Se generó respuesta inmediata con el Motor Comercial Nativo Maruz.`;
      return fallback;
    }
  }

  return {
    getYopalSchedule,
    applyQuoteRule,
    analyzeQuoteRule,
    countWords,
    formatMoney,
    buildLearningSummary,
    buildReminderMessage,
    generate
  };
})();
