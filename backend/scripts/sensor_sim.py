"""
Virtual sensors: sends dataset rows to the backend like real machines would.

The backend does NOT read the CSV in this mode - every machine here is its own
sensor with its own timer, and each reading travels over HTTP to POST /ingest/{machine}.
The backend then scores it, keeps the status steady, saves it, raises alerts / maintenance
and updates the Dashboard and the Live Monitor (app/pipeline.py). If this script stops, the
backend's watchdog reports the silent machines as offline.

Examples (run from the backend/ folder, backend already running):
    python scripts/sensor_sim.py                         # key is read from INGEST_API_KEY / .env
    python scripts/sensor_sim.py --api-key KEY --machines 1-50 --duration 120
    python scripts/sensor_sim.py --machines 27,28,35 --anomaly-machines 1
    python scripts/sensor_sim.py --dropout 0.05 --stale-prob 0.02 --interval 2

Realistic faults (default): the dataset has a "bad" reading about every 11th row, which on 50 machines
would mean a new alert every few seconds. So the machines replay only normal rows, and every
--fault-gap-min..--fault-gap-max seconds ONE random machine (any of the 50) gets a real fault: a real
anomaly row of the dataset is repeated for --fault-ticks readings, then that machine is normal again.
Use --natural to replay the dataset exactly as it is (many alerts, good for load tests).

If the backend is down or restarting, each machine KEEPS its readings in a small
buffer (--buffer, default 300) and sends them, oldest first with their original
timestamps, when the backend is back. Readings the backend refuses for good
(409 already handled / stale, 422, 401, 404) are dropped, not retried.

This script is a separate process from the backend: start/stop/restart either one
on its own. scripts/run_supervised.py keeps both alive automatically.

When it stops (Ctrl+C or --duration) it prints a summary: requests, errors and
latency (avg / p95 / max). Use those numbers for the load-test part of the report.
Uses only the Python standard library + pandas (already installed).
"""
import argparse
import asyncio
import json
import math
import os
import random
import re
import statistics
import time
import urllib.error
import urllib.request
from collections import Counter, deque
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

import numpy as np
import pandas as pd

FEATURES = ["temperature", "vibration", "humidity", "pressure", "energy_consumption"]
SOURCE_MACHINE_MAX = 25
ANOMALY_LEAD = 15


def resolve_api_key(cli_value):
    """--api-key, else the INGEST_API_KEY environment variable, else INGEST_API_KEY in ./.env."""
    if cli_value:
        return cli_value
    if os.environ.get("INGEST_API_KEY"):
        return os.environ["INGEST_API_KEY"]
    try:
        with open(".env", encoding="utf-8") as handle:
            for line in handle:
                match = re.match(r"\s*INGEST_API_KEY\s*=\s*(.*?)\s*$", line)
                if match and not line.lstrip().startswith("#"):
                    return match.group(1).strip().strip('"').strip("'")
    except OSError:
        pass
    return None


def parse_machines(spec: str) -> list:
    numbers = []
    for part in spec.split(","):
        part = part.strip()
        if "-" in part:
            low, high = part.split("-")
            numbers.extend(range(int(low), int(high) + 1))
        elif part:
            numbers.append(int(part))
    return sorted(set(numbers))


def load_rows(raw_path: str, target_path: str) -> dict:
    """{machine_number: {"values": (n, 5) array, "anomaly": bool array}} - same
    sources as the replay simulator (machines 1-25 raw CSV, 26-50 target CSV)."""
    columns = ["machine_id", "anomaly_flag", *FEATURES]
    raw = pd.read_csv(raw_path, usecols=columns)
    raw = raw[raw["machine_id"] <= SOURCE_MACHINE_MAX]
    target = pd.read_csv(target_path, usecols=columns)
    target = target[target["machine_id"] > SOURCE_MACHINE_MAX]
    data = {}
    for number, group in pd.concat([raw, target], ignore_index=True).groupby("machine_id"):
        data[int(number)] = {
            "values": group[FEATURES].to_numpy(dtype=float),
            "anomaly": group["anomaly_flag"].to_numpy(dtype=bool),
        }
    return data


def post(url: str, api_key: str, payload: dict, timeout: float = 30.0):
    """-> (HTTP status, response text). Status 0 = no connection / timeout."""
    request = urllib.request.Request(
        url,
        data=json.dumps(payload).encode(),
        headers={"Content-Type": "application/json", "X-API-Key": api_key},
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            response.read()
            return response.status, ""
    except urllib.error.HTTPError as exc:
        try:
            return exc.code, exc.read().decode("utf-8", "replace")[:300]
        except Exception:  # noqa: BLE001
            return exc.code, ""
    except Exception as exc:  # noqa: BLE001  (connection refused, timeout, ...)
        return 0, str(exc)


def _warn_once(stats, status, text, url):
    if status not in stats["warned"]:
        stats["warned"].add(status)
        extra = "  (409 = already handled / not newer; a few after a timeout are normal, a flood means the backend is too slow)" if status == 409 else ""
        print(f"[sensor_sim] HTTP {status} from {url}: {text or '(no details)'}  - this reading is dropped (not retried){extra}")


async def flush(args, pool, url, buffer, stats):
    """Send buffered readings oldest-first; stop at the first failure and retry next tick."""
    loop = asyncio.get_running_loop()
    sent = 0
    while buffer and sent < args.max_flush:
        started = time.perf_counter()
        status, text = await loop.run_in_executor(pool, post, url, args.api_key, buffer[0], args.timeout)
        stats["status"][status] += 1
        if status == 200:
            stats["latency"].append(time.perf_counter() - started)
        elif status == 0 or status >= 500:      # backend down / restarting / overloaded: keep it, retry later
            stats["retries"] += 1
            return
        elif status in (401, 404, 422, 409):
            _warn_once(stats, status, text, url)
        buffer.popleft()                         # 200 done; 409/422/401/404 can never succeed on retry
        sent += 1


async def run_machine(args, pool, number, rows, start_anomaly, stats, stop_at, faults):
    url = f"{args.base_url}/ingest/MCH-{number:03d}"
    total = len(rows["values"])
    cursor = random.randrange(total)
    if args.natural and start_anomaly:
        candidates = [i for i in range(total) if rows["anomaly"][i]]
        if candidates:
            cursor = max(0, random.choice(candidates) - ANOMALY_LEAD)

    loop = asyncio.get_running_loop()
    buffer: deque = deque()
    next_send = time.monotonic() + random.uniform(0, args.interval)   # stagger the machines
    last_stamp = None
    while time.monotonic() < stop_at:
        await asyncio.sleep(max(0.0, next_send - time.monotonic()))

        now = datetime.now(timezone.utc)
        payload = {"timestamp": now.isoformat(timespec="milliseconds")}
        fault = faults.get(number)
        if fault and fault["ticks"] > 0:                       # a fault is running: the bad reading stays (with a little noise)
            fault["ticks"] -= 1
            values = fault["values"] * (1 + np.random.uniform(-0.02, 0.02, len(FEATURES)))
        else:
            if not args.natural:                               # normal operation: skip the dataset's bad rows
                for _ in range(total):
                    if not rows["anomaly"][cursor]:
                        break
                    cursor = (cursor + 1) % total
            values = rows["values"][cursor]
            cursor = (cursor + 1) % total
        for name, value in zip(FEATURES, values):
            if math.isfinite(value) and random.random() >= args.dropout:   # dropout = missing value
                payload[name] = float(value)
        last_stamp = now
        if len(buffer) >= args.buffer:                                     # buffer full: oldest reading is lost
            buffer.popleft()
            stats["dropped"] += 1
        buffer.append(payload)
        await flush(args, pool, url, buffer, stats)
        stats["max_buffer"] = max(stats["max_buffer"], len(buffer))

        if last_stamp and random.random() < args.stale_prob:               # late / out-of-order reading (not buffered)
            old = dict(payload, timestamp=(last_stamp - timedelta(seconds=5)).isoformat(timespec="milliseconds"))
            status, _ = await loop.run_in_executor(pool, post, url, args.api_key, old)
            stats["status"][status] += 1

        next_send += args.interval * (1 + random.uniform(-args.jitter, args.jitter))
        if next_send < time.monotonic():           # backend slower than the interval: do not burst
            next_send = time.monotonic()
    stats["left_in_buffer"] += len(buffer)


def start_fault(args, number, rows, faults):
    candidates = [i for i in range(len(rows["values"])) if rows["anomaly"][i]]
    if not candidates:
        return
    faults[number] = {"ticks": args.fault_ticks, "values": rows["values"][random.choice(candidates)].copy()}
    print(f"[sensor_sim] fault on MCH-{number:03d} for {args.fault_ticks} readings (about {args.fault_ticks * args.interval:.0f}s)")


async def fault_scheduler(args, machines, data, faults, first, stop_at):
    """One random machine at a time gets a fault, with a random pause in between."""
    for number in first:
        start_fault(args, number, data[number], faults)
    while time.monotonic() < stop_at:
        await asyncio.sleep(random.uniform(args.fault_gap_min, args.fault_gap_max))
        free = [m for m in machines if faults.get(m, {}).get("ticks", 0) <= 0]
        if free:
            number = random.choice(free)
            start_fault(args, number, data[number], faults)


async def reporter(args, stats, stop_at):
    """Prints one line every --report-every seconds, so the numbers are visible even when the
    process is stopped abruptly (run_supervised.py stops it with terminate(), no final summary)."""
    last_latency, last_status, last_time = 0, Counter(), time.monotonic()
    while time.monotonic() < stop_at:
        await asyncio.sleep(args.report_every)
        now = time.monotonic()
        latency = sorted(stats["latency"][last_latency:])
        last_latency = len(stats["latency"])
        delta = {code: n - last_status.get(code, 0) for code, n in stats["status"].items() if n - last_status.get(code, 0)}
        last_status = Counter(stats["status"])
        sent = sum(delta.values())
        text = f"[sensor_sim] last {now - last_time:.0f}s: {sent / max(now - last_time, 1e-9):.1f} requests/s, HTTP {dict(sorted(delta.items()))}"
        if latency:
            p95 = latency[min(len(latency) - 1, int(len(latency) * 0.95))]
            text += f", latency avg {statistics.fmean(latency) * 1000:.0f} ms / p95 {p95 * 1000:.0f} ms / max {latency[-1] * 1000:.0f} ms"
        if stats["retries"] or stats["dropped"]:
            text += f", retries {stats['retries']}, dropped {stats['dropped']}"
        print(text)
        last_time = now


def print_summary(stats, started, machines):
    elapsed = max(time.monotonic() - started, 1e-9)
    sent = sum(stats["status"].values())
    latency = sorted(stats["latency"])
    print("\n===== sensor_sim summary =====")
    print(f"machines: {machines}   duration: {elapsed:.0f}s   requests: {sent}   rate: {sent / elapsed:.1f}/s")
    print("HTTP status counts:", dict(sorted(stats["status"].items())),
          "  (200 ok, 409 stale/duplicate, 422 invalid, 401 bad key, 404 unknown machine, 503/0 backend down)")
    print(f"retries (backend down/overloaded): {stats['retries']}   dropped (buffer full): {stats['dropped']}   "
          f"largest buffer: {stats['max_buffer']}   still unsent at exit: {stats['left_in_buffer']}")
    if latency:
        p95 = latency[min(len(latency) - 1, int(len(latency) * 0.95))]
        print(f"latency  avg {statistics.fmean(latency) * 1000:.0f} ms   p95 {p95 * 1000:.0f} ms   max {latency[-1] * 1000:.0f} ms")


async def main():
    parser = argparse.ArgumentParser(description="Virtual sensors for SmartMaint AI")
    parser.add_argument("--base-url", default="http://127.0.0.1:8000")
    parser.add_argument("--api-key", default=None, help="same value as INGEST_API_KEY in .env (default: read from the environment / .env)")
    parser.add_argument("--machines", default="1-50", help='e.g. "1-50" or "27,28,35"')
    parser.add_argument("--interval", type=float, default=5.0, help="seconds between readings per machine")
    parser.add_argument("--timeout", type=float, default=30.0, help="seconds to wait for the backend's answer to one reading")
    parser.add_argument("--jitter", type=float, default=0.1, help="timing noise, 0.1 = +-10%%")
    parser.add_argument("--dropout", type=float, default=0.0, help="chance that one sensor value is missing")
    parser.add_argument("--buffer", type=int, default=300, help="readings kept per machine while the backend is unreachable")
    parser.add_argument("--max-flush", type=int, default=10, help="max buffered readings sent per tick after an outage")
    parser.add_argument("--stale-prob", type=float, default=0.0, help="chance of sending an old timestamp (expect 409)")
    parser.add_argument("--anomaly-machines", type=int, default=0, help="how many machines have a fault right at the start")
    parser.add_argument("--natural", action="store_true", help="replay the dataset as it is (very many bad readings) instead of rare, random faults")
    parser.add_argument("--fault-gap-min", type=float, default=90.0, help="fewest seconds between two faults (any machine)")
    parser.add_argument("--fault-gap-max", type=float, default=240.0, help="most seconds between two faults (any machine)")
    parser.add_argument("--fault-ticks", type=int, default=8, help="how many readings in a row a fault lasts")
    parser.add_argument("--duration", type=float, default=0, help="seconds to run, 0 = until Ctrl+C")
    parser.add_argument("--report-every", type=float, default=60.0, help="print a status line every N seconds (0 = off)")
    parser.add_argument("--raw-path", default="./data/smart_manufacturing_data.csv")
    parser.add_argument("--target-path", default="./ml_artifacts/target_final_results.csv")
    args = parser.parse_args()

    args.api_key = resolve_api_key(args.api_key)
    if not args.api_key:
        raise SystemExit("no API key: pass --api-key, or set INGEST_API_KEY in the environment or in ./.env (run from the backend/ folder)")

    data = load_rows(args.raw_path, args.target_path)
    machines = [m for m in parse_machines(args.machines) if m in data]
    if not machines:
        raise SystemExit("no machine from --machines has data in the CSV files")
    anomaly_set = set(random.sample(machines, min(args.anomaly_machines, len(machines))))

    stats = {"latency": [], "status": Counter(), "retries": 0, "dropped": 0, "max_buffer": 0,
             "left_in_buffer": 0, "warned": set()}
    stop_at = time.monotonic() + args.duration if args.duration > 0 else float("inf")
    faults: dict = {}
    print(f"Sending to {args.base_url}/ingest for {len(machines)} machine(s) every ~{args.interval}s. Ctrl+C to stop.")
    started = time.monotonic()
    with ThreadPoolExecutor(max_workers=len(machines) + 4) as pool:
        tasks = [
            asyncio.create_task(run_machine(args, pool, m, data[m], m in anomaly_set, stats, stop_at, faults))
            for m in machines
        ]
        if not args.natural:
            tasks.append(asyncio.create_task(fault_scheduler(args, machines, data, faults, sorted(anomaly_set), stop_at)))
        if args.report_every > 0:
            tasks.append(asyncio.create_task(reporter(args, stats, stop_at)))
        try:
            await asyncio.gather(*tasks)
        except asyncio.CancelledError:
            pass
        finally:
            for task in tasks:
                task.cancel()
    print_summary(stats, started, len(machines))


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        print("\nstopped.")