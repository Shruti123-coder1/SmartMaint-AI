"""
Admin-only user management - GET/POST /settings/users (Section 6.3 of the
project doc). This is how an admin adds a new operator/admin account;
there is no public self-signup route on purpose.
"""
from fastapi import APIRouter, Depends, HTTPException, status

from app.auth.dependencies import require_admin
from app.auth.security import hash_password
from app.db import get_db
from app.models.user import UserCreate, UserPublic

router = APIRouter()


@router.get("/", response_model=list[UserPublic])
async def list_users(db=Depends(get_db), _admin=Depends(require_admin)):
    cursor = db.users.find()
    return [UserPublic(email=doc["email"], role=doc["role"]) async for doc in cursor]


@router.post("/", response_model=UserPublic, status_code=status.HTTP_201_CREATED)
async def create_user(payload: UserCreate, db=Depends(get_db), _admin=Depends(require_admin)):
    existing = await db.users.find_one({"email": payload.email})
    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A user with this email already exists.",
        )

    user_doc = {
        "email": payload.email,
        "password_hash": hash_password(payload.password),
        "role": payload.role,
    }
    await db.users.insert_one(user_doc)
    return UserPublic(email=payload.email, role=payload.role)