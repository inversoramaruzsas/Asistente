/* Controlador principal · Asistente Comercial Inversora Maruz S.A.S. */

(() => {
  const DATA = window.MARUZ_DATA;
  const STORAGE = window.MARUZ_STORAGE;
  const ENGINE = window.MARUZ_ENGINE;

  const MODEL_DEFAULTS = {
    gemini: "gemini-2.5-flash",
    openai: "gpt-4o-mini",
    groq: "llama-3.3-70b-versatile",
    openrouter: "google/gemini-2.5-flash",
    custom: "gpt-4o-mini",
    cloudflare: "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
    native: "motor-maruz-nativo"
  };

  let appState = null;
  let aiConfig = STORAGE.loadAiConfig();
  let cloudHealth = { ok: false, ai: false, kv: false };
  let activeFilter = "all";
  let searchQuery = "";
  let composerMode = "client";
  let stagedImageDataUrl = null;
  let isGenerating = false;
  let toastTimer = null;

  const $ = (id) => document.getElementById(id);

  function showToast(msg) {
    const el = $("toast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), 2600);
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  /**
   * Renderiza texto estilo WhatsApp (negritas *texto* y bloques de cita "> ")
   * manteniendo fiel el contenido que se copiará literalmente al portapapeles.
   */
  function renderWhatsAppHtml(rawText) {
    const lines = String(rawText || "").split("\n");
    return lines
      .map((line) => {
        const trimmed = line.trim();
        if (!trimmed) return '<div style="height:6px"></div>';
        const isQuote = trimmed.startsWith("> ");
        const body = isQuote ? trimmed.slice(2) : trimmed;
        const formatted = escapeHtml(body).replace(/\*([^*]+)\*/g, "<strong>$1</strong>");
        if (isQuote) {
          return `<span class="wa-quote-line"><span class="wa-quote-prefix">&gt;</span>${formatted}</span>`;
        }
        return `<p>${formatted}</p>`;
      })
      .join("");
  }

  function formatRelativeTime(iso) {
    if (!iso) return "";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "";
    return new Intl.DateTimeFormat("es-CO", {
      timeZone: "America/Bogota",
      day: "2-digit",
      month: "short",
      hour: "numeric",
      minute: "2-digit",
      hour12: true
    }).format(d);
  }

  function getActiveClient() {
    if (!appState || !appState.clients.length) return null;
    return (
      appState.clients.find((c) => c.id === appState.activeClientId) || appState.clients[0]
    );
  }

  function persist() {
    STORAGE.saveState(appState);
  }

  /* ==================== RELOJ EN VIVO YOPAL ==================== */

  function updateClockStrip() {
    const sched = ENGINE.getYopalSchedule();
    $("yopalClockTime").textContent = `Yopal · ${sched.timeDisplay}`;
    $("yopalNextSlot").textContent = `Urgente: ${sched.urgentSingle}`;
  }

  /* ==================== SALUD DE CLOUDFLARE WORKER ==================== */

  async function probeCloudflareHealth() {
    if (window.location.hostname.endsWith("github.io") || window.location.protocol === "file:") {
      cloudHealth = { ok: false, ai: false, kv: false };
      updateAiStatusBadge();
      return;
    }
    try {
      const resp = await fetch("/api/health", { cache: "no-store" });
      if (resp.ok) {
        const json = await resp.json();
        if (json && json.ok) {
          cloudHealth = { ok: true, ai: Boolean(json.ai), kv: Boolean(json.kv) };
        }
      }
    } catch {
      cloudHealth = { ok: false, ai: false, kv: false };
    }
    updateAiStatusBadge();
  }

  function getEffectiveEngineLabel() {
    const p = aiConfig.provider || "auto";
    if (p === "auto") {
      if (aiConfig.apiKey) return `${(aiConfig.keyProvider || "gemini").toUpperCase()} API`;
      if (cloudHealth.ai) return "Cloudflare AI";
      return "Motor Maruz";
    }
    if (p === "native") return "Motor Maruz";
    if (p === "cloudflare") return cloudHealth.ai ? "Cloudflare AI" : "CF AI (sin worker)";
    return aiConfig.apiKey ? `${p.toUpperCase()} API` : `${p.toUpperCase()} (sin key)`;
  }

  function updateAiStatusBadge() {
    const btn = $("btnOpenAiConfig");
    const label = getEffectiveEngineLabel();
    $("aiStatusShort").textContent = label;
    const isAiLive = Boolean(aiConfig.apiKey) || cloudHealth.ai;
    btn.classList.toggle("ai-ready", isAiLive);
    $("aiStatusDot").style.color = isAiLive ? "var(--moss)" : "var(--gold)";
  }

  /* ==================== RENDER: LISTA DE CLIENTES ==================== */

  function renderClientList() {
    const container = $("clientList");
    const q = searchQuery.trim().toLowerCase();
    const active = getActiveClient();

    const filtered = appState.clients
      .filter((c) => {
        if (activeFilter === "activos" && ["cerrado", "pausa"].includes(c.stage)) return false;
        if (activeFilter === "cita_agendada" && c.stage !== "cita_agendada") return false;
        if (activeFilter === "cerrado" && c.stage !== "cerrado") return false;
        if (!q) return true;
        const proj = DATA.getProjectById(c.projectId);
        return (
          (c.phone || "").includes(q) ||
          (c.name || "").toLowerCase().includes(q) ||
          (proj?.name || "").toLowerCase().includes(q) ||
          (c.notes || "").toLowerCase().includes(q)
        );
      })
      .sort((a, b) => new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0));

    if (!filtered.length) {
      container.innerHTML = `<div style="padding:18px;text-align:center;color:var(--ink-muted);font-size:0.8rem;">
        No hay clientes que coincidan.<br/>Crea uno nuevo con su número de celular.
      </div>`;
      return;
    }

    container.innerHTML = filtered
      .map((c) => {
        const proj = DATA.getProjectById(c.projectId);
        const stageObj = DATA.STAGES.find((s) => s.id === c.stage) || DATA.STAGES[0];
        const isActive = active && active.id === c.id;
        const msgCount = (c.messages || []).length;
        const apptPill = c.appointmentSlot
          ? `<span style="font-size:0.67rem;color:var(--gold);font-weight:700;">🕒 ${escapeHtml(c.appointmentDate ? c.appointmentDate + " " : "")}${escapeHtml(c.appointmentSlot)}</span>`
          : "";

        return `<button class="client-item ${isActive ? "active" : ""}" data-client-id="${escapeHtml(c.id)}" type="button" role="listitem">
          <div class="client-item-top">
            <span class="client-phone-id">📱 ${escapeHtml(STORAGE.formatPhoneDisplay(c.phone))}</span>
            <span class="client-msg-count">${msgCount}</span>
          </div>
          <div class="client-name-line">${escapeHtml(c.name || "Cliente sin nombre")}</div>
          <div class="client-meta-row">
            <span class="proj-tag">${escapeHtml(proj.name)}</span>
            <span class="stage-pill-mini">
              <span class="stage-dot" style="background:${stageObj.color}"></span>
              ${escapeHtml(stageObj.label)}
            </span>
          </div>
          ${apptPill}
        </button>`;
      })
      .join("");
  }

  /* ==================== RENDER: CABECERA E INSPECTOR DEL CLIENTE ==================== */

  function populateProjectSelect(selectEl, selectedId) {
    selectEl.innerHTML = DATA.PROJECTS.map(
      (p) =>
        `<option value="${escapeHtml(p.id)}" ${p.id === selectedId ? "selected" : ""}>${p.featured ? "★ " : ""}${p.num} · ${escapeHtml(p.name)} (${escapeHtml(p.category)})</option>`
    ).join("");
  }

  function populateStageSelect(selectEl, selectedId) {
    selectEl.innerHTML = DATA.STAGES.map(
      (s) =>
        `<option value="${escapeHtml(s.id)}" ${s.id === selectedId ? "selected" : ""}>${escapeHtml(s.label)}</option>`
    ).join("");
  }

  function renderActiveHeaderAndInspector() {
    const client = getActiveClient();
    $("advisorSubtitle").textContent = `${appState.matrix.advisorName || "Jean Carlos"} · Yopal`;

    if (!client) {
      $("activePhoneBadge").textContent = "Sin cliente";
      $("inputActiveClientName").value = "";
      $("btnOpenWhatsApp").href = "https://wa.me/";
      return;
    }

    $("activePhoneBadge").textContent = STORAGE.formatPhoneDisplay(client.phone);
    $("inputActiveClientName").value = client.name || "";
    $("btnOpenWhatsApp").href = STORAGE.buildWhatsAppUrl(client.phone);

    populateProjectSelect($("selectClientProject"), client.projectId || "shalom");
    populateStageSelect($("selectClientStage"), client.stage || "nuevo");
    $("selectClientTransport").value = client.transport || "por_definir";
    $("inputAppointmentDate").value = client.appointmentDate || "";
    $("selectAppointmentSlot").value = client.appointmentSlot || "";

    // Inspector del proyecto
    const proj = DATA.getProjectById(client.projectId);
    $("inspKicker").textContent = proj.badge || `PROYECTO #${proj.num} · ${proj.category.toUpperCase()}`;
    $("inspTitle").textContent = proj.name;
    $("inspSub").textContent = `${proj.vereda} · ${proj.area}`;

    $("inspOffers").innerHTML = (proj.ofertas || [])
      .map(
        (o, idx) => `<div class="offer-card ${proj.id === "shalom" || idx === 0 ? "is-highlight" : ""}">
          <strong>${escapeHtml(o.label)}</strong>
          <p>${escapeHtml(o.resumen)}</p>
        </div>`
      )
      .join("");

    $("inspLectura").textContent = proj.lectura || "";

    $("inspSpecs").innerHTML = `
      <div class="kv-row"><span>Categoría</span><strong>${escapeHtml(proj.category)}</strong></div>
      <div class="kv-row"><span>Área predominante</span><strong>${escapeHtml(proj.area)}</strong></div>
      <div class="kv-row"><span>Cuotas partes</span><strong>${proj.cuotasPartes ? proj.cuotasPartes.toLocaleString("es-CO") : "Ver plano"}</strong></div>
      <div class="kv-row"><span>Distancia Yopal</span><strong>${proj.distYopalKm ? `~${proj.distYopalKm} km` : "Casanare"}</strong></div>
    `;

    const links = [];
    if (proj.media?.planoPdf) {
      links.push({ label: "📐 Plano PDF oficial (grok.me)", url: proj.media.planoPdf });
    }
    if (proj.mapsUrl) {
      links.push({ label: "📍 Ubicación GPS Google Maps", url: proj.mapsUrl });
    }
    (proj.media?.fotosAereas || []).slice(0, 2).forEach((url, i) => {
      links.push({ label: `🚁 Foto aérea ${i + 1} (${proj.name})`, url });
    });
    (proj.media?.vista360 || []).forEach((url, i) => {
      if (url.startsWith("http")) {
        links.push({ label: `🌐 Vista 360° #${i + 1}`, url });
      }
    });
    links.push({ label: "🎓 Abrir capacitacion.grok.me", url: DATA.GROKME_BASE });
    links.push({ label: "🗺️ Abrir Atlas Maruz (24 proy.)", url: `${DATA.ATLAS_URL}#proyecto=${proj.id}` });

    $("inspMediaLinks").innerHTML = links
      .map(
        (l) =>
          `<a class="media-link-item" href="${escapeHtml(l.url)}" target="_blank" rel="noopener"><span>${escapeHtml(l.label)}</span><span>↗</span></a>`
      )
      .join("");

    $("inputClientBudget").value = client.budgetNote || "";
    $("inputClientNotes").value = client.notes || "";
  }

  /* ==================== RENDER: STREAM DE MEMORIA Y OPCIONES ==================== */

  function renderOptionBox(msg, optNum, client) {
    const text = optNum === 1 ? msg.option1 : msg.option2;
    const technique = optNum === 1 ? msg.closingTechnique1 : msg.closingTechnique2;
    const isUsed = msg.usedOption === optNum;
    const qInfo = ENGINE.analyzeQuoteRule(text);
    const waHref = STORAGE.buildWhatsAppUrl(client.phone, text);

    return `<div class="option-box ${isUsed ? "is-used" : ""}" data-msg-id="${escapeHtml(msg.id)}" data-opt="${optNum}">
      <div class="option-box-head">
        <span class="option-title">
          <span>Opción ${optNum}</span>
          ${isUsed ? '<span style="color:var(--moss);font-size:0.7rem;">✓ Usada</span>' : ""}
        </span>
        <span class="closing-tag">${escapeHtml(technique || "Cierre comercial")}</span>
      </div>
      <div class="wa-preview" data-preview="${escapeHtml(msg.id)}-${optNum}">${renderWhatsAppHtml(text)}</div>
      <div class="option-box-foot">
        <button class="btn btn-primary" data-action="copy" data-msg-id="${escapeHtml(msg.id)}" data-opt="${optNum}" type="button">📋 Copiar WhatsApp</button>
        <a class="btn btn-wa" href="${escapeHtml(waHref)}" target="_blank" rel="noopener" data-action="mark-used" data-msg-id="${escapeHtml(msg.id)}" data-opt="${optNum}">Enviar WA ↗</a>
        <button class="btn" data-action="mark-used" data-msg-id="${escapeHtml(msg.id)}" data-opt="${optNum}" type="button">${isUsed ? "✓ Elegida" : "Marcar usada"}</button>
        <button class="btn" data-action="edit-opt" data-msg-id="${escapeHtml(msg.id)}" data-opt="${optNum}" type="button">✏️ Editar</button>
        ${qInfo.longLines > 0 ? `<span class="quote-check-tag" title="Bloques >20 palabras con formato > ">&gt; ${qInfo.quotedLongLines}/${qInfo.longLines}</span>` : ""}
      </div>
    </div>`;
  }

  function renderChatStream() {
    const stream = $("chatStream");
    const client = getActiveClient();

    if (!client) {
      stream.innerHTML = `<div class="empty-chat-card">
        <h2>Crea tu primer cliente por celular</h2>
        <p>Cada conversación queda guardada con el número celular como ID único para conservar memoria completa, historial de cierres y coherencia en cada seguimiento.</p>
        <button id="btnEmptyCreateClient" class="btn btn-primary" type="button">＋ Crear cliente ahora</button>
      </div>`;
      const btn = $("btnEmptyCreateClient");
      if (btn) btn.addEventListener("click", openNewClientModal);
      return;
    }

    const proj = DATA.getProjectById(client.projectId);
    const msgs = client.messages || [];

    if (!msgs.length) {
      stream.innerHTML = `<div class="empty-chat-card">
        <h2>Chat listo · 📱 ${escapeHtml(STORAGE.formatPhoneDisplay(client.phone))}</h2>
        <p>Proyecto activo: <strong>${escapeHtml(proj.name)}</strong>. Pega abajo lo que escribió el cliente, adjunta o pega una captura de WhatsApp (<code>Ctrl+V</code>) o usa un atajo rápido para generar tus 2 opciones listas para copiar.</p>
      </div>`;
      return;
    }

    stream.innerHTML = msgs
      .map((m) => {
        if (m.role === "client") {
          return `<article class="turn-client">
            <div class="turn-meta">
              <span>📩 Encaje / Mensaje del cliente</span>
              <span>${escapeHtml(formatRelativeTime(m.createdAt))}</span>
            </div>
            ${m.text ? `<div class="turn-body-text">${escapeHtml(m.text)}</div>` : ""}
            ${m.imageDataUrl ? `<img class="turn-screenshot-thumb" src="${m.imageDataUrl}" data-lightbox="${m.imageDataUrl}" alt="Captura del cliente" />` : m.hadImage ? `<div class="field-hint" style="color:#d8d2c4;margin-top:4px;">[Captura adjuntada en sesión anterior]</div>` : ""}
          </article>`;
        }

        if (m.role === "feedback") {
          return `<article class="turn-feedback">
            <div class="turn-meta">
              <span>🧠 Retroalimentación de ${escapeHtml(appState.matrix.advisorName)}</span>
              <span>${escapeHtml(formatRelativeTime(m.createdAt))}</span>
            </div>
            <div class="turn-body-text">${escapeHtml(m.text)}</div>
          </article>`;
        }

        // Respuesta dual del asistente
        const reminderWa = STORAGE.buildWhatsAppUrl(client.phone, m.reminder || "");
        const recList = (m.graphicRecommendations || [])
          .map((item) => `<li>${escapeHtml(item)}</li>`)
          .join("");

        const outcomes = [
          { id: "respondio", label: "Respondió" },
          { id: "agendo", label: "Agendó cita" },
          { id: "asistio", label: "Asistió" },
          { id: "cerro", label: "Cerró venta" },
          { id: "objecion", label: "Objeción" },
          { id: "sin_respuesta", label: "Sin respuesta" }
        ];

        const resourceButtons = [];
        if (proj.media?.planoPdf) {
          resourceButtons.push(`<a class="resource-chip" href="${escapeHtml(proj.media.planoPdf)}" target="_blank" rel="noopener">📐 Plano PDF</a>`);
        }
        if (proj.media?.fotosAereas?.[0]) {
          resourceButtons.push(`<a class="resource-chip" href="${escapeHtml(proj.media.fotosAereas[0])}" target="_blank" rel="noopener">🚁 Foto aérea</a>`);
        }
        if (proj.media?.vista360?.[0]?.startsWith("http")) {
          resourceButtons.push(`<a class="resource-chip" href="${escapeHtml(proj.media.vista360[0])}" target="_blank" rel="noopener">🌐 Vista 360°</a>`);
        }
        if (proj.mapsUrl) {
          resourceButtons.push(`<a class="resource-chip" href="${escapeHtml(proj.mapsUrl)}" target="_blank" rel="noopener">📍 GPS</a>`);
        }
        resourceButtons.push(`<a class="resource-chip" href="${escapeHtml(DATA.GROKME_BASE)}" target="_blank" rel="noopener">🎓 capacitacion.grok.me</a>`);

        return `<article class="turn-assistant" data-turn-id="${escapeHtml(m.id)}">
          <div class="assistant-head">
            <span class="engine-badge">✨ ${escapeHtml(m.engineUsed || "Asistente Maruz")}</span>
            <span style="font-size:0.72rem;color:var(--ink-muted);">${escapeHtml(formatRelativeTime(m.createdAt))}</span>
          </div>
          ${m.fallbackWarning ? `<div class="warning-banner">⚠️ ${escapeHtml(m.fallbackWarning)}</div>` : ""}

          <div class="options-grid">
            ${renderOptionBox(m, 1, client)}
            ${renderOptionBox(m, 2, client)}
          </div>

          <div class="extras-grid">
            <details class="extra-panel" open>
              <summary>
                <span>🎨 Anotaciones y Contenido Gráfico (${escapeHtml(proj.name)})</span>
                <span>▾</span>
              </summary>
              <div class="extra-panel-body">
                <ul class="graphic-list">${recList}</ul>
                <div class="grokme-note"><strong>📌 capacitacion.grok.me:</strong> ${escapeHtml(m.grokmeTips || "")}</div>
                ${m.tacticalNote ? `<div style="font-size:0.75rem;color:var(--ink-muted);margin-bottom:8px;"><strong>🎯 Calibración:</strong> ${escapeHtml(m.tacticalNote)}</div>` : ""}
                <div class="resource-chips">${resourceButtons.join("")}</div>
              </div>
            </details>

            <details class="extra-panel" ${m.mode === "reminder" ? "open" : ""}>
              <summary>
                <span>🔔 Mensaje de Recordación de Cita</span>
                <span>▾</span>
              </summary>
              <div class="extra-panel-body">
                <div class="wa-preview" style="padding:0 0 10px;">${renderWhatsAppHtml(m.reminder || "")}</div>
                <div style="display:flex;gap:6px;flex-wrap:wrap;">
                  <button class="btn btn-primary" data-action="copy-reminder" data-msg-id="${escapeHtml(m.id)}" type="button">📋 Copiar recordación</button>
                  <a class="btn btn-wa" href="${escapeHtml(reminderWa)}" target="_blank" rel="noopener">Enviar recordación WA ↗</a>
                </div>
              </div>
            </details>
          </div>

          <div class="calibration-bar">
            <div class="outcome-chips">
              <span class="outcome-label">Resultado:</span>
              ${outcomes
                .map(
                  (o) =>
                    `<button class="outcome-btn ${m.outcome === o.id ? "active" : ""}" data-action="set-outcome" data-msg-id="${escapeHtml(m.id)}" data-outcome="${o.id}" type="button">${o.label}</button>`
                )
                .join("")}
            </div>
            <div class="feedback-inline-form">
              <input type="text" data-feedback-input="${escapeHtml(m.id)}" value="${escapeHtml(m.feedbackNote || "")}" placeholder="Nota de aprendizaje (ej: le gustó cuota $300k)..." />
              <button class="btn" data-action="save-feedback-note" data-msg-id="${escapeHtml(m.id)}" type="button" style="padding:5px 9px;">Guardar</button>
            </div>
          </div>
        </article>`;
      })
      .join("");

    stream.scrollTop = stream.scrollHeight;
  }

  function renderAll() {
    renderClientList();
    renderActiveHeaderAndInspector();
    renderChatStream();
    updateAiStatusBadge();
  }

  /* ==================== GENERACIÓN DE RESPUESTAS ==================== */

  async function handleGenerate(overrideText = null, overrideMode = null) {
    if (isGenerating) return;
    let client = getActiveClient();
    if (!client) {
      openNewClientModal();
      showToast("Primero crea un cliente con su número celular.");
      return;
    }

    const inputEl = $("inputComposer");
    const rawText = overrideText !== null ? overrideText : inputEl.value.trim();
    const mode = overrideMode || composerMode;

    if (!rawText && !stagedImageDataUrl && mode !== "reminder") {
      showToast("Escribe el mensaje del cliente, pega una captura o elige un atajo.");
      inputEl.focus();
      return;
    }

    // Detectar si el texto menciona otro proyecto para facilitar coherencia
    if (rawText) {
      const detected = DATA.detectProjectFromText(rawText, client.projectId);
      if (detected && detected.id !== client.projectId) {
        const lower = rawText.toLowerCase();
        if (lower.includes(detected.name.toLowerCase()) || lower.includes(detected.id)) {
          client.projectId = detected.id;
        }
      }
    }

    const imageSnapshot = stagedImageDataUrl;
    const nowIso = new Date().toISOString();

    if (mode !== "reminder" || rawText || imageSnapshot) {
      client.messages.push({
        id: `msg_${Date.now()}_u`,
        role: mode === "feedback" ? "feedback" : "client",
        text: rawText || (mode === "reminder" ? "Generar mensaje de recordación de cita." : ""),
        imageDataUrl: imageSnapshot || null,
        createdAt: nowIso
      });
    }

    inputEl.value = "";
    clearStagedImage();
    client.updatedAt = nowIso;
    persist();
    renderAll();

    isGenerating = true;
    const genBtn = $("btnGenerateResponse");
    genBtn.disabled = true;
    $("btnGenerateLabel").textContent = "Generando...";

    try {
      const proj = DATA.getProjectById(client.projectId);
      const res = await ENGINE.generate({
        client,
        project: proj,
        matrix: appState.matrix,
        aiConfig,
        userInput: rawText,
        mode,
        imageDataUrl: imageSnapshot,
        allClients: appState.clients,
        cloudflareAvailable: cloudHealth.ai
      });

      const assistantMsg = {
        id: `msg_${Date.now()}_a`,
        role: "assistant",
        mode,
        engineUsed: res.engineUsed,
        fallbackWarning: res.fallbackWarning || "",
        option1: res.option1,
        closingTechnique1: res.closingTechnique1,
        option2: res.option2,
        closingTechnique2: res.closingTechnique2,
        reminder: res.reminder,
        graphicRecommendations: res.graphicRecommendations,
        grokmeTips: res.grokmeTips,
        tacticalNote: res.tacticalNote,
        usedOption: null,
        outcome: null,
        feedbackNote: "",
        createdAt: new Date().toISOString()
      };

      client.messages.push(assistantMsg);
      if (res.suggestedStage && client.stage === "nuevo") {
        client.stage = res.suggestedStage;
      }
      client.updatedAt = new Date().toISOString();
      persist();
      renderAll();
      showToast(`Listo con ${res.engineUsed}`);
    } catch (err) {
      showToast(`Error generando respuesta: ${err.message}`);
    } finally {
      isGenerating = false;
      genBtn.disabled = false;
      $("btnGenerateLabel").textContent = "Generar 2 opciones";
    }
  }

  /* ==================== CAPTURAS DE PANTALLA (CTRL+V / ARCHIVO) ==================== */

  async function stageImageFile(file) {
    if (!file || !file.type.startsWith("image/")) return;
    try {
      stagedImageDataUrl = await STORAGE.compressImageFile(file);
      $("stagedImagePreview").src = stagedImageDataUrl;
      $("stagedImageBar").style.display = "flex";
      showToast("Captura lista para analizar.");
    } catch {
      showToast("No se pudo procesar la captura.");
    }
  }

  function clearStagedImage() {
    stagedImageDataUrl = null;
    $("stagedImageBar").style.display = "none";
    $("stagedImagePreview").removeAttribute("src");
    $("inputScreenshotFile").value = "";
  }

  /* ==================== MODALES ==================== */

  function openModal(id) {
    $(id).classList.add("open");
  }

  function closeModal(id) {
    $(id).classList.remove("open");
  }

  function openNewClientModal() {
    populateProjectSelect($("ncProject"), "shalom");
    $("ncPhone").value = "";
    $("ncName").value = "";
    $("ncFirstMessage").value = "";
    $("ncTransport").value = "por_definir";
    openModal("modalNewClient");
    setTimeout(() => $("ncPhone").focus(), 60);
  }

  function openAiConfigModal() {
    $("aiProviderSelect").value = aiConfig.provider || "auto";
    $("aiApiKeyInput").value = aiConfig.apiKey || "";
    $("aiApiKeyInput").type = "password";
    $("btnToggleKeyVis").textContent = "Ver";
    $("aiModelInput").value = aiConfig.model || MODEL_DEFAULTS[aiConfig.provider] || "gemini-2.5-flash";
    $("aiCustomEndpoint").value = aiConfig.customEndpoint || "";
    $("chkEnforceQuoteRule").checked = aiConfig.enforceQuoteRule !== false;
    $("inputSyncRoomKey").value = aiConfig.syncRoomKey || "";

    const healthBox = $("cfHealthBox");
    if (cloudHealth.ok) {
      healthBox.className = "status-box ok";
      healthBox.innerHTML = `<strong>✅ Conectado a Cloudflare Workers</strong> · Workers AI nativa: <strong>${cloudHealth.ai ? "ACTIVA (sin API Key)" : "inactiva"}</strong> · Sincronización KV: <strong>${cloudHealth.kv ? "ACTIVA" : "opcional (desactivada)"}</strong>.`;
    } else {
      healthBox.className = "status-box";
      healthBox.innerHTML = `<strong>ℹ️ Modo estático / local o GitHub Pages</strong> · Puedes pegar tu <strong>API Key</strong> (Gemini/OpenAI/Groq) para IA completa con lectura de capturas, usar el <strong>Motor Nativo Maruz</strong> sin clave, o desplegar en <strong>Cloudflare Workers</strong> para activar Workers AI gratis.`;
    }
    toggleAiConfigFields();
    openModal("modalAiConfig");
  }

  function toggleAiConfigFields() {
    const p = $("aiProviderSelect").value;
    $("customEndpointGroup").style.display = p === "custom" ? "flex" : "none";
  }

  function openMatrixModal() {
    $("mxAdvisorName").value = appState.matrix.advisorName || "";
    $("mxOfficeAddress").value = appState.matrix.officeAddress || "";
    $("mxShalomHighlight").value = appState.matrix.shalomHighlight || "";
    $("mxMasterRules").value = appState.matrix.masterRules || "";
    openModal("modalMatrix");
  }

  function renderPortfolioGrid(filterText = "") {
    const q = filterText.trim().toLowerCase();
    const list = DATA.PROJECTS.filter((p) => {
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.vereda.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        p.num.includes(q)
      );
    });

    $("portfolioGrid").innerHTML = list
      .map((p) => {
        const firstOffer = p.ofertas?.[0]?.resumen || "Consultar en oficina";
        return `<div class="proj-card ${p.featured ? "featured" : ""}">
          <div class="proj-card-head">
            <strong>${escapeHtml(p.name)}</strong>
            <span class="proj-num">#${p.num} · ${escapeHtml(p.category)}</span>
          </div>
          <div style="font-size:0.75rem;color:var(--ink-muted);">${escapeHtml(p.vereda)} · ${escapeHtml(p.area)}</div>
          <div style="font-size:0.77rem;color:var(--ink-soft);flex:1;">${escapeHtml(firstOffer)}</div>
          <div class="resource-chips">
            ${p.media?.planoPdf ? `<a class="resource-chip" href="${escapeHtml(p.media.planoPdf)}" target="_blank" rel="noopener">📐 Plano</a>` : ""}
            ${p.mapsUrl ? `<a class="resource-chip" href="${escapeHtml(p.mapsUrl)}" target="_blank" rel="noopener">📍 Mapa</a>` : ""}
            <button class="resource-chip" data-assign-project="${escapeHtml(p.id)}" type="button" style="cursor:pointer;background:var(--ink);color:#fffcf7;border-color:var(--ink);">Usar en chat</button>
          </div>
        </div>`;
      })
      .join("");
  }

  function openPortfolioModal() {
    $("inputPortfolioSearch").value = "";
    renderPortfolioGrid("");
    openModal("modalPortfolio");
  }

  function openCalibrationModal() {
    const learning = ENGINE.buildLearningSummary(appState.clients);
    const totalClients = appState.clients.length;
    const citas = appState.clients.filter((c) => ["cita_agendada", "visito", "negociacion", "cerrado"].includes(c.stage)).length;
    const cerrados = appState.clients.filter((c) => c.stage === "cerrado").length;

    $("calibrationKpis").innerHTML = `
      <div class="kpi-box"><strong>${totalClients}</strong><span>Clientes (ID celular)</span></div>
      <div class="kpi-box"><strong>${learning.responseIndex}%</strong><span>Índice de respuesta (${learning.totalPositive}/${learning.totalRated})</span></div>
      <div class="kpi-box"><strong>${citas}</strong><span>Citas / Visitas</span></div>
      <div class="kpi-box"><strong>${cerrados}</strong><span>Ventas cerradas</span></div>
    `;

    if (learning.ranked.length) {
      $("calibrationRanking").className = "status-box ok";
      $("calibrationRanking").innerHTML =
        `<strong>🧠 Técnicas de cierre mejor calibradas en tu operación:</strong><br/>` +
        learning.ranked
          .slice(0, 5)
          .map((r) => `• <strong>${escapeHtml(r.name)}</strong>: ${r.rate}% respuesta (${r.positive}/${r.total}, ${r.appointments} citas)`)
          .join("<br/>");
    } else {
      $("calibrationRanking").className = "status-box";
      $("calibrationRanking").innerHTML =
        `Marca el resultado debajo de cada respuesta (<em>Respondió, Agendó cita, Asistió, Cerró venta</em>) para calibrar automáticamente qué cierres te generan mayor conversión.`;
    }

    $("closings14Grid").innerHTML = DATA.CLOSINGS_14.map(
      (c) => `<div class="closing-item">
        <strong>#${c.num} · ${escapeHtml(c.name)}</strong>
        <span>${escapeHtml(c.short)}</span>
        <em>"${escapeHtml(c.example)}"</em>
      </div>`
    ).join("");

    openModal("modalCalibration");
  }

  /* ==================== CLOUDFLARE KV SYNC Y BACKUP JSON ==================== */

  async function syncCloud(direction) {
    const room = $("inputSyncRoomKey").value.trim();
    if (room.length < 6) {
      showToast("Usa una clave de sincronización de al menos 6 caracteres.");
      return;
    }
    aiConfig.syncRoomKey = room;
    STORAGE.saveAiConfig(aiConfig);

    try {
      if (direction === "push") {
        const resp = await fetch(`/api/sync?room=${encodeURIComponent(room)}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ clients: appState.clients, matrix: appState.matrix })
        });
        const data = await resp.json();
        if (!resp.ok || !data.ok) throw new Error(data.error || "Error subiendo a Cloudflare KV");
        showToast("☁️ Memoria sincronizada en Cloudflare KV.");
      } else {
        const resp = await fetch(`/api/sync?room=${encodeURIComponent(room)}`);
        const data = await resp.json();
        if (!resp.ok || !data.ok) throw new Error(data.error || "Error descargando de Cloudflare KV");
        if (!data.data) {
          showToast("No hay respaldo previo en esa clave.");
          return;
        }
        appState.clients = data.data.clients || [];
        if (data.data.matrix) appState.matrix = { ...DATA.DEFAULT_MATRIX, ...data.data.matrix };
        appState.activeClientId = appState.clients[0]?.id || null;
        persist();
        renderAll();
        showToast("⬇️ Memoria restaurada desde Cloudflare KV.");
      }
    } catch (err) {
      showToast(err.message);
    }
  }

  function exportJsonBackup() {
    const blob = new Blob([JSON.stringify(appState, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `asistente-maruz-respaldo-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast("Respaldo JSON descargado.");
  }

  function importJsonBackup(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(reader.result);
        if (!parsed || !Array.isArray(parsed.clients)) {
          throw new Error("Archivo de respaldo inválido.");
        }
        appState = {
          ...parsed,
          matrix: { ...DATA.DEFAULT_MATRIX, ...(parsed.matrix || {}) }
        };
        appState.activeClientId = appState.clients[0]?.id || null;
        persist();
        renderAll();
        showToast(`Importados ${appState.clients.length} clientes.`);
      } catch (err) {
        showToast(err.message || "Error importando archivo.");
      }
    };
    reader.readAsText(file);
  }

  /* ==================== EVENTOS ==================== */

  function bindEvents() {
    // Móvil: abrir/cerrar rail clientes e inspector
    $("btnOpenClientsMobile").addEventListener("click", () => $("clientsRail").classList.add("mobile-open"));
    $("btnCloseClientsMobile").addEventListener("click", () => $("clientsRail").classList.remove("mobile-open"));

    $("btnToggleInspector").addEventListener("click", () => {
      if (window.innerWidth <= 1180) {
        $("inspectorRail").classList.toggle("mobile-open");
      } else {
        $("appShell").classList.toggle("inspector-collapsed");
      }
    });
    $("btnCloseInspectorMobile").addEventListener("click", () => {
      if (window.innerWidth <= 1180) {
        $("inspectorRail").classList.remove("mobile-open");
      } else {
        $("appShell").classList.add("inspector-collapsed");
      }
    });

    // Cerrar modales
    document.querySelectorAll("[data-close-modal]").forEach((btn) => {
      btn.addEventListener("click", () => closeModal(btn.dataset.closeModal));
    });
    document.querySelectorAll(".modal-backdrop").forEach((backdrop) => {
      backdrop.addEventListener("click", (e) => {
        if (e.target === backdrop) backdrop.classList.remove("open");
      });
    });

    // Botones del rail
    $("btnOpenNewClient").addEventListener("click", openNewClientModal);
    $("btnOpenAiConfig").addEventListener("click", openAiConfigModal);
    $("btnOpenPortfolio").addEventListener("click", openPortfolioModal);
    $("btnOpenCalibration").addEventListener("click", openCalibrationModal);
    $("btnOpenMatrix").addEventListener("click", openMatrixModal);

    // Búsqueda y filtros de clientes
    $("inputSearchClients").addEventListener("input", (e) => {
      searchQuery = e.target.value;
      renderClientList();
    });

    $("stageFilterBar").addEventListener("click", (e) => {
      const btn = e.target.closest(".filter-chip");
      if (!btn) return;
      activeFilter = btn.dataset.filter;
      document.querySelectorAll(".filter-chip").forEach((b) => b.classList.toggle("active", b === btn));
      renderClientList();
    });

    // Seleccionar cliente
    $("clientList").addEventListener("click", (e) => {
      const item = e.target.closest(".client-item");
      if (!item) return;
      appState.activeClientId = item.dataset.clientId;
      persist();
      renderAll();
      $("clientsRail").classList.remove("mobile-open");
    });

    // Crear nuevo cliente
    $("formNewClient").addEventListener("submit", async (e) => {
      e.preventDefault();
      const phoneId = STORAGE.normalizePhoneId($("ncPhone").value);
      if (phoneId.length < 7) {
        showToast("Ingresa un número de celular válido (mínimo 7 dígitos).");
        return;
      }

      const existing = appState.clients.find((c) => c.id === phoneId);
      const firstMsg = $("ncFirstMessage").value.trim();

      if (existing) {
        appState.activeClientId = existing.id;
        closeModal("modalNewClient");
        renderAll();
        showToast(`El cliente ${STORAGE.formatPhoneDisplay(phoneId)} ya existía; chat abierto.`);
        if (firstMsg) handleGenerate(firstMsg, "client");
        return;
      }

      const now = new Date().toISOString();
      const newClient = {
        id: phoneId,
        phone: phoneId,
        name: $("ncName").value.trim(),
        projectId: $("ncProject").value || "shalom",
        stage: "nuevo",
        transport: $("ncTransport").value || "por_definir",
        appointmentDate: "",
        appointmentSlot: "",
        budgetNote: "",
        notes: "",
        createdAt: now,
        updatedAt: now,
        messages: []
      };

      appState.clients.unshift(newClient);
      appState.activeClientId = newClient.id;
      persist();
      closeModal("modalNewClient");
      renderAll();
      $("clientsRail").classList.remove("mobile-open");
      showToast(`Cliente ${STORAGE.formatPhoneDisplay(phoneId)} creado.`);

      if (firstMsg) {
        await handleGenerate(firstMsg, "client");
      }
    });

    // Edición en vivo del cliente activo
    $("inputActiveClientName").addEventListener("change", (e) => {
      const c = getActiveClient();
      if (!c) return;
      c.name = e.target.value.trim();
      c.updatedAt = new Date().toISOString();
      persist();
      renderClientList();
    });

    $("selectClientProject").addEventListener("change", (e) => {
      const c = getActiveClient();
      if (!c) return;
      c.projectId = e.target.value;
      c.updatedAt = new Date().toISOString();
      persist();
      renderAll();
    });

    $("selectClientStage").addEventListener("change", (e) => {
      const c = getActiveClient();
      if (!c) return;
      c.stage = e.target.value;
      c.updatedAt = new Date().toISOString();
      persist();
      renderClientList();
    });

    $("selectClientTransport").addEventListener("change", (e) => {
      const c = getActiveClient();
      if (!c) return;
      c.transport = e.target.value;
      c.updatedAt = new Date().toISOString();
      persist();
    });

    $("inputAppointmentDate").addEventListener("change", (e) => {
      const c = getActiveClient();
      if (!c) return;
      c.appointmentDate = e.target.value;
      if (c.appointmentDate && c.stage !== "cerrado") c.stage = "cita_agendada";
      c.updatedAt = new Date().toISOString();
      persist();
      renderAll();
    });

    $("selectAppointmentSlot").addEventListener("change", (e) => {
      const c = getActiveClient();
      if (!c) return;
      c.appointmentSlot = e.target.value;
      if (c.appointmentSlot && c.stage !== "cerrado") c.stage = "cita_agendada";
      c.updatedAt = new Date().toISOString();
      persist();
      renderAll();
    });

    $("inputClientBudget").addEventListener("change", (e) => {
      const c = getActiveClient();
      if (!c) return;
      c.budgetNote = e.target.value.trim();
      persist();
    });

    $("inputClientNotes").addEventListener("change", (e) => {
      const c = getActiveClient();
      if (!c) return;
      c.notes = e.target.value.trim();
      persist();
    });

    $("btnDeleteClient").addEventListener("click", () => {
      const c = getActiveClient();
      if (!c) return;
      if (!confirm(`¿Eliminar al cliente ${STORAGE.formatPhoneDisplay(c.phone)} y toda su memoria de conversación?`)) return;
      appState.clients = appState.clients.filter((item) => item.id !== c.id);
      appState.activeClientId = appState.clients[0]?.id || null;
      persist();
      renderAll();
      showToast("Cliente eliminado.");
    });

    $("btnQuickReminder").addEventListener("click", () => {
      handleGenerate("Generar mensaje de recordación de cita/salida personalizado para este cliente.", "reminder");
    });

    // Modos y atajos del composer
    document.querySelectorAll(".mode-tab").forEach((tab) => {
      tab.addEventListener("click", () => {
        composerMode = tab.dataset.mode;
        document.querySelectorAll(".mode-tab").forEach((t) => t.classList.toggle("active", t === tab));
        const input = $("inputComposer");
        if (composerMode === "feedback") {
          input.placeholder = "Escribe cómo reaccionó el cliente (ej: le gustó la inicial de $2M, consulta hoy con su esposa)...";
        } else if (composerMode === "reminder") {
          input.placeholder = "Detalles opcionales de la cita (ej: sale desde oficina mañana 8:00 a.m. con vehículo empresa)...";
        } else {
          input.placeholder = "Pega aquí lo que dijo el cliente, describe su encaje o pega una captura con Ctrl+V...";
        }
      });
    });

    document.querySelectorAll(".quick-chip").forEach((chip) => {
      chip.addEventListener("click", () => {
        $("inputComposer").value = chip.dataset.quick;
        $("inputComposer").focus();
      });
    });

    // Pegar captura con Ctrl+V o subir archivo
    $("inputComposer").addEventListener("paste", (e) => {
      const items = e.clipboardData?.items || [];
      for (const item of items) {
        if (item.type.startsWith("image/")) {
          e.preventDefault();
          stageImageFile(item.getAsFile());
          break;
        }
      }
    });

    $("inputComposer").addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        handleGenerate();
      }
    });

    $("inputScreenshotFile").addEventListener("change", (e) => {
      if (e.target.files?.[0]) stageImageFile(e.target.files[0]);
    });

    $("btnRemoveStagedImage").addEventListener("click", clearStagedImage);
    $("btnGenerateResponse").addEventListener("click", () => handleGenerate());

    // Acciones delegadas dentro del stream (copiar, marcar usada, editar, calibración, lightbox)
    $("chatStream").addEventListener("click", async (e) => {
      const img = e.target.closest("[data-lightbox]");
      if (img) {
        $("lightboxImg").src = img.dataset.lightbox;
        openModal("modalLightbox");
        return;
      }

      const btn = e.target.closest("[data-action]");
      if (!btn) return;
      const client = getActiveClient();
      if (!client) return;
      const msg = (client.messages || []).find((m) => m.id === btn.dataset.msgId);
      if (!msg) return;

      const action = btn.dataset.action;
      const optNum = parseInt(btn.dataset.opt || "1", 10);

      if (action === "copy") {
        const text = optNum === 1 ? msg.option1 : msg.option2;
        try {
          await navigator.clipboard.writeText(text);
        } catch {
          const ta = document.createElement("textarea");
          ta.value = text;
          document.body.appendChild(ta);
          ta.select();
          document.execCommand("copy");
          ta.remove();
        }
        msg.usedOption = optNum;
        persist();
        renderChatStream();
        showToast(`Opción ${optNum} copiada lista para WhatsApp.`);
      } else if (action === "copy-reminder") {
        try {
          await navigator.clipboard.writeText(msg.reminder || "");
        } catch {
          // ignore
        }
        showToast("Mensaje de recordación copiado.");
      } else if (action === "mark-used") {
        msg.usedOption = optNum;
        persist();
        renderChatStream();
      } else if (action === "edit-opt") {
        const preview = document.querySelector(`[data-preview="${msg.id}-${optNum}"]`);
        if (!preview) return;
        const currentText = optNum === 1 ? msg.option1 : msg.option2;
        if (preview.dataset.editing === "1") {
          const ta = preview.querySelector("textarea");
          const updated = ENGINE.applyQuoteRule(ta.value, aiConfig.enforceQuoteRule !== false);
          if (optNum === 1) msg.option1 = updated;
          else msg.option2 = updated;
          persist();
          renderChatStream();
          showToast(`Opción ${optNum} actualizada en memoria.`);
        } else {
          preview.dataset.editing = "1";
          preview.innerHTML = `<textarea class="option-edit-area">${escapeHtml(currentText)}</textarea>`;
          btn.textContent = "💾 Guardar";
        }
      } else if (action === "set-outcome") {
        const outcome = btn.dataset.outcome;
        msg.outcome = msg.outcome === outcome ? null : outcome;
        if (outcome === "agendo" && client.stage !== "cerrado") client.stage = "cita_agendada";
        if (outcome === "asistio" && client.stage !== "cerrado") client.stage = "visito";
        if (outcome === "cerro") client.stage = "cerrado";
        persist();
        renderAll();
        showToast("Calibración registrada en aprendizaje.");
      } else if (action === "save-feedback-note") {
        const input = document.querySelector(`[data-feedback-input="${msg.id}"]`);
        msg.feedbackNote = input ? input.value.trim() : "";
        persist();
        showToast("Nota de aprendizaje guardada.");
      }
    });

    // Modal Configuración IA
    $("aiProviderSelect").addEventListener("change", (e) => {
      const p = e.target.value;
      if (MODEL_DEFAULTS[p]) $("aiModelInput").value = MODEL_DEFAULTS[p];
      toggleAiConfigFields();
    });

    $("btnToggleKeyVis").addEventListener("click", () => {
      const inp = $("aiApiKeyInput");
      const show = inp.type === "password";
      inp.type = show ? "text" : "password";
      $("btnToggleKeyVis").textContent = show ? "Ocultar" : "Ver";
    });

    $("btnSaveAiConfig").addEventListener("click", () => {
      const provider = $("aiProviderSelect").value;
      const apiKey = $("aiApiKeyInput").value.trim();
      let keyProvider = aiConfig.keyProvider || "gemini";
      if (["gemini", "openai", "groq", "openrouter", "custom"].includes(provider)) {
        keyProvider = provider;
      } else if (apiKey.startsWith("AIza")) {
        keyProvider = "gemini";
      } else if (apiKey.startsWith("gsk_")) {
        keyProvider = "groq";
      } else if (apiKey.startsWith("sk-or-")) {
        keyProvider = "openrouter";
      } else if (apiKey.startsWith("sk-")) {
        keyProvider = "openai";
      }

      aiConfig = {
        provider,
        keyProvider,
        apiKey,
        model: $("aiModelInput").value.trim() || MODEL_DEFAULTS[keyProvider] || "gemini-2.5-flash",
        customEndpoint: $("aiCustomEndpoint").value.trim(),
        enforceQuoteRule: $("chkEnforceQuoteRule").checked,
        syncRoomKey: $("inputSyncRoomKey").value.trim()
      };
      STORAGE.saveAiConfig(aiConfig);
      updateAiStatusBadge();
      closeModal("modalAiConfig");
      showToast(`Configuración guardada (${getEffectiveEngineLabel()}).`);
    });

    $("btnSyncPush").addEventListener("click", () => syncCloud("push"));
    $("btnSyncPull").addEventListener("click", () => syncCloud("pull"));
    $("btnExportBackup").addEventListener("click", exportJsonBackup);
    $("inputImportBackup").addEventListener("change", (e) => {
      if (e.target.files?.[0]) importJsonBackup(e.target.files[0]);
      e.target.value = "";
    });

    // Modal Matriz Maestra
    $("btnSaveMatrix").addEventListener("click", () => {
      appState.matrix = {
        ...appState.matrix,
        advisorName: $("mxAdvisorName").value.trim() || "Jean Carlos",
        officeAddress: $("mxOfficeAddress").value.trim() || DATA.DEFAULT_MATRIX.officeAddress,
        shalomHighlight: $("mxShalomHighlight").value.trim() || DATA.DEFAULT_MATRIX.shalomHighlight,
        masterRules: $("mxMasterRules").value.trim() || DATA.DEFAULT_MATRIX.masterRules
      };
      persist();
      renderActiveHeaderAndInspector();
      closeModal("modalMatrix");
      showToast("Matriz Maestra actualizada.");
    });

    $("btnResetMatrix").addEventListener("click", () => {
      appState.matrix = { ...DATA.DEFAULT_MATRIX };
      persist();
      openMatrixModal();
      showToast("Matriz oficial restaurada.");
    });

    // Modal Portafolio
    $("inputPortfolioSearch").addEventListener("input", (e) => renderPortfolioGrid(e.target.value));
    $("portfolioGrid").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-assign-project]");
      if (!btn) return;
      const client = getActiveClient();
      if (!client) {
        showToast("Crea o selecciona un cliente primero.");
        return;
      }
      client.projectId = btn.dataset.assignProject;
      client.updatedAt = new Date().toISOString();
      persist();
      renderAll();
      closeModal("modalPortfolio");
      showToast(`Proyecto ${DATA.getProjectById(client.projectId).name} asignado al cliente.`);
    });
  }

  /* ==================== INIT ==================== */

  async function init() {
    appState = await STORAGE.loadState();
    bindEvents();
    updateClockStrip();
    setInterval(updateClockStrip, 30000);
    renderAll();
    probeCloudflareHealth();
  }

  document.addEventListener("DOMContentLoaded", init);
})();
