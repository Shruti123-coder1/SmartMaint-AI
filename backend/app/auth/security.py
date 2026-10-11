"""
Password hashing helpers, built once here so both scripts/seed_db.py
(Phase 5) and the login route (Phase 6) use the exact same hashing
scheme - a user seeded today must still be able to log in after Phase 6
is wired up.
"""
from passlib.context import CryptContext

_pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")


def hash_password(plain_password: str) -> str:
    return _pwd_context.hash(plain_password)


def verify_password(plain_password: str, password_hash: str) -> bool:
    return _pwd_context.verify(plain_password, password_hash)