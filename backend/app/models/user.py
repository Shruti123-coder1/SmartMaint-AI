from typing import Literal

from pydantic import BaseModel, EmailStr

Role = Literal["operator", "admin"]


class UserInDB(BaseModel):
    """Shape of a document in the `users` collection. password_hash never
    leaves the backend - it is not part of any API response model."""

    email: EmailStr
    password_hash: str
    role: Role
    is_active: bool = True


class UserPublic(BaseModel):
    """Safe-to-return shape of a user (no password)."""

    email: EmailStr
    role: Role
    is_active: bool = True


class LoginRequest(BaseModel):
    email: EmailStr
    password: str


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    role: Role


class UserCreate(BaseModel):
    """Body for POST /settings/users - admin only. A new account for
    someone else to log in with; the admin sets their initial password."""

    email: EmailStr
    password: str
    role: Role = "operator"


class UserStatusUpdate(BaseModel):
    """Body for PATCH /settings/users/{email}/status - admin only."""

    is_active: bool