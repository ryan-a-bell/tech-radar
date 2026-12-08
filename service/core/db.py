"""Database schema + engine.

Item tables keep a few indexed columns (name, ring, …) for querying and the
FULL item dict in `data` — exactly the dict radar_core / learning_core
produce — so the JSON the dashboard gets is byte-for-byte the same shape as
the static build, and new frontmatter fields need no migration.

Membership is keyed by e-mail (not user id) so an admin can grant access to
someone who has never signed in yet.
"""

import os
from datetime import datetime, timezone

from sqlalchemy import (JSON, Boolean, DateTime, ForeignKey, Integer, String,
                        Text, create_engine, event)
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, sessionmaker

# Plain JSON, not JSONB: Postgres JSONB re-orders object keys, and
# learning_core.serialize_item writes front-matter in dict order — export
# must reproduce the repo's files byte-for-byte. Query on the typed columns.
JSONType = JSON()


def utcnow():
    return datetime.now(timezone.utc)


class Base(DeclarativeBase):
    pass


class Workspace(Base):
    __tablename__ = "workspaces"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    slug: Mapped[str] = mapped_column(String(64), unique=True)
    name: Mapped[str] = mapped_column(String(200))
    public_read: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class User(Base):
    """Seen identities — for the audit trail and the members page."""
    __tablename__ = "users"
    subject: Mapped[str] = mapped_column(String(255), primary_key=True)
    email: Mapped[str] = mapped_column(String(320), index=True)
    name: Mapped[str] = mapped_column(String(200), default="")
    last_seen_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class Membership(Base):
    __tablename__ = "memberships"
    workspace_id: Mapped[int] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"), primary_key=True)
    email: Mapped[str] = mapped_column(String(320), primary_key=True)
    role: Mapped[str] = mapped_column(String(16))           # viewer | editor | admin


class TechItem(Base):
    __tablename__ = "tech_items"
    workspace_id: Mapped[int] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"), primary_key=True)
    id: Mapped[str] = mapped_column(String(300), primary_key=True)
    name: Mapped[str] = mapped_column(String(300))
    ring: Mapped[str] = mapped_column(String(32), index=True)
    quadrant: Mapped[str] = mapped_column(String(32))
    canonical_url: Mapped[str | None] = mapped_column(String(500), nullable=True, index=True)
    data: Mapped[dict] = mapped_column(JSONType)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)


class LearningItem(Base):
    __tablename__ = "learning_items"
    workspace_id: Mapped[int] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"), primary_key=True)
    id: Mapped[str] = mapped_column(String(300), primary_key=True)
    title: Mapped[str] = mapped_column(String(500))
    type: Mapped[str] = mapped_column(String(32))
    status: Mapped[str] = mapped_column(String(32), index=True)
    data: Mapped[dict] = mapped_column(JSONType)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)


class Note(Base):
    """Private per-user notes from the dashboard's detail panel (its
    window.storage calls, served by the shim in config.js). Never shared."""
    __tablename__ = "notes"
    workspace_id: Mapped[int] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"), primary_key=True)
    email: Mapped[str] = mapped_column(String(320), primary_key=True)
    key: Mapped[str] = mapped_column(String(300), primary_key=True)
    value: Mapped[str] = mapped_column(Text)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)


class Collection(Base):
    """Read-only aggregate documents a workspace opted into at import time:
    "projects" (data/projects.json) and "people" (data/people.json)."""
    __tablename__ = "collections"
    workspace_id: Mapped[int] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"), primary_key=True)
    name: Mapped[str] = mapped_column(String(32), primary_key=True)
    data: Mapped[dict] = mapped_column(JSONType)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)


class AuditEvent(Base):
    """Who changed what — the hosted equivalent of `git log content/`."""
    __tablename__ = "audit_events"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    ts: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, index=True)
    workspace_id: Mapped[int] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"), index=True)
    actor: Mapped[str] = mapped_column(String(320))         # email, or "system:discover"
    collection: Mapped[str] = mapped_column(String(16))     # tech | learning | members | workspace
    item_id: Mapped[str] = mapped_column(String(300))
    action: Mapped[str] = mapped_column(String(32))
    changes: Mapped[dict] = mapped_column(JSONType)         # {field: [old, new]}
    note: Mapped[str] = mapped_column(Text, default="")


# --- engine ------------------------------------------------------------------
def _lakebase_engine(settings):
    """Databricks Lakebase (managed Postgres). Passwords are short-lived OAuth
    tokens, so a fresh credential is minted on every new pool connection.
    Host/user come from the PG* variables a Databricks App database resource
    injects, or are looked up from LAKEBASE_INSTANCE (Databricks Jobs).
    Verify the SDK calls against the current Databricks docs."""
    import uuid

    from databricks.sdk import WorkspaceClient

    w = WorkspaceClient()
    instance = settings.lakebase_instance
    host = os.environ.get("PGHOST") or w.database.get_database_instance(name=instance).read_write_dns
    user = os.environ.get("PGUSER") or w.current_user.me().user_name
    dbname = os.environ.get("PGDATABASE", "databricks_postgres")
    port = os.environ.get("PGPORT", "5432")
    engine = create_engine(
        f"postgresql+psycopg://{user}@{host}:{port}/{dbname}?sslmode=require",
        pool_pre_ping=True, pool_recycle=1800)

    @event.listens_for(engine, "do_connect")
    def _token(dialect, conn_rec, cargs, cparams):
        if instance:
            cparams["password"] = w.database.generate_database_credential(
                request_id=str(uuid.uuid4()), instance_names=[instance]).token
        else:
            cparams["password"] = w.config.oauth_token().access_token

    return engine


def make_engine(settings):
    url = settings.resolved_database_url()
    if url == "lakebase":
        return _lakebase_engine(settings)
    if url.startswith("sqlite"):
        from sqlalchemy.pool import StaticPool
        kw = {"connect_args": {"check_same_thread": False}}
        if url in ("sqlite://", "sqlite:///:memory:"):
            kw["poolclass"] = StaticPool          # tests: one shared in-memory DB
        return create_engine(url, **kw)
    return create_engine(url, pool_pre_ping=True)


def make_sessionmaker(engine):
    return sessionmaker(engine, expire_on_commit=False)


def init_db(engine):
    """Create missing tables. Fine for a scaffold; move to Alembic migrations
    before the schema changes on a live database."""
    Base.metadata.create_all(engine)
