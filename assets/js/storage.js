/* Almacenamiento persistente de clientes (ID = número celular), memoria de conversaciones,
 * Matriz Maestra y configuración IA. Usa IndexedDB con respaldo automático en localStorage
 * para soportar cientos de clientes y capturas de pantalla sin límites de cuota bajos.
 */

window.MARUZ_STORAGE = (() => {
  const DB_NAME = "maruz_asistente_db_v1";
  const STORE_NAME = "state_store";
  const LS_KEY = "maruz_asistente_state_v1";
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
    // Normaliza teléfonos colombianos (10 dígitos locales o 57 + 10 dígitos)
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

  function createSeedState() {
    const now = new Date().toISOString();
    const matrix = { ...window.MARUZ_DATA.DEFAULT_MATRIX };
    const sampleClient = {
      id: "3104567890",
      phone: "3104567890",
      name: "Carlos Mendoza (Ejemplo)",
      projectId: "shalom",
      stage: "cotizado",
      transport: "empresa",
      appointmentDate: "",
      appointmentSlot: "4:00 p.m.",
      budgetNote: "Interesado en inicial $2M o básica $300k",
      notes: "Cliente de ejemplo listo para probar memoria y cierres. Puedes eliminarlo o crear tus clientes reales con su celular.",
      isDemo: true,
      createdAt: now,
      updatedAt: now,
      messages: [
        {
          id: "msg_demo_1",
          role: "client",
          text: "Buenas tardes, vi publicidad de los lotes Shalom en Yopal. ¿En cuánto están quedando y qué facilidades de pago tienen?",
          createdAt: now
        },
        {
          id: "msg_demo_2",
          role: "assistant",
          engineUsed: "Motor Comercial Nativo Maruz",
          closingTechnique1: "Doble Alternativa + Urgencia de Agenda",
          closingTechnique2: "Cierre de Prueba + Compromiso de Vehículo",
          option1: `Buenas tardes, Carlos. Le saluda Jean Carlos, asesor de Inversora Maruz S.A.S. Con mucho gusto le comparto los valores vigentes de *Shalom* para que elija la modalidad que mejor se ajuste a su meta patrimonial:

🏡 *Proyecto Shalom* (La Pedrera · 90 m² · a solo 6 km de Yopal):
• *Contado con bono:* Precio $12.000.000 menos *bono de $2.000.000* → le queda en *$10.000.000* 🔥
• *Entrega inmediata:* Inicial de *$2.000.000* + saldo de $18.000.000 en *36 cuotas de $500.000* 🔑
• *Opción básica:* Terreno en $30.000.000 con *100 cuotas de $300.000* (firma contrato desde la 1.ª cuota y se le entrega el terreno al acumular $3.500.000) ✅

> Le brindo asesoría totalmente personalizada y, si lo desea, ponemos a su disposición un vehículo de la empresa con conductor y equipo técnico calificado para acompañarlo en la ruta (o si prefiere ir en su vehículo propio, no hay ningún inconveniente). Todo esto lo asume 100% Inversora Maruz sin ningún costo para usted; por eso le pido confirmar con seguridad su asistencia y, si surgiera alguna eventualidad, avisarnos a tiempo para darle la oportunidad a otra familia.

📍 Oficina: Carrera 17 con Calle 19 esquina, Barrio La Esperanza, Yopal, Casanare.

> Tengo cupos prioritarios disponibles hoy a las 4:00 p.m. o mañana a las 8:00 a.m. (horarios oficiales 8:00 a.m., 10:00 a.m., 2:00 p.m. y 4:00 p.m.). ¿Cuál de los dos horarios le queda mejor para revisar el plano y reservar su visita?`,
          option2: `Buenas tardes, Carlos. Habla con Jean Carlos de Inversora Maruz S.A.S. ¡Excelente momento para invertir en tierra propia en Casanare! 🌟

> Hoy *Shalom* tiene la oportunidad más fuerte del portafolio: puede llevárselo de contado con bono en *$10.000.000*, recibir *entrega inmediata* con $2.000.000 de inicial y cuotas de $500.000, o iniciar hoy mismo con la primera cuota de *$300.000* firmando contrato.

> ✨ Cuando usted conoce el proyecto directamente en terreno con nuestro equipo técnico, verifica vías, ubicación exacta y escoge los mejores lotes antes de que se agoten.

> Le brindo asesoría totalmente personalizada y, si lo desea, ponemos a su disposición un vehículo de la empresa con conductor y equipo técnico calificado para acompañarlo en la ruta (o si prefiere ir en su vehículo propio, no hay ningún inconveniente). Todo esto lo asume 100% Inversora Maruz sin ningún costo para usted; por eso le pido confirmar con seguridad su asistencia y, si surgiera alguna eventualidad, avisarnos a tiempo para darle la oportunidad a otra familia.

> Cuénteme, ¿cuál de estas modalidades le llama más la atención y prefiere que nos veamos hoy a las 4:00 p.m. o mañana a las 8:00 a.m. (o si le queda mejor, mañana en la tarde o este fin de semana)? ¿Vendría en vehículo propio o le asignamos vehículo de la empresa?`,
          reminder: `Estimado/a Carlos Mendoza, le saluda Jean Carlos de Inversora Maruz S.A.S. 🤝

> Paso a recordarle con mucho gusto nuestra cita confirmada para conocer *Shalom* (La Pedrera · Casanare), programada para *hoy a las 4:00 p.m.* con vehículo de la empresa, conductor y equipo técnico calificado dispuesto especialmente para usted, saliendo desde nuestra oficina en Carrera 17 con Calle 19 esquina, Barrio La Esperanza, Yopal, Casanare.

✅ Su asesoría personalizada, el acompañamiento técnico en ruta y la logística son asumidos al 100% por Inversora Maruz, sin ningún costo para usted.

> Para nosotros su puntualidad y compromiso son fundamentales, ya que tenemos personal calificado y logística reservados exclusivamente para su recorrido. En caso de presentarse alguna eventualidad que le impida asistir, le agradezco enormemente confirmarme con anticipación para poder brindarle esta gran oportunidad a otra familia y aprovechar de la mejor manera el tiempo y los recursos de nuestro equipo. 🙌

¿Me confirma por favor con un *"Sí, confirmado"* que seguimos firmes para las *4:00 p.m.*?`,
          graphicRecommendations: [
            "Enviar 2 fotos aéreas de Shalom (shalom-1.jpg y shalom-2.jpg de capacitacion.grok.me) + plano PDF con vías de 12 m y 20 m.",
            "Adjuntar 1 foto de salida a terreno con vehículo y familias o foto de atención en la oficina de Barrio La Esperanza."
          ],
          grokmeTips: "Desde capacitacion.grok.me (ficha #16 Shalom) puedes descargar el Plano PDF oficial y 4 fotos aéreas de La Pedrera.",
          tacticalNote: "Ejemplo activo: prueba copiar un mensaje, cambiar de opción, marcar un resultado de cierre o escribir la siguiente respuesta de este cliente.",
          usedOption: 1,
          outcome: "respondio",
          feedbackNote: "Mostró interés en la entrega inmediata con $2M",
          createdAt: now
        }
      ]
    };

    return {
      version: 1,
      updatedAt: now,
      activeClientId: sampleClient.id,
      matrix,
      clients: [sampleClient]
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
          stored.matrix = { ...window.MARUZ_DATA.DEFAULT_MATRIX, ...(stored.matrix || {}) };
          return stored;
        }
      }
    } catch {
      // Fallback a localStorage
    }

    try {
      const raw = localStorage.getItem(LS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.clients)) {
          parsed.matrix = { ...window.MARUZ_DATA.DEFAULT_MATRIX, ...(parsed.matrix || {}) };
          return parsed;
        }
      }
    } catch {
      // Seed por defecto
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
      // Sigue a localStorage
    }

    // Guarda versión ligera en localStorage (sin imágenes base64 pesadas) como respaldo secundario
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
      // Ignora si localStorage está lleno; IndexedDB guarda todo completo
    }
  }

  function loadAiConfig() {
    const defaults = {
      provider: "auto",
      keyProvider: "gemini",
      apiKey: "",
      model: "gemini-2.5-flash",
      customEndpoint: "",
      enforceQuoteRule: true,
      syncRoomKey: ""
    };
    try {
      const raw = localStorage.getItem(AI_LS_KEY);
      if (!raw) return defaults;
      return { ...defaults, ...JSON.parse(raw) };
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
    loadState,
    saveState,
    loadAiConfig,
    saveAiConfig,
    compressImageFile
  };
})();
