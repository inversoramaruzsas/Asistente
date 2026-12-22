/* Almacenamiento persistente de clientes (ID = número celular), memoria de conversaciones,
 * fechas del embudo Gantt, notificaciones y configuración IA.
 */

window.MARUZ_STORAGE = (() => {
  const DB_NAME = "maruz_asistente_db_v2";
  const STORE_NAME = "state_store";
  const LS_KEY = "maruz_asistente_state_v2";
  const LEGACY_LS_KEY = "maruz_asistente_state_v1";
  const AI_LS_KEY = "maruz_asistente_ai_cfg_v1";

  let dbPromise = null;

  function openDb() {
    if (!("indexedDB" in window)) return Promise.resolve(null);
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve) => {
      try {
        const req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = (e) => {
          const db = e.target.result;
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            db.createObjectStore(STORE_NAME);
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
    return dbPromise;
  }

  function normalizePhoneId(raw) {
    const digits = String(raw || "").replace(/\D/g, "");
    if (!digits) return "";
    if (digits.length === 12 && digits.startsWith("57")) {
      return digits.slice(2);
    }
    return digits;
  }

  function formatPhoneDisplay(phoneId) {
    const d = normalizePhoneId(phoneId);
    if (d.length === 10) {
      return `${d.slice(0, 3)} ${d.slice(3, 6)} ${d.slice(6)}`;
    }
    return d || phoneId;
  }

  function buildWhatsAppUrl(phoneId, text = "") {
    const d = normalizePhoneId(phoneId);
    if (!d) return "https://wa.me/";
    const intl = d.length === 10 ? `57${d}` : d;
    const base = `https://wa.me/${intl}`;
    return text ? `${base}?text=${encodeURIComponent(text)}` : base;
  }

  function migrateStage(stage) {
    const map = {
      nuevo: "contacto",
      calificando: "contacto",
      cotizado: "contacto",
      cita_agendada: "cita_programada",
      visito: "visita_terreno",
      negociacion: "pronto_cierre"
    };
    const valid = new Set(["contacto", "cita_programada", "visita_terreno", "pronto_cierre", "resuelto", "cerrado", "pausa"]);
    if (valid.has(stage)) return stage;
    return map[stage] || "contacto";
  }

  function migrateState(state) {
    const prevMatrix = state.matrix || {};
    const prevRules = String(prevMatrix.masterRules || "");
    const needsRulesUpgrade =
      !prevRules.trim() ||
      (!prevRules.includes("PORTAFOLIO COMPLETO (24 PROYECTOS)") && prevRules.includes("#1 IDENTIDAD") && prevRules.includes("#5 OPCIONES"));
    state.matrix = {
      ...window.MARUZ_DATA.DEFAULT_MATRIX,
      ...prevMatrix,
      ...(needsRulesUpgrade ? { masterRules: window.MARUZ_DATA.DEFAULT_MATRIX.masterRules } : {})
    };
    state.soundEnabled = state.soundEnabled !== false;
    state.deletedClientIds = Array.isArray(state.deletedClientIds) ? state.deletedClientIds : [];
    state.clients = (state.clients || []).map((c) => ({
      ...c,
      stage: migrateStage(c.stage),
      scheduledAt: c.scheduledAt || (c.appointmentDate ? c.createdAt : null),
      visitedAt: c.visitedAt || (["visita_terreno", "pronto_cierre", "cerrado"].includes(migrateStage(c.stage)) ? c.updatedAt : null),
      alertSnoozedUntil: c.alertSnoozedUntil || null
    }));
    return state;
  }

  function createSeedState() {
    const now = new Date();
    const nowIso = now.toISOString();
    const bogota = window.MARUZ_ALERTS.getBogotaNowParts(now);
    const todayStr = bogota.dateStr;
    const tomorrowStr = window.MARUZ_ALERTS.addDaysDateStr(todayStr, 1);
    const twoDaysAgoIso = new Date(now.getTime() - 48 * 3600000).toISOString();
    const yesterdayIso = new Date(now.getTime() - 22 * 3600000).toISOString();
    const threeHoursAgoIso = new Date(now.getTime() - 3 * 3600000).toISOString();

    const matrix = { ...window.MARUZ_DATA.DEFAULT_MATRIX };

    const clientUrgentToday = {
      id: "3104567890",
      phone: "3104567890",
      name: "Carlos Mendoza (Ejemplo)",
      projectId: "shalom",
      stage: "cita_programada",
      transport: "empresa",
      appointmentDate: todayStr,
      appointmentSlot: "4:00 p.m.",
      budgetNote: "Entrega inmediata $2M + 36 cuotas de $500k",
      notes: "Ejemplo con cita HOY para demostrar alerta roja y recordación urgente.",
      isDemo: true,
      createdAt: yesterdayIso,
      scheduledAt: yesterdayIso,
      visitedAt: null,
      updatedAt: threeHoursAgoIso,
      alertSnoozedUntil: null,
      messages: [
        {
          id: "msg_demo_1",
          role: "client",
          text: "Buenas tardes, vi los lotes Shalom en Yopal. ¿En cuánto quedan y cómo agendamos la salida?",
          createdAt: yesterdayIso
        },
        {
          id: "msg_demo_2",
          role: "assistant",
          engineUsed: "Motor Comercial Nativo Maruz",
          closingTechnique1: "Doble Alternativa + Urgencia de Agenda",
          closingTechnique2: "Cierre de Prueba + Compromiso de Vehículo",
          option1: `Buenas tardes, Carlos. Le saluda Jean Carlos, asesor de Inversora Maruz S.A.S. Con mucho gusto le comparto los valores vigentes de *Shalom*:

🏡 *Proyecto Shalom* (La Pedrera · 90 m² · a solo 6 km de Yopal):
• *Contado con bono:* Precio $12.000.000 menos *bono de $2.000.000* → le queda en *$10.000.000* 🔥
• *Entrega inmediata:* Inicial de *$2.000.000* + saldo de $18.000.000 en *36 cuotas de $500.000* 🔑
• *Opción básica:* Terreno en $30.000.000 con *100 cuotas de $300.000* (firma contrato desde la 1.ª cuota y entrega al acumular $3.500.000) ✅

> Le brindo asesoría totalmente personalizada y ponemos a su disposición un vehículo de la empresa con conductor y equipo técnico calificado para acompañarlo en la ruta (o si prefiere ir en su vehículo propio, no hay ningún inconveniente). Todo esto lo asume 100% Inversora Maruz sin ningún costo para usted; por eso le pido confirmar su asistencia y, ante cualquier eventualidad, avisarnos a tiempo para darle la oportunidad a otra familia.

📍 Oficina: Carrera 17 con Calle 19 esquina, Barrio La Esperanza, Yopal, Casanare.

> Tengo cupos prioritarios disponibles hoy a las 4:00 p.m. o mañana a las 8:00 a.m. (horarios oficiales 8:00 a.m., 10:00 a.m., 2:00 p.m. y 4:00 p.m.). ¿Cuál horario reservamos a su nombre?`,
          option2: `Buenas tardes, Carlos. Habla con Jean Carlos de Inversora Maruz S.A.S. ¡Excelente momento para asegurar su terreno en Casanare! 🌟

> Hoy *Shalom* tiene tres puertas abiertas: *$10.000.000* de contado con bono, *entrega inmediata* con $2.000.000 de inicial y cuotas de $500.000, o iniciar firmando contrato desde *$300.000* mensuales.

> Le asignamos asesoría personalizada y vehículo empresarial con equipo técnico sin ningún costo para usted. ¿Confirmamos hoy a las 4:00 p.m. o mañana a las 8:00 a.m., y viene en vehículo propio o de la empresa?`,
          reminder: `Estimado/a Carlos Mendoza, le saluda Jean Carlos de Inversora Maruz S.A.S. 🤝

> Paso a recordarle nuestra cita confirmada para conocer *Shalom* (La Pedrera) *hoy a las 4:00 p.m.* con vehículo de la empresa y equipo técnico calificado saliendo desde Carrera 17 con Calle 19 esquina, Barrio La Esperanza, Yopal.

✅ Todo el acompañamiento y vehículo son asumidos al 100% por Inversora Maruz sin ningún costo para usted.

> Para nosotros su puntualidad es fundamental. En caso de presentarse alguna eventualidad, le agradezco avisarnos con anticipación para darle esta gran oportunidad a otra familia y aprovechar el tiempo de nuestro equipo. 🙌

¿Me confirma con un *"Sí, confirmado"* que seguimos firmes para las *4:00 p.m.*?`,
          graphicRecommendations: [
            "Enviar fotos aéreas shalom-1.jpg y shalom-2.jpg de capacitacion.grok.me + plano PDF.",
            "Adjuntar foto de salida a terreno con vehículo empresarial."
          ],
          grokmeTips: "En capacitacion.grok.me abre la ficha #16 Shalom para el plano PDF y fotos aéreas.",
          tacticalNote: "Tiene cita hoy 4:00 p.m.: confirmar asistencia para asegurar visita a terreno.",
          usedOption: 1,
          outcome: "agendo",
          feedbackNote: "Confirmó interés en inicial de $2M",
          createdAt: threeHoursAgoIso
        }
      ]
    };

    const clientTomorrow = {
      id: "3217894512",
      phone: "3217894512",
      name: "Sra. Laura Gómez (Ejemplo)",
      projectId: "shalom",
      stage: "cita_programada",
      transport: "propio",
      appointmentDate: tomorrowStr,
      appointmentSlot: "10:00 a.m.",
      budgetNote: "Opción básica $300k/mes",
      notes: "Ejemplo con cita MAÑANA para demostrar alerta naranja de recordación.",
      isDemo: true,
      createdAt: yesterdayIso,
      scheduledAt: yesterdayIso,
      visitedAt: null,
      updatedAt: new Date(now.getTime() - 6 * 3600000).toISOString(),
      alertSnoozedUntil: null,
      messages: [
        {
          id: "msg_demo_3",
          role: "client",
          text: "Sí señor Jean Carlos, nos vemos mañana a las 10:00 a.m. en oficina, vamos en nuestro carro.",
          createdAt: new Date(now.getTime() - 6 * 3600000).toISOString()
        }
      ]
    };

    const clientReadyClose = {
      id: "3152349081",
      phone: "3152349081",
      name: "Andrés Rojas (Ejemplo)",
      projectId: "cristo-santo",
      stage: "pronto_cierre",
      transport: "empresa",
      appointmentDate: window.MARUZ_ALERTS.addDaysDateStr(todayStr, -1),
      appointmentSlot: "2:00 p.m.",
      budgetNote: "Contado $10M Shalom o esquinero Cristo Santo",
      notes: "Ya fue a terreno ayer y quedó muy interesado en separar esta semana.",
      isDemo: true,
      createdAt: twoDaysAgoIso,
      scheduledAt: twoDaysAgoIso,
      visitedAt: yesterdayIso,
      updatedAt: new Date(now.getTime() - 19 * 3600000).toISOString(),
      alertSnoozedUntil: null,
      messages: [
        {
          id: "msg_demo_4",
          role: "feedback",
          text: "Visitó terreno ayer, le encantó la cercanía a Yopal. Quedó de confirmar con su esposa para separar con inicial.",
          createdAt: new Date(now.getTime() - 19 * 3600000).toISOString()
        }
      ]
    };

    return {
      version: 2,
      updatedAt: nowIso,
      soundEnabled: true,
      activeClientId: null,
      matrix,
      clients: [clientUrgentToday, clientTomorrow, clientReadyClose]
    };
  }

  async function loadState() {
    try {
      const db = await openDb();
      if (db) {
        const stored = await new Promise((resolve) => {
          const tx = db.transaction(STORE_NAME, "readonly");
          const req = tx.objectStore(STORE_NAME).get("app_state");
          req.onsuccess = () => resolve(req.result || null);
          req.onerror = () => resolve(null);
        });
        if (stored && Array.isArray(stored.clients)) {
          return migrateState(stored);
        }
      }
    } catch {
      // Fallback a localStorage
    }

    for (const key of [LS_KEY, LEGACY_LS_KEY]) {
      try {
        const raw = localStorage.getItem(key);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && Array.isArray(parsed.clients) && parsed.clients.length) {
            const migrated = migrateState(parsed);
            await saveState(migrated);
            return migrated;
          }
        }
      } catch {
        // continuar
      }
    }

    const seed = createSeedState();
    await saveState(seed);
    return seed;
  }

  async function saveState(state) {
    state.updatedAt = new Date().toISOString();
    try {
      const db = await openDb();
      if (db) {
        await new Promise((resolve) => {
          const tx = db.transaction(STORE_NAME, "readwrite");
          tx.objectStore(STORE_NAME).put(state, "app_state");
          tx.oncomplete = () => resolve(true);
          tx.onerror = () => resolve(false);
        });
      }
    } catch {
      // fallback
    }

    try {
      const lightState = {
        ...state,
        clients: (state.clients || []).map((c) => ({
          ...c,
          messages: (c.messages || []).map((m) =>
            m.imageDataUrl && m.imageDataUrl.length > 60000
              ? { ...m, imageDataUrl: null, hadImage: true }
              : m
          )
        }))
      };
      localStorage.setItem(LS_KEY, JSON.stringify(lightState));
    } catch {
      // IndexedDB mantiene imágenes
    }
  }

  function loadAiConfig() {
    const defaults = {
      provider: "auto",
      keyProvider: "gemini",
      apiKey: "",
      model: "gemini-2.5-flash",
      customEndpoint: "",
      cloudflareWorkerUrl: "",
      enforceQuoteRule: true,
      syncRoomKey: "maruz-jeancarlos-principal"
    };
    try {
      const raw = localStorage.getItem(AI_LS_KEY);
      if (!raw) return defaults;
      const parsed = JSON.parse(raw);
      return {
        ...defaults,
        ...parsed,
        syncRoomKey: parsed.syncRoomKey || defaults.syncRoomKey
      };
    } catch {
      return defaults;
    }
  }

  function saveAiConfig(cfg) {
    try {
      localStorage.setItem(AI_LS_KEY, JSON.stringify(cfg));
    } catch {
      // ignore
    }
  }

  function compressImageFile(fileOrBlob, maxDim = 1280, quality = 0.82) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("No se pudo leer la imagen."));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => resolve(reader.result);
        img.onload = () => {
          let { width, height } = img;
          if (width > maxDim || height > maxDim) {
            const scale = Math.min(maxDim / width, maxDim / height);
            width = Math.round(width * scale);
            height = Math.round(height * scale);
          }
          const canvas = document.createElement("canvas");
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext("2d");
          ctx.drawImage(img, 0, 0, width, height);
          resolve(canvas.toDataURL("image/jpeg", quality));
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(fileOrBlob);
    });
  }

  return {
    normalizePhoneId,
    formatPhoneDisplay,
    buildWhatsAppUrl,
    migrateStage,
    migrateState,
    loadState,
    saveState,
    loadAiConfig,
    saveAiConfig,
    compressImageFile
  };
})();
