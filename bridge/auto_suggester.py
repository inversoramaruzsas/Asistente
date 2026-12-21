"""
Generador Inmediato de Próximo Paso Comercial para el Puente Local Asistente Maruz.
- Cuando el puente registra o actualiza una conversación (incluyendo transcripciones de audios),
  genera DE INMEDIATO la sugerencia lista para copiar y pegar (Opción 1, Opción 2, Recordación,
  recomendaciones gráficas de capacitacion.grok.me y nota táctica) dentro de SQLite.
- Respeta la etapa 'resuelto' (sabe qué sugerencia ya fue enviada al cliente para no repetir).
- Cascada de motores (cero dependencia obligatoria de pegar API Key en el navegador):
  1. GEMINI_API_KEY de .env local (o heredada de auto_responder_finca_raiz/.env)
  2. Cloudflare Workers AI (CLOUDFLARE_WORKER_URL/api/ai)
  3. Motor Comercial Nativo Maruz en Python (inmediato, 100% local, precios Shalom y 24 proyectos)
"""

import json
import re
import urllib.request
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

import config

BOGOTA_TZ = timezone(timedelta(hours=-5))

OFFICE_ADDRESS = "Carrera 17 con Calle 19 esquina, Barrio La Esperanza, Yopal, Casanare"
GROKME_BASE = "https://capacitacion.grok.me"

PROJECTS_CATALOG = [
    {
        "id": "shalom",
        "name": "Shalom",
        "vereda": "La Pedrera · Casanare",
        "area": "90 m² (6×15 m)",
        "dist_km": 6.12,
        "keywords": ["shalom", "pedrera", "10 millones", "12 millones", "bono", "300.000", "300 mil", "500.000"],
        "graphic": "Enviar 2 fotos aéreas de Shalom (shalom-1.jpg y shalom-2.jpg de capacitacion.grok.me) + plano PDF de vías de 12 m y 20 m + foto de atención en oficina La Esperanza.",
        "grokme": [
            f"Ficha #16 Shalom en {GROKME_BASE}: fotos aéreas shalom-1..4.jpg y plano PDF oficial.",
            "Complementar con foto real de salida a terreno o vehículo de la empresa.",
        ],
    },
    {
        "id": "pentecostes",
        "name": "Pentecostés",
        "vereda": "San Rafael de Morichal · Casanare",
        "area": "90 m² (6×15 m)",
        "dist_km": 8.24,
        "keywords": ["pentecostes", "pentecostés", "morichal", "839", "visor"],
        "graphic": "Enviar video real de avance de obra de Pentecostés (2023-2026) + vista 360° + plano del visor de 839 lotes desde capacitacion.grok.me.",
        "grokme": [
            f"Ficha #01 Pentecostés en {GROKME_BASE}: 6 videos reales, vista 360° y plano PDF.",
        ],
    },
    {
        "id": "prados-del-llano",
        "name": "Prados del Llano",
        "vereda": "Yopal · Casanare",
        "area": "90 m²",
        "dist_km": 9.0,
        "keywords": ["prados", "prados del llano"],
        "graphic": "Enviar fotos aéreas, plano de ubicación y avances de vías de Prados del Llano desde capacitacion.grok.me.",
        "grokme": [f"Consultar ficha Prados del Llano en {GROKME_BASE} para plano y fotos aéreas."],
    },
    {
        "id": "villa-del-sol",
        "name": "Villa del Sol",
        "vereda": "Yopal · Casanare",
        "area": "90 m²",
        "dist_km": 8.0,
        "keywords": ["villa del sol"],
        "graphic": "Enviar plano PDF, fotos aéreas y video de acceso a Villa del Sol desde capacitacion.grok.me.",
        "grokme": [f"Consultar ficha Villa del Sol en {GROKME_BASE}."],
    },
    {
        "id": "campestre",
        "name": "Proyectos Campestres Maruz",
        "vereda": "Casanare",
        "area": "Lotes campestres",
        "dist_km": 12.0,
        "keywords": ["campestre", "finca", "parcela", "hectarea", "hectárea", "1000 m"],
        "graphic": "Enviar fotos aéreas de zonas campestres + video de salida a terreno con vehículo de la empresa.",
        "grokme": [f"Revisar portafolio campestre en {GROKME_BASE}."],
    },
]


def _normalize(text: str) -> str:
    s = str(text or "").lower()
    repl = {"á": "a", "é": "e", "í": "i", "ó": "o", "ú": "u", "ñ": "n"}
    for k, v in repl.items():
        s = s.replace(k, v)
    return s


def detect_project(text: str, current_id: str = "shalom") -> Dict[str, Any]:
    norm = _normalize(text)
    for proj in PROJECTS_CATALOG:
        if any(_normalize(kw) in norm for kw in proj["keywords"]):
            return proj
    for proj in PROJECTS_CATALOG:
        if proj["id"] == current_id:
            return proj
    return PROJECTS_CATALOG[0]


def _count_words(text: str) -> int:
    return len(re.findall(r"[0-9A-Za-zÁÉÍÓÚÜÑáéíóúüñ$%]+", text or ""))


def apply_quote_rule(text: str) -> str:
    out_lines = []
    for line in str(text or "").split("\n"):
        trimmed = line.strip()
        if not trimmed or trimmed.startswith("> ") or trimmed.startswith("•") or trimmed.startswith("- "):
            out_lines.append(line)
            continue
        if _count_words(trimmed) > 20:
            out_lines.append(f"> {trimmed}")
        else:
            out_lines.append(line)
    return "\n".join(out_lines)


def _get_yopal_schedule() -> Dict[str, str]:
    now = datetime.now(BOGOTA_TZ)
    h = now.hour
    if h < 12:
        greeting = "Buenos días"
    elif h < 19:
        greeting = "Buenas tardes"
    else:
        greeting = "Buenas noches"

    if h < 9:
        primary = "hoy a las 10:00 a.m. o hoy a las 2:00 p.m."
        secondary = "hoy a las 4:00 p.m. o mañana a las 8:00 a.m."
    elif h < 13:
        primary = "hoy a las 2:00 p.m. o hoy a las 4:00 p.m."
        secondary = "mañana a las 8:00 a.m. o mañana a las 10:00 a.m."
    elif h < 15:
        primary = "hoy a las 4:00 p.m. o mañana a las 8:00 a.m."
        secondary = "mañana a las 10:00 a.m. o mañana a las 2:00 p.m."
    else:
        primary = "mañana a las 8:00 a.m. o mañana a las 10:00 a.m."
        secondary = "mañana a las 2:00 p.m. o mañana a las 4:00 p.m."

    return {"greeting": greeting, "primaryPair": primary, "secondaryPair": secondary}


def _extract_json_block(raw_text: str) -> Optional[Dict[str, Any]]:
    cleaned = str(raw_text or "").strip()
    m = re.search(r"```(?:json)?\s*([\s\S]*?)```", cleaned, re.IGNORECASE)
    if m:
        cleaned = m.group(1).strip()
    start = cleaned.find("{")
    end = cleaned.rfind("}")
    if start != -1 and end != -1:
        cleaned = cleaned[start : end + 1]
    try:
        return json.loads(cleaned)
    except Exception:
        return None


def _build_conversation_transcript(client: Dict[str, Any]) -> str:
    lines: List[str] = []
    for m in (client.get("messages") or [])[-24:]:
        role = m.get("role", "")
        if role == "assistant":
            sent_tag = " [RESUELTO / YA ENVIADO AL CLIENTE]" if m.get("resolved") else " [Sugerencia previa no marcada como enviada]"
            opt = (m.get("option1") or "")[:360]
            lines.append(f"ASISTENTE{sent_tag}: {opt}")
        elif role == "feedback":
            lines.append(f"ESTADO/NOTA ASESOR: {m.get('text', '')}")
        elif role in ("history_advisor",):
            lines.append(f"ASESOR JEAN CARLOS (WhatsApp): {m.get('text', '')}")
        else:
            audio_tag = " [AUDIO TRANSCRITO]" if m.get("audioUrl") or m.get("isAudio") else ""
            lines.append(f"CLIENTE{audio_tag}: {m.get('text', '')}")
    return "\n".join(lines)


def _call_gemini_suggester(client: Dict[str, Any], proj: Dict[str, Any], schedule: Dict[str, str]) -> Optional[Dict[str, Any]]:
    if not config.GEMINI_API_KEY:
        return None
    transcript = _build_conversation_transcript(client)
    sys_prompt = (
        "Eres el asistente comercial de Inversora Maruz S.A.S. en Yopal, Casanare (Cra 17 con Cll 19 esquina, Barrio La Esperanza). "
        "Hablas en primera persona como el asesor Jean Carlos, SIEMPRE de 'usted' (nunca tutear), formal, resolutorio y profesional. "
        "NUNCA digas que eres una guía. Entrega mensajes listos para copiar y pegar en WhatsApp (RESPONDE -> MOTIVA -> CIERRA con 14 cierres efectivos, doble alternativa, urgencia y miopía de valor). "
        "Precios vigentes Shalom (90 m², La Pedrera, 6 km de Yopal): Contado $12.000.000 menos bono $2.000.000 = $10.000.000; "
        "Crédito entrega inmediata: inicial $2.000.000 + saldo $18.000.000 en 36 cuotas de $500.000; "
        "Opción básica: $30.000.000 en 100 cuotas de $300.000 (firma contrato con la 1.ª cuota y entrega al acumular $3.500.000). "
        "Horarios oficiales citas: 8:00 a.m., 10:00 a.m., 2:00 p.m., 4:00 p.m. Priorizar visita inmediata con vehículo de la empresa (conductor + equipo técnico 100% asumido por la empresa sin costo) o vehículo propio, pidiendo puntualidad y aviso previo para ceder la oportunidad a otra familia. "
        "Si un párrafo supera 20 palabras, inicia esa línea con '> '. "
        "Respeta lo ya enviado (mensajes marcados [RESUELTO / YA ENVIADO AL CLIENTE] o ASESOR JEAN CARLOS) para continuar coherentemente sin repetir saludos ni información ya dada.\n"
        "Responde EXCLUSIVAMENTE en JSON con estas claves: "
        '{"aiAnalysis":"...","option1":"...","closingTechnique1":"...","option2":"...","closingTechnique2":"...","reminder":"...","graphicRecommendations":["..."],"grokmeTips":["..."],"tacticalNote":"...","suggestedStage":"contacto|cita_programada|visita_terreno|pronto_cierre"}'
    )
    user_prompt = (
        f"Cliente ID: {client.get('phone')} · Nombre: {client.get('name') or 'Sin nombre'} · "
        f"Proyecto: {proj['name']} · Etapa actual: {client.get('stage', 'contacto')}\n"
        f"Saludo/horarios prioritarios actuales en Yopal: {schedule['greeting']} | {schedule['primaryPair']} (alternativa: {schedule['secondaryPair']}).\n\n"
        f"HISTORIAL COMPLETO DE LA CONVERSACIÓN:\n{transcript}\n\n"
        "Analiza la conversación completa (incluyendo cualquier audio transcrito) y genera el PRÓXIMO PASO inmediato en JSON."
    )
    payload = {
        "systemInstruction": {"parts": [{"text": sys_prompt}]},
        "contents": [{"role": "user", "parts": [{"text": user_prompt}]}],
        "generationConfig": {"temperature": 0.65, "responseMimeType": "application/json"},
    }
    for model in ("gemini-2.5-flash", "gemini-2.0-flash", "gemini-flash-lite-latest"):
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={config.GEMINI_API_KEY}"
        req = urllib.request.Request(
            url,
            data=json.dumps(payload).encode("utf-8"),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        try:
            with urllib.request.urlopen(req, timeout=28) as resp:
                data = json.loads(resp.read().decode("utf-8"))
                raw = (
                    data.get("candidates", [{}])[0]
                    .get("content", {})
                    .get("parts", [{}])[0]
                    .get("text", "")
                )
                parsed = _extract_json_block(raw)
                if parsed and parsed.get("option1"):
                    parsed["_engineUsed"] = f"Gemini Puente Local ({model})"
                    parsed["_isRealAI"] = True
                    return parsed
        except Exception:
            continue
    return None


def _generate_native_suggestion(client: Dict[str, Any], proj: Dict[str, Any], schedule: Dict[str, str]) -> Dict[str, Any]:
    msgs = client.get("messages") or []
    last_client = next((m for m in reversed(msgs) if m.get("role") in ("client", "history_client", "context_client")), None)
    last_text = (last_client or {}).get("text", "")
    norm = _normalize(last_text)
    already_talked = any(m.get("role") in ("history_advisor", "assistant") and (m.get("role") == "history_advisor" or m.get("resolved")) for m in msgs)

    name = (client.get("name") or "").strip()
    greet = f"{schedule['greeting']}, {name}" if name and not re.match(r"^\+?\d[\d\s-]+$", name) else schedule["greeting"]
    intro = (
        f"{greet}, continuando con nuestra conversación"
        if already_talked
        else f"{greet}, le saluda Jean Carlos, asesor de Inversora Maruz S.A.S."
    )

    vehicle_block = (
        "Le brindo asesoría totalmente personalizada y, si lo desea, disponemos de un vehículo de la empresa con "
        "conductor y equipo técnico calificado para acompañarlo en la ruta (o si prefiere ir en vehículo propio, "
        "no hay ningún problema). Todo esto lo asume 100% Inversora Maruz sin ningún costo para usted; por eso le "
        "agradezco confirmar con puntualidad su asistencia y, ante cualquier eventualidad, avisarnos con tiempo para "
        "darle la oportunidad a otra familia."
    )

    is_shalom = proj["id"] == "shalom"
    shalom_plans = (
        "🏡 *Proyecto Shalom* (Vereda La Pedrera · 90 m² · a solo 6 km de Yopal):\n"
        "• *Contado con bono:* Precio $12.000.000 menos *bono de $2.000.000* → le queda en *$10.000.000* 🔥\n"
        "• *Entrega inmediata:* Inicial de *$2.000.000* + saldo de $18.000.000 en *36 cuotas de $500.000* 🔑\n"
        "• *Opción básica:* Terreno en $30.000.000 con *100 cuotas de $300.000* (firma contrato desde la 1.ª cuota y entrega del terreno al acumular $3.500.000) ✅"
    )

    asks_price = any(k in norm for k in ("precio", "cuota", "valor", "vale", "contado", "inicial", "financia", "plan", "bono", "shalom"))
    asks_location = any(k in norm for k in ("ubicacion", "donde", "queda", "mapa", "plano", "via", "direccion", "oficina"))
    asks_visit = any(k in norm for k in ("cita", "visita", "ir", "conocer", "terreno", "manana", "hoy", "tarde", "agenda", "sabado", "domingo"))
    has_audio = bool(last_client and (last_client.get("audioUrl") or last_client.get("isAudio")))

    if asks_price or (not asks_location and not asks_visit):
        c1 = "Doble Alternativa + Urgencia de Agenda"
        c2 = "Miopía de Valor + Compromiso de Vehículo"
        plan_text = (
            shalom_plans
            if is_shalom
            else f"🏡 *{proj['name']}* ({proj['vereda']} · {proj['area']}): disponibilidad preferencial en asesoría personalizada."
        )
        opt2_highlight = (
            "Hoy *Shalom* tiene la oportunidad más fuerte: *$10.000.000 de contado con bono*, *entrega inmediata* con $2.000.000 de inicial y cuotas de $500.000, o iniciar hoy mismo firmando contrato con la primera cuota de *$300.000*."
            if is_shalom
            else f"En *{proj['name']}* ({proj['vereda']}) contamos con excelentes ubicaciones y facilidades directas."
        )
        opt1 = (
            f"{intro}. Con mucho gusto le comparto las condiciones vigentes de *{proj['name']}* para que elija el plan que mejor se ajuste a su meta patrimonial:\n\n"
            f"{plan_text}\n\n"
            f"{vehicle_block}\n\n"
            f"📍 Oficina: {OFFICE_ADDRESS}.\n\n"
            f"Tengo cupos prioritarios disponibles *{schedule['primaryPair']}* (horarios oficiales 8:00 a.m., 10:00 a.m., 2:00 p.m. y 4:00 p.m.). ¿Cuál de los dos horarios le queda mejor para revisar el plano y reservar su visita?"
        )
        opt2 = (
            f"{intro}. Qué excelente decisión avanzar por su terreno propio en Casanare 🌟\n\n"
            f"{opt2_highlight}\n\n"
            f"{vehicle_block}\n\n"
            f"Cuénteme, ¿cuál modalidad le llama más la atención y prefiere que nos veamos *{schedule['primaryPair']}* o *{schedule['secondaryPair']}*? ¿Vendría en vehículo propio o le asignamos vehículo de la empresa?"
        )
        stage = "contacto"
    elif asks_visit:
        c1 = "Cierre por Compromiso de Vehículo + Doble Alternativa"
        c2 = "Cierre Asumido + Urgencia de Cupo"
        opt1 = (
            f"{intro}. ¡Excelente! Vamos a separar de una vez su cupo para conocer *{proj['name']}* ({proj['vereda']}) 🚗\n\n"
            f"{vehicle_block}\n\n"
            f"📍 Punto de encuentro: {OFFICE_ADDRESS}.\n\n"
            f"En este momento tengo disponibilidad prioritaria *{schedule['primaryPair']}* (o si prefiere, *{schedule['secondaryPair']}*). ¿Cuál horario le confirmo y vendría en vehículo propio o con vehículo de la empresa?"
        )
        opt2 = (
            f"{intro}. Con mucho gusto le dejo agendada su asesoría personalizada y recorrido a *{proj['name']}* sin ningún costo para usted ✅\n\n"
            f"{vehicle_block}\n\n"
            f"Para reservar su salida técnica, ¿lo agendo *{schedule['primaryPair']}* o le sirve mejor el fin de semana? Confírmeme por favor su nombre completo y si requiere vehículo de la empresa."
        )
        stage = "cita_programada"
    else:
        c1 = "Cierre Condicional + Doble Alternativa"
        c2 = "Prueba Social + Miopía de Valor"
        opt1 = (
            f"{intro}. *{proj['name']}* está ubicado en *{proj['vereda']}* (a solo ~{proj['dist_km']} km de Yopal), con excelentes vías y alta proyección de valorización 📍\n\n"
            f"📍 Nuestra oficina principal está en {OFFICE_ADDRESS}.\n\n"
            f"{vehicle_block}\n\n"
            f"Si revisamos hoy mismo el plano y salimos a conocer la ubicación real, ¿le queda mejor *{schedule['primaryPair']}* o *{schedule['secondaryPair']}*?"
        )
        opt2 = (
            f"{intro}. Claro que sí, le comparto la ubicación y plano de *{proj['name']}* ({proj['vereda']}) 🗺️\n\n"
            f"Nada reemplaza caminar el terreno con nuestro equipo técnico para ver accesos, entorno y elegir el mejor lote sin ningún costo para usted.\n\n"
            f"¿Le aparto cupo *{schedule['primaryPair']}* en oficina o saliendo directo a terreno? Indíqueme si viene en vehículo propio o le disponemos vehículo de la empresa."
        )
        stage = "contacto"

    reminder = (
        f"{greet}, le saluda Jean Carlos de Inversora Maruz S.A.S. 🤝\n\n"
        f"Paso a recordarle nuestra cita para conocer *{proj['name']}* ({proj['vereda']}), saliendo desde nuestra oficina en {OFFICE_ADDRESS}.\n\n"
        f"Recuerde que la asesoría personalizada, el vehículo de la empresa, conductor y equipo técnico son asumidos 100% por Inversora Maruz sin ningún costo para usted. Si llegara a presentarse alguna eventualidad, le agradezco avisarnos con anticipación para darle esta oportunidad a otra familia 🙌\n\n"
        f"¿Me confirma por favor con un *\"Sí, confirmado\"*?"
    )

    audio_note = " (incluyó nota de voz transcrita)" if has_audio else ""
    return {
        "aiAnalysis": f"Escaneo automático del puente{audio_note}: cliente interesado en {proj['name']}. Próximo paso generado de inmediato para acelerar cita y visita a terreno.",
        "option1": apply_quote_rule(opt1),
        "closingTechnique1": c1,
        "option2": apply_quote_rule(opt2),
        "closingTechnique2": c2,
        "reminder": apply_quote_rule(reminder),
        "graphicRecommendations": [proj["graphic"]],
        "grokmeTips": proj["grokme"],
        "tacticalNote": "Copia Opción 1 o Opción 2, envíala en WhatsApp y luego toca '✅ Marcar Resuelto' para registrar que ya fue enviada.",
        "suggestedStage": stage,
        "_engineUsed": "Motor Comercial Local Puente Maruz",
        "_isRealAI": False,
    }


def _build_antigravity_prompt(client: Dict[str, Any], proj: Dict[str, Any], schedule: Dict[str, str]) -> str:
    transcript = _build_conversation_transcript(client)
    return (
        "Actúa como el asistente comercial de Inversora Maruz S.A.S. en Yopal, Casanare (Cra 17 con Cll 19 esquina, Barrio La Esperanza). "
        "Hablas en primera persona como el asesor Jean Carlos, SIEMPRE de 'usted' (nunca tutear), formal, resolutorio y profesional. "
        "NUNCA digas que eres una guía. Entrega mensajes listos para copiar y pegar en WhatsApp (RESPONDE -> MOTIVA -> CIERRA con los 14 cierres efectivos, doble alternativa, urgencia y miopía de valor). "
        "Precios vigentes Shalom (90 m², La Pedrera, 6 km de Yopal): Contado $12.000.000 menos bono $2.000.000 = $10.000.000; "
        "Crédito entrega inmediata: inicial $2.000.000 + saldo $18.000.000 en 36 cuotas de $500.000; "
        "Opción básica: $30.000.000 en 100 cuotas de $300.000 (firma contrato con la 1.ª cuota y entrega al acumular $3.500.000). "
        "Horarios oficiales citas: 8:00 a.m., 10:00 a.m., 2:00 p.m., 4:00 p.m. Priorizar visita inmediata con vehículo de la empresa (conductor + equipo técnico 100% asumido por la empresa sin costo) o vehículo propio, pidiendo puntualidad y aviso previo para ceder la oportunidad a otra familia. "
        "Si un párrafo supera 20 palabras, inicia esa línea con '> '. "
        "Respeta lo ya enviado (mensajes marcados [RESUELTO / YA ENVIADO AL CLIENTE] o ASESOR JEAN CARLOS) para continuar coherentemente sin repetir saludos ni información ya dada.\n\n"
        f"Cliente ID: {client.get('phone')} · Nombre: {client.get('name') or 'Sin nombre'} · "
        f"Proyecto: {proj['name']} · Etapa actual: {client.get('stage', 'contacto')}\n"
        f"Saludo/horarios prioritarios actuales en Yopal: {schedule['greeting']} | {schedule['primaryPair']} (alternativa: {schedule['secondaryPair']}).\n\n"
        f"HISTORIAL COMPLETO DE LA CONVERSACIÓN:\n{transcript}\n\n"
        "Responde EXCLUSIVAMENTE en JSON válido (sin texto adicional) con estas claves exactas:\n"
        '{"aiAnalysis":"...","option1":"...","closingTechnique1":"...","option2":"...","closingTechnique2":"...","reminder":"...","graphicRecommendations":["..."],"grokmeTips":["..."],"tacticalNote":"...","suggestedStage":"contacto|cita_programada|visita_terreno|pronto_cierre"}'
    )


def _call_cloudflare_worker_ai(client: Dict[str, Any], proj: Dict[str, Any], schedule: Dict[str, str]) -> Optional[Dict[str, Any]]:
    if not config.CLOUDFLARE_WORKER_URL:
        return None
    prompt = _build_antigravity_prompt(client, proj, schedule)
    payload = {
        "systemPrompt": "Eres el asistente comercial de Inversora Maruz S.A.S. Devuelve solo JSON válido.",
        "turns": [{"role": "user", "content": prompt}],
        "images": [],
    }
    try:
        req = urllib.request.Request(
            f"{config.CLOUDFLARE_WORKER_URL}/api/ai",
            data=json.dumps(payload).encode("utf-8"),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=26) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            parsed = data.get("parsed") if isinstance(data, dict) else None
            if isinstance(parsed, dict) and parsed.get("option1"):
                parsed["_engineUsed"] = f"Cloudflare Workers AI ({data.get('model') or 'Llama 3.3'})"
                parsed["_isRealAI"] = True
                return parsed
    except Exception:
        pass
    return None


def generate_next_step(client: Dict[str, Any]) -> Dict[str, Any]:
    """
    Genera de inmediato el próximo paso comercial SIN requerir API Key:
    1. Antigravity Local (sesión activa en este PC Windows 11)
    2. Cloudflare Workers AI nativa (si hay CLOUDFLARE_WORKER_URL configurada)
    3. Gemini API opcional (solo si el usuario activó MARUZ_USE_API_KEY=1)
    4. Motor Comercial Nativo Maruz en Python (inmediato y 100% local)
    """
    import antigravity_local

    msgs = client.get("messages") or []
    combined_text = " ".join(str(m.get("text") or "") for m in msgs[-10:])
    proj = detect_project(combined_text, client.get("projectId") or "shalom")
    client["projectId"] = proj["id"]
    schedule = _get_yopal_schedule()

    res = antigravity_local.generate_with_antigravity(_build_antigravity_prompt(client, proj, schedule))
    if not res:
        res = _call_cloudflare_worker_ai(client, proj, schedule)
    if not res and config.USE_EXTERNAL_API_KEY:
        res = _call_gemini_suggester(client, proj, schedule)
    if not res:
        res = _generate_native_suggestion(client, proj, schedule)

    now_iso = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
    return {
        "id": f"msg_auto_{int(datetime.now().timestamp() * 1000)}",
        "role": "assistant",
        "mode": "auto_bridge",
        "autoGenerated": True,
        "resolved": False,
        "resolvedAt": None,
        "isRealAI": bool(res.get("_isRealAI")),
        "aiAnalysis": str(res.get("aiAnalysis") or ""),
        "engineUsed": str(res.get("_engineUsed") or "Motor Comercial Local Puente Maruz"),
        "fallbackWarning": "",
        "option1": apply_quote_rule(res.get("option1") or ""),
        "closingTechnique1": str(res.get("closingTechnique1") or "Doble Alternativa"),
        "option2": apply_quote_rule(res.get("option2") or ""),
        "closingTechnique2": str(res.get("closingTechnique2") or "Miopía de Valor"),
        "reminder": apply_quote_rule(res.get("reminder") or ""),
        "graphicRecommendations": list(res.get("graphicRecommendations") or [proj["graphic"]]),
        "grokmeTips": list(res.get("grokmeTips") or proj["grokme"]),
        "tacticalNote": str(res.get("tacticalNote") or ""),
        "usedOption": None,
        "outcome": None,
        "feedbackNote": "",
        "createdAt": now_iso,
    }
