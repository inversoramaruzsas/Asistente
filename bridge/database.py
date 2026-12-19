"""
Base de datos SQLite persistente para Asistente Maruz (puente local PC).
- Comparte clientes, historiales, citas Gantt y API Key cifrada entre TODOS los navegadores del equipo.
- Correlaciona mensajes nuevos observados en WhatsApp Web por ID de teléfono sin duplicarlos.
"""

import json
import re
import sqlite3
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

import config

_LOCK = threading.RLock()


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def normalize_phone_id(raw: str) -> str:
    digits = re.sub(r"\D", "", str(raw or ""))
    if not digits:
        return ""
    if len(digits) == 12 and digits.startswith("57"):
        return digits[2:]
    return digits


def _connect() -> sqlite3.Connection:
    conn = sqlite3.connect(str(config.DB_PATH), check_same_thread=False)
    conn.row_factory = sqlite3.Row
    return conn


def init_db() -> None:
    with _LOCK:
        config.DB_PATH.parent.mkdir(parents=True, exist_ok=True)
        conn = _connect()
        try:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS sync_rooms (
                    room_key TEXT PRIMARY KEY,
                    updated_at TEXT NOT NULL,
                    payload_json TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS whatsapp_events (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    event_hash TEXT UNIQUE NOT NULL,
                    phone_id TEXT NOT NULL,
                    contact_name TEXT,
                    direction TEXT NOT NULL DEFAULT 'inbound',
                    message_text TEXT NOT NULL,
                    captured_at TEXT NOT NULL
                );
                """
            )
            conn.commit()
        finally:
            conn.close()


def get_room_state(room_key: str) -> Optional[Dict[str, Any]]:
    with _LOCK:
        conn = _connect()
        try:
            row = conn.execute(
                "SELECT payload_json FROM sync_rooms WHERE room_key = ?",
                (room_key,),
            ).fetchone()
            if not row:
                return None
            return json.loads(row["payload_json"])
        finally:
            conn.close()


def _merge_messages(existing_msgs: List[Dict[str, Any]], incoming_msgs: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    by_id: Dict[str, Dict[str, Any]] = {}
    for m in list(existing_msgs or []) + list(incoming_msgs or []):
        if not isinstance(m, dict) or not m.get("id"):
            continue
        mid = str(m["id"])
        prev = by_id.get(mid)
        if not prev:
            by_id[mid] = dict(m)
        else:
            merged = {**prev, **m}
            merged["imageDataUrl"] = m.get("imageDataUrl") or prev.get("imageDataUrl")
            merged["outcome"] = m.get("outcome") or prev.get("outcome")
            merged["usedOption"] = m.get("usedOption") or prev.get("usedOption")
            merged["feedbackNote"] = m.get("feedbackNote") or prev.get("feedbackNote") or ""
            by_id[mid] = merged
    return sorted(by_id.values(), key=lambda x: str(x.get("createdAt") or ""))


def save_room_state(room_key: str, payload: Dict[str, Any], merge_existing: bool = True) -> Dict[str, Any]:
    with _LOCK:
        existing = get_room_state(room_key) if merge_existing else None
        updated_at = payload.get("updatedAt") or _utc_now_iso()

        if existing and isinstance(existing, dict):
            deleted_set = set(existing.get("deletedClientIds") or []) | set(payload.get("deletedClientIds") or [])
            ex_by_id = {c["id"]: c for c in (existing.get("clients") or []) if isinstance(c, dict) and c.get("id")}
            in_by_id = {c["id"]: c for c in (payload.get("clients") or []) if isinstance(c, dict) and c.get("id")}
            # Si un cliente existe en el payload entrante con fecha reciente, quitarlo de tombstones solo si no fue borrado ahora
            in_deleted = set(payload.get("deletedClientIds") or [])
            ex_has_real = any(not c.get("isDemo") for c in ex_by_id.values())
            in_has_real = any(not c.get("isDemo") for c in in_by_id.values())

            merged_clients: List[Dict[str, Any]] = []
            for cid in list(dict.fromkeys(list(in_by_id.keys()) + list(ex_by_id.keys()))):
                if cid in deleted_set:
                    continue
                ex_c = ex_by_id.get(cid)
                in_c = in_by_id.get(cid)
                if in_c and not ex_c:
                    if in_c.get("isDemo") and ex_has_real:
                        continue
                    merged_clients.append(in_c)
                elif ex_c and not in_c:
                    if ex_c.get("isDemo") and in_has_real:
                        continue
                    if cid not in in_deleted:
                        merged_clients.append(ex_c)
                elif ex_c and in_c:
                    ex_ts = str(ex_c.get("updatedAt") or "")
                    in_ts = str(in_c.get("updatedAt") or "")
                    winner = in_c if in_ts >= ex_ts else ex_c
                    other = ex_c if in_ts >= ex_ts else in_c
                    merged = {**other, **winner}
                    merged["pendingWaInbound"] = (
                        winner["pendingWaInbound"] if "pendingWaInbound" in winner else other.get("pendingWaInbound")
                    )
                    merged["messages"] = _merge_messages(ex_c.get("messages") or [], in_c.get("messages") or [])
                    merged_clients.append(merged)

            record = {
                "updatedAt": max(str(existing.get("updatedAt") or ""), str(updated_at)),
                "soundEnabled": payload.get("soundEnabled", existing.get("soundEnabled", True)),
                "deletedClientIds": list(deleted_set)[-200:],
                "clients": merged_clients,
                "matrix": payload.get("matrix") or existing.get("matrix"),
                "encryptedAiConfig": payload.get("encryptedAiConfig") or existing.get("encryptedAiConfig"),
            }
        else:
            record = {
                "updatedAt": updated_at,
                "soundEnabled": payload.get("soundEnabled", True),
                "deletedClientIds": list(payload.get("deletedClientIds") or [])[-200:],
                "clients": list(payload.get("clients") or []),
                "matrix": payload.get("matrix"),
                "encryptedAiConfig": payload.get("encryptedAiConfig"),
            }

        conn = _connect()
        try:
            conn.execute(
                """
                INSERT INTO sync_rooms (room_key, updated_at, payload_json)
                VALUES (?, ?, ?)
                ON CONFLICT(room_key) DO UPDATE SET
                    updated_at = excluded.updated_at,
                    payload_json = excluded.payload_json
                """,
                (room_key, record["updatedAt"], json.dumps(record, ensure_ascii=False)),
            )
            conn.commit()
        finally:
            conn.close()
        return record


def get_recent_whatsapp_events(limit: int = 20) -> List[Dict[str, Any]]:
    with _LOCK:
        conn = _connect()
        try:
            rows = conn.execute(
                """
                SELECT phone_id, contact_name, direction, message_text, captured_at
                FROM whatsapp_events
                ORDER BY id DESC
                LIMIT ?
                """,
                (limit,),
            ).fetchall()
            return [dict(r) for r in rows]
        finally:
            conn.close()


def correlate_whatsapp_message(
    room_key: str,
    raw_phone_or_title: str,
    message_text: str,
    contact_name: str = "",
    direction: str = "inbound",
    history_messages: Optional[List[Dict[str, str]]] = None,
) -> Dict[str, Any]:
    """
    Registra un mensaje observado desde WhatsApp Web en SQLite y lo correlaciona
    directamente dentro del estado de Asistente Maruz (sin duplicar mensajes).
    Si es entrante (inbound), marca pendingWaInbound para que suene la campanita
    en Notificaciones y genere recomendación de respuesta.
    """
    clean_text = (message_text or "").strip()
    if not clean_text:
        return {"inserted": False, "reason": "empty"}

    phone_id = normalize_phone_id(raw_phone_or_title)
    if len(phone_id) < 7:
        # Si WhatsApp solo muestra nombre guardado y no el número en el título, creamos un ID estable
        slug = re.sub(r"[^a-z0-9]+", "", (contact_name or raw_phone_or_title).lower())[:14]
        if not slug:
            return {"inserted": False, "reason": "no_identifier"}
        phone_id = f"wa_{slug}"

    event_hash = f"{phone_id}|{direction}|{clean_text[:180].lower()}"
    now_iso = _utc_now_iso()

    with _LOCK:
        conn = _connect()
        try:
            exists = conn.execute(
                "SELECT 1 FROM whatsapp_events WHERE event_hash = ?",
                (event_hash,),
            ).fetchone()
            if exists:
                return {"inserted": False, "reason": "duplicate", "phoneId": phone_id}

            conn.execute(
                """
                INSERT INTO whatsapp_events (event_hash, phone_id, contact_name, direction, message_text, captured_at)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (event_hash, phone_id, contact_name, direction, clean_text, now_iso),
            )
            conn.commit()
        finally:
            conn.close()

        # Correlaciona con el estado del app en sync_rooms
        state = get_room_state(room_key) or {
            "updatedAt": now_iso,
            "soundEnabled": True,
            "deletedClientIds": [],
            "clients": [],
            "matrix": None,
            "encryptedAiConfig": None,
        }

        clients = state.get("clients", [])
        client = next((c for c in clients if c.get("id") == phone_id), None)

        if not client:
            client = {
                "id": phone_id,
                "phone": phone_id,
                "name": contact_name if contact_name and contact_name != raw_phone_or_title else "",
                "projectId": "shalom",
                "stage": "contacto",
                "transport": "por_definir",
                "appointmentDate": "",
                "appointmentSlot": "",
                "budgetNote": "",
                "notes": "Capturado en modo solo lectura desde Puente WhatsApp Web.",
                "createdAt": now_iso,
                "scheduledAt": None,
                "visitedAt": None,
                "updatedAt": now_iso,
                "alertSnoozedUntil": None,
                "pendingWaInbound": None,
                "messages": [],
            }
            clients.insert(0, client)
            # Si había sido eliminado previamente, quitar tombstone
            state["deletedClientIds"] = [d for d in state.get("deletedClientIds", []) if d != phone_id]
        else:
            if contact_name and not client.get("name") and not re.match(r"^\+?\d[\d\s-]+$", contact_name):
                client["name"] = contact_name

        existing_msgs = client.setdefault("messages", [])
        existing_sigs = {
            f"{m.get('role')}|{str(m.get('text') or '').strip()[:140].lower()}"
            for m in existing_msgs[-40:]
        }

        # Si se proporcionó historial visible de la conversación, añadirlo primero sin duplicar
        if history_messages:
            for idx, hm in enumerate(history_messages[-20:]):
                h_text = (hm.get("text") or "").strip()
                if not h_text:
                    continue
                h_role = "history_advisor" if hm.get("direction") == "outbound" else "history_client"
                sig = f"{h_role}|{h_text[:140].lower()}"
                if sig in existing_sigs:
                    continue
                existing_sigs.add(sig)
                existing_msgs.append(
                    {
                        "id": f"wabr_h_{int(datetime.now().timestamp() * 1000)}_{idx}",
                        "role": h_role,
                        "senderLabel": "Tú (WhatsApp)" if h_role == "history_advisor" else (contact_name or phone_id),
                        "text": h_text,
                        "importedFrom": "WhatsApp Web",
                        "createdAt": now_iso,
                    }
                )

        # Añadir el mensaje nuevo principal
        msg_role = "history_advisor" if direction == "outbound" else "client"
        main_sig = f"{msg_role}|{clean_text[:140].lower()}"
        if main_sig not in existing_sigs:
            existing_msgs.append(
                {
                    "id": f"wabr_{int(datetime.now().timestamp() * 1000)}",
                    "role": msg_role,
                    "senderLabel": "Tú (WhatsApp)" if msg_role == "history_advisor" else (contact_name or phone_id),
                    "text": clean_text,
                    "importedFrom": "WhatsApp Web",
                    "createdAt": now_iso,
                }
            )

        if direction == "inbound":
            client["pendingWaInbound"] = {
                "text": clean_text,
                "receivedAt": now_iso,
                "contactName": contact_name or client.get("name") or phone_id,
            }
            client["alertSnoozedUntil"] = None

        client["updatedAt"] = now_iso
        state["clients"] = clients
        state["updatedAt"] = now_iso
        save_room_state(room_key, state, merge_existing=False)

        return {"inserted": True, "phoneId": phone_id, "updatedAt": now_iso}
