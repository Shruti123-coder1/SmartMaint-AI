"""
Forgot / reset password.

POST /auth/forgot-password  { email }                -> emails a reset link (via Brevo API)
POST /auth/reset-password   { token, new_password }  -> sets the new password

The reset token is random, stored only as a SHA-256 hash, valid for
RESET_TOKEN_EXPIRE_MINUTES and usable once.
"""
import hashlib
import json
import secrets
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, status
from pydantic import BaseModel, EmailStr

from app.auth.security import hash_password
from app.config import settings
from app.db import get_db

router = APIRouter()

BREVO_URL = "https://api.brevo.com/v3/smtp/email"
GENERIC_MESSAGE = "If this email is registered, a password reset link has been sent."
RESEND_COOLDOWN_SECONDS = 60


class ForgotPasswordRequest(BaseModel):
    email: EmailStr


class ResetPasswordRequest(BaseModel):
    token: str
    new_password: str


def _hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def _utc(dt: datetime) -> datetime:
    """MongoDB returns naive datetimes (UTC). Make them timezone aware."""
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def send_reset_email(to_email: str, link: str) -> None:
    """Sends the email through the Brevo transactional email API.
    Runs in a background task, so it never slows down or breaks the request."""
    if not settings.BREVO_API_KEY or not settings.BREVO_SENDER_EMAIL:
        print(f"[password-reset] BREVO_API_KEY / BREVO_SENDER_EMAIL not set. Reset link for {to_email}: {link}")
        return

    minutes = settings.RESET_TOKEN_EXPIRE_MINUTES
    html = f"""
    <div style="font-family:Arial,Helvetica,sans-serif;max-width:480px;margin:0 auto;padding:24px;color:#0f172a">
      <h2 style="margin:0 0 4px;color:#0b1929">SmartMaint AI</h2>
      <p style="margin:0 0 20px;color:#64748b;font-size:13px">Predictive Maintenance</p>
      <p>We received a request to reset your password.</p>
      <p style="margin:24px 0">
        <a href="{link}" style="background:#0891b2;color:#ffffff;padding:12px 24px;border-radius:8px;
           text-decoration:none;font-weight:600;display:inline-block">Reset password</a>
      </p>
      <p style="color:#64748b;font-size:13px">This link is valid for {minutes} minutes and can be used only once.
      If you did not request this, you can safely ignore this email.</p>
      <p style="color:#94a3b8;font-size:12px;word-break:break-all">Button not working? Copy this link:<br>{link}</p>
    </div>
    """
    payload = {
        "sender": {"name": settings.BREVO_SENDER_NAME, "email": settings.BREVO_SENDER_EMAIL},
        "to": [{"email": to_email}],
        "subject": "Reset your SmartMaint AI password",
        "htmlContent": html,
        "textContent": (
            f"We received a request to reset your SmartMaint AI password.\n\n"
            f"Open this link (valid for {minutes} minutes, one use):\n{link}\n\n"
            f"If you did not request this, ignore this email."
        ),
    }
    request = urllib.request.Request(
        BREVO_URL,
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "api-key": settings.BREVO_API_KEY,
            "content-type": "application/json",
            "accept": "application/json",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=20) as response:
            print(f"[password-reset] Brevo accepted the email for {to_email} (HTTP {response.status})")
    except urllib.error.HTTPError as exc:
        body = exc.read().decode("utf-8", errors="ignore")
        print(f"[password-reset] Brevo error {exc.code}: {body}")
    except Exception as exc:  # noqa: BLE001
        print(f"[password-reset] Could not send email: {exc}")


@router.post("/forgot-password")
async def forgot_password(
    payload: ForgotPasswordRequest,
    background_tasks: BackgroundTasks,
    db=Depends(get_db),
):
    user_doc = await db.users.find_one({"email": payload.email})

    # Deactivated users do not get a reset link either.
    if user_doc and user_doc.get("is_active", True):
        now = datetime.now(timezone.utc)
        recent = await db.password_resets.find_one({"email": payload.email})
        too_soon = recent and (now - _utc(recent["created_at"])).total_seconds() < RESEND_COOLDOWN_SECONDS

        if not too_soon:
            token = secrets.token_urlsafe(32)
            await db.password_resets.delete_many({"email": payload.email})
            await db.password_resets.insert_one(
                {
                    "email": payload.email,
                    "token_hash": _hash_token(token),
                    "created_at": now,
                    "expires_at": now + timedelta(minutes=settings.RESET_TOKEN_EXPIRE_MINUTES),
                }
            )
            link = f"{settings.FRONTEND_URL.rstrip('/')}/?reset_token={token}"
            background_tasks.add_task(send_reset_email, payload.email, link)

    # Same answer whether or not the email exists, so nobody can probe which emails are registered.
    return {"message": GENERIC_MESSAGE}


@router.post("/reset-password")
async def reset_password(payload: ResetPasswordRequest, db=Depends(get_db)):
    if len(payload.new_password) < 8:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Password must be at least 8 characters.")

    record = await db.password_resets.find_one({"token_hash": _hash_token(payload.token)})
    if not record:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="This reset link is invalid or has already been used.")

    if _utc(record["expires_at"]) < datetime.now(timezone.utc):
        await db.password_resets.delete_one({"_id": record["_id"]})
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="This reset link has expired. Please request a new one.")

    result = await db.users.update_one(
        {"email": record["email"]},
        {"$set": {"password_hash": hash_password(payload.new_password)}},
    )
    await db.password_resets.delete_many({"email": record["email"]})

    if result.matched_count == 0:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="This account no longer exists.")

    return {"message": "Your password has been updated. You can now sign in."}