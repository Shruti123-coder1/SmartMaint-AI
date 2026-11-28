"""
Phase 12 - live WebSocket.

    WS /ws/live/{machine_id}?token=<JWT>[&scenario=random|anomaly]
    WS /ws/dashboard?token=<JWT>

Browsers cannot send an Authorization header on a WebSocket, so the same JWT
that /auth/login returns is passed as the `token` query parameter. The
connection is refused (policy violation, code 1008) when the token is
missing/invalid/expired, the user no longer exists, the machine does not
exist or the scenario is unknown.

/ws/live
  scenario=random   (the default - "live feed")  the Live Monitor FOLLOWS the machine's real data
                    path: every reading that sensor_sim.py / a device sends to POST /ingest (or that the
                    fleet replay fallback produces) is pushed here right after it was scored. The
                    Live Monitor creates no data of its own and the machine keeps being monitored
                    in the background when nobody is watching.
  scenario=anomaly  demo: a short replay that starts shortly before a real anomaly row of the
                    dataset (an on-demand stream, only while this screen is open).

Messages (JSON):
  first   {"type": "hello", ...}      stream settings, thresholds, features
  then    {"type": "reading", ...}    one scored reading per sensor report (live feed) / every 2 s (demo)
  on a server-side failure   {"type": "error", "detail": "..."} and the connection is closed.
Anything the client sends is ignored.

/ws/dashboard pushes {"type": "fleet_update", ...} whenever any machine got a new reading, so the
dashboard can refresh at once.
"""
from fastapi import APIRouter, Depends, Query, WebSocket, WebSocketDisconnect

from app.auth.jwt_handler import JWTError, decode_access_token
from app.config import settings
from app.db import get_db
from app.ml.loader import get_artifacts, is_loaded
from app.simulator import hub

router = APIRouter()

_SCENARIOS = {"random", "anomaly"}
_POLICY_VIOLATION = 1008
_TRY_AGAIN_LATER = 1013


@router.websocket("/live/{machine_id}")
async def live_machine(
    websocket: WebSocket,
    machine_id: str,
    token: str | None = Query(default=None),
    scenario: str = Query(default="random"),
    db=Depends(get_db),
):
    machine_id = machine_id.strip().upper()

    # ---- checks happen BEFORE accept(): a failed check refuses the handshake ----
    if not token or scenario not in _SCENARIOS:
        await websocket.close(code=_POLICY_VIOLATION)
        return
    try:
        email = decode_access_token(token).get("sub")
    except JWTError:
        await websocket.close(code=_POLICY_VIOLATION)
        return
    if not email or await db.users.find_one({"email": email}, {"_id": 0, "email": 1}) is None:
        await websocket.close(code=_POLICY_VIOLATION)
        return
    if await db.machines.find_one({"id": machine_id}, {"_id": 0, "id": 1}) is None:
        await websocket.close(code=_POLICY_VIOLATION)
        return
    if not is_loaded():
        await websocket.close(code=_TRY_AGAIN_LATER)
        return

    live_feed = scenario == "random"
    await websocket.accept()
    artifacts = get_artifacts()
    await websocket.send_json(
        {
            "type": "hello",
            "machineId": machine_id,
            "mode": "sensor-feed" if live_feed else "replay",
            "note": (
                "Following the machine's live data path (sensor -> /ingest -> model). "
                "A new reading appears every time the sensor reports."
                if live_feed
                else "Demo: dataset rows replayed from just before a real anomaly (timestamps are the current time) and scored by the model."
            ),
            "intervalSeconds": settings.SENSOR_INTERVAL_SECONDS if live_feed else hub.tick_seconds,
            "scenario": scenario,
            "features": artifacts["model_config"]["features"],
            "thresholds": {
                "warning": artifacts["thresholds"]["warning_threshold"],
                "critical": artifacts["thresholds"]["critical_threshold"],
            },
        }
    )

    if live_feed:
        await hub.subscribe_feed(machine_id, websocket)
    else:
        await hub.subscribe(machine_id, websocket, scenario)
    try:
        while True:
            await websocket.receive_text()   # ignore client messages; raises on disconnect
    except WebSocketDisconnect:
        pass
    finally:
        if live_feed:
            await hub.unsubscribe_feed(machine_id, websocket)
        else:
            await hub.unsubscribe(machine_id, websocket)


@router.websocket("/dashboard")
async def dashboard_feed(websocket: WebSocket, token: str | None = Query(default=None), db=Depends(get_db)):
    """WS /ws/dashboard?token=<JWT> - pushes {"type": "fleet_update", ...} whenever
    any machine got a new reading, so the dashboard can refresh at once."""
    if not token:
        await websocket.close(code=_POLICY_VIOLATION)
        return
    try:
        email = decode_access_token(token).get("sub")
    except JWTError:
        await websocket.close(code=_POLICY_VIOLATION)
        return
    if not email or await db.users.find_one({"email": email}, {"_id": 0, "email": 1}) is None:
        await websocket.close(code=_POLICY_VIOLATION)
        return

    await websocket.accept()
    hub.dashboard_clients.add(websocket)
    try:
        while True:
            await websocket.receive_text()      # ignore client messages; raises on disconnect
    except WebSocketDisconnect:
        pass
    finally:
        hub.dashboard_clients.discard(websocket)