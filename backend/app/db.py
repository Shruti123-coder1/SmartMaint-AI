"""
MongoDB Atlas connection, using Motor (async driver).
"""
from motor.motor_asyncio import AsyncIOMotorClient, AsyncIOMotorDatabase

from app.config import settings

_client: AsyncIOMotorClient | None = None


def get_client() -> AsyncIOMotorClient:
    global _client
    if _client is None:
        _client = AsyncIOMotorClient(settings.MONGODB_URI)
    return _client


def get_database() -> AsyncIOMotorDatabase:
    return get_client()[settings.DATABASE_NAME]


async def get_db() -> AsyncIOMotorDatabase:
    """FastAPI dependency - yields the database handle."""
    return get_database()


async def ping_db() -> bool:
    """Used by the startup event and the /health route to confirm connectivity."""
    try:
        await get_client().admin.command("ping")
        return True
    except Exception as exc:  # noqa: BLE001
        print(f"[db] MongoDB ping failed: {exc}")
        return False


async def close_db() -> None:
    global _client
    if _client is not None:
        _client.close()
        _client = None