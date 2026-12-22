"""
Generador Inmediato de Próximo Paso Comercial para el Puente Local Asistente Maruz (Jean Carlos).
- Incluye el portafolio completo de 24 proyectos reales de Inversora Maruz S.A.S. en Casanare.
- Aplica la estructura comercial corta RESPONDE -> MOTIVA -> CIERRA con saltos de línea, emojis,
  saludo exacto según hora de Yopal y cierre con CTA claro para el siguiente paso.
- Cascada de motores (cero dependencia obligatoria de pegar API Key en el navegador):
  1. Antigravity Local (sesión activa en el PC Windows 11)
  2. Cloudflare Workers AI (CLOUDFLARE_WORKER_URL/api/ai)
  3. GEMINI_API_KEY opcional (si MARUZ_USE_API_KEY=1)
  4. Motor Comercial Nativo Maruz en Python (inmediato, 100% local, 24 proyectos)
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
ATLAS_URL = "https://inversoramaruzsas.github.io/Maruz/"

PROJECTS_CATALOG: List[Dict[str, Any]] = [
    {
        "id": "shalom",
        "num": "16",
        "name": "Shalom",
        "category": "Terrenos",
        "vereda": "La Pedrera · Casanare",
        "area": "90 m² (6×15 m)",
        "dist_km": 6.12,
        "offer": "Contado $10M (con bono $2M) · Entrega inmediata $2M + 36×$500k · Básica 100×$300k (entrega al acumular $3.5M)",
        "maps_url": "https://www.google.com/maps?q=5.268375,-72.357294",
        "keywords": ["shalom", "pedrera", "10 millones", "12 millones", "bono", "300.000", "300 mil"],
        "graphic": "Enviar 2 fotos aéreas de Shalom (shalom-1.jpg y shalom-2.jpg de capacitacion.grok.me) + plano PDF + foto de oficina La Esperanza.",
        "grokme": [
            f"Ficha #16 Shalom en {GROKME_BASE}: fotos aéreas shalom-1..4.jpg y plano PDF oficial.",
            "Complementar con foto real de salida a terreno o vehículo de la empresa.",
        ],
    },
    {
        "id": "cristo-santo",
        "num": "12",
        "name": "Cristo Santo",
        "category": "Terrenos",
        "vereda": "La Guafilla · Casanare",
        "area": "90 m² (6×15 m)",
        "dist_km": 1.8,
        "offer": "Contado $25M · Crédito $35M · Inicial desde $350k (medianeros 99×$350k) o $2M (esquineros 132×$250k)",
        "maps_url": "https://www.google.com/maps?q=5.297964,-72.43855",
        "keywords": ["cristo santo", "guafilla", "ciudadela", "variante"],
        "graphic": "Enviar video de apertura de vía por La Guafilla + captura aérea cristo-1.jpg + plano de ciudadela.",
        "grokme": [f"Ficha #12 Cristo Santo en {GROKME_BASE}: 6 videos de avances, fotos aéreas y plano PDF."],
    },
    {
        "id": "samara",
        "num": "02",
        "name": "Samara",
        "category": "Terrenos",
        "vereda": "San Rafael de Morichal · Casanare",
        "area": "90 m² (6×15 m)",
        "dist_km": 3.0,
        "offer": "Contado $30M · Crédito $35M · Inicial $1M · 136 cuotas de $250k",
        "maps_url": "https://www.google.com/maps?q=5.260708,-72.424522",
        "keywords": ["samara"],
        "graphic": "Enviar enlace Vista 360° + fotos de campo samara-1.jpg / samara-2.jpg.",
        "grokme": [f"Ficha #02 Samara en {GROKME_BASE}: Vista 360° y fotos de campo."],
    },
    {
        "id": "pentecostes",
        "num": "01",
        "name": "Pentecostés",
        "category": "Terrenos",
        "vereda": "San Rafael de Morichal · Casanare",
        "area": "90 m² (6×15 m)",
        "dist_km": 8.24,
        "offer": "Contado $25M · Crédito $30M · Inicial $10M (separación desde $1M) · ~57 cuotas de $350k",
        "maps_url": "https://www.google.com/maps?q=5.2434,-72.409928",
        "keywords": ["pentecostes", "pentecostés", "morichal", "839", "visor"],
        "graphic": "Enviar foto aérea de casas y vías construidas (pentecostes-aerea-b.jpg) + video de avances + visor de 839 lotes.",
        "grokme": [f"Ficha #01 Pentecostés en {GROKME_BASE}: 6 videos reales, vista 360° y plano PDF."],
    },
    {
        "id": "elohim",
        "num": "20",
        "name": "Elohim",
        "category": "Terrenos",
        "vereda": "Tilodirán · Casanare",
        "area": "200 m² (10×20 m)",
        "dist_km": 35.0,
        "offer": "Contado $10M · Crédito $15M · Inicial $500k · ~41 cuotas de $350k",
        "maps_url": "https://www.google.com/maps?q=5.121969,-72.201008",
        "keywords": ["elohim", "tilodiran", "tilodirán", "200 m"],
        "graphic": "Enviar plano PDF destacando área doble de 200 m² + fotos aéreas elohim-1.jpg y elohim-2.jpg.",
        "grokme": [f"Ficha #20 Elohim en {GROKME_BASE}: plano PDF y fotos aéreas."],
    },
    {
        "id": "luz-de-horizonte",
        "num": "24",
        "name": "Luz de Horizonte",
        "category": "Terrenos",
        "vereda": "Casanare (Manzanas A–I)",
        "area": "90 m² (Manzanas A–I)",
        "dist_km": None,
        "offer": "Consultar ubicación exacta y tabla comercial vigente en asesoría personalizada",
        "maps_url": None,
        "keywords": ["luz de horizonte", "horizonte"],
        "graphic": "Compartir plano HD de Manzanas A–I desde el Atlas Maruz y foto de oficina La Esperanza.",
        "grokme": [f"Plano HD de Luz de Horizonte disponible en Atlas Maruz ({ATLAS_URL})."],
    },
    {
        "id": "tierra-prometida",
        "num": "03",
        "name": "Tierra Prometida",
        "category": "Parcelas",
        "vereda": "Yopitos · Casanare",
        "area": "1.000 m² (20×50) y 300 m² (Etapa 5)",
        "dist_km": 18.0,
        "offer": "1.000 m²: Contado $30M · Crédito $35M · Etapa 2 entrega inmediata $2M + 132×$250k (o inicial desde $500k) | 300 m²: Contado $20M",
        "maps_url": "https://www.google.com/maps?q=5.176372,-72.338821",
        "keywords": ["tierra prometida", "yopitos"],
        "graphic": "Enviar foto aérea de acceso pavimentado (tierra-via.jpg) + enlace Vista 360° + video de avances.",
        "grokme": [f"Ficha #03 Tierra Prometida en {GROKME_BASE}: 11 videos, Vista 360° y plano PDF."],
    },
    {
        "id": "asiel",
        "num": "05",
        "name": "Asiel",
        "category": "Parcelas",
        "vereda": "Tiestal · Casanare",
        "area": "1.000 m² (20×50 m)",
        "dist_km": 18.6,
        "offer": "Contado $35M · Crédito $40M · Inicial $2M · ~109 cuotas de $350k",
        "maps_url": "https://www.google.com/maps?q=5.279828,-72.215081",
        "keywords": ["asiel"],
        "graphic": "Enviar plano PDF de parcelas + foto de acceso pavimentado (asiel-entorno-a.jpg) + Vista 360°.",
        "grokme": [f"Ficha #05 Asiel en {GROKME_BASE}: plano PDF, 2 videos y Vista 360°."],
    },
    {
        "id": "abiel",
        "num": "08",
        "name": "Abiel",
        "category": "Parcelas",
        "vereda": "Tiestal · Casanare",
        "area": "1.000 m² (20×50 m)",
        "dist_km": 21.2,
        "offer": "Contado $30M · Crédito $35M · Inicial $2M · 132 cuotas de $250k",
        "maps_url": "https://www.google.com/maps?q=5.266339,-72.221339",
        "keywords": ["abiel", "tiestal"],
        "graphic": "Enviar fotos aéreas de cultivos reales (abiel-cultivos-a.jpg) + video de entrega de parcelas.",
        "grokme": [f"Ficha #08 Abiel en {GROKME_BASE}: 5 videos de entregas/cultivos, Vista 360° y plano PDF."],
    },
    {
        "id": "santa-gracia",
        "num": "06",
        "name": "Santa Gracia",
        "category": "Parcelas",
        "vereda": "Tacarimena · Casanare",
        "area": "1.000 m² (20×50 m)",
        "dist_km": 24.0,
        "offer": "Contado $30M · Crédito $35M · Inicial $500k · 138 cuotas de $250k",
        "maps_url": "https://www.google.com/maps?q=5.343022,-72.195806",
        "keywords": ["santa gracia"],
        "graphic": "Enviar plano campestre PDF + fotos aéreas santa-1.jpg / santa-2.jpg + enlace Vista 360°.",
        "grokme": [f"Ficha #06 Santa Gracia en {GROKME_BASE}: plano PDF, fotos aéreas y Vista 360°."],
    },
    {
        "id": "leche-miel",
        "num": "10",
        "name": "Leche Miel",
        "category": "Parcelas",
        "vereda": "La Alemania · Casanare",
        "area": "1.000 m² (20×50 m)",
        "dist_km": 33.0,
        "offer": "Parcelas productivas de 1.000 m² sobre corredor Tilodirán (precio vigente en asesoría)",
        "maps_url": "https://www.google.com/maps?q=5.124892,-72.25335",
        "keywords": ["leche miel", "leche y miel", "alemania"],
        "graphic": "Enviar video de sobrevuelo + plano productivo PDF + enlace Vista 360°.",
        "grokme": [f"Ficha #10 Leche Miel en {GROKME_BASE}: video de sobrevuelo, Vista 360° y plano PDF."],
    },
    {
        "id": "jireh",
        "num": "04",
        "name": "Jireh",
        "category": "Campestre",
        "vereda": "El Caimán · Casanare",
        "area": "500 m² (20×25 m)",
        "dist_km": 7.35,
        "offer": "Contado $35M · Crédito $40M · Inicial $5M (ENTREGA INMEDIATA) · 70 cuotas de $500k",
        "maps_url": "https://www.google.com/maps?q=5.303467,-72.2974",
        "keywords": ["jireh", "caiman", "caimán", "salle"],
        "graphic": "Enviar foto aérea de parcelas y palmas (jireh-aerea-a.jpg / b.jpg) + video sobrevuelo.",
        "grokme": [f"Ficha #04 Jireh en {GROKME_BASE}: 12 videos de sobrevuelo, fotoesfera y plano PDF."],
    },
    {
        "id": "ian",
        "num": "21",
        "name": "Ian",
        "category": "Campestre",
        "vereda": "Sirivana · Casanare",
        "area": "500 m² (20×25 m, 70 lotes)",
        "dist_km": 10.0,
        "offer": "Proyecto campestre compacto de 70 lotes a 10 km de Yopal (disponibilidad en cita)",
        "maps_url": "https://www.google.com/maps?q=5.353397,-72.307692",
        "keywords": ["proyecto ian", "lote ian", "lotes ian", "campestre ian"],
        "graphic": "Enviar plano campestre PDF + fotos ian-1.jpg destacando cercanía (10 km de Yopal).",
        "grokme": [f"Ficha #21 Ian en {GROKME_BASE}: plano PDF y fotos aéreas."],
    },
    {
        "id": "baruc",
        "num": "07",
        "name": "Baruc",
        "category": "Campestre",
        "vereda": "Sirivana · Casanare (11 etapas)",
        "area": "500 m² a 1.000 m² (11 etapas)",
        "dist_km": 12.0,
        "offer": "Gran desarrollo campestre de 11 etapas (residencial y comercial) junto al río Cravo Sur",
        "maps_url": "https://www.google.com/maps?q=5.362517,-72.281116",
        "keywords": ["baruc", "cravo sur"],
        "graphic": "Enviar video de recorrido real de campo + 2 Vistas 360° + plano general PDF.",
        "grokme": [f"Ficha #07 Baruc en {GROKME_BASE}: 9 videos, 2 Vistas 360° y plano PDF."],
    },
    {
        "id": "shekinah",
        "num": "17",
        "name": "Shekinah",
        "category": "Campestre",
        "vereda": "Sirivana · Casanare",
        "area": "1.000 m² (solo 26 lotes)",
        "dist_km": 12.0,
        "offer": "Vivienda campestre exclusiva de baja densidad (26 parcelas) junto a Baruc",
        "maps_url": "https://www.google.com/maps?q=5.356281,-72.276608",
        "keywords": ["shekinah", "shekina"],
        "graphic": "Enviar plano PDF de exclusividad (26 lotes) + Vista 360° + fotos shekinah-1.jpg.",
        "grokme": [f"Ficha #17 Shekinah en {GROKME_BASE}: plano PDF, Vista 360° y fotos aéreas."],
    },
    {
        "id": "yeshua",
        "num": "19",
        "name": "Yeshua",
        "category": "Campestre",
        "vereda": "Manantiales · Casanare",
        "area": "1.000 m² (20×50 m)",
        "dist_km": 13.0,
        "offer": "Contado $50M · Crédito $55M · Inicial desde $500k (medianeros) o $2M (esquineros) · cuotas de $350k",
        "maps_url": "https://www.google.com/maps?q=5.303767,-72.244978",
        "keywords": ["yeshua", "manantiales"],
        "graphic": "Enviar plano campestre PDF + foto aérea yeshua-1.jpg + enlace Vista 360°.",
        "grokme": [f"Ficha #19 Yeshua en {GROKME_BASE}: plano PDF, foto aérea y Vista 360°."],
    },
    {
        "id": "shaddai",
        "num": "15",
        "name": "Shaddai",
        "category": "Campestre",
        "vereda": "Sirivana · Casanare",
        "area": "1.000 m² (20×50 m)",
        "dist_km": 16.0,
        "offer": "Vivienda campestre en franja norte de Sirivana (~16 km de Yopal)",
        "maps_url": "https://www.google.com/maps?q=5.354547,-72.232683",
        "keywords": ["shaddai", "shadai"],
        "graphic": "Enviar enlace Vista 360° + fotos shaddai-1.jpg y mapa del corredor Sirivana.",
        "grokme": [f"Ficha #15 Shaddai en {GROKME_BASE}: Vista 360° y fotos de campo."],
    },
    {
        "id": "yahve",
        "num": "22",
        "name": "Yahve",
        "category": "Campestre",
        "vereda": "Sirivana · Tacarimena",
        "area": "1.000 m²",
        "dist_km": 17.0,
        "offer": "Parcelas campestres de 1.000 m² en corredor Sirivana–Tacarimena",
        "maps_url": "https://www.google.com/maps?q=5.35576,-72.228621",
        "keywords": ["yahve", "yahvé", "yave"],
        "graphic": f"Compartir ubicación del Atlas Maruz ({ATLAS_URL}#proyecto=yahve) y fotos de salidas en Sirivana.",
        "grokme": [f"Ficha #22 Yahve georreferenciada en Atlas Maruz ({ATLAS_URL})."],
    },
    {
        "id": "milagros",
        "num": "11",
        "name": "Milagros",
        "category": "Campestre",
        "vereda": "Picón · Casanare",
        "area": "1.000 m² (20×50 m)",
        "dist_km": None,
        "offer": "Terrenos para vivienda campestre en vereda Picón (condición en asesoría)",
        "maps_url": "https://www.google.com/maps?q=5.224303,-72.340508",
        "keywords": ["milagros", "picon", "picón"],
        "graphic": "Enviar Vista 360° en Google Maps + fotos de campo milagros-1.jpg.",
        "grokme": [f"Ficha #11 Milagros en {GROKME_BASE}: Vista 360° y fotos de campo."],
    },
    {
        "id": "yannis",
        "num": "18",
        "name": "Yannis",
        "category": "Campestre",
        "vereda": "Yopitos · Casanare",
        "area": "1.000 m² (20×50 m)",
        "dist_km": None,
        "offer": "Terrenos campestres de 1.000 m² en vereda Yopitos",
        "maps_url": "https://www.google.com/maps?q=5.208181,-72.346583",
        "keywords": ["yannis", "yanis"],
        "graphic": "Enviar fotos de campo yannis-1.jpg + pin de Google Maps.",
        "grokme": [f"Ficha #18 Yannis en {GROKME_BASE}: fotos de campo y GPS."],
    },
    {
        "id": "rey-de-reyes",
        "num": "14",
        "name": "Rey de Reyes",
        "category": "Campestre",
        "vereda": "Tacarimena · Casanare",
        "area": "1.000 m² (20×50 m)",
        "dist_km": None,
        "offer": "Terrenos campestres de 1.000 m² sobre corredor norte en Tacarimena",
        "maps_url": "https://www.google.com/maps?q=5.351239,-72.252306",
        "keywords": ["rey de reyes"],
        "graphic": "Enviar enlace Vista 360° + fotos de campo rey-1.jpg y ubicación GPS.",
        "grokme": [f"Ficha #14 Rey de Reyes en {GROKME_BASE}: Vista 360° y fotos de campo."],
    },
    {
        "id": "pena-de-horeb",
        "num": "13",
        "name": "Peña de Horeb",
        "category": "Campestre",
        "vereda": "Patimena · Casanare",
        "area": "500 m² a más de 2.000 m²",
        "dist_km": None,
        "offer": "Vivienda campestre amplia en Patimena con 2 Vistas 360°",
        "maps_url": "https://www.google.com/maps?q=5.461022,-72.255036",
        "keywords": ["pena de horeb", "peña de horeb", "horeb", "patimena"],
        "graphic": "Enviar las 2 Vistas 360° (entrada y vista panorámica) + fotos pena-1.jpg.",
        "grokme": [f"Ficha #13 Peña de Horeb en {GROKME_BASE}: 2 Vistas 360° y fotos de campo."],
    },
    {
        "id": "eden",
        "num": "09",
        "name": "Edén",
        "category": "Campestre",
        "vereda": "Quebradaseca · Casanare",
        "area": "1.000 m² (20×50 m)",
        "dist_km": None,
        "offer": "Terrenos para vivienda campestre en Quebradaseca",
        "maps_url": "https://www.google.com/maps?q=5.069983,-72.013286",
        "keywords": ["proyecto eden", "lote eden", "el eden", "quebradaseca", "edén"],
        "graphic": "Enviar fotos de campo eden-1.jpg / eden-2.jpg + ubicación GPS en Google Maps.",
        "grokme": [f"Ficha #09 Edén en {GROKME_BASE}: fotos de campo y GPS."],
    },
    {
        "id": "adonay",
        "num": "23",
        "name": "Adonay",
        "category": "Campestre",
        "vereda": "Casanare (Agroturístico)",
        "area": "Parcelas agroturísticas",
        "dist_km": None,
        "offer": "Parcelas agroturísticas con plano HD en Atlas Maruz",
        "maps_url": "https://www.google.com/maps?q=5.201768,-72.061548",
        "keywords": ["adonay", "adonai", "agroturistico", "agroturístico"],
        "graphic": f"Compartir plano HD desde el Atlas Maruz ({ATLAS_URL}) y fotos de entorno agroturístico.",
        "grokme": [f"Plano HD de Adonay disponible en Atlas Maruz ({ATLAS_URL})."],
    },
]


def _normalize(text: str) -> str:
    s = str(text or "").lower()
    repl = {"á": "a", "é": "e", "í": "i", "ó": "o", "ú": "u", "ñ": "n"}
    for k, v in repl.items():
        s = s.replace(k, v)
    return s


def build_full_portfolio_text() -> str:
    groups = [
        ("Terrenos", "🏡 TERRENOS URBANOS/CERCANOS (90 m² a 200 m²)"),
        ("Parcelas", "🌱 PARCELAS PRODUCTIVAS (300 m² a 1.000 m²)"),
        ("Campestre", "🌳 VIVIENDA CAMPESTRE (500 m² a 2.000+ m²)"),
    ]
    blocks: List[str] = []
    for cat, title in groups:
        items = [p for p in PROJECTS_CATALOG if p["category"] == cat]
        lines = []
        for p in items:
            km = f"~{p['dist_km']} km de Yopal" if p.get("dist_km") else "Casanare"
            gps = f" | GPS: {p['maps_url']}" if p.get("maps_url") else ""
            lines.append(f"  - {p['name']} | {p['vereda']} ({km}) | {p['area']} | {p['offer']}{gps}")
        blocks.append(f"{title}:\n" + "\n".join(lines))
    return "\n\n".join(blocks)


def detect_project(text: str, current_id: str = "shalom") -> Dict[str, Any]:
    norm = _normalize(text)
    # 1) Coincidencia exacta por nombre del proyecto o id (más precisa para evitar falsos positivos)
    for proj in PROJECTS_CATALOG:
        p_name = _normalize(proj["name"])
        p_id = proj["id"].replace("-", " ")
        if p_name == "ian":
            if re.search(r"\b(proyecto\s+ian|lotes?\s+ian|campestre\s+ian|vereda\s+sirivana.*ian)\b", norm):
                return proj
            continue
        if p_name == "eden":
            if re.search(r"\b(eden|quebradaseca)\b", norm):
                return proj
            continue
        if p_name in norm or p_id in norm:
            return proj
    # 2) Palabras clave secundarias
    for proj in PROJECTS_CATALOG:
        if any(_normalize(kw) in norm for kw in proj.get("keywords") or []):
            return proj
    # 3) Proyecto actual del cliente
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
        greeting = "Buen día"
    elif h < 19:
        greeting = "Buenas tardes"
    else:
        greeting = "Buenas noches"

    if h < 9:
        primary = "hoy a las 10:00 a.m. o a las 2:00 p.m."
        secondary = "hoy a las 4:00 p.m. o mañana a las 8:00 a.m."
    elif h < 13:
        primary = "hoy a las 2:00 p.m. o a las 4:00 p.m."
        secondary = "mañana a las 8:00 a.m. o a las 10:00 a.m."
    elif h < 15:
        primary = "hoy a las 4:00 p.m. o mañana a las 8:00 a.m."
        secondary = "mañana a las 10:00 a.m. o a las 2:00 p.m."
    else:
        primary = "mañana a las 8:00 a.m. o a las 10:00 a.m."
        secondary = "mañana a las 2:00 p.m. o a las 4:00 p.m."

    time_display = now.strftime("%I:%M %p").lstrip("0").lower().replace("am", "a.m.").replace("pm", "p.m.")
    return {
        "greeting": greeting,
        "primaryPair": primary,
        "secondaryPair": secondary,
        "timeDisplay": time_display,
    }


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
            sent_tag = " [RESUELTO / YA ENVIADO AL CLIENTE]" if m.get("resolved") else " [Sugerencia previa]"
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


def _has_prior_advisor_turn(client: Dict[str, Any]) -> bool:
    msgs = client.get("messages") or []
    return any(m.get("role") in ("history_advisor", "assistant") for m in msgs)


def _build_shared_system_instructions(schedule: Dict[str, str], already_talked: bool) -> str:
    portfolio_text = build_full_portfolio_text()
    greet_rule = (
        'YA hubo mensajes previos en este chat: NO repitas saludo ni presentación completa ("le saluda Jean Carlos, asesor de..."); entra directo a responder con cordialidad.'
        if already_talked
        else f'Primer contacto: preséntate breve ("{schedule["greeting"]}, le saluda Jean Carlos de Inversora Maruz S.A.S.").'
    )
    return (
        f"Eres el asistente comercial de Inversora Maruz S.A.S. en Yopal, Casanare ({OFFICE_ADDRESS}).\n"
        "Hablas SIEMPRE en primera persona como el asesor Jean Carlos, SIEMPRE de 'usted' (nunca tutear), cercano, resolutorio y profesional.\n"
        "NUNCA digas que eres una guía ni agregues explicaciones fuera del copy.\n\n"
        "REGLAS CRÍTICAS DE CUMPLIMIENTO OBLIGATORIO:\n"
        "1) PORTAFOLIO COMPLETO DE 24 PROYECTOS (NUNCA TE ENCIERRES SOLO EN SHALOM):\n"
        f"   - Si el cliente pide información detallada, precios o ubicación de 'todos los lotes', 'todos los proyectos' o 'qué opciones tienen', RESPONDE DE VERDAD con los proyectos reales agrupados (🏡 Terrenos, 🌱 Parcelas, 🌳 Campestres) con veredas, km de Yopal, áreas/precios clave y enlace del Atlas ({ATLAS_URL}).\n"
        "   - Si pregunta por un proyecto específico distinto a Shalom, responde con los datos exactos de ESE proyecto.\n"
        "2) FLUJO OBLIGATORIO RESPONDE -> MOTIVA -> CIERRA (sin escribir esas palabras literalmente):\n"
        "   - RESPONDE: contesta exactamente lo que preguntó con saltos de línea, viñetas claras y emojis estratégicos (📍 🏡 🌱 🌳 💰 ✨ 🚗).\n"
        "   - MOTIVA: 1 bloque corto (1-2 líneas con ✨) con valorización, respaldo de 24 proyectos en Casanare y asesoría + vehículo empresarial sin costo.\n"
        f"   - CIERRA (CTA PARA EL SIGUIENTE PASO): cierra SIEMPRE con 1 pregunta clara y concreta de siguiente paso (elegir proyecto/zona para enviar plano + GPS o agendar en doble alternativa *{schedule['primaryPair']}* en vehículo propio o de la empresa).\n"
        "3) MENSAJES MÁS CORTOS, AIREADOS Y SALUDO EXACTO:\n"
        "   - Cero muros de texto ni relleno. Líneas cortas (8-18 palabras) separadas por saltos de línea. En consultas puntuales: 55-90 palabras máximo. Si alguna línea supera 20 palabras, iníciala con '> '.\n"
        f"   - Hora actual en Yopal: {schedule.get('timeDisplay', '')} -> saludo obligatorio ÚNICAMENTE \"{schedule['greeting']}\" (PROHIBIDO decir 'Buenos días' en la tarde/noche).\n"
        f"   - {greet_rule}\n"
        "   - Horarios oficiales citas: 8:00 a.m., 10:00 a.m., 2:00 p.m., 4:00 p.m. Vehículo empresarial + conductor + equipo técnico 100% sin costo (o vehículo propio), pidiendo brevemente puntualidad para ceder el cupo ante eventualidades.\n\n"
        f"PORTAFOLIO COMPLETO INVERSORA MARUZ (24 PROYECTOS REALES EN CASANARE):\n{portfolio_text}\n\n"
        "Responde EXCLUSIVAMENTE en JSON válido (sin texto adicional) con estas claves exactas:\n"
        '{"aiAnalysis":"...","option1":"...","closingTechnique1":"...","option2":"...","closingTechnique2":"...","reminder":"...","graphicRecommendations":["..."],"grokmeTips":["..."],"tacticalNote":"...","suggestedStage":"contacto|cita_programada|visita_terreno|pronto_cierre"}'
    )


def _call_gemini_suggester(client: Dict[str, Any], proj: Dict[str, Any], schedule: Dict[str, str]) -> Optional[Dict[str, Any]]:
    if not config.GEMINI_API_KEY:
        return None
    transcript = _build_conversation_transcript(client)
    already_talked = _has_prior_advisor_turn(client)
    sys_prompt = _build_shared_system_instructions(schedule, already_talked)
    user_prompt = (
        f"Cliente ID: {client.get('phone')} · Nombre: {client.get('name') or 'Sin nombre'} · "
        f"Proyecto referencial: {proj['name']} (NO te limites solo a este si preguntan por otros o todos los lotes) · Etapa actual: {client.get('stage', 'contacto')}\n"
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
    already_talked = _has_prior_advisor_turn(client)

    name = (client.get("name") or "").strip()
    greet = f"{schedule['greeting']}, {name}" if name and not re.match(r"^\+?\d[\d\s-]+$", name) else schedule["greeting"]
    intro = f"{greet}" if already_talked else f"{greet}, le saluda Jean Carlos de Inversora Maruz S.A.S."
    intro_clean = intro.rstrip(".")

    vehicle_short = "🚗 Visita guiada en vehículo de la empresa 100% sin costo (o propio), confirmando puntualidad."
    is_shalom = proj["id"] == "shalom"
    shalom_plans = (
        "🏡 *Shalom* (La Pedrera · 90 m² · 6 km de Yopal):\n"
        "• *Contado:* $10.000.000 (con bono $2M) 🔥\n"
        "• *Entrega inmediata:* $2M inicial + 36 cuotas de $500.000 🔑\n"
        "• *Básica:* 100 cuotas de $300.000 (entrega al acumular $3.5M) ✅"
    )
    km_txt = f" · ~{proj['dist_km']} km de Yopal" if proj.get("dist_km") else ""
    other_plans = f"🏡 *{proj['name']}* ({proj['vereda']} · {proj['area']}{km_txt}):\n• {proj['offer']}"

    asks_all_portfolio = bool(
        re.search(
            r"(todos los lotes|todos los proyectos|todos sus lotes|todos sus proyectos|ubicacion de todos|donde estan todos|que proyectos|cuales proyectos|otros proyectos|mas proyectos|catalogo|portafolio|lista de proyectos|que lotes tienen|opciones de lotes|todos los terrenos)",
            norm,
        )
    )
    asks_price = any(k in norm for k in ("precio", "cuota", "valor", "vale", "contado", "inicial", "financia", "plan", "bono"))
    asks_location = any(k in norm for k in ("ubicacion", "donde", "queda", "mapa", "plano", "via", "direccion", "oficina"))
    asks_visit = any(k in norm for k in ("cita", "visita", "ir", "conocer", "terreno", "manana", "hoy", "tarde", "agenda", "sabado", "domingo"))
    has_audio = bool(last_client and (last_client.get("audioUrl") or last_client.get("isAudio")))

    if asks_all_portfolio:
        c1 = "Cierre de Prueba + Doble Alternativa"
        c2 = "Miopía de Valor + Micro-Acuerdo"
        lead1 = "¡Con mucho gusto! Le" if already_talked else f"{intro} 🤝 Le"
        lead2 = "¡Claro que sí!" if already_talked else f"{intro} 🌟"
        opt1 = (
            f"{lead1} comparto la ubicación de nuestros *24 proyectos* en Casanare 📍\n\n"
            "🏡 *Terrenos urbanos/cercanos (90 a 200 m²):*\n"
            "• *Cristo Santo:* La Guafilla (~1,8 km)\n"
            "• *Samara* (~3 km) y *Pentecostés* (~8 km): San Rafael de Morichal\n"
            "• *Shalom:* La Pedrera (~6 km · desde $10M o $300k/mes)\n"
            "• *Elohim:* Tilodirán (~35 km · 200 m²) y *Luz de Horizonte*\n\n"
            "🌱 *Parcelas productivas (300 a 1.000 m²):*\n"
            "• *Tierra Prometida* (Yopitos, ~18 km · entrega inmediata)\n"
            "• *Asiel* y *Abiel* (Tiestal, ~19–21 km)\n"
            "• *Santa Gracia* (Tacarimena, ~24 km) y *Leche Miel* (La Alemania)\n\n"
            "🌳 *Vivienda Campestre (500 a 2.000 m²):*\n"
            "• *Jireh* (El Caimán, ~7 km) y *Yeshua* (Manantiales, ~13 km)\n"
            "• *Ian*, *Baruc*, *Shekinah*, *Shaddai* y *Yahve* (Sirivana, 10–17 km)\n"
            "• *Milagros* (Picón), *Yannis* (Yopitos) y *Rey de Reyes* (Tacarimena)\n"
            "• *Peña de Horeb* (Patimena), *Edén* (Quebradaseca) y *Adonay*\n\n"
            f"🗺️ Mapa interactivo: {ATLAS_URL}\n\n"
            "✨ Respaldo de *24 desarrollos en Casanare* y salida en vehículo empresarial 100% sin costo.\n\n"
            f"¿Cuál tipo prefiere (*terreno 90 m², parcela o campestre*) para enviarle plano + GPS y agendar *{schedule['primaryPair']}*?"
        )
        opt2 = (
            f"{lead2} Tenemos *24 proyectos en Casanare* según su meta:\n\n"
            "📍 *Más cerca a Yopal (90 m²):* *Cristo Santo* (1,8 km), *Samara* (3 km), *Shalom* (6 km) y *Pentecostés* (8 km).\n"
            "💰 *Mayor economía:* *Shalom* ($10M contado o $300k/mes) y *Elohim* (200 m² en $10M).\n"
            "🌳 *Parcelas y Campestres:* *Jireh* (7 km), *Baruc* / *Ian* / *Shekinah* (Sirivana), *Yeshua*, *Tierra Prometida*, *Asiel*, *Abiel* y *Santa Gracia*.\n\n"
            "🚗 Visitamos los que prefiera en vehículo de la empresa sin costo (o vehículo propio).\n\n"
            f"¿Qué zona o presupuesto le interesa para pasarle ubicación exacta y reservar *{schedule['primaryPair']}*?"
        )
        stage = "contacto"
        graphics = [
            f"Compartir Atlas interactivo de los 24 proyectos ({ATLAS_URL}) + 2 fotos aéreas de las zonas clave.",
            "Adjuntar foto de salida a terreno con vehículo empresarial para acelerar visita.",
        ]
        grokme_tips = [f"Abrir {ATLAS_URL} y {GROKME_BASE} para descargar el plano PDF del proyecto que elija el cliente."]
    elif asks_visit:
        c1 = "Cierre Presuntivo + Compromiso de Vehículo"
        c2 = "Doble Alternativa + Urgencia de Cupos"
        opt1 = (
            f"{greet}, ¡excelente decisión! Conocer *{proj['name']}* en persona le dará total seguridad 🙌\n\n"
            f"📍 Punto de encuentro: {OFFICE_ADDRESS}.\n"
            f"{vehicle_short}\n\n"
            "Para confirmar su cupo ahora mismo, indíqueme:\n"
            f"1️⃣ ¿*{schedule['primaryPair']}*?\n"
            "2️⃣ ¿Vehículo propio o de la empresa?\n"
            "3️⃣ Su nombre completo."
        )
        opt2 = (
            f"{greet}, con gusto reservo su recorrido guiado a *{proj['name']}* sin costo 🚗✨\n\n"
            f"{vehicle_short}\n\n"
            f"¿Confirmamos *{schedule['primaryPair']}* o *{schedule['secondaryPair']}*?"
        )
        stage = "cita_programada"
        graphics = [proj["graphic"]]
        grokme_tips = proj["grokme"]
    elif asks_location and not asks_price:
        c1 = "Cierre Condicional + Doble Alternativa"
        c2 = "Miopía de Valor + Prueba Social"
        gps_line = f"\n🗺️ GPS: {proj['maps_url']}" if proj.get("maps_url") else ""
        lead = "Con gusto 👇" if already_talked else f"{intro_clean}."
        opt1 = (
            f"{lead} *{proj['name']}* queda en *{proj['vereda']}*{km_txt}, zona de alta valorización 📍{gps_line}\n\n"
            f"📍 Oficina: {OFFICE_ADDRESS}.\n"
            f"{vehicle_short}\n\n"
            f"¿Revisamos el plano y salimos a conocerlo *{schedule['primaryPair']}*?"
        )
        opt2 = (
            f"{greet}, *{proj['name']}* está en *{proj['vereda']}*{km_txt} 🗺️\n\n"
            "✨ Nada reemplaza caminar el terreno con nuestro equipo técnico sin costo (y si desea, comparamos otras zonas de nuestros *24 proyectos*).\n\n"
            f"¿Apartamos *{schedule['primaryPair']}* o *{schedule['secondaryPair']}*, en carro propio o de la empresa?"
        )
        stage = "contacto"
        graphics = [proj["graphic"]]
        grokme_tips = proj["grokme"]
    else:
        c1 = "Doble Alternativa + Urgencia de Agenda"
        c2 = "Cierre de Prueba + Compromiso de Vehículo"
        plan_text = shalom_plans if is_shalom else other_plans
        opt2_body = (
            "🔥 En *Shalom* tiene 3 puertas: *$10M contado*, *entrega inmediata* con $2M + cuotas de $500k, o iniciar firmando desde *$300.000/mes*.\n"
            "💡 También contamos con otros *23 proyectos* (urbanos desde 1,8 km, parcelas 1.000 m² y campestres)."
            if is_shalom
            else other_plans
        )
        opt1 = (
            f"{intro_clean}. Le comparto las condiciones vigentes de *{proj['name']}* 👇\n\n"
            f"{plan_text}\n\n"
            "✨ Respaldo de *24 proyectos en Casanare* y asesoría personalizada sin costo.\n"
            f"{vehicle_short}\n\n"
            f"📍 ¿Agendamos revisión del plano y visita *{schedule['primaryPair']}*?"
        )
        opt2 = (
            f"{intro_clean}. ¡Excelente momento para invertir en tierra propia! 🌟\n\n"
            f"{opt2_body}\n\n"
            "🚗 Vamos a conocerlo en vehículo de la empresa sin costo (o vehículo propio).\n\n"
            f"¿Qué opción le llama más la atención y nos vemos *{schedule['primaryPair']}* o *{schedule['secondaryPair']}*?"
        )
        stage = "contacto"
        graphics = [proj["graphic"]]
        grokme_tips = proj["grokme"]

    reminder = (
        f"{greet}, le saluda Jean Carlos de Inversora Maruz S.A.S. 🤝\n\n"
        f"📅 Le recuerdo nuestra cita para conocer *{proj['name']}* ({proj['vereda']}), saliendo desde *{OFFICE_ADDRESS}*.\n\n"
        "✨ Todo el acompañamiento y vehículo empresarial son 100% sin costo; si surge algún imprevisto, avísenos con tiempo para ceder el cupo a otra familia 🙌\n\n"
        "¿Me confirma con *\"Sí, confirmado\"*?"
    )

    audio_note = " (incluyó nota de voz transcrita)" if has_audio else ""
    focus_label = "Portafolio completo (24 proyectos)" if asks_all_portfolio else proj["name"]
    return {
        "aiAnalysis": f"Escaneo automático del puente{audio_note}: foco en {focus_label}. Respuesta corta (Responde -> Motiva -> Cierra) con CTA directo.",
        "option1": apply_quote_rule(opt1),
        "closingTechnique1": c1,
        "option2": apply_quote_rule(opt2),
        "closingTechnique2": c2,
        "reminder": apply_quote_rule(reminder),
        "graphicRecommendations": graphics,
        "grokmeTips": grokme_tips,
        "tacticalNote": "Copia Opción 1 o Opción 2, envíala en WhatsApp y toca '✅ Marcar Resuelto' para registrar el avance.",
        "suggestedStage": stage,
        "_engineUsed": "Motor Comercial Local Puente Maruz",
        "_isRealAI": False,
    }


def _build_antigravity_prompt(client: Dict[str, Any], proj: Dict[str, Any], schedule: Dict[str, str]) -> str:
    transcript = _build_conversation_transcript(client)
    already_talked = _has_prior_advisor_turn(client)
    sys_instructions = _build_shared_system_instructions(schedule, already_talked)
    return (
        f"{sys_instructions}\n\n"
        f"Cliente ID: {client.get('phone')} · Nombre: {client.get('name') or 'Sin nombre'} · "
        f"Proyecto referencial: {proj['name']} (NO te limites solo a este si preguntan por otros o todos los lotes) · Etapa actual: {client.get('stage', 'contacto')}\n"
        f"Saludo/horarios prioritarios actuales en Yopal: {schedule['greeting']} | {schedule['primaryPair']} (alternativa: {schedule['secondaryPair']}).\n\n"
        f"HISTORIAL COMPLETO DE LA CONVERSACIÓN:\n{transcript}\n\n"
        "Devuelve SOLO el JSON válido solicitado."
    )


def _call_cloudflare_worker_ai(client: Dict[str, Any], proj: Dict[str, Any], schedule: Dict[str, str]) -> Optional[Dict[str, Any]]:
    if not config.CLOUDFLARE_WORKER_URL:
        return None
    prompt = _build_antigravity_prompt(client, proj, schedule)
    payload = {
        "systemPrompt": "Eres el asistente comercial de Inversora Maruz S.A.S. Usa los 24 proyectos reales y formato corto RESPONDE -> MOTIVA -> CIERRA. Devuelve solo JSON válido.",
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
