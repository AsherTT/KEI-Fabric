"""Account identity and fixed-lifetime, revocable sessions in PostgreSQL."""

import hashlib
import hmac
import math
import os
import re
import secrets
from datetime import timedelta
from typing import Annotated, Literal
from uuid import uuid4

import sqlalchemy as sa
from pydantic import SecretStr, StringConstraints, field_validator
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.engine import Connection

from kei_hub.modules.projects import Record, metadata

users = sa.Table(
    "users",
    metadata,
    sa.Column("id", sa.String(64), primary_key=True),
    sa.Column("subject", sa.String(64), nullable=False, unique=True),
    sa.Column("email", sa.String(190), nullable=False, unique=True),
    sa.Column("display_name", sa.String(120), nullable=False),
    sa.Column("password_hash", sa.String(256), nullable=False),
    sa.Column("default_role", sa.String(24), nullable=False, server_default="readonly"),
    sa.Column("is_active", sa.Boolean, nullable=False, server_default=sa.true()),
    sa.Column(
        "created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
    ),
    sa.Column(
        "updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
    ),
    sa.CheckConstraint("default_role IN ('readonly','member','admin')", name="ck_users_role"),
)
sessions = sa.Table(
    "auth_sessions",
    metadata,
    sa.Column("token_hash", sa.String(64), primary_key=True),
    sa.Column("user_id", sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True),
    sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
    sa.Column("revoked_at", sa.DateTime(timezone=True)),
    sa.Column("last_seen_at", sa.DateTime(timezone=True), nullable=False),
)

SESSION_TTL_ENV = "KEI_HUB_SESSION_TTL_HOURS"
DEFAULT_SESSION_TTL_HOURS = 24
MIN_SESSION_TTL_HOURS = 1.0
MAX_SESSION_TTL_HOURS = 720.0
SESSION_LIFETIME = timedelta(hours=DEFAULT_SESSION_TTL_HOURS)


def session_lifetime() -> timedelta:
    raw = os.getenv(SESSION_TTL_ENV)
    if raw is None or not raw.strip():
        return timedelta(hours=DEFAULT_SESSION_TTL_HOURS)
    try:
        hours = float(raw.strip())
    except ValueError:
        return timedelta(hours=DEFAULT_SESSION_TTL_HOURS)
    if not math.isfinite(hours) or hours < MIN_SESSION_TTL_HOURS or hours > MAX_SESSION_TTL_HOURS:
        return timedelta(hours=DEFAULT_SESSION_TTL_HOURS)
    return timedelta(hours=hours)
SCRYPT_N, SCRYPT_R, SCRYPT_P = 2**15, 8, 3
HASH_FORMAT = f"scrypt$v1$n={SCRYPT_N},r={SCRYPT_R},p={SCRYPT_P}"
_DUMMY_HASH = f"{HASH_FORMAT}${'00' * 16}${'00' * 32}"
_EMAIL_ATOM = r"[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+"
_DNS_LABEL = r"[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?"
EMAIL = re.compile(rf"{_EMAIL_ATOM}(?:\.{_EMAIL_ATOM})*@(?:{_DNS_LABEL}\.)+{_DNS_LABEL}")
PUBLIC_COLUMNS = (
    users.c.id,
    users.c.subject,
    users.c.email,
    users.c.display_name,
    users.c.default_role,
)
AuthMethod = Literal["cookie", "basic"]
Identifier = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=190)]


class LoginRequest(Record):
    email: Identifier
    password: SecretStr


class RegisterRequest(LoginRequest):
    display_name: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=2, max_length=80)
    ]

    @field_validator("display_name")
    @classmethod
    def valid_name(cls, value: str) -> str:
        if "\0" in value:
            raise ValueError("请输入有效姓名")
        return value

    @field_validator("email")
    @classmethod
    def valid_email(cls, value: str) -> str:
        if not EMAIL.fullmatch(value) or len(value.split("@")[0]) > 64:
            raise ValueError("请输入有效工作邮箱")
        return value.lower()

    @field_validator("password")
    @classmethod
    def strong_password(cls, value: SecretStr) -> SecretStr:
        password = value.get_secret_value()
        categories = (r"[A-Z]", r"[0-9]", r"[^A-Za-z0-9]")
        if len(password) < 10 or sum(bool(re.search(rule, password)) for rule in categories) < 2:
            raise ValueError("密码至少 10 位，并至少满足四项规则中的三项")
        return value


class AuthUser(Record):
    id: str
    subject: str
    email: str
    display_name: str
    default_role: Literal["readonly", "member", "admin"]
    auth_method: AuthMethod


class CurrentUser(Record):
    authenticated: bool
    user: AuthUser | None


def _derive(password: str, salt: bytes) -> bytes:
    return hashlib.scrypt(
        password.encode(),
        salt=salt,
        n=SCRYPT_N,
        r=SCRYPT_R,
        p=SCRYPT_P,
        dklen=32,
        maxmem=64 * 1024 * 1024,
    )


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    return f"{HASH_FORMAT}${salt.hex()}${_derive(password, salt).hex()}"


def verify_password(password: str, encoded: str) -> bool:
    try:
        prefix, salt_hex, digest_hex = encoded.rsplit("$", 2)
        salt, digest = bytes.fromhex(salt_hex), bytes.fromhex(digest_hex)
        return (
            prefix == HASH_FORMAT
            and len(salt) == 16
            and len(digest) == 32
            and hmac.compare_digest(_derive(password, salt), digest)
        )
    except ValueError:
        return False


def register(conn: Connection, data: RegisterRequest) -> AuthUser | None:
    identity = uuid4().hex
    row = (
        conn.execute(
            insert(users)
            .values(
                id=identity,
                subject=f"usr-{identity}",
                email=data.email,
                display_name=data.display_name,
                password_hash=hash_password(data.password.get_secret_value()),
            )
            .on_conflict_do_nothing(index_elements=[users.c.email])
            .returning(*PUBLIC_COLUMNS)
        )
        .mappings()
        .first()
    )
    return AuthUser(**row, auth_method="cookie") if row else None


def local_email(subject: str) -> str:
    return f"{subject.strip().lower()}@kei-fabric.local"


def local_user(
    conn: Connection, subject: str, password: str, method: AuthMethod
) -> AuthUser | None:
    query = sa.select(*PUBLIC_COLUMNS, users.c.is_active).where(users.c.subject == subject)
    row = conn.execute(query).mappings().first()
    if row is None:
        conn.execute(
            insert(users)
            .values(
                id=f"local-{uuid4().hex}",
                subject=subject,
                email=local_email(subject),
                display_name=subject,
                password_hash=hash_password(password),
                default_role="admin",
            )
            .on_conflict_do_nothing()
        )
        row = conn.execute(query).mappings().first()
    if row is None or not row.id.startswith("local-") or not row.is_active:
        return None
    return AuthUser(**{col.name: row[col] for col in PUBLIC_COLUMNS}, auth_method=method)


def password_user(conn: Connection, email: str, password: str, *, lock=False) -> AuthUser | None:
    query = sa.select(*PUBLIC_COLUMNS, users.c.password_hash).where(
        users.c.email == email,
        users.c.is_active,
        ~users.c.id.startswith("local-"),
    )
    if lock:
        query = query.with_for_update(read=True)
    row = conn.execute(query).mappings().first()
    if not verify_password(password, row.password_hash if row else _DUMMY_HASH) or row is None:
        return None
    return AuthUser(**{col.name: row[col] for col in PUBLIC_COLUMNS}, auth_method="cookie")


def token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def issue_session(conn: Connection, user_id: str) -> str:
    token = secrets.token_urlsafe(32)
    now = sa.func.now()
    conn.execute(
        sessions.insert().values(
            token_hash=token_hash(token),
            user_id=user_id,
            created_at=now,
            last_seen_at=now,
            expires_at=now + session_lifetime(),
        )
    )
    return token


def session_user(conn: Connection, token: str) -> AuthUser | None:
    row = (
        conn.execute(
            sessions.update()
            .where(
                sessions.c.token_hash == token_hash(token),
                sessions.c.revoked_at.is_(None),
                sessions.c.expires_at > sa.func.now(),
                sessions.c.user_id == users.c.id,
                users.c.is_active,
            )
            .values(last_seen_at=sa.func.now())
            .returning(*PUBLIC_COLUMNS)
        )
        .mappings()
        .first()
    )
    return AuthUser(**row, auth_method="cookie") if row else None


def revoke_session(conn: Connection, token: str) -> None:
    conn.execute(
        sessions.update()
        .where(
            sessions.c.token_hash == token_hash(token),
            sessions.c.revoked_at.is_(None),
        )
        .values(revoked_at=sa.func.now())
    )
