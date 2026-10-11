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

    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8")

    @property
    def cors_origins_list(self) -> list[str]:
        return [origin.strip() for origin in self.CORS_ORIGINS.split(",") if origin.strip()]


settings = Settings()