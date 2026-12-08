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
│ web/          admin.html · service-client.js (notes + account bar)│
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
| `web/` | All six pages served as-is. `config.js` is generated: `RADAR_EDIT = role >= editor`, plus `service/web/service-client.js` (below) |
| `build_projects` / `build_people` | Opt-in snapshot of `data/projects.json` / `data/people.json` at import time |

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

## What the service adds to the unchanged pages

`config.js` (served per user) appends `service/web/service-client.js`. The
static site and `edit_server.py` never load it.

- **Private notes.** The dashboard's detail panel saves notes through
  `window.storage`. The shim sends those calls to
  `/w/<ws>/api/notes/<key>`, so notes are stored per user and per workspace,
  and follow you to any browser. Nobody else, admins included, can read them
  through the API. Saving notes requires signing in.
- **Account bar** (bottom right): the workspace, who you are and your role,
  plus links to **Admin** (admins only) and to sign in or out (OIDC).
- **Wording:** edit-mode hints say "to the team workspace" instead of "to disk".
- **Light/dark theme:** `web/theme.css` and `web/theme.js` are served as-is, so
  the toggle works on every page. The admin page uses the same tokens and
  toggle, and the choice (`localStorage` key `tr-theme`) carries across pages.

`/w/<ws>/admin.html` (admins only; source in `service/web/admin.html`):

- **Workspace:** rename it, or turn public read on or off.
- **Members:** add someone by e-mail, change their role, or remove them. The
  last admin can't be demoted or removed (superadmins excepted).
- **Audit log:** newest first, filterable by radar, learning, members or
  workspace, with "load older" paging. An import is logged as one summary
  row; items the discovery job finds get one row each.

**Projects, People, Discover and Similarity** are served as-is. They read
`data/projects.json` and `data/people.json`, which are empty unless the
workspace opted in at import:

```bash
python -m service.cli import acme --with projects          # or projects,people
```

They're read-only snapshots; re-run the import to refresh them. `people` holds
details about real people, which is why it's never imported by default. Run
this import from a repo checkout: the container image deliberately doesn't
include `content/projects` or `content/people`. The similarity matrices
aren't served, so those pages use their built-in in-browser TF-IDF matching.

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
(set `SERVICE_TEST_DATABASE_URL=postgresql+psycopg://…` to run them on Postgres).

## CI: `.github/workflows/service-ci.yml`

This workflow is separate from `deploy.yml`, never deploys anything, and has
read-only permissions. It runs on pull requests that touch the service, the
shared Python modules, `build_*.py`, `scrapers/` or `web/`:

| Job | Checks |
|---|---|
| Tests (sqlite / postgres) | Repo tests, plus the service suite on in-memory SQLite and on a Postgres 16 service container |
| Container builds and serves | Builds the Cloud Run image, starts it, imports `content/`, and checks that `radar.json` serves items and that an anonymous write gets 401 |
| GitHub Pages unchanged | `service/ci/pages_guard.py` (see below) |

**Pages guard.** It builds the static site from the PR's merge-base and from
the PR, both over the PR's `content/` and `data/`, so content changes and the
daily discovery commit don't count.

- **Byte-identical** → pass.
- **Bytes differ** → it loads every page of both builds in headless Chromium,
  as a visitor would (read-only), and compares the visible text.
  - Text matches → pass: the change is code-only or edit-mode-only.
  - Text differs → fail, with a text diff in the job summary.
- **A page renders blank or throws errors** → fail as inconclusive, so a CDN
  outage can't produce a false pass.

For an intentional change to the public site, add the **`pages-change`**
label to the PR.

Limitation: the guard compares each page as it first loads. Text that only
appears after clicking into a panel or modal isn't compared.

Run it locally (needs node with `playwright`):
`python service/ci/pages_guard.py --base origin/main`.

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
- **Read-only collections:** Projects and People can't be edited in the
  service, and project artifact files (SysML models, registers) linked from
  the Projects page aren't served yet.
- **Learning edits** exist in the API (`PATCH /api/v1/w/<ws>/learning/<id>`)
  but not yet in the Learning page's UI.
- **Account bar:** only on the radar page (the other pages don't load
  `config.js`).
