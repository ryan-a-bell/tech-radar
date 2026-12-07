"""Entrypoint for the web service:  python -m service.api

Cloud Run sets PORT; Databricks Apps sets DATABRICKS_APP_PORT.
Tables are created on start-up if missing (scaffold — use Alembic later).
"""

import os

import uvicorn

from .core.app import create_app
from .core.db import init_db

app = create_app()
init_db(app.state.engine)

if __name__ == "__main__":
    port = int(os.environ.get("PORT") or os.environ.get("DATABRICKS_APP_PORT") or 8080)
    uvicorn.run(app, host="0.0.0.0", port=port, proxy_headers=True,
                forwarded_allow_ips="*")
