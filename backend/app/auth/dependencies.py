"""
FastAPI dependencies that turn a Bearer token into the calling user, and
enforce the operator/admin split server-side (Section 11 of the project
doc: role checks were UI-only before Phase 6 - this is what makes them
a real security boundary).
"""
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.auth.jwt_handler import JWTError, decode_access_token
from app.db import get_db
from app.models.user import UserPublic

# HTTPBearer gives Swagger's "Authorize" button a simple "paste your
# token here" field - unlike OAuth2PasswordBearer, which expects a
# username/password form POST and doesn't match our JSON /auth/login.
bearer_scheme = HTTPBearer()

_credentials_error = HTTPException(
    status_code=status.HTTP_401_UNAUTHORIZED,
    detail="Could not validate credentials",
    headers={"WWW-Authenticate": "Bearer"},
)


async def get_current_user(
    credentials: HTTPAuthorizationCredentials = Depends(bearer_scheme),
    db=Depends(get_db),
) -> UserPublic:
    token = credentials.credentials
    try:
        payload = decode_access_token(token)
    except JWTError:
        raise _credentials_error

    email = payload.get("sub")
    if not email:
        raise _credentials_error

    user_doc = await db.users.find_one({"email": email})
    if not user_doc:
        raise _credentials_error

    # A deactivated user is signed out immediately, even with a still-valid token.
    if user_doc.get("is_active", True) is False:
        raise _credentials_error

    return UserPublic(
        email=user_doc["email"],
        role=user_doc["role"],
        is_active=user_doc.get("is_active", True),
    )


async def require_admin(current_user: UserPublic = Depends(get_current_user)) -> UserPublic:
    if current_user.role != "admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This action requires an admin account.",
        )
    return current_user