"""SQLAlchemy 2.x engine and session factory supporting Postgres and offline SQLite."""

from __future__ import annotations

import threading
from typing import Any

from sqlalchemy import Engine, create_engine
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from backend.app.config import Settings, get_settings
from backend.app.db.models import Base

_DB_LOCK = threading.RLock()
_ACTIVE_URL: str | None = None
_ENGINE: Engine | None = None
_SESSION_FACTORY: sessionmaker[Session] | None = None


def normalize_sqlalchemy_url(raw_url: str) -> str:
    """Normalize PostgreSQL URLs to use psycopg3 dialect while preserving SQLite."""
    stripped = raw_url.strip()
    if stripped.startswith("postgres://"):
        return "postgresql+psycopg://" + stripped[len("postgres://") :]
    if stripped.startswith("postgresql://"):
        return "postgresql+psycopg://" + stripped[len("postgresql://") :]
    return stripped


def create_db_engine(database_url: str) -> Engine:
    """Create a configured SQLAlchemy Engine for PostgreSQL or SQLite."""
    normalized = normalize_sqlalchemy_url(database_url)
    kwargs: dict[str, Any] = {"future": True}

    if normalized.startswith("sqlite"):
        kwargs["connect_args"] = {"check_same_thread": False}
        if normalized in ("sqlite://", "sqlite:///:memory:"):
            kwargs["poolclass"] = StaticPool
    else:
        kwargs["pool_pre_ping"] = True

    return create_engine(normalized, **kwargs)


def create_session_factory(engine: Engine) -> sessionmaker[Session]:
    """Return a configured sessionmaker bound to engine."""
    return sessionmaker(bind=engine, expire_on_commit=False, class_=Session)


def get_engine(app_settings: Settings | None = None) -> Engine:
    """Return cached Engine aligned with active DATABASE_URL setting."""
    global _ACTIVE_URL, _ENGINE, _SESSION_FACTORY
    cfg = app_settings or get_settings()
    target_url = cfg.sqlalchemy_database_url
    with _DB_LOCK:
        if _ENGINE is None or _ACTIVE_URL != target_url:
            if _ENGINE is not None:
                _ENGINE.dispose()
            _ENGINE = create_db_engine(target_url)
            _SESSION_FACTORY = create_session_factory(_ENGINE)
            _ACTIVE_URL = target_url
        return _ENGINE


def get_session_factory(
    app_settings: Settings | None = None,
) -> sessionmaker[Session]:
    """Return sessionmaker bound to active Engine, creating tables if missing."""
    engine = get_engine(app_settings)
    with _DB_LOCK:
        assert _SESSION_FACTORY is not None
        Base.metadata.create_all(engine)
        return _SESSION_FACTORY


def reset_db_engine() -> None:
    """Dispose cached Engine cleanly between isolated test runs."""
    global _ACTIVE_URL, _ENGINE, _SESSION_FACTORY
    with _DB_LOCK:
        if _ENGINE is not None:
            _ENGINE.dispose()
        _ENGINE = None
        _SESSION_FACTORY = None
        _ACTIVE_URL = None
