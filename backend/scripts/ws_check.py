"""
Quick check of the live WebSocket (Phase 12). The backend must be running.

    python scripts/ws_check.py                 # machine MCH-001
    python scripts/ws_check.py MCH-030         # another machine
    python scripts/ws_check.py MCH-001 anomaly # replay that runs into a real anomaly

It logs in with the demo admin, listens for a few readings, then asks the
REST API for the machine's newest readings to confirm they were saved.
Needs only the packages already installed with the backend (uvicorn[standard]).
"""
import asyncio
import json
import sys
import urllib.error
import urllib.request

import websockets

BASE = "127.0.0.1:8000"
EMAIL = "admin@smartmaint.ai"
PASSWORD = "admin123"
READINGS_TO_WAIT_FOR = 5


def http_json(path, body=None, token=None):
    request = urllib.request.Request(
        f"http://{BASE}{path}",
        data=json.dumps(body).encode() if body is not None else None,
        headers={"Content-Type": "application/json", **({"Authorization": f"Bearer {token}"} if token else {})},
    )
    with urllib.request.urlopen(request, timeout=15) as response:
        return json.loads(response.read())


async def main(machine_id: str, scenario: str) -> int:
    print(f"1) Login as {EMAIL} ...")
    try:
        token = http_json("/auth/login", {"email": EMAIL, "password": PASSWORD})["access_token"]
    except urllib.error.URLError as exc:
        print(f"FAIL: backend is not reachable on {BASE} ({exc}). Start it with: uvicorn app.main:app --reload")
        return 1
    except Exception as exc:  # noqa: BLE001
        print(f"FAIL: login did not work ({exc}). Check the demo user / password.")
        return 1
    print("   login OK")

    url = f"ws://{BASE}/ws/live/{machine_id}?token={token}&scenario={scenario}"
    print(f"2) Connecting to {machine_id} (scenario={scenario}) ...")
    last_time = None
    try:
        async with websockets.connect(url) as ws:
            hello = json.loads(await ws.recv())
            print(f"   hello: mode={hello['mode']}, every {hello['intervalSeconds']}s, "
                  f"warning>{hello['thresholds']['warning']:.2f}, critical>{hello['thresholds']['critical']:.2f}")
            for number in range(1, READINGS_TO_WAIT_FOR + 1):
                message = json.loads(await asyncio.wait_for(ws.recv(), timeout=30))
                if message.get("type") == "error":
                    print(f"FAIL: server sent an error: {message['detail']}")
                    return 1
                last_time = message["time"]
                truth = "ANOMALY" if message["replay"]["groundTruthAnomaly"] else "normal "
                print(f"   #{number} {message['time']}  temp={message['temperature']:<7} score={message['anomalyScore']:<8} "
                      f"{message['severity']:<8} top={message['dominantSensor']:<19} dataset-label={truth}")
    except websockets.exceptions.InvalidHandshake as exc:
        print(f"FAIL: connection refused ({exc}). Wrong machine id, or the token was rejected.")
        return 1
    except Exception as exc:  # noqa: BLE001
        print(f"FAIL: WebSocket problem: {type(exc).__name__}: {exc}")
        return 1
    print("   connection closed by the client")

    print("3) Checking the database through the REST API ...")
    history = http_json(f"/machines/{machine_id}/history?limit=3", token=token)
    times = [reading["time"] for reading in history]
    print(f"   newest 3 saved readings: {times}")
    if last_time in times:
        print(f"\nPASS: live stream works and the readings are saved in MongoDB ({machine_id}).")
        return 0
    print(f"\nFAIL: last streamed reading ({last_time}) is not among the newest saved readings.")
    return 1


if __name__ == "__main__":
    machine = sys.argv[1].upper() if len(sys.argv) > 1 else "MCH-001"
    chosen = sys.argv[2] if len(sys.argv) > 2 else "random"
    sys.exit(asyncio.run(main(machine, chosen)))