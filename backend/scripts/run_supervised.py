"""
Starts the backend AND the virtual sensors and keeps both alive.

    python scripts/run_supervised.py                       # backend on :8000 + 50 sensors, every 5 s
    python scripts/run_supervised.py --interval 2          # faster sensors
    python scripts/run_supervised.py --machines 1-25       # only some machines send (the rest -> replay fallback)
    python scripts/run_supervised.py --no-sensors          # backend only
    python scripts/run_supervised.py --reload              # backend with auto-reload (development)

Run it from the backend/ folder with the virtual environment active. If the backend or the
sensor process dies it is started again after a short wait (2 s, 4 s, ... max 30 s). The sensors
are started only after the backend reports that the model is loaded. Ctrl+C stops both.

(Run uvicorn and sensor_sim.py yourself in two terminals if you prefer - this script only
automates that and adds the restarts.)
"""
import argparse
import json
import os
import subprocess
import sys
import time
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
BACKEND_DIR = os.path.dirname(HERE)


def backend_ready(base_url: str) -> bool:
    try:
        with urllib.request.urlopen(f"{base_url}/health", timeout=3) as response:
            return bool(json.loads(response.read().decode()).get("ml_artifacts_loaded"))
    except Exception:  # noqa: BLE001
        return False


class Child:
    def __init__(self, name, command):
        self.name, self.command = name, command
        self.proc = None
        self.failures = 0
        self.next_start = 0.0
        self.started_at = 0.0

    def alive(self) -> bool:
        return self.proc is not None and self.proc.poll() is None

    def start(self):
        print(f"[supervisor] starting {self.name}: {' '.join(self.command)}")
        self.proc = subprocess.Popen(self.command, cwd=BACKEND_DIR)
        self.started_at = time.monotonic()

    def stop(self):
        if self.alive():
            self.proc.terminate()
            try:
                self.proc.wait(timeout=10)
            except subprocess.TimeoutExpired:
                self.proc.kill()

    def check(self, may_start=True):
        if self.alive():
            if time.monotonic() - self.started_at > 60:     # it has been running fine: forget old failures
                self.failures = 0
            return
        now = time.monotonic()
        if self.proc is not None:                            # it just died
            self.failures += 1
            delay = min(30, 2 ** self.failures)
            print(f"[supervisor] {self.name} exited (code {self.proc.returncode}) - restarting in {delay}s")
            self.proc = None
            self.next_start = now + delay
        if may_start and self.proc is None and now >= self.next_start:
            self.start()


def main():
    parser = argparse.ArgumentParser(description="Run the backend and the virtual sensors together")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8000)
    parser.add_argument("--reload", action="store_true", help="uvicorn --reload (development)")
    parser.add_argument("--no-sensors", action="store_true")
    parser.add_argument("--api-key", default=None, help="default: INGEST_API_KEY from the environment / .env")
    parser.add_argument("--machines", default="1-50")
    parser.add_argument("--interval", type=float, default=5.0)
    parser.add_argument("--dropout", type=float, default=0.0)
    parser.add_argument("--stale-prob", type=float, default=0.0)
    args = parser.parse_args()

    base_url = f"http://{args.host}:{args.port}"
    backend_cmd = [sys.executable, "-m", "uvicorn", "app.main:app", "--host", args.host, "--port", str(args.port)]
    if args.reload:
        backend_cmd.append("--reload")
    sensor_cmd = [sys.executable, os.path.join("scripts", "sensor_sim.py"), "--base-url", base_url,
                  "--machines", args.machines, "--interval", str(args.interval),
                  "--dropout", str(args.dropout), "--stale-prob", str(args.stale_prob)]
    if args.api_key:
        sensor_cmd += ["--api-key", args.api_key]

    backend = Child("backend", backend_cmd)
    sensors = None if args.no_sensors else Child("sensors", sensor_cmd)
    try:
        backend.start()
        last_report = 0.0
        while True:
            backend.check()
            if sensors is not None:
                ready = backend.alive() and backend_ready(base_url)
                if ready:
                    sensors.check(may_start=True)
                else:
                    sensors.check(may_start=False)            # keep supervising a running one, never start before ready
                    if time.monotonic() - last_report > 20 and not sensors.alive():
                        print("[supervisor] waiting for the backend to finish loading the model...")
                        last_report = time.monotonic()
            time.sleep(2)
    except KeyboardInterrupt:
        print("\n[supervisor] stopping...")
    finally:
        if sensors is not None:
            sensors.stop()
        backend.stop()


if __name__ == "__main__":
    main()