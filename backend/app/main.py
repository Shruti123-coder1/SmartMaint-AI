"""
FastAPI application entrypoint.

Run locally with:
    uvicorn app.main:app --reload --port 8000

Swagger UI:  http://localhost:8000/docs
ReDoc:       http://localhost:8000/redoc
"""
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import settings
from app.db import close_db, ping_db


@asynccontextmanager
async def lifespan(app: FastAPI):
    # --- startup ---
    db_ok = await ping_db()
    if db_ok:
        print("[startup] MongoDB connection OK")
        # Remove the old demo maintenance items (seed_db.py). Items the backend makes carry source="auto" and stay.
        try:
            from app.db import get_database
            removed = await get_database().maintenance_items.delete_many({"source": {"$ne": "auto"}})
            if removed.deleted_count:
                print(f"[startup] removed {removed.deleted_count} old demo maintenance items")
        except Exception as exc:  # noqa: BLE001
            print(f"[startup] WARNING: could not clean old maintenance items - {exc}")
    else:
        print("[startup] WARNING: MongoDB connection FAILED - check MONGODB_URI in .env")

    # ML artifacts are loaded lazily here; Phase 4 wires this in properly.
    try:
        from app.ml.loader import load_artifacts
        load_artifacts()
        print("[startup] ML artifacts loaded OK")
        from app.fleet import fleet
        from app.pipeline import pipeline

        if settings.INGEST_API_KEY == "change-me":
            print("[startup] WARNING: INGEST_API_KEY is still 'change-me' - set your own value in .env")
        pipeline.start_watchdog()   # background: a silent sensor -> machine idle + "Sensor offline" alert
        fleet.start()               # replay fallback for machines no sensor feeds (see app/fleet.py)
        print("[startup] background monitoring ready - sensors send to POST /ingest/{machine_id}")
    except Exception as exc:  # noqa: BLE001
        print(f"[startup] WARNING: ML artifacts failed to load - {exc}")

    yield

    # --- shutdown ---
    from app.fleet import fleet
    from app.pipeline import pipeline
    from app.simulator import hub

    await fleet.stop()
    await pipeline.stop_watchdog()
    await hub.shutdown()
    await close_db()


app = FastAPI(
    title="SmartMaint AI API",
    description="Predictive maintenance backend - serves the domain-adapted "
                 "DAE+GRU anomaly detection model over REST + WebSocket.",
    version="0.1.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/", tags=["health"])
async def root():
    """Basic liveness check - does NOT touch the database."""
    return {"status": "ok", "service": "SmartMaint AI backend"}


@app.get("/health", tags=["health"])
async def health():
    """Full health check - confirms MongoDB is reachable and ML artifacts
    are loaded. Use this one in Swagger to sanity-check Phase 2/3/4 wiring."""
    from app.ml.loader import is_loaded

    db_ok = await ping_db()
    return {
        "status": "ok" if db_ok else "degraded",
        "mongodb_connected": db_ok,
        "ml_artifacts_loaded": is_loaded(),
    }


from app.routers import alerts, auth, ingest, machines, maintenance, model_insights, reports, users, ws_live

app.include_router(auth.router, prefix="/auth", tags=["auth"])
app.include_router(users.router, prefix="/settings/users", tags=["users"])
app.include_router(machines.router, prefix="/machines", tags=["machines"])
app.include_router(alerts.router, prefix="/alerts", tags=["alerts"])
app.include_router(maintenance.router, prefix="/maintenance", tags=["maintenance"])
app.include_router(reports.router, prefix="/reports", tags=["reports"])
app.include_router(model_insights.router, prefix="/model", tags=["model"])
app.include_router(ws_live.router, prefix="/ws", tags=["live"])
app.include_router(ingest.router, prefix="/ingest", tags=["ingest"])

# All routers are registered above.