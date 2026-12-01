"""
Central app configuration, read from environment variables / .env file.
Everything else in the backend should import `settings` from here rather
than calling os.environ directly.
"""
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    # --- Database ---
    MONGODB_URI: str
    DATABASE_NAME: str = "smartmaint"

    # --- Auth ---
    JWT_SECRET: str
    JWT_ALGORITHM: str = "HS256"
    JWT_EXPIRE_MINUTES: int = 1440

    # --- Device ingest: the main data path (sensor_sim.py / real devices -> POST /ingest) ---
    INGEST_API_KEY: str = "change-me"
    SENSOR_INTERVAL_SECONDS: float = 5.0   # how often each sensor is expected to report
    INGEST_MAX_MISSING: int = 2            # a reading may miss up to this many sensor values (filled from the last reading)
    INGEST_MAX_FUTURE_SECONDS: float = 300.0   # a timestamp further in the future than this is refused (422)

    # --- Status stability (stops the status flickering reading by reading) ---
    STATUS_ESCALATE_READINGS: int = 2      # readings in a row that must be worse before the status gets worse (1 = at once)
    STATUS_RECOVER_READINGS: int = 3       # readings in a row that must be better before the status gets better
    MAINTENANCE_SUSTAIN_READINGS: int = 3  # a WARNING only creates a maintenance item after this many abnormal readings in a row
                                           # (a CRITICAL creates one immediately)

    # --- Background watchdog: a sensor that stays silent is reported as offline ---
    WATCHDOG_ENABLED: bool = True
    WATCHDOG_INTERVAL_SECONDS: float = 15.0
    STALE_AFTER_SECONDS: float = 120.0     # no reading for this long -> machine "idle" + "Sensor offline" alert

    # --- Fleet engine = replay fallback for machines that no sensor feeds ---
    FLEET_ENABLED: bool = True
    FLEET_CYCLE_SECONDS: float = 15.0      # every fleet-fed machine gets one new reading per cycle
    FLEET_STORE_READINGS: bool = True      # also save readings (for the 24h trend chart)
    # A machine that was fed by a real sensor and then goes silent is reported OFFLINE (0).
    # Set > 0 to let the fleet engine take that machine over again after this many silent seconds.
    FLEET_FALLBACK_AFTER_SECONDS: float = 0.0

    # --- CORS ---
    CORS_ORIGINS: str = "http://localhost:5173"

    # --- ML artifacts ---
    ML_ARTIFACTS_DIR: str = "./ml_artifacts"

    # --- Seed data sources (Phase 5) ---
    RAW_DATA_PATH: str = "./data/smart_manufacturing_data.csv"      # machines 1-25 (source domain)
    TARGET_RESULTS_PATH: str = "./ml_artifacts/target_final_results.csv"  # machines 26-50 (target domain, scored)

    # --- Demo users (used only by scripts/seed_db.py) ---
    DEMO_ADMIN_EMAIL: str = "admin@smartmaint.ai"
    DEMO_ADMIN_PASSWORD: str = "admin123"
    DEMO_OPERATOR_EMAIL: str = "operator@smartmaint.ai"
    DEMO_OPERATOR_PASSWORD: str = "operator123"

    # --- Forgot password / email (Brevo) ---
    BREVO_API_KEY: str = ""
    BREVO_SENDER_EMAIL: str = ""
    BREVO_SENDER_NAME: str = "SmartMaint AI"
    FRONTEND_URL: str = "http://localhost:5173"
    RESET_TOKEN_EXPIRE_MINUTES: int = 30

    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8")

    @property
    def cors_origins_list(self) -> list[str]:
        return [origin.strip() for origin in self.CORS_ORIGINS.split(",") if origin.strip()]


settings = Settings()