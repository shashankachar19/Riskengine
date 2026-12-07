"""Offline tests for persistence, Alembic migrations, PII firewall, JWT RBAC, and audit APIs."""

from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path

from alembic import command as alembic_command
from alembic.config import Config as AlembicConfig
import pytest
from sqlalchemy import inspect

from backend.app.config import Settings


def test_config_database_url_and_jwt_settings(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Verify PostgreSQL/SQLite URL normalization and JWT settings parsing."""
    monkeypatch.setenv(
        "DATABASE_URL",
        "postgresql://riskengine:secret@localhost:5432/riskengine",
    )
    monkeypatch.setenv("JWT_SECRET_KEY", "test-secret-key-at-least-32-bytes-long")
    monkeypatch.setenv("ENABLE_DEMO_AUTH", "false")

    pg_cfg = Settings(_env_file=None)
    assert pg_cfg.is_postgres is True
    assert (
        pg_cfg.sqlalchemy_database_url
        == "postgresql+psycopg://riskengine:secret@localhost:5432/riskengine"
    )
    assert (
        pg_cfg.postgres_conninfo
        == "postgresql://riskengine:secret@localhost:5432/riskengine"
    )
    assert pg_cfg.jwt_algorithm == "HS256"
    assert pg_cfg.enable_demo_auth is False

    monkeypatch.setenv("DATABASE_URL", "sqlite:///./offline_test.db")
    sqlite_cfg = Settings(_env_file=None)
    assert sqlite_cfg.is_postgres is False
    assert sqlite_cfg.sqlalchemy_database_url == "sqlite:///./offline_test.db"


def test_alembic_upgrade_head_creates_all_five_tables_on_sqlite(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Verify initial Alembic migration creates all 5 core tables offline."""
    db_path = tmp_path / "alembic_migration.db"
    db_url = f"sqlite:///{db_path.as_posix()}"
    monkeypatch.setenv("DATABASE_URL", db_url)

    from backend.app.db.session import create_db_engine

    alembic_cfg = AlembicConfig("backend/alembic.ini")
    alembic_cfg.set_main_option("sqlalchemy.url", db_url)
    alembic_command.upgrade(alembic_cfg, "head")

    engine = create_db_engine(db_url)
    try:
        table_names = set(inspect(engine).get_table_names())
        assert {
            "tenants",
            "incidents",
            "telemetry_events",
            "agent_tool_traces",
            "hitl_decisions",
            "alembic_version",
        }.issubset(table_names)
    finally:
        engine.dispose()


def test_repository_persists_full_incident_records_with_tenant_scope(
    tmp_path: Path,
) -> None:
    """Verify SQLAlchemy 2.x IncidentRepository CRUD and cross-tenant isolation."""
    from backend.app.db.models import Base
    from backend.app.db.repository import IncidentRepository
    from backend.app.db.session import create_db_engine, create_session_factory

    db_url = f"sqlite:///{(tmp_path / 'repo_test.db').as_posix()}"
    engine = create_db_engine(db_url)
    Base.metadata.create_all(engine)
    session_factory = create_session_factory(engine)
    repo = IncidentRepository(session_factory)

    try:
        repo.ensure_tenant("tenant-dubai", "Dubai Civil Defence")
        repo.ensure_tenant("tenant-other", "Other Authority")

        repo.create_incident(
            incident_id="inc-db-01",
            tenant_id="tenant-dubai",
            site_id="dubai-metro-blue",
            status="OPERATIONAL",
            origin=[55.352, 25.221],
            destination=[55.405, 25.176],
            primary_route={"route_id": "primary-dubai", "distance_km": 6.4},
            exposed_crew_count=14,
        )

        # Cross-tenant read returns None
        assert repo.get_incident("inc-db-01", tenant_id="tenant-other") is None
        row = repo.get_incident("inc-db-01", tenant_id="tenant-dubai")
        assert row is not None
        assert row.site_id == "dubai-metro-blue"

        repo.record_telemetry_event(
            incident_id="inc-db-01",
            tenant_id="tenant-dubai",
            sensor_id="PIEZO-DUBAI-07",
            metric_name="hydrostatic_pressure",
            value=16.8,
            unit="bar",
            threshold=12.0,
            breached=True,
        )
        repo.record_tool_trace(
            incident_id="inc-db-01",
            tenant_id="tenant-dubai",
            agent_name="RouteNavigator",
            tool_name="compute_route",
            args_summary="site_id=dubai-metro-blue",
            result_summary="mode=ground, distance_km=7.1",
            latency_ms=4.25,
        )
        repo.record_hitl_decision(
            incident_id="inc-db-01",
            tenant_id="tenant-dubai",
            commander_id="cmd-dubai-01",
            decision="approve",
            commander_note="Bypass verified safe.",
        )
        repo.update_incident_resolution(
            incident_id="inc-db-01",
            tenant_id="tenant-dubai",
            status="RESOLVED",
            replan_count=1,
            response_time_s=12.4,
            replan_latency_s=0.45,
            pii_redactions_count=2,
            audit_id="AUD-DUBAI-DB01",
            resolved_at=datetime.now(timezone.utc),
        )

        audit = repo.get_audit_bundle("inc-db-01", tenant_id="tenant-dubai")
        assert audit is not None
        assert audit["incident"]["audit_id"] == "AUD-DUBAI-DB01"
        assert audit["incident"]["pii_redactions_count"] == 2
        assert len(audit["telemetry_events"]) == 1
        assert len(audit["agent_tool_traces"]) == 1
        assert len(audit["hitl_decisions"]) == 1
    finally:
        engine.dispose()


def test_get_checkpointer_defaults_offline_on_sqlite_and_detects_postgres(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Verify checkpointer selection keeps InMemorySaver offline on SQLite."""
    from langgraph.checkpoint.memory import InMemorySaver

    from backend.app.agents.graph import (
        configure_checkpointer_for_settings,
        get_checkpointer,
        reset_checkpointer,
    )

    reset_checkpointer()
    sqlite_cfg = Settings(_env_file=None, database_url="sqlite:///./offline.db")
    cp = configure_checkpointer_for_settings(sqlite_cfg)
    assert isinstance(cp, InMemorySaver)
    assert get_checkpointer() is cp

    # Verify Postgres lifespan path uses AsyncPostgresSaver.from_conn_string cleanly
    import asyncio
    from contextlib import asynccontextmanager

    from backend.app.agents import graph as graph_mod

    lifecycle_events: list[str] = []

    class _FakeAsyncPostgresSaver:
        async def setup(self) -> None:
            lifecycle_events.append("setup")

    @asynccontextmanager
    async def _fake_from_conn_string(conninfo: str):
        lifecycle_events.append(f"enter:{conninfo}")
        try:
            yield _FakeAsyncPostgresSaver()
        finally:
            lifecycle_events.append("exit")

    monkeypatch.setattr(
        graph_mod.AsyncPostgresSaver,
        "from_conn_string",
        _fake_from_conn_string,
    )
    pg_cfg = Settings(
        _env_file=None,
        database_url="postgresql+psycopg://user:pw@localhost:5432/riskengine",
    )

    async def _check_pg_lifespan() -> None:
        saver = await graph_mod.open_checkpointer(pg_cfg)
        assert isinstance(saver, _FakeAsyncPostgresSaver)
        assert graph_mod.get_checkpointer() is saver
        await graph_mod.close_checkpointer()

    asyncio.run(_check_pg_lifespan())
    reset_checkpointer()
    assert lifecycle_events == [
        "enter:postgresql://user:pw@localhost:5432/riskengine",
        "setup",
        "exit",
    ]
