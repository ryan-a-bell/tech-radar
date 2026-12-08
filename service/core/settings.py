"""All service configuration comes from environment variables, so the same
code runs unchanged on Cloud Run, Databricks Apps and docker-compose — only
the deploy/ files differ."""

import os
from dataclasses import dataclass, field

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))


def _csv(name):
    return [v.strip() for v in os.environ.get(name, "").split(",") if v.strip()]


@dataclass
class Settings:
    # --- database ----------------------------------------------------------
    # Explicit URL wins (Cloud SQL, docker-compose). Otherwise, on Databricks,
    # LAKEBASE_INSTANCE / PG* variables describe a Lakebase Postgres instance
    # (see core/db.py). Last resort: a local SQLite file for quick tries.
    database_url: str = field(default_factory=lambda: os.environ.get("DATABASE_URL", ""))
    lakebase_instance: str = field(default_factory=lambda: os.environ.get("LAKEBASE_INSTANCE", ""))

    # --- identity ----------------------------------------------------------
    identity_provider: str = field(default_factory=lambda: os.environ.get("IDENTITY_PROVIDER", "none"))
    oidc_audience: str = field(default_factory=lambda: os.environ.get("OIDC_AUDIENCE", ""))
    oidc_client_id: str = field(default_factory=lambda: os.environ.get("OIDC_CLIENT_ID", ""))
    oidc_issuers: list = field(default_factory=lambda: _csv("OIDC_ISSUERS") or
                               ["https://accounts.google.com", "accounts.google.com"])
    oidc_jwks_url: str = field(default_factory=lambda: os.environ.get(
        "OIDC_JWKS_URL", "https://www.googleapis.com/oauth2/v3/certs"))
    dev_user_email: str = field(default_factory=lambda: os.environ.get("DEV_USER_EMAIL", ""))

    # --- RBAC ----------------------------------------------------------------
    # Emails that are admin of EVERY workspace (bootstrap: there is no one to
    # grant the first admin otherwise). Keep this list tiny.
    superadmins: list = field(default_factory=lambda: [e.lower() for e in _csv("SUPERADMINS")])
    default_workspace: str = field(default_factory=lambda: os.environ.get("DEFAULT_WORKSPACE", "default"))

    # --- misc ----------------------------------------------------------------
    secure_cookies: bool = field(default_factory=lambda: os.environ.get("SECURE_COOKIES", "1") != "0")
    web_dir: str = os.path.join(REPO_ROOT, "web")

    def resolved_database_url(self):
        if self.database_url:
            return self.database_url
        if self.lakebase_instance or os.environ.get("PGHOST"):
            return "lakebase"          # sentinel — db.py builds the engine
        return "sqlite:///" + os.path.join(REPO_ROOT, "radar-service.db")
