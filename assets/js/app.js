/* Controlador Móvil Estilo WhatsApp · Asistente Maruz S.A.S.
 * - Lista de chats nombrada por número de celular, urgentes (naranja->rojo) arriba y resto por última actividad
 * - Botón (+) buscador + creador de celular (si existe abre chat, si no lo crea)
 * - Chat a pantalla completa con gestos Android (swipe back + botón atrás History API)
 * - Menú al mantener oprimido (long-press) para cambiar etapa, agendar cita o eliminar
 * - CRM Gantt en tiempo real + control de velocidad cita->visita + prontos de cierre
 * - Notificaciones interactivas conversacionales con campanita, puntito rojo y sonido Web Audio
 */

(() => {
  const DATA = window.MARUZ_DATA;
  const ALERTS = window.MARUZ_ALERTS;
  const STORAGE = window.MARUZ_STORAGE;
  const ENGINE = window.MARUZ_ENGINE;

  const TAB_ORDER = ["chats", "gantt", "notifs"];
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

  let activeTab = "chats";
  let openChatClientId = null;
  let longPressClientId = null;
  let chatFilter = "all";
  let chatSearch = "";
  let ganttFilter = "all";
  let stagedImageDataUrl = null;
  let isGenerating = false;
  let toastTimer = null;

  // Registro de pestaña activa dentro de cada burbuja de respuesta (msgId -> 'opt1'|'opt2'|'rem'|'graf')
  const bubbleTabState = {};
  // Registro de notificaciones ya sonadas para disparar campanita cuando aparece una nueva
  const seenNotifIds = new Set();
  let initialNotifHydrated = false;

  const $ = (id) => document.getElementById(id);

  function showToast(msg) {
    const el = $("toast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), 2500);
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function renderWhatsAppHtml(rawText) {
    return String(rawText || "")
      .split("\n")
      .map((line) => {
        const trimmed = line.trim();
        if (!trimmed) return '<div style="height:5px"></div>';
        const isQuote = trimmed.startsWith("> ");
        const body = isQuote ? trimmed.slice(2) : trimmed;
        const formatted = escapeHtml(body).replace(/\*([^*]+)\*/g, "<strong>$1</strong>");
        if (isQuote) {
          return `<span class="wa-quote-block"><span class="wa-quote-sign">&gt;</span>${formatted}</span>`;
        }
        return `<p>${formatted}</p>`;
      })
      .join("");
  }

  function formatWaListTime(iso) {
    if (!iso) return "";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "";
    const todayStr = ALERTS.getBogotaNowParts(new Date()).dateStr;
    const msgStr = ALERTS.getBogotaNowParts(d).dateStr;
    if (todayStr === msgStr) {
      return new Intl.DateTimeFormat("es-CO", {
        timeZone: "America/Bogota",
        hour: "numeric",
        minute: "2-digit",
        hour12: true
      }).format(d);
    }
    return new Intl.DateTimeFormat("es-CO", {
      timeZone: "America/Bogota",
      day: "numeric",
      month: "short"
    }).format(d);
  }

  function getClientById(id) {
    return (appState?.clients || []).find((c) => c.id === id) || null;
  }

  function getStageObj(stageId) {
    return DATA.STAGES.find((s) => s.id === stageId) || DATA.STAGES[0];
  }

  function persist() {
    STORAGE.saveState(appState);
  }

  /* ==================== RELOJ Y CLOUDFLARE HEALTH ==================== */

  function updateTopbarClock() {
    const sched = ENGINE.getYopalSchedule();
    $("topbarClockSub").textContent = `Yopal · ${sched.timeDisplay} · Urgente: ${sched.urgentSingle}`;
  }

  async function probeCloudflareHealth() {
    if (window.location.hostname.endsWith("github.io") || window.location.protocol === "file:") {
      cloudHealth = { ok: false, ai: false, kv: false };
      updateAiPill();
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
    updateAiPill();
  }

  function getEffectiveEngineLabel() {
    const p = aiConfig.provider || "auto";
    if (p === "auto") {
      if (aiConfig.apiKey) return `${(aiConfig.keyProvider || "gemini").toUpperCase()} API`;
      if (cloudHealth.ai) return "Cloudflare AI";
      return "Motor Maruz";
    }
    if (p === "native") return "Motor Maruz";
    if (p === "cloudflare") return cloudHealth.ai ? "Cloudflare AI" : "CF AI";
    return aiConfig.apiKey ? `${p.toUpperCase()} API` : "Sin API Key";
  }

  function updateAiPill() {
    $("aiPillText").textContent = getEffectiveEngineLabel();
    const live = Boolean(aiConfig.apiKey) || cloudHealth.ai;
    $("btnOpenAiQuick").classList.toggle("is-live", live);
  }

  /* ==================== EVALUACIÓN GLOBAL DE URGENCIAS Y NOTIFICACIONES ==================== */

  function evaluateAllClients() {
    const now = new Date();
    const map = new Map();
    const notifications = [];

    for (const client of appState.clients) {
      const ev = ALERTS.evaluateClient(client, now);
      map.set(client.id, ev);
      if (ev.notification) notifications.push(ev.notification);
    }

    notifications.sort((a, b) => (b.severity === "critical" ? 1 : 0) - (a.severity === "critical" ? 1 : 0));

    // Sonido cuando entra una notificación nueva después de la carga inicial
    let hasBrandNew = false;
    for (const n of notifications) {
      if (!seenNotifIds.has(n.id)) {
        seenNotifIds.add(n.id);
        if (initialNotifHydrated) hasBrandNew = true;
      }
    }
    initialNotifHydrated = true;

    if (hasBrandNew && appState.soundEnabled) {
      ALERTS.playChime();
    }

    return { map, notifications };
  }

  /* ==================== NAVEGACIÓN DE PESTAÑAS + HISTORY API ANDROID ==================== */

  function switchTab(tabName) {
    if (!TAB_ORDER.includes(tabName)) return;
    activeTab = tabName;

    document.querySelectorAll(".wa-tab-pane").forEach((pane) => {
      pane.classList.toggle("active", pane.dataset.tab === tabName);
    });
    document.querySelectorAll(".nav-tab").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.nav === tabName);
    });

    const titles = {
      chats: "Asistente Maruz",
      gantt: "CRM Gantt · Embudo",
      notifs: "Notificaciones"
    };
    $("topbarTitle").textContent = titles[tabName] || "Asistente Maruz";
    $("btnFabAdd").classList.toggle("hidden", tabName !== "chats" || Boolean(openChatClientId));

    if (tabName === "gantt") renderGanttView();
    if (tabName === "notifs") renderNotificationsView();
  }

  function openSheet(sheetId) {
    $(sheetId).classList.add("open");
    try {
      history.pushState({ view: "sheet", sheetId }, "");
    } catch {
      // ignore
    }
  }

  function closeSheet(sheetId, fromPop = false) {
    const el = $(sheetId);
    if (!el || !el.classList.contains("open")) return;
    el.classList.remove("open");
    if (!fromPop && history.state?.view === "sheet" && history.state?.sheetId === sheetId) {
      // Mantiene historial limpio sin forzar salida
    }
  }

  function closeAllSheets() {
    document.querySelectorAll(".sheet-backdrop.open").forEach((el) => el.classList.remove("open"));
    $("lightboxWrap").classList.remove("open");
  }

  function openClientChat(clientId, pushHistory = true) {
    const client = getClientById(clientId);
    if (!client) return;
    openChatClientId = client.id;
    appState.activeClientId = client.id;
    closeAllSheets();
    renderChatView();
    $("chatView").classList.add("open");
    $("chatView").setAttribute("aria-hidden", "false");
    $("btnFabAdd").classList.add("hidden");
    if (pushHistory) {
      try {
        history.pushState({ view: "chat", clientId: client.id }, "");
      } catch {
        // ignore
      }
    }
  }

  function closeClientChat() {
    if (!openChatClientId) return;
    openChatClientId = null;
    $("chatView").style.transform = "";
    $("chatView").classList.remove("open", "swiping");
    $("chatView").setAttribute("aria-hidden", "true");
    $("btnFabAdd").classList.toggle("hidden", activeTab !== "chats");
    renderAllMainViews();
  }

  /* ==================== TAB 1: RENDER LISTA DE CHATS (WHATSAPP) ==================== */

  function renderChatsList(evalData) {
    const { map } = evalData;
    const container = $("chatsListContainer");
    const q = chatSearch.trim().toLowerCase();

    const filtered = appState.clients.filter((c) => {
      const ev = map.get(c.id);
      if (chatFilter === "urgentes" && ev.level === "normal") return false;
      if (["cita_programada", "visita_terreno", "pronto_cierre"].includes(chatFilter) && c.stage !== chatFilter) {
        return false;
      }
      if (!q) return true;
      const proj = DATA.getProjectById(c.projectId);
      return (
        (c.phone || "").includes(q.replace(/\s+/g, "")) ||
        (c.name || "").toLowerCase().includes(q) ||
        (proj?.name || "").toLowerCase().includes(q)
      );
    });

    // Regla exacta solicitada:
    // 1) Urgentes (rojo primero, luego naranja) SIEMPRE arriba
    // 2) El resto organizado por último mensaje / respuesta arriba (como WhatsApp)
    const urgentClients = filtered
      .filter((c) => map.get(c.id).level !== "normal")
      .sort((a, b) => {
        const ea = map.get(a.id);
        const eb = map.get(b.id);
        if (eb.score !== ea.score) return eb.score - ea.score;
        return new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0);
      });

    const regularClients = filtered
      .filter((c) => map.get(c.id).level === "normal")
      .sort((a, b) => new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0));

    if (!filtered.length) {
      container.innerHTML = `<div class="empty-state">
        <strong>No hay chats en este filtro</strong>
        Toca el botón verde <b>+</b> para buscar un número de celular o iniciar un cliente nuevo.
      </div>`;
      return;
    }

    const renderRow = (c) => {
      const ev = map.get(c.id);
      const proj = DATA.getProjectById(c.projectId);
      const stage = getStageObj(c.stage);
      const lastMsg = (c.messages || [])[c.messages.length - 1];
      let preview = c.notes || `Chat listo · ${proj.name}`;
      if (lastMsg) {
        if (lastMsg.role === "assistant") {
          const chosen = lastMsg.usedOption === 2 ? lastMsg.option2 : lastMsg.option1;
          preview = `✓ Tú: ${String(chosen || "").replace(/^>\s*/gm, "").replace(/\*/g, "").slice(0, 72)}`;
        } else if (lastMsg.role === "feedback") {
          preview = `🧠 Nota: ${lastMsg.text}`;
        } else {
          preview = lastMsg.text || "📷 Captura de pantalla";
        }
      }

      const initials = (c.phone || "00").slice(-2);
      const urgencyBadgeHtml = ev.badge
        ? `<span class="mini-tag ${ev.level === "critical" ? "is-red" : "is-orange"}">${ev.level === "critical" ? "🔴" : "🟠"} ${escapeHtml(ev.badge)}</span>`
        : "";
      const apptText = c.appointmentDate
        ? `<span class="mini-tag">📅 ${escapeHtml(ALERTS.formatShortDateEs(c.appointmentDate))}${c.appointmentSlot ? " · " + escapeHtml(c.appointmentSlot) : ""}</span>`
        : "";

      return `<div class="chat-row ${ev.colorClass}" data-client-id="${escapeHtml(c.id)}" role="listitem">
        <div class="chat-avatar">
          <span>${escapeHtml(initials)}</span>
          <span class="avatar-stage-dot" style="background:${stage.color}" title="${escapeHtml(stage.label)}"></span>
        </div>
        <div class="chat-row-body">
          <div class="chat-row-top">
            <span class="chat-phone-title">${escapeHtml(STORAGE.formatPhoneDisplay(c.phone))}</span>
            <span class="chat-time">${escapeHtml(formatWaListTime(c.updatedAt))}</span>
          </div>
          <div class="chat-preview-line">${c.name ? `<strong>${escapeHtml(c.name)}</strong> · ` : ""}${escapeHtml(preview)}</div>
          <div class="chat-tags-row">
            ${urgencyBadgeHtml}
            <span class="mini-tag is-proj">${escapeHtml(proj.name)}</span>
            <span class="mini-tag">${escapeHtml(stage.short)}</span>
            ${!ev.badge ? apptText : ""}
          </div>
        </div>
        <button class="chat-more-btn" data-open-lp="${escapeHtml(c.id)}" type="button" aria-label="Opciones del chat">⋮</button>
      </div>`;
    };

    let html = "";
    if (urgentClients.length) {
      html += `<div class="chats-section-label is-urgent">⚠️ Atención urgente / Seguimiento prioritario (${urgentClients.length})</div>`;
      html += urgentClients.map(renderRow).join("");
    }
    if (regularClients.length) {
      if (urgentClients.length) {
        html += `<div class="chats-section-label">💬 Recientes (${regularClients.length})</div>`;
      }
      html += regularClients.map(renderRow).join("");
    }

    container.innerHTML = html;
  }

  /* ==================== TAB 2: CRM GANTT EN TIEMPO REAL ==================== */

  function renderGanttView(evalData = null) {
    const { map } = evalData || evaluateAllClients();
    const now = new Date();
    const bogota = ALERTS.getBogotaNowParts(now);
    const todayStr = bogota.dateStr;

    // 8 días: -2, -1, 0 (HOY), +1, +2, +3, +4, +5
    const dayOffsets = [-2, -1, 0, 1, 2, 3, 4, 5];
    const days = dayOffsets.map((off) => {
      const ds = ALERTS.addDaysDateStr(todayStr, off);
      return {
        offset: off,
        dateStr: ds,
        label: off === 0 ? "HOY" : off === 1 ? "Mañana" : off === -1 ? "Ayer" : ALERTS.formatShortDateEs(ds),
        startMs: Date.parse(`${ds}T00:00:00-05:00`),
        endMs: Date.parse(`${ds}T23:59:59-05:00`)
      };
    });

    const windowStart = days[0].startMs;
    const windowEnd = days[days.length - 1].endMs;
    const windowSpan = windowEnd - windowStart;
    const nowPct = Math.max(0, Math.min(100, ((now.getTime() - windowStart) / windowSpan) * 100));

    // KPIs de velocidad y embudo
    const citasCount = appState.clients.filter((c) => c.stage === "cita_programada").length;
    const terrenoCount = appState.clients.filter((c) => c.stage === "visita_terreno").length;
    const prontoCount = appState.clients.filter((c) => c.stage === "pronto_cierre").length;

    // Velocidad promedio cita -> visita (en horas)
    const speedSamples = appState.clients
      .filter((c) => c.scheduledAt && c.visitedAt)
      .map((c) => Math.max(1, (Date.parse(c.visitedAt) - Date.parse(c.scheduledAt)) / 3600000));
    const avgSpeedTxt = speedSamples.length
      ? `${Math.round(speedSamples.reduce((a, b) => a + b, 0) / speedSamples.length)}h`
      : "<24h";

    $("ganttKpis").innerHTML = `
      <div class="gkpi is-orange"><strong>${citasCount}</strong><span>Citas prog.</span></div>
      <div class="gkpi"><strong>${terrenoCount}</strong><span>En terreno</span></div>
      <div class="gkpi is-green"><strong>${prontoCount}</strong><span>Pronto cierre</span></div>
      <div class="gkpi"><strong>${avgSpeedTxt}</strong><span>Vel. cita→visita</span></div>
    `;

    const list = appState.clients
      .filter((c) => (ganttFilter === "all" ? true : c.stage === ganttFilter))
      .sort((a, b) => {
        const ea = map.get(a.id);
        const eb = map.get(b.id);
        if (eb.score !== ea.score) return eb.score - ea.score;
        return getStageObj(a.stage).ganttOrder - getStageObj(b.stage).ganttOrder;
      });

    const headHtml = `<div class="gantt-days-head">
      <div class="gantt-head-cell sticky-col">Cliente (ID)</div>
      ${days
        .map(
          (d) =>
            `<div class="gantt-head-cell ${d.offset === 0 ? "is-today" : ""}">${escapeHtml(d.label)}</div>`
        )
        .join("")}
    </div>`;

    const rowsHtml = list.length
      ? list
          .map((c) => {
            const ev = map.get(c.id);
            const stage = getStageObj(c.stage);
            const proj = DATA.getProjectById(c.projectId);

            const startMs = Date.parse(c.createdAt || now.toISOString()) || now.getTime();
            const apptMs = ALERTS.getAppointmentTimestamp(c);
            let barStartMs = Math.max(windowStart, Math.min(windowEnd - 12 * 3600000, startMs));
            let barEndMs = apptMs ? Math.max(barStartMs + 16 * 3600000, apptMs + 6 * 3600000) : Math.max(barStartMs + 22 * 3600000, now.getTime() + 18 * 3600000);
            if (c.stage === "pronto_cierre" || c.stage === "visita_terreno") {
              barEndMs = Math.max(barEndMs, now.getTime() + 36 * 3600000);
            }
            barEndMs = Math.min(windowEnd, barEndMs);

            const leftPct = Math.max(1, ((barStartMs - windowStart) / windowSpan) * 100);
            const widthPct = Math.max(14, ((barEndMs - barStartMs) / windowSpan) * 100);
            const barColor = ev.level === "critical" ? "#dc2626" : ev.level === "urgent" ? "#ea580c" : stage.color;

            let apptMarkerHtml = "";
            if (apptMs && apptMs >= windowStart && apptMs <= windowEnd) {
              const apptPct = ((apptMs - windowStart) / windowSpan) * 100;
              apptMarkerHtml = `<span class="gantt-appt-marker" style="left:${apptPct.toFixed(1)}%;" title="Cita: ${escapeHtml(c.appointmentDate)} ${escapeHtml(c.appointmentSlot || "")}"></span>`;
            }

            const barLabel = ev.badge || `${stage.short}${c.appointmentSlot ? " · " + c.appointmentSlot : ""}`;

            return `<div class="gantt-row ${ev.colorClass}" data-gantt-client="${escapeHtml(c.id)}">
              <div class="gantt-client-cell">
                <span class="gantt-phone">${escapeHtml(STORAGE.formatPhoneDisplay(c.phone))}</span>
                <span class="gantt-sub">${escapeHtml(proj.name)} · ${escapeHtml(stage.short)}</span>
              </div>
              <div class="gantt-track">
                ${days.map((d) => `<div class="gantt-grid-col ${d.offset === 0 ? "is-today" : ""}"></div>`).join("")}
                <div class="gantt-now-line" style="left:${nowPct.toFixed(1)}%;"></div>
                <div class="gantt-bar" style="left:${leftPct.toFixed(1)}%;width:${Math.min(100 - leftPct, widthPct).toFixed(1)}%;background:${barColor};">
                  ${escapeHtml(barLabel)}
                </div>
                ${apptMarkerHtml}
              </div>
            </div>`;
          })
          .join("")
      : `<div class="empty-state"><strong>Sin clientes en esta etapa</strong></div>`;

    $("ganttTable").innerHTML = headHtml + rowsHtml;

    // Lista prioritaria de Prontos de Cierre (ya fueron a terreno)
    const hotClosers = appState.clients.filter((c) => c.stage === "pronto_cierre" || c.stage === "visita_terreno");
    $("hotClosersList").innerHTML = hotClosers.length
      ? hotClosers
          .map((c) => {
            const proj = DATA.getProjectById(c.projectId);
            const stage = getStageObj(c.stage);
            return `<div class="match-item" data-open-hot="${escapeHtml(c.id)}">
              <div>
                <strong style="font-family:var(--font-mono);">${escapeHtml(STORAGE.formatPhoneDisplay(c.phone))}</strong>
                <div class="hint">${c.name ? escapeHtml(c.name) + " · " : ""}${escapeHtml(proj.name)} · ${escapeHtml(stage.label)}</div>
              </div>
              <span class="mini-tag is-proj">Abrir chat ›</span>
            </div>`;
          })
          .join("")
      : `<div class="status-box">Cuando un cliente visite terreno, muévelo a <strong>Visita a terreno</strong> o <strong>Pronto de cierre</strong> para hacerle marcación estrecha aquí.</div>`;
  }

  /* ==================== TAB 3: NOTIFICACIONES INTERACTIVAS ==================== */

  function renderNotificationsView(evalData = null) {
    const { notifications } = evalData || evaluateAllClients();
    $("btnToggleSound").textContent = appState.soundEnabled ? "🔊 Sonido ON" : "🔇 Silencio";

    const listEl = $("notifList");
    if (!notifications.length) {
      listEl.innerHTML = `<div class="empty-state">
        <strong>🎉 Todo al día, Jean Carlos</strong>
        No hay citas sin confirmar ni clientes atrasados en este momento. Cuando se acerque una cita o haya un seguimiento urgente, sonará la campanita aquí.
      </div>`;
      return;
    }

    listEl.innerHTML = notifications
      .map((n) => {
        const actionsHtml = n.quickActions
          .map(
            (a) =>
              `<button class="notif-action-btn" type="button" data-notif-action="${escapeHtml(a.id)}" data-client-id="${escapeHtml(n.clientId)}" data-next-stage="${escapeHtml(a.nextStage || "")}" data-snooze="${a.snoozeHours || 0}" data-note="${escapeHtml(a.note || "")}" data-open-chat="${a.openChat ? "1" : ""}" data-open-rem="${a.openReminder ? "1" : ""}" data-open-sched="${a.openSchedule ? "1" : ""}">${escapeHtml(a.label)}</button>`
          )
          .join("");

        return `<article class="notif-card ${n.severity === "critical" ? "is-critical" : ""}">
          <div class="notif-card-head">
            <span class="notif-tag">${n.severity === "critical" ? "🔴" : "🟠"} ${escapeHtml(n.tag)}</span>
            <button class="btn" type="button" data-open-notif-chat="${escapeHtml(n.clientId)}" style="padding:4px 9px;font-size:0.72rem;">Abrir chat ›</button>
          </div>
          <div class="notif-question">${escapeHtml(n.question)}</div>
          <div class="notif-quick-btns">${actionsHtml}</div>
          <form class="notif-reply-form" data-notif-reply-form="${escapeHtml(n.clientId)}">
            <input type="text" placeholder="Responde rápido (ej: ya vino, confirmó 4pm, separó)..." />
            <button type="submit">Registrar</button>
          </form>
        </article>`;
      })
      .join("");
  }

  function updateBottomBadges(evalData) {
    const { map, notifications } = evalData;
    const urgentChats = appState.clients.filter((c) => map.get(c.id).level !== "normal").length;
    const citasYProntos = appState.clients.filter((c) => ["cita_programada", "visita_terreno", "pronto_cierre"].includes(c.stage)).length;

    const bChats = $("badgeChatsCount");
    bChats.style.display = urgentChats > 0 ? "inline-flex" : "none";
    bChats.textContent = String(urgentChats);
    bChats.classList.toggle("nav-badge-red", urgentChats > 0);

    const bGantt = $("badgeGanttCount");
    bGantt.style.display = citasYProntos > 0 ? "inline-flex" : "none";
    bGantt.textContent = String(citasYProntos);

    const bNotif = $("badgeNotifCount");
    bNotif.style.display = notifications.length > 0 ? "inline-flex" : "none";
    bNotif.textContent = String(notifications.length);
  }

  function renderAllMainViews() {
    const evalData = evaluateAllClients();
    updateBottomBadges(evalData);
    renderChatsList(evalData);
    if (activeTab === "gantt") renderGanttView(evalData);
    if (activeTab === "notifs") renderNotificationsView(evalData);
    updateAiPill();
  }

  /* ==================== VISTA CHAT PANTALLA COMPLETA ==================== */

  function renderChatView() {
    const client = getClientById(openChatClientId);
    if (!client) return;

    const proj = DATA.getProjectById(client.projectId);
    const stage = getStageObj(client.stage);
    const ev = ALERTS.evaluateClient(client, new Date());

    $("chatHeaderAvatar").textContent = (client.phone || "00").slice(-2);
    $("chatHeaderPhone").textContent = STORAGE.formatPhoneDisplay(client.phone);
    $("chatHeaderSub").textContent = `${client.name ? client.name + " · " : ""}${proj.name} · ${stage.short}`;
    $("btnChatOpenWa").href = STORAGE.buildWhatsAppUrl(client.phone);

    // Strip contextual clickeable
    const apptLabel = client.appointmentDate
      ? `${ALERTS.formatShortDateEs(client.appointmentDate)}${client.appointmentSlot ? " " + client.appointmentSlot : ""}`
      : "Programar cita";
    const transportMap = {
      empresa: "🚗 Vehículo empresa",
      propio: "🚙 Vehículo propio",
      oficina: "🏢 Oficina",
      llamada: "📞 Llamada",
      por_definir: "🚗 Transporte"
    };

    $("chatContextStrip").innerHTML = `
      <button class="ctx-chip" data-open-cinfo="1" type="button">🏡 ${escapeHtml(proj.name)}</button>
      <button class="ctx-chip ${ev.level === "critical" ? "is-red" : ev.level === "urgent" ? "is-orange" : ""}" data-open-cinfo="1" type="button">● ${escapeHtml(stage.short)}</button>
      <button class="ctx-chip ${ev.level === "critical" ? "is-red" : ""}" data-open-cinfo="1" type="button">📅 ${escapeHtml(apptLabel)}</button>
      <button class="ctx-chip" data-open-cinfo="1" type="button">${transportMap[client.transport || "por_definir"]}</button>
    `;

    const msgContainer = $("chatMessages");
    const msgs = client.messages || [];

    if (!msgs.length) {
      msgContainer.innerHTML = `<div class="chat-system-pill">
        🔒 Memoria iniciada para <strong>${escapeHtml(STORAGE.formatPhoneDisplay(client.phone))}</strong> (${escapeHtml(proj.name)}).<br/>
        Escribe abajo lo que habló el cliente o sube una captura de pantalla para generar tus respuestas listas para copiar.
      </div>`;
      return;
    }

    msgContainer.innerHTML = msgs
      .map((m) => {
        if (m.role === "client" || m.role === "feedback") {
          const isFb = m.role === "feedback";
          return `<article class="bubble-out ${isFb ? "is-feedback" : ""}">
            <div class="bubble-label">
              <span>${isFb ? "🧠 Registro de avance" : "📩 Cliente / Encaje"}</span>
              <span>${escapeHtml(formatWaListTime(m.createdAt))}</span>
            </div>
            ${m.text ? `<div class="bubble-text">${escapeHtml(m.text)}</div>` : ""}
            ${m.imageDataUrl ? `<img class="bubble-img" src="${m.imageDataUrl}" data-lightbox="${m.imageDataUrl}" alt="Captura de chat" />` : m.hadImage ? `<div class="hint">[Captura previa]</div>` : ""}
          </article>`;
        }

        // Burbuja del Asistente (pestañas compactas móviles: Opción 1 | Opción 2 | Recordación | Gráficos)
        const activeBTab = bubbleTabState[m.id] || (m.mode === "reminder" ? "rem" : "opt1");
        let bodyHtml = "";
        let copyText = m.option1 || "";
        let copyLabel = "📋 Copiar Opción 1";
        let copyOptNum = 1;

        if (activeBTab === "opt1") {
          copyText = m.option1 || "";
          copyLabel = "📋 Copiar Opción 1";
          copyOptNum = 1;
          const q = ENGINE.analyzeQuoteRule(copyText);
          bodyHtml = `<div class="bubble-tech-meta">
              <span class="tech-pill">${escapeHtml(m.closingTechnique1 || "Cierre")}</span>
              <span class="hint">${escapeHtml(m.engineUsed || "Asistente")}${q.longLines ? ` · &gt; ${q.quotedLongLines}/${q.longLines}` : ""}</span>
            </div>
            <div class="wa-copy-render">${renderWhatsAppHtml(copyText)}</div>`;
        } else if (activeBTab === "opt2") {
          copyText = m.option2 || "";
          copyLabel = "📋 Copiar Opción 2";
          copyOptNum = 2;
          const q = ENGINE.analyzeQuoteRule(copyText);
          bodyHtml = `<div class="bubble-tech-meta">
              <span class="tech-pill">${escapeHtml(m.closingTechnique2 || "Cierre alternativo")}</span>
              <span class="hint">${escapeHtml(m.engineUsed || "Asistente")}${q.longLines ? ` · &gt; ${q.quotedLongLines}/${q.longLines}` : ""}</span>
            </div>
            <div class="wa-copy-render">${renderWhatsAppHtml(copyText)}</div>`;
        } else if (activeBTab === "rem") {
          copyText = m.reminder || "";
          copyLabel = "📋 Copiar Recordación";
          copyOptNum = 0;
          bodyHtml = `<div class="bubble-tech-meta">
              <span class="tech-pill">🔔 Recordación de cita + compromiso</span>
            </div>
            <div class="wa-copy-render">${renderWhatsAppHtml(copyText)}</div>`;
        } else {
          copyText = m.option1 || "";
          copyLabel = "📋 Copiar Opción 1";
          copyOptNum = 1;
          const recs = (m.graphicRecommendations || []).map((r) => `<li>${escapeHtml(r)}</li>`).join("");
          const links = [];
          if (proj.media?.planoPdf) links.push(`<a class="resource-chip" href="${escapeHtml(proj.media.planoPdf)}" target="_blank" rel="noopener">📐 Plano PDF</a>`);
          if (proj.media?.fotosAereas?.[0]) links.push(`<a class="resource-chip" href="${escapeHtml(proj.media.fotosAereas[0])}" target="_blank" rel="noopener">🚁 Foto aérea</a>`);
          if (proj.media?.vista360?.[0]?.startsWith("http")) links.push(`<a class="resource-chip" href="${escapeHtml(proj.media.vista360[0])}" target="_blank" rel="noopener">🌐 360°</a>`);
          if (proj.mapsUrl) links.push(`<a class="resource-chip" href="${escapeHtml(proj.mapsUrl)}" target="_blank" rel="noopener">📍 GPS</a>`);
          links.push(`<a class="resource-chip" href="${escapeHtml(DATA.GROKME_BASE)}" target="_blank" rel="noopener">🎓 grok.me</a>`);

          bodyHtml = `<ul style="margin:0 0 8px;padding-left:18px;font-size:0.8rem;color:var(--ink-soft);">${recs}</ul>
            <div class="status-box ok" style="margin-bottom:8px;font-size:0.76rem;"><strong>📌 capacitacion.grok.me:</strong> ${escapeHtml(m.grokmeTips || "")}</div>
            ${m.tacticalNote ? `<div class="hint" style="margin-bottom:8px;"><strong>🎯 Nota:</strong> ${escapeHtml(m.tacticalNote)}</div>` : ""}
            <div class="resource-chips">${links.join("")}</div>`;
        }

        const waDirectHref = STORAGE.buildWhatsAppUrl(client.phone, copyText);
        const outcomes = [
          { id: "respondio", label: "Respondió" },
          { id: "agendo", label: "Agendó cita" },
          { id: "asistio", label: "Fue a terreno" },
          { id: "cerro", label: "Cerró 🏆" },
          { id: "objecion", label: "Objeción" }
        ];

        return `<article class="bubble-in" data-msg-id="${escapeHtml(m.id)}">
          ${m.fallbackWarning ? `<div style="background:#fef3c7;color:#92400e;font-size:0.73rem;padding:6px 10px;">⚠️ ${escapeHtml(m.fallbackWarning)}</div>` : ""}
          <div class="bubble-in-tabs">
            <button class="btab ${activeBTab === "opt1" ? "active" : ""}" data-btab="opt1" data-msg-id="${escapeHtml(m.id)}" type="button">Opción 1${m.usedOption === 1 ? " ✓" : ""}</button>
            <button class="btab ${activeBTab === "opt2" ? "active" : ""}" data-btab="opt2" data-msg-id="${escapeHtml(m.id)}" type="button">Opción 2${m.usedOption === 2 ? " ✓" : ""}</button>
            <button class="btab ${activeBTab === "rem" ? "active" : ""}" data-btab="rem" data-msg-id="${escapeHtml(m.id)}" type="button">🔔 Recordación</button>
            <button class="btab ${activeBTab === "graf" ? "active" : ""}" data-btab="graf" data-msg-id="${escapeHtml(m.id)}" type="button">🎨 Gráficos</button>
          </div>
          <div class="bubble-in-body">${bodyHtml}</div>
          <div class="bubble-copy-bar">
            <button class="btn-copy-main" data-copy-msg="${escapeHtml(m.id)}" data-copy-opt="${copyOptNum}" type="button">${copyLabel}</button>
            <a class="btn-wa-send" href="${escapeHtml(waDirectHref)}" target="_blank" rel="noopener">WA ↗</a>
          </div>
          <div class="bubble-outcomes">
            ${outcomes
              .map(
                (o) =>
                  `<button class="out-pill ${m.outcome === o.id ? "active" : ""}" data-set-outcome="${o.id}" data-msg-id="${escapeHtml(m.id)}" type="button">${o.label}</button>`
              )
              .join("")}
          </div>
        </article>`;
      })
      .join("");

    msgContainer.scrollTop = msgContainer.scrollHeight;
  }

  /* ==================== GENERACIÓN DE RESPUESTA DENTRO DEL CHAT ==================== */

  async function sendInActiveChat(overrideText = null, mode = "client") {
    if (isGenerating) return;
    const client = getClientById(openChatClientId);
    if (!client) return;

    const inputEl = $("inputChatComposer");
    const rawText = overrideText !== null ? overrideText : inputEl.value.trim();

    if (!rawText && !stagedImageDataUrl && mode !== "reminder") {
      showToast("Escribe lo que habló el cliente o adjunta una captura.");
      inputEl.focus();
      return;
    }

    if (rawText) {
      const detected = DATA.detectProjectFromText(rawText, client.projectId);
      if (detected && detected.id !== client.projectId) {
        const lower = rawText.toLowerCase();
        if (lower.includes(detected.name.toLowerCase()) || lower.includes(detected.id)) {
          client.projectId = detected.id;
        }
      }
    }

    const imgCopy = stagedImageDataUrl;
    const nowIso = new Date().toISOString();

    if (mode !== "reminder" || rawText || imgCopy) {
      client.messages.push({
        id: `msg_${Date.now()}_u`,
        role: mode === "feedback" ? "feedback" : "client",
        text: rawText || (mode === "reminder" ? "Generar recordación de cita." : ""),
        imageDataUrl: imgCopy || null,
        createdAt: nowIso
      });
    }

    inputEl.value = "";
    inputEl.style.height = "auto";
    clearStagedImage();
    client.updatedAt = nowIso;
    persist();
    renderChatView();

    isGenerating = true;
    $("btnChatSend").disabled = true;
    $("btnChatSend").textContent = "…";

    try {
      const proj = DATA.getProjectById(client.projectId);
      const res = await ENGINE.generate({
        client,
        project: proj,
        matrix: appState.matrix,
        aiConfig,
        userInput: rawText,
        mode,
        imageDataUrl: imgCopy,
        allClients: appState.clients,
        cloudflareAvailable: cloudHealth.ai
      });

      const msgId = `msg_${Date.now()}_a`;
      client.messages.push({
        id: msgId,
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
      });

      if (mode === "reminder") bubbleTabState[msgId] = "rem";
      if (res.suggestedStage === "cita_programada" && client.stage === "contacto") {
        client.stage = "cita_programada";
      }
      client.updatedAt = new Date().toISOString();
      persist();
      renderChatView();
      renderAllMainViews();
    } catch (err) {
      showToast(`Error: ${err.message}`);
    } finally {
      isGenerating = false;
      $("btnChatSend").disabled = false;
      $("btnChatSend").textContent = "➤";
    }
  }

  /* ==================== CAPTURAS DE PANTALLA ==================== */

  async function stageImage(file) {
    if (!file || !file.type.startsWith("image/")) return;
    try {
      stagedImageDataUrl = await STORAGE.compressImageFile(file);
      $("stagedImgPreview").src = stagedImageDataUrl;
      $("stagedImgStrip").style.display = "flex";
      showToast("Captura lista.");
    } catch {
      showToast("No se pudo leer la captura.");
    }
  }

  function clearStagedImage() {
    stagedImageDataUrl = null;
    $("stagedImgStrip").style.display = "none";
    $("stagedImgPreview").removeAttribute("src");
    $("inputChatScreenshot").value = "";
  }

  /* ==================== BUSCADOR / CREADOR (+) ==================== */

  function populateProjectSelect(el, selectedId = "shalom") {
    el.innerHTML = DATA.PROJECTS.map(
      (p) =>
        `<option value="${escapeHtml(p.id)}" ${p.id === selectedId ? "selected" : ""}>${p.featured ? "★ " : ""}${p.num} · ${escapeHtml(p.name)}</option>`
    ).join("");
  }

  function populateStageSelect(el, selectedId = "contacto") {
    el.innerHTML = DATA.STAGES.map(
      (s) => `<option value="${escapeHtml(s.id)}" ${s.id === selectedId ? "selected" : ""}>${escapeHtml(s.label)}</option>`
    ).join("");
  }

  function openAddOrFindSheet() {
    populateProjectSelect($("selectNewClientProject"), "shalom");
    $("inputPhoneFindOrCreate").value = "";
    $("inputNewClientName").value = "";
    $("inputNewClientMsg").value = "";
    updatePhoneMatches("");
    openSheet("sheetAddOrFind");
    setTimeout(() => $("inputPhoneFindOrCreate").focus(), 80);
  }

  function updatePhoneMatches(rawVal) {
    const norm = STORAGE.normalizePhoneId(rawVal);
    const matchesBox = $("phoneLiveMatches");
    const extraFields = $("newClientExtraFields");
    const submitBtn = $("btnSubmitPhone");

    if (!norm) {
      matchesBox.innerHTML = "";
      extraFields.style.display = "flex";
      submitBtn.textContent = "＋ Crear y abrir chat";
      return;
    }

    const exact = appState.clients.find((c) => c.id === norm);
    const partials = appState.clients.filter((c) => c.phone.includes(norm)).slice(0, 4);

    if (exact) {
      extraFields.style.display = "none";
      submitBtn.textContent = `💬 Abrir chat existente (${STORAGE.formatPhoneDisplay(exact.phone)})`;
    } else {
      extraFields.style.display = "flex";
      submitBtn.textContent = `＋ Crear chat ${STORAGE.formatPhoneDisplay(norm)}`;
    }

    matchesBox.innerHTML = partials
      .map((c) => {
        const proj = DATA.getProjectById(c.projectId);
        const st = getStageObj(c.stage);
        return `<button class="match-item" type="button" data-jump-client="${escapeHtml(c.id)}">
          <div>
            <strong style="font-family:var(--font-mono);">📱 ${escapeHtml(STORAGE.formatPhoneDisplay(c.phone))}</strong>
            <div class="hint">${c.name ? escapeHtml(c.name) + " · " : ""}${escapeHtml(proj.name)} · ${escapeHtml(st.short)}</div>
          </div>
          <span class="mini-tag is-proj">Abrir ›</span>
        </button>`;
      })
      .join("");
  }

  /* ==================== SHEET LONG-PRESS (CAMBIAR ETAPA / CITA / ELIMINAR) ==================== */

  function openLongPressSheet(clientId) {
    const client = getClientById(clientId);
    if (!client) return;
    longPressClientId = client.id;
    if (navigator.vibrate) navigator.vibrate(25);

    $("titleLongPress").textContent = `📱 ${STORAGE.formatPhoneDisplay(client.phone)}`;
    $("lpApptDate").value = client.appointmentDate || ALERTS.getBogotaNowParts(new Date()).dateStr;
    $("lpApptSlot").value = client.appointmentSlot || "4:00 p.m.";
    $("btnLpWhatsApp").href = STORAGE.buildWhatsAppUrl(client.phone);

    $("lpStageGrid").innerHTML = DATA.STAGES.map(
      (s) => `<button class="stage-pick-btn ${client.stage === s.id ? "active" : ""}" data-lp-stage="${escapeHtml(s.id)}" type="button">
        <span style="width:10px;height:10px;border-radius:50%;background:${s.color};flex-shrink:0;"></span>
        <span>${escapeHtml(s.label)}</span>
      </button>`
    ).join("");

    openSheet("sheetLongPress");
  }

  /* ==================== SHEET FICHA DEL CLIENTE ==================== */

  function openClientInfoSheet() {
    const client = getClientById(openChatClientId);
    if (!client) return;
    const proj = DATA.getProjectById(client.projectId);

    $("titleClientInfo").textContent = `📱 ${STORAGE.formatPhoneDisplay(client.phone)}`;
    $("ciName").value = client.name || "";
    populateProjectSelect($("ciProject"), client.projectId || "shalom");
    populateStageSelect($("ciStage"), client.stage || "contacto");
    $("ciTransport").value = client.transport || "por_definir";
    $("ciApptDate").value = client.appointmentDate || "";
    $("ciApptSlot").value = client.appointmentSlot || "";
    $("ciNotes").value = client.notes || "";

    const offersHtml = (proj.ofertas || [])
      .map((o) => `<div>• <strong>${escapeHtml(o.label)}:</strong> ${escapeHtml(o.resumen)}</div>`)
      .join("");
    $("ciProjectCard").innerHTML = `<strong>🏡 ${escapeHtml(proj.name)} (${escapeHtml(proj.vereda)})</strong>${offersHtml}`;

    const links = [];
    if (proj.media?.planoPdf) links.push(`<a class="resource-chip" href="${escapeHtml(proj.media.planoPdf)}" target="_blank" rel="noopener">📐 Plano PDF</a>`);
    if (proj.media?.fotosAereas?.[0]) links.push(`<a class="resource-chip" href="${escapeHtml(proj.media.fotosAereas[0])}" target="_blank" rel="noopener">🚁 Foto aérea</a>`);
    if (proj.media?.vista360?.[0]?.startsWith("http")) links.push(`<a class="resource-chip" href="${escapeHtml(proj.media.vista360[0])}" target="_blank" rel="noopener">🌐 Vista 360°</a>`);
    if (proj.mapsUrl) links.push(`<a class="resource-chip" href="${escapeHtml(proj.mapsUrl)}" target="_blank" rel="noopener">📍 Google Maps</a>`);
    links.push(`<a class="resource-chip" href="${escapeHtml(DATA.GROKME_BASE)}" target="_blank" rel="noopener">🎓 capacitacion.grok.me</a>`);
    links.push(`<a class="resource-chip" href="${escapeHtml(DATA.ATLAS_URL)}#proyecto=${escapeHtml(proj.id)}" target="_blank" rel="noopener">🗺️ Atlas Maruz</a>`);
    $("ciMediaLinks").innerHTML = links.join("");

    openSheet("sheetClientInfo");
  }

  /* ==================== SHEETS HERRAMIENTAS (IA, PORTAFOLIO, CIERRES, MATRIZ) ==================== */

  function openAiSheet() {
    $("aiProviderSelect").value = aiConfig.provider || "auto";
    $("aiApiKeyInput").value = aiConfig.apiKey || "";
    $("aiApiKeyInput").type = "password";
    $("btnToggleKeyVis").textContent = "Ver";
    $("aiModelInput").value = aiConfig.model || MODEL_DEFAULTS[aiConfig.provider] || "gemini-2.5-flash";
    $("aiCustomEndpoint").value = aiConfig.customEndpoint || "";
    $("chkEnforceQuoteRule").checked = aiConfig.enforceQuoteRule !== false;
    $("inputSyncRoomKey").value = aiConfig.syncRoomKey || "";
    $("customEndpointWrap").style.display = $("aiProviderSelect").value === "custom" ? "flex" : "none";

    const box = $("cfHealthBox");
    if (cloudHealth.ok) {
      box.className = "status-box ok";
      box.innerHTML = `<strong>✅ Cloudflare Workers activo</strong> · Workers AI nativa: <strong>${cloudHealth.ai ? "ON" : "OFF"}</strong> · KV Sync: <strong>${cloudHealth.kv ? "ON" : "Opcional"}</strong>.`;
    } else {
      box.className = "status-box";
      box.innerHTML = `<strong>ℹ️ Modo GitHub Pages / Local</strong> · Pega tu API Key (Gemini/OpenAI/Groq) para IA completa con lectura de capturas, usa el Motor Nativo sin clave, o conéctalo en Cloudflare Workers.`;
    }
    openSheet("sheetAiConfig");
  }

  function renderPortfolioList(q = "") {
    const norm = q.trim().toLowerCase();
    const list = DATA.PROJECTS.filter(
      (p) =>
        !norm ||
        p.name.toLowerCase().includes(norm) ||
        p.vereda.toLowerCase().includes(norm) ||
        p.category.toLowerCase().includes(norm)
    );
    $("portfolioList").innerHTML = list
      .map((p) => {
        const resumen = p.ofertas?.[0]?.resumen || "Consultar en oficina";
        return `<div class="status-box" style="display:flex;flex-direction:column;gap:5px;">
          <div style="display:flex;justify-content:space-between;gap:8px;">
            <strong>#${p.num} · ${escapeHtml(p.name)}</strong>
            <span class="mini-tag is-proj">${escapeHtml(p.category)}</span>
          </div>
          <div class="hint">${escapeHtml(p.vereda)} · ${escapeHtml(p.area)}</div>
          <div style="font-size:0.78rem;">${escapeHtml(resumen)}</div>
          <div class="resource-chips">
            ${p.media?.planoPdf ? `<a class="resource-chip" href="${escapeHtml(p.media.planoPdf)}" target="_blank" rel="noopener">📐 Plano</a>` : ""}
            ${p.mapsUrl ? `<a class="resource-chip" href="${escapeHtml(p.mapsUrl)}" target="_blank" rel="noopener">📍 GPS</a>` : ""}
            ${openChatClientId ? `<button class="resource-chip" data-assign-proj="${escapeHtml(p.id)}" type="button" style="background:var(--wa-green);color:#fff;border-color:var(--wa-green);cursor:pointer;">Asignar a este chat</button>` : ""}
          </div>
        </div>`;
      })
      .join("");
  }

  function openCalibrationSheet() {
    const learning = ENGINE.buildLearningSummary(appState.clients);
    $("calibSummary").className = learning.ranked.length ? "status-box ok" : "status-box";
    $("calibSummary").innerHTML = learning.ranked.length
      ? `<strong>📈 Índice de respuesta: ${learning.responseIndex}% (${learning.totalPositive}/${learning.totalRated})</strong><br/>` +
        learning.ranked
          .slice(0, 4)
          .map((r) => `• ${escapeHtml(r.name)}: ${r.rate}% (${r.appointments} citas)`)
          .join("<br/>")
      : `Marca los botones de resultado debajo de cada respuesta en los chats para calibrar automáticamente tus cierres más efectivos.`;

    $("closings14List").innerHTML = DATA.CLOSINGS_14.map(
      (c) => `<div class="status-box">
        <strong>#${c.num} · ${escapeHtml(c.name)}</strong>
        <div style="font-size:0.78rem;margin:2px 0;">${escapeHtml(c.short)}</div>
        <div class="hint" style="color:var(--wa-green-dark);">"${escapeHtml(c.example)}"</div>
      </div>`
    ).join("");
    openSheet("sheetCalibration");
  }

  function openMatrixSheet() {
    $("mxAdvisorName").value = appState.matrix.advisorName || "";
    $("mxOfficeAddress").value = appState.matrix.officeAddress || "";
    $("mxShalomHighlight").value = appState.matrix.shalomHighlight || "";
    $("mxMasterRules").value = appState.matrix.masterRules || "";
    openSheet("sheetMatrix");
  }

  /* ==================== GESTOS ANDROID (SWIPE TABS + SWIPE BACK + LONG PRESS) ==================== */

  function bindAndroidGestures() {
    // 1) Botón atrás nativo de Android (popstate)
    window.addEventListener("popstate", () => {
      const openSheets = document.querySelectorAll(".sheet-backdrop.open");
      if (openSheets.length) {
        openSheets.forEach((s) => s.classList.remove("open"));
        return;
      }
      if ($("lightboxWrap").classList.contains("open")) {
        $("lightboxWrap").classList.remove("open");
        return;
      }
      if (openChatClientId) {
        closeClientChat();
      }
    });

    // 2) Swipe izquierdo/derecho entre pestañas (Chats <-> Gantt <-> Notificaciones)
    const vp = $("tabsViewport");
    let tStartX = 0;
    let tStartY = 0;
    let tIgnore = false;

    vp.addEventListener(
      "touchstart",
      (e) => {
        if (openChatClientId || e.touches.length !== 1) return;
        const target = e.target;
        tIgnore = Boolean(target.closest(".gantt-scroll-wrap, .wa-filter-chips, input, textarea"));
        tStartX = e.touches[0].clientX;
        tStartY = e.touches[0].clientY;
      },
      { passive: true }
    );

    vp.addEventListener(
      "touchend",
      (e) => {
        if (openChatClientId || tIgnore || !e.changedTouches.length) return;
        const dx = e.changedTouches[0].clientX - tStartX;
        const dy = e.changedTouches[0].clientY - tStartY;
        if (Math.abs(dx) > 68 && Math.abs(dx) > Math.abs(dy) * 1.5) {
          const idx = TAB_ORDER.indexOf(activeTab);
          if (dx < 0 && idx < TAB_ORDER.length - 1) switchTab(TAB_ORDER[idx + 1]);
          if (dx > 0 && idx > 0) switchTab(TAB_ORDER[idx - 1]);
        }
      },
      { passive: true }
    );

    // 3) Swipe desde borde izquierdo dentro del Chat para volver (gesto atrás Android)
    const chatEl = $("chatView");
    let cStartX = 0;
    let cStartY = 0;
    let cDragging = false;

    chatEl.addEventListener(
      "touchstart",
      (e) => {
        if (!openChatClientId || e.touches.length !== 1) return;
        const x = e.touches[0].clientX;
        if (x < 44) {
          cStartX = x;
          cStartY = e.touches[0].clientY;
          cDragging = true;
          chatEl.classList.add("swiping");
        }
      },
      { passive: true }
    );

    chatEl.addEventListener(
      "touchmove",
      (e) => {
        if (!cDragging) return;
        const dx = e.touches[0].clientX - cStartX;
        const dy = Math.abs(e.touches[0].clientY - cStartY);
        if (dy > 60 && dx < 30) {
          cDragging = false;
          chatEl.classList.remove("swiping");
          chatEl.style.transform = "";
          return;
        }
        if (dx > 0) {
          chatEl.style.transform = `translateX(${dx}px)`;
        }
      },
      { passive: true }
    );

    chatEl.addEventListener(
      "touchend",
      (e) => {
        if (!cDragging) return;
        cDragging = false;
        chatEl.classList.remove("swiping");
        const dx = e.changedTouches[0].clientX - cStartX;
        if (dx > 85) {
          closeClientChat();
        } else {
          chatEl.style.transform = "";
        }
      },
      { passive: true }
    );

    // 4) Mantener oprimido (Long Press) en cualquier fila de chat
    const listEl = $("chatsListContainer");
    let lpTimer = null;
    let lpTriggered = false;
    let lpStartX = 0;
    let lpStartY = 0;

    const startLongPress = (row, clientX, clientY) => {
      lpTriggered = false;
      lpStartX = clientX;
      lpStartY = clientY;
      row.classList.add("pressing");
      clearTimeout(lpTimer);
      lpTimer = setTimeout(() => {
        lpTriggered = true;
        row.classList.remove("pressing");
        openLongPressSheet(row.dataset.clientId);
      }, 480);
    };

    const cancelLongPress = (row) => {
      clearTimeout(lpTimer);
      if (row) row.classList.remove("pressing");
    };

    listEl.addEventListener(
      "touchstart",
      (e) => {
        const row = e.target.closest(".chat-row");
        if (!row || e.target.closest("[data-open-lp]")) return;
        startLongPress(row, e.touches[0].clientX, e.touches[0].clientY);
      },
      { passive: true }
    );

    listEl.addEventListener(
      "touchmove",
      (e) => {
        if (!lpTimer) return;
        const dx = Math.abs(e.touches[0].clientX - lpStartX);
        const dy = Math.abs(e.touches[0].clientY - lpStartY);
        if (dx > 12 || dy > 12) {
          cancelLongPress(e.target.closest(".chat-row"));
        }
      },
      { passive: true }
    );

    listEl.addEventListener("touchend", (e) => {
      cancelLongPress(e.target.closest(".chat-row"));
    });

    listEl.addEventListener("mousedown", (e) => {
      if (e.button !== 0) return;
      const row = e.target.closest(".chat-row");
      if (!row || e.target.closest("[data-open-lp]")) return;
      startLongPress(row, e.clientX, e.clientY);
    });
    listEl.addEventListener("mouseup", (e) => cancelLongPress(e.target.closest(".chat-row")));
    listEl.addEventListener("mouseleave", () => clearTimeout(lpTimer));

    // Clic derecho también abre menú de etapa/eliminar en PC
    listEl.addEventListener("contextmenu", (e) => {
      const row = e.target.closest(".chat-row");
      if (!row) return;
      e.preventDefault();
      openLongPressSheet(row.dataset.clientId);
    });

    listEl.addEventListener("click", (e) => {
      const moreBtn = e.target.closest("[data-open-lp]");
      if (moreBtn) {
        e.stopPropagation();
        openLongPressSheet(moreBtn.dataset.openLp);
        return;
      }
      if (lpTriggered) {
        lpTriggered = false;
        return;
      }
      const row = e.target.closest(".chat-row");
      if (row) openClientChat(row.dataset.clientId);
    });
  }

  /* ==================== RESPUESTAS RÁPIDAS EN NOTIFICACIONES ==================== */

  function handleNotificationReplyText(clientId, text) {
    const client = getClientById(clientId);
    if (!client || !text.trim()) return;
    const norm = text
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");

    const nowIso = new Date().toISOString();
    client.messages.push({
      id: `msg_${Date.now()}_fb`,
      role: "feedback",
      text: `Respuesta de seguimiento: ${text.trim()}`,
      createdAt: nowIso
    });

    // Inferencia automática de etapa según lo que contestó Jean Carlos
    if (/(cerro|firmo|separo|pago|compro)/.test(norm)) {
      client.stage = "cerrado";
    } else if (/(pronto|cierre|trae|inicial|casi)/.test(norm)) {
      client.stage = "pronto_cierre";
      if (!client.visitedAt) client.visitedAt = nowIso;
    } else if (/(vino|fue a terreno|visito|estuvo|recorrio|oficina)/.test(norm)) {
      client.stage = "visita_terreno";
      client.visitedAt = nowIso;
    } else if (/(no pudo|cancelo|no contesto|pausa)/.test(norm)) {
      client.stage = "pausa";
    }

    client.alertSnoozedUntil = new Date(Date.now() + 12 * 3600000).toISOString();
    client.updatedAt = nowIso;
    persist();
    renderAllMainViews();
    showToast(`Actualizado en memoria de ${STORAGE.formatPhoneDisplay(client.phone)}.`);
  }

  /* ==================== CLOUDFLARE KV & JSON BACKUP ==================== */

  async function syncCloud(dir) {
    const room = $("inputSyncRoomKey").value.trim();
    if (room.length < 6) {
      showToast("Usa una clave de mínimo 6 caracteres.");
      return;
    }
    aiConfig.syncRoomKey = room;
    STORAGE.saveAiConfig(aiConfig);

    try {
      if (dir === "push") {
        const resp = await fetch(`/api/sync?room=${encodeURIComponent(room)}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ clients: appState.clients, matrix: appState.matrix })
        });
        const data = await resp.json();
        if (!resp.ok || !data.ok) throw new Error(data.error || "Error subiendo a Cloudflare KV");
        showToast("☁️ Sincronizado en Cloudflare KV.");
      } else {
        const resp = await fetch(`/api/sync?room=${encodeURIComponent(room)}`);
        const data = await resp.json();
        if (!resp.ok || !data.ok) throw new Error(data.error || "Error descargando de KV");
        if (!data.data) {
          showToast("Sin datos guardados para esa clave.");
          return;
        }
        appState.clients = data.data.clients || [];
        if (data.data.matrix) appState.matrix = { ...DATA.DEFAULT_MATRIX, ...data.data.matrix };
        persist();
        renderAllMainViews();
        showToast("⬇️ Datos descargados desde Cloudflare KV.");
      }
    } catch (err) {
      showToast(err.message);
    }
  }

  /* ==================== EVENTOS GENERALES ==================== */

  function bindEvents() {
    // Barra inferior (3 pestañas)
    document.querySelectorAll(".nav-tab").forEach((btn) => {
      btn.addEventListener("click", () => switchTab(btn.dataset.nav));
    });

    // Botón flotante (+)
    $("btnFabAdd").addEventListener("click", openAddOrFindSheet);

    // Topbar acciones
    $("btnOpenAiQuick").addEventListener("click", openAiSheet);
    $("btnOpenToolsMenu").addEventListener("click", () => openSheet("sheetToolsMenu"));

    // Menú herramientas
    $("menuGoAi").addEventListener("click", () => {
      closeSheet("sheetToolsMenu");
      openAiSheet();
    });
    $("menuGoPortfolio").addEventListener("click", () => {
      closeSheet("sheetToolsMenu");
      $("inputPortfolioSearch").value = "";
      renderPortfolioList("");
      openSheet("sheetPortfolio");
    });
    $("menuGoCalibration").addEventListener("click", () => {
      closeSheet("sheetToolsMenu");
      openCalibrationSheet();
    });
    $("menuGoMatrix").addEventListener("click", () => {
      closeSheet("sheetToolsMenu");
      openMatrixSheet();
    });

    // Cerrar sheets
    document.querySelectorAll("[data-close-sheet]").forEach((btn) => {
      btn.addEventListener("click", () => closeSheet(btn.dataset.closeSheet));
    });
    document.querySelectorAll(".sheet-backdrop").forEach((bd) => {
      bd.addEventListener("click", (e) => {
        if (e.target === bd) bd.classList.remove("open");
      });
    });

    // Búsqueda y filtros de Chats
    $("inputSearchChats").addEventListener("input", (e) => {
      chatSearch = e.target.value;
      renderAllMainViews();
    });

    $("chatsFilterChips").addEventListener("click", (e) => {
      const chip = e.target.closest(".wa-chip");
      if (!chip) return;
      chatFilter = chip.dataset.filter;
      $("chatsFilterChips").querySelectorAll(".wa-chip").forEach((c) => c.classList.toggle("active", c === chip));
      renderAllMainViews();
    });

    // Filtros del Gantt y clic en filas del Gantt
    $("ganttFilterChips").addEventListener("click", (e) => {
      const chip = e.target.closest(".wa-chip");
      if (!chip) return;
      ganttFilter = chip.dataset.gfilter;
      $("ganttFilterChips").querySelectorAll(".wa-chip").forEach((c) => c.classList.toggle("active", c === chip));
      renderGanttView();
    });

    $("ganttTable").addEventListener("click", (e) => {
      const row = e.target.closest("[data-gantt-client]");
      if (row) openLongPressSheet(row.dataset.ganttClient);
    });

    $("hotClosersList").addEventListener("click", (e) => {
      const item = e.target.closest("[data-open-hot]");
      if (item) openClientChat(item.dataset.openHot);
    });

    // Sheet (+) buscar/crear número de celular
    $("inputPhoneFindOrCreate").addEventListener("input", (e) => updatePhoneMatches(e.target.value));
    $("phoneLiveMatches").addEventListener("click", (e) => {
      const item = e.target.closest("[data-jump-client]");
      if (item) openClientChat(item.dataset.jumpClient);
    });

    $("formAddOrFind").addEventListener("submit", async (e) => {
      e.preventDefault();
      const phoneId = STORAGE.normalizePhoneId($("inputPhoneFindOrCreate").value);
      if (phoneId.length < 7) {
        showToast("Escribe un número celular válido (mínimo 7 dígitos).");
        return;
      }

      const existing = getClientById(phoneId);
      if (existing) {
        openClientChat(existing.id);
        showToast(`Chat abierto: ${STORAGE.formatPhoneDisplay(phoneId)}`);
        return;
      }

      const nowIso = new Date().toISOString();
      const firstMsg = $("inputNewClientMsg").value.trim();
      const newClient = {
        id: phoneId,
        phone: phoneId,
        name: $("inputNewClientName").value.trim(),
        projectId: $("selectNewClientProject").value || "shalom",
        stage: "contacto",
        transport: "por_definir",
        appointmentDate: "",
        appointmentSlot: "",
        budgetNote: "",
        notes: "",
        createdAt: nowIso,
        scheduledAt: null,
        visitedAt: null,
        updatedAt: nowIso,
        alertSnoozedUntil: null,
        messages: []
      };

      appState.clients.unshift(newClient);
      persist();
      renderAllMainViews();
      openClientChat(newClient.id);
      showToast(`Cliente ${STORAGE.formatPhoneDisplay(phoneId)} creado.`);

      if (firstMsg) {
        await sendInActiveChat(firstMsg, "client");
      }
    });

    // Sheet Long-Press (cambiar etapa, guardar cita, abrir chat, eliminar)
    $("lpStageGrid").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-lp-stage]");
      if (!btn) return;
      const client = getClientById(longPressClientId);
      if (!client) return;
      const nextStage = btn.dataset.lpStage;
      const nowIso = new Date().toISOString();
      client.stage = nextStage;
      if (nextStage === "cita_programada" && !client.scheduledAt) client.scheduledAt = nowIso;
      if ((nextStage === "visita_terreno" || nextStage === "pronto_cierre") && !client.visitedAt) client.visitedAt = nowIso;
      if (nextStage === "cerrado") client.alertSnoozedUntil = null;
      client.updatedAt = nowIso;
      persist();
      closeSheet("sheetLongPress");
      renderAllMainViews();
      if (openChatClientId === client.id) renderChatView();
      showToast(`Etapa actualizada: ${getStageObj(nextStage).label}`);
    });

    $("btnLpSaveSchedule").addEventListener("click", () => {
      const client = getClientById(longPressClientId);
      if (!client) return;
      const dateVal = $("lpApptDate").value;
      const slotVal = $("lpApptSlot").value;
      const nowIso = new Date().toISOString();
      client.appointmentDate = dateVal;
      client.appointmentSlot = slotVal;
      if (dateVal && client.stage === "contacto") client.stage = "cita_programada";
      if (!client.scheduledAt && dateVal) client.scheduledAt = nowIso;
      client.alertSnoozedUntil = null;
      client.updatedAt = nowIso;
      persist();
      closeSheet("sheetLongPress");
      renderAllMainViews();
      if (openChatClientId === client.id) renderChatView();
      showToast("📅 Fecha de cita guardada en Gantt y alertas.");
    });

    $("btnLpOpenChat").addEventListener("click", () => {
      const id = longPressClientId;
      closeSheet("sheetLongPress");
      openClientChat(id);
    });

    $("btnLpDelete").addEventListener("click", () => {
      const client = getClientById(longPressClientId);
      if (!client) return;
      if (!confirm(`¿Eliminar el chat ${STORAGE.formatPhoneDisplay(client.phone)} y toda su memoria?`)) return;
      appState.clients = appState.clients.filter((c) => c.id !== client.id);
      if (openChatClientId === client.id) closeClientChat();
      persist();
      closeSheet("sheetLongPress");
      renderAllMainViews();
      showToast("Chat eliminado.");
    });

    // Notificaciones: sonido + prueba + respuestas rápidas
    $("btnToggleSound").addEventListener("click", () => {
      appState.soundEnabled = !appState.soundEnabled;
      persist();
      $("btnToggleSound").textContent = appState.soundEnabled ? "🔊 Sonido ON" : "🔇 Silencio";
      if (appState.soundEnabled) ALERTS.playChime();
    });

    $("btnTestChime").addEventListener("click", () => {
      ALERTS.playChime();
      showToast("🔔 Campanita de notificación probada.");
    });

    $("notifList").addEventListener("click", (e) => {
      const openBtn = e.target.closest("[data-open-notif-chat]");
      if (openBtn) {
        openClientChat(openBtn.dataset.openNotifChat);
        return;
      }

      const act = e.target.closest("[data-notif-action]");
      if (!act) return;
      const client = getClientById(act.dataset.clientId);
      if (!client) return;

      if (act.dataset.openChat === "1") {
        openClientChat(client.id);
        return;
      }
      if (act.dataset.openRem === "1") {
        openClientChat(client.id);
        sendInActiveChat("Generar mensaje de recordación de cita ahora.", "reminder");
        return;
      }
      if (act.dataset.openSched === "1") {
        openLongPressSheet(client.id);
        return;
      }

      const nowIso = new Date().toISOString();
      if (act.dataset.nextStage) {
        client.stage = act.dataset.nextStage;
        if (["visita_terreno", "pronto_cierre"].includes(client.stage) && !client.visitedAt) {
          client.visitedAt = nowIso;
        }
      }
      if (act.dataset.note) {
        client.messages.push({
          id: `msg_${Date.now()}_nf`,
          role: "feedback",
          text: act.dataset.note,
          createdAt: nowIso
        });
      }
      const snoozeH = Number(act.dataset.snooze || "0");
      if (snoozeH > 0) {
        client.alertSnoozedUntil = new Date(Date.now() + snoozeH * 3600000).toISOString();
      }
      client.updatedAt = nowIso;
      persist();
      renderAllMainViews();
      showToast("Estado actualizado en memoria y Gantt.");
    });

    $("notifList").addEventListener("submit", (e) => {
      const form = e.target.closest("[data-notif-reply-form]");
      if (!form) return;
      e.preventDefault();
      const input = form.querySelector("input");
      handleNotificationReplyText(form.dataset.notifReplyForm, input.value);
      input.value = "";
    });

    // Chat pantalla completa: volver, ficha, recordación, enviar, adjuntar
    $("btnChatBack").addEventListener("click", closeClientChat);
    $("btnChatHeaderInfo").addEventListener("click", openClientInfoSheet);
    $("btnChatInfoMore").addEventListener("click", openClientInfoSheet);
    $("chatContextStrip").addEventListener("click", (e) => {
      if (e.target.closest("[data-open-cinfo]")) openClientInfoSheet();
    });
    $("btnChatQuickReminder").addEventListener("click", () => {
      sendInActiveChat("Generar mensaje de recordación de cita para este cliente.", "reminder");
    });

    $("btnSaveClientInfo").addEventListener("click", () => {
      const client = getClientById(openChatClientId);
      if (!client) return;
      const nowIso = new Date().toISOString();
      client.name = $("ciName").value.trim();
      client.projectId = $("ciProject").value;
      client.stage = $("ciStage").value;
      client.transport = $("ciTransport").value;
      client.appointmentDate = $("ciApptDate").value;
      client.appointmentSlot = $("ciApptSlot").value;
      client.notes = $("ciNotes").value.trim();
      if (client.appointmentDate && client.stage === "contacto") client.stage = "cita_programada";
      if (client.appointmentDate && !client.scheduledAt) client.scheduledAt = nowIso;
      if (["visita_terreno", "pronto_cierre"].includes(client.stage) && !client.visitedAt) client.visitedAt = nowIso;
      client.alertSnoozedUntil = null;
      client.updatedAt = nowIso;
      persist();
      closeSheet("sheetClientInfo");
      renderChatView();
      renderAllMainViews();
      showToast("Ficha del cliente actualizada.");
    });

    // Atajos rápidos del chat
    document.querySelectorAll(".q-chip").forEach((chip) => {
      chip.addEventListener("click", () => {
        if (chip.dataset.qmode === "reminder") {
          sendInActiveChat("Generar recordación de cita personalizada.", "reminder");
          return;
        }
        $("inputChatComposer").value = chip.dataset.qtext || "";
        $("inputChatComposer").focus();
      });
    });

    // Auto-altura del textarea + Ctrl+V captura + Enter
    $("inputChatComposer").addEventListener("input", (e) => {
      e.target.style.height = "auto";
      e.target.style.height = `${Math.min(112, e.target.scrollHeight)}px`;
    });

    $("inputChatComposer").addEventListener("paste", (e) => {
      const items = e.clipboardData?.items || [];
      for (const item of items) {
        if (item.type.startsWith("image/")) {
          e.preventDefault();
          stageImage(item.getAsFile());
          break;
        }
      }
    });

    $("inputChatComposer").addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        sendInActiveChat();
      }
    });

    $("inputChatScreenshot").addEventListener("change", (e) => {
      if (e.target.files?.[0]) stageImage(e.target.files[0]);
    });
    $("btnRemoveImg").addEventListener("click", clearStagedImage);
    $("btnChatSend").addEventListener("click", () => sendInActiveChat());

    // Acciones dentro de burbujas (cambiar pestaña Opción 1/2/Recordación/Gráficos, copiar, resultado, lightbox)
    $("chatMessages").addEventListener("click", async (e) => {
      const img = e.target.closest("[data-lightbox]");
      if (img) {
        $("lightboxImg").src = img.dataset.lightbox;
        $("lightboxWrap").classList.add("open");
        return;
      }

      const client = getClientById(openChatClientId);
      if (!client) return;

      const tabBtn = e.target.closest("[data-btab]");
      if (tabBtn) {
        bubbleTabState[tabBtn.dataset.msgId] = tabBtn.dataset.btab;
        renderChatView();
        return;
      }

      const copyBtn = e.target.closest("[data-copy-msg]");
      if (copyBtn) {
        const msg = (client.messages || []).find((m) => m.id === copyBtn.dataset.copyMsg);
        if (!msg) return;
        const opt = Number(copyBtn.dataset.copyOpt || "1");
        const text = opt === 0 ? msg.reminder : opt === 2 ? msg.option2 : msg.option1;
        try {
          await navigator.clipboard.writeText(text || "");
        } catch {
          const ta = document.createElement("textarea");
          ta.value = text || "";
          document.body.appendChild(ta);
          ta.select();
          document.execCommand("copy");
          ta.remove();
        }
        if (opt === 1 || opt === 2) {
          msg.usedOption = opt;
          persist();
          renderChatView();
        }
        showToast("📋 Copiado listo para pegar en WhatsApp.");
        return;
      }

      const outBtn = e.target.closest("[data-set-outcome]");
      if (outBtn) {
        const msg = (client.messages || []).find((m) => m.id === outBtn.dataset.msgId);
        if (!msg) return;
        const val = outBtn.dataset.setOutcome;
        msg.outcome = msg.outcome === val ? null : val;
        const nowIso = new Date().toISOString();
        if (val === "agendo" && client.stage === "contacto") {
          client.stage = "cita_programada";
          client.scheduledAt = client.scheduledAt || nowIso;
        }
        if (val === "asistio") {
          client.stage = "visita_terreno";
          client.visitedAt = client.visitedAt || nowIso;
        }
        if (val === "cerro") client.stage = "cerrado";
        client.updatedAt = nowIso;
        persist();
        renderChatView();
        renderAllMainViews();
        showToast("Resultado guardado en calibración.");
      }
    });

    $("btnCloseLightbox").addEventListener("click", () => $("lightboxWrap").classList.remove("open"));
    $("lightboxWrap").addEventListener("click", (e) => {
      if (e.target === $("lightboxWrap")) $("lightboxWrap").classList.remove("open");
    });

    // Configuración IA + Cloudflare KV + Backup JSON
    $("aiProviderSelect").addEventListener("change", (e) => {
      const p = e.target.value;
      if (MODEL_DEFAULTS[p]) $("aiModelInput").value = MODEL_DEFAULTS[p];
      $("customEndpointWrap").style.display = p === "custom" ? "flex" : "none";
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
      if (["gemini", "openai", "groq", "openrouter", "custom"].includes(provider)) keyProvider = provider;
      else if (apiKey.startsWith("AIza")) keyProvider = "gemini";
      else if (apiKey.startsWith("gsk_")) keyProvider = "groq";
      else if (apiKey.startsWith("sk-or-")) keyProvider = "openrouter";
      else if (apiKey.startsWith("sk-")) keyProvider = "openai";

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
      updateAiPill();
      closeSheet("sheetAiConfig");
      showToast(`IA configurada (${getEffectiveEngineLabel()}).`);
    });

    $("btnSyncPush").addEventListener("click", () => syncCloud("push"));
    $("btnSyncPull").addEventListener("click", () => syncCloud("pull"));

    $("btnExportBackup").addEventListener("click", () => {
      const blob = new Blob([JSON.stringify(appState, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `asistente-maruz-respaldo-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      showToast("Respaldo JSON descargado.");
    });

    $("inputImportBackup").addEventListener("change", (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(reader.result);
          if (!parsed || !Array.isArray(parsed.clients)) throw new Error("Archivo inválido.");
          appState = parsed;
          persist();
          renderAllMainViews();
          showToast(`Importados ${appState.clients.length} clientes.`);
        } catch (err) {
          showToast(err.message);
        }
      };
      reader.readAsText(file);
      e.target.value = "";
    });

    // Portafolio
    $("inputPortfolioSearch").addEventListener("input", (e) => renderPortfolioList(e.target.value));
    $("portfolioList").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-assign-proj]");
      if (!btn || !openChatClientId) return;
      const client = getClientById(openChatClientId);
      if (!client) return;
      client.projectId = btn.dataset.assignProj;
      client.updatedAt = new Date().toISOString();
      persist();
      closeSheet("sheetPortfolio");
      renderChatView();
      renderAllMainViews();
      showToast(`Proyecto asignado: ${DATA.getProjectById(client.projectId).name}`);
    });

    // Matriz Maestra
    $("btnSaveMatrix").addEventListener("click", () => {
      appState.matrix = {
        ...appState.matrix,
        advisorName: $("mxAdvisorName").value.trim() || "Jean Carlos",
        officeAddress: $("mxOfficeAddress").value.trim() || DATA.DEFAULT_MATRIX.officeAddress,
        shalomHighlight: $("mxShalomHighlight").value.trim() || DATA.DEFAULT_MATRIX.shalomHighlight,
        masterRules: $("mxMasterRules").value.trim() || DATA.DEFAULT_MATRIX.masterRules
      };
      persist();
      closeSheet("sheetMatrix");
      showToast("Matriz Maestra guardada.");
    });

    $("btnResetMatrix").addEventListener("click", () => {
      appState.matrix = { ...DATA.DEFAULT_MATRIX };
      persist();
      openMatrixSheet();
      showToast("Matriz oficial restaurada.");
    });
  }

  /* ==================== INIT ==================== */

  async function init() {
    appState = await STORAGE.loadState();
    bindEvents();
    bindAndroidGestures();
    updateTopbarClock();
    renderAllMainViews();
    probeCloudflareHealth();

    // Actualiza reloj, Gantt y notificaciones automáticamente cada 45 segundos
    setInterval(() => {
      updateTopbarClock();
      renderAllMainViews();
    }, 45000);
  }

  document.addEventListener("DOMContentLoaded", init);
})();
