"""
POST /auth/login - checks email + password against the `users` collection
(seeded in Phase 5, or created later via POST /settings/users) and, if
they match, returns a JWT the frontend attaches to every later request.
"""
from fastapi import APIRouter, Depends, HTTPException, status

from app.auth.jwt_handler import create_access_token
from app.auth.security import verify_password
from app.db import get_db
from app.models.user import LoginRequest, TokenResponse

router = APIRouter()


@router.post("/login", response_model=TokenResponse)
async def login(credentials: LoginRequest, db=Depends(get_db)):
    user_doc = await db.users.find_one({"email": credentials.email})

    # Same error for "no such user" and "wrong password" - never reveal
    # which one it was, that would let someone enumerate valid emails.
    invalid = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Incorrect email or password",
    )

    if not user_doc:
        raise invalid
    if not verify_password(credentials.password, user_doc["password_hash"]):
        raise invalid

    # Only checked after the password is correct, so this cannot be used to probe emails.
    if user_doc.get("is_active", True) is False:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This account is deactivated. Please contact an administrator.",
        )

    token = create_access_token(email=user_doc["email"], role=user_doc["role"])
    return TokenResponse(access_token=token, role=user_doc["role"])