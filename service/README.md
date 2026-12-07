# tech-radar hosted service (optional)

A multi-user, database-backed deployment of the same radar and Learning
Library. **The repo's static site, CLIs, skills and GitHub Action are
unchanged** and don't depend on anything in `service/`.

```
                 ┌──────────── unchanged ─────────────┐
content/**/*.md ─┤ build_site.py → gh-pages (static)  │
      ▲          │ radar.py / learning.py / edit_server│
      │          └────────────────────────────────────┘
  cli import / export  (byte-identical round-trip)
      ▼
┌──────────────────────────── service/ ────────────────────────────┐
│ core/app.py   FastAPI — same web/ bundle at /w/<workspace>/       │
│               + /api/v1 REST (items, learning, members, audit)    │
│ core/store.py SqlStore → radar_core.set_store() seam              │
│ core/rbac.py  viewer / editor / admin per workspace               │
│ identity/     oidc_jwt (GCP) · databricks_headers · dev · none    │
│ discover.py   unchanged runner.py scrapers → DB (scheduled job)   │
│ deploy/gcp         Dockerfile + Terraform (Cloud Run, Cloud SQL)  │
│ deploy/databricks  app.yaml + bundle (Apps, Lakebase, Jobs)       │
│ deploy/local       docker-compose (Postgres + dev identity)       │
└──────────────────────────────────────────────────────────────────┘
```

## How it reuses the repo

| Repo piece | How the service uses it |
|---|---|
| `radar_core` | Validation and serialization. `set_store(SqlStore)` points exists/save_new/touch_last_seen/record_also_seen at a workspace's rows |
| `runner.run(artifacts=False)` | The scheduled discovery job, with no file side effects |
| `runner.radar_payload()` | `/w/<ws>/data/radar.json`, the same document the static build writes |
| `learning_core` | Status transitions, topics, export serialization |
| `build_site.browserize_jsx()` | Serves `dashboard.jsx` / `learning.jsx` exactly as the static build ships them |
| `web/` | Served as-is. `config.js` is generated: `RADAR_EDIT = role >= editor` |

## RBAC

| Role | Can |
|---|---|
| anonymous | Read, only if the workspace has `public_read` |
| viewer | Read |
| editor | Change rings, edit tech items and learning entries, add tech |
| admin | Everything above, plus manage members, workspace settings and the audit log |
| superadmin (`SUPERADMINS` env) | Admin of every workspace; creates workspaces |

Memberships are keyed by e-mail, so you can grant access before someone's
first sign-in. Every change writes an `audit_events` row (who, what, old → new).
The UI's edit switch only changes what's displayed; the server checks the role
on every write. Cookie-authenticated writes are also protected by
`SameSite=Lax` cookies and an `Origin` check.

## Configuration (environment)

| Variable | Meaning |
|---|---|
| `DATABASE_URL` | SQLAlchemy URL. Unset falls back to Lakebase (`LAKEBASE_INSTANCE` / `PG*`), then to a local SQLite file |
| `IDENTITY_PROVIDER` | `oidc` · `databricks` · `dev` · `none` |
| `OIDC_AUDIENCE`, `OIDC_ISSUERS`, `OIDC_JWKS_URL` | Defaults to Google Sign-In; point at Identity Platform, Okta, Entra, etc. |
| `SUPERADMINS` | Comma-separated e-mails |
| `DEFAULT_WORKSPACE` | Where `/` redirects (`default`) |
| `DEV_USER_EMAIL` | Identity for `IDENTITY_PROVIDER=dev` (refuses to run on Cloud Run or Databricks) |

## Run locally

```bash
pip install -r service/requirements.txt
export IDENTITY_PROVIDER=dev DEV_USER_EMAIL=me@example.com SECURE_COOKIES=0
python -m service.cli create-workspace default --name "My radar"
python -m service.cli grant default me@example.com admin
python -m service.cli import default          # seed from content/
python -m service.api                          # http://localhost:8080/
```

With Postgres: `docker compose -f service/deploy/local/docker-compose.yml up --build`
(the setup commands are in that file's header).

Tests: `pip install httpx && python -m unittest discover -s service/tests -t .`

## Deploy: Google Cloud

```bash
REPO=us-central1-docker.pkg.dev/$PROJECT/tech-radar
docker build -f service/deploy/gcp/Dockerfile -t $REPO/service:v1 . && docker push $REPO/service:v1
cd service/deploy/gcp/terraform
terraform init && terraform apply -var project_id=$PROJECT -var image=$REPO/service:v1 \
  -var oidc_client_id=$CLIENT_ID -var superadmins=you@example.com
# one-off seed, from your machine through the Cloud SQL Auth Proxy:
cloud-sql-proxy --unix-socket /tmp/csql $(terraform output -raw connection_name) &
export DATABASE_URL="postgresql+psycopg://radar:$(terraform output -raw db_password)@/radar?host=/tmp/csql/$(terraform output -raw connection_name)"
python -m service.cli create-workspace default --name "My radar"
python -m service.cli import default
```

Create the OAuth client under APIs & Services → Credentials (type "Web
application"), and add the Cloud Run URL as an authorised JavaScript origin.
Users sign in at `/auth/login` with Google Sign-In; the ID token is kept in an
HttpOnly cookie and lasts about 1 hour before they sign in again.

## Deploy: Databricks Apps

```bash
python service/deploy/databricks/stage.py        # assembles build/app (no container)
cd service/deploy/databricks
databricks bundle validate && databricks bundle deploy -t dev
databricks bundle run tech_radar -t dev
```

- **Identity:** Databricks SSO sits in front of the app and forwards
  `X-Forwarded-Email`. Workspace-level access to the app is the outer gate;
  this service's roles decide viewer, editor or admin.
- **Database:** Lakebase (managed Postgres) is attached as an app resource.
  Credentials are short-lived OAuth tokens, minted on each new connection.
- **Discovery:** a Databricks Job runs `discover_job.py`, which calls the same
  `service.discover`.
- Set `SUPERADMINS` in `app.yaml` before the first deploy.

## Status / next steps

- Tested: unit tests (SQLite), plus end-to-end on Postgres 16 (import →
  serve → edit → export round-trip) and the unchanged dashboard in Chromium.
- **Not yet validated:** the Terraform and the Databricks bundle (no
  credentials available here). Run `terraform plan` / `databricks bundle validate`.
- **Schema:** tables are created on start-up. Add Alembic before changing
  the schema on a live database.
- **Pages:** the Projects, People and Discover pages aren't served by the
  service yet, so their nav links return 404. Radar and Learning are served.
- The UI has no members or admin screen yet; use the `/api/v1/.../members`
  endpoints or `python -m service.cli grant`.
