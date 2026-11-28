"""
Admin-only user management - /settings/users. This is how an admin adds,
activates/deactivates and deletes operator/admin accounts; there is no
public self-signup route on purpose.
"""
from fastapi import APIRouter, Depends, HTTPException, status

from app.auth.dependencies import require_admin
from app.auth.security import hash_password
from app.db import get_db
from app.models.user import UserCreate, UserPublic, UserStatusUpdate

router = APIRouter()


def _public(doc: dict) -> UserPublic:
    return UserPublic(email=doc["email"], role=doc["role"], is_active=doc.get("is_active", True))


async def _other_active_admins(db, email: str) -> int:
    """How many active admins exist besides `email` (so the last one can never be removed)."""
    return await db.users.count_documents(
        {"role": "admin", "email": {"$ne": email}, "is_active": {"$ne": False}}
    )


@router.get("/", response_model=list[UserPublic])
async def list_users(db=Depends(get_db), _admin=Depends(require_admin)):
    cursor = db.users.find()
    return [_public(doc) async for doc in cursor]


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
        "is_active": True,
    }
    await db.users.insert_one(user_doc)
    return _public(user_doc)


@router.patch("/{email}/status", response_model=UserPublic)
async def set_user_status(
    email: str,
    payload: UserStatusUpdate,
    db=Depends(get_db),
    admin: UserPublic = Depends(require_admin),
):
    target = await db.users.find_one({"email": email})
    if not target:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found.")

    if not payload.is_active:
        if email == admin.email:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="You cannot deactivate your own account.")
        if target["role"] == "admin" and await _other_active_admins(db, email) == 0:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="At least one active admin must remain.")

    await db.users.update_one({"email": email}, {"$set": {"is_active": payload.is_active}})
    target["is_active"] = payload.is_active
    return _public(target)


@router.delete("/{email}")
async def delete_user(
    email: str,
    db=Depends(get_db),
    admin: UserPublic = Depends(require_admin),
):
    target = await db.users.find_one({"email": email})
    if not target:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found.")

    if email == admin.email:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="You cannot delete your own account.")
    if target["role"] == "admin" and await _other_active_admins(db, email) == 0:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="At least one active admin must remain.")

    await db.users.delete_one({"email": email})
    await db.password_resets.delete_many({"email": email})
    return {"message": f"User {email} deleted."}