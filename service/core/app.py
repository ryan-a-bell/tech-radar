"""The hosted tech-radar: one FastAPI app, identical on every platform.

Two route families:

1. Compatibility routes — let the UNCHANGED static frontend (web/) run
   against the database, one workspace per URL prefix:
     GET  /w/<slug>/                  index.html (radar dashboard)
     GET  /w/<slug>/learning.html     Learning Library
     GET  /w/<slug>/config.js         RADAR_EDIT = (role >= editor)
     GET  /w/<slug>/data/radar.json   built from the DB, same shape as static
     GET  /w/<slug>/data/learning.json
     POST /w/<slug>/api/promote       the dashboard's ring editor (editor+)

2. REST API — /api/v1/... for items, learning, members, audit, workspaces.

Every write checks the caller's role server-side (core/rbac.py).
"""

import html
import json
import os
import re
import time
from contextlib import contextmanager
from datetime import date
from functools import lru_cache
from typing import Optional
from urllib.parse import quote, urlsplit

from fastapi import Body, FastAPI, HTTPException, Request
from fastapi.responses import (HTMLResponse, JSONResponse, RedirectResponse,
                               Response)
from sqlalchemy import select

import learning_core
import radar_core
from build_site import browserize_jsx
from runner import radar_payload

from ..identity import build_provider
from .db import (AuditEvent, Collection, LearningItem, Membership, Note, TechItem, User,
                 Workspace, make_engine, make_sessionmaker, utcnow)
from .rbac import Role, effective_role
from .settings import Settings
from .store import SqlStore, all_learning, put_learning

# web/ pages served as-is. Projects / People / Discover / Similarity read the
# optional data/projects.json + data/people.json (empty unless the workspace
# opted in at import) and fall back to in-browser TF-IDF without the
# *_similarity.json matrices.
PAGES = {"index.html", "learning.html", "projects.html", "people.html",
         "discover.html", "similarity.html"}
# service-only pages and scripts, from service/web/
SERVICE_WEB = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "web")
MAX_NOTE_CHARS = 20000
# shared, public page assets from web/ (the light/dark theme every page links)
STATIC_ASSETS = {"theme.css": "text/css; charset=utf-8",
                 "theme.js": "application/javascript; charset=utf-8"}
JSX = {"dashboard.jsx": "App", "learning.jsx": "LearningApp"}
SLUG_RE = re.compile(r"^[a-z0-9][a-z0-9-]{0,62}$")


def create_app(settings: Optional[Settings] = None, engine=None, provider=None) -> FastAPI:
    settings = settings or Settings()
    engine = engine or make_engine(settings)
    Session = make_sessionmaker(engine)
    provider = provider or build_provider(settings)

    app = FastAPI(title="tech-radar service", version="0.1.0")
    app.state.settings, app.state.engine, app.state.provider = settings, engine, provider

    # ------------------------------------------------------------------ plumbing
    @contextmanager
    def session_scope():
        s = Session()
        try:
            yield s
            s.commit()
        except Exception:
            s.rollback()
            raise
        finally:
            s.close()

    def identify(request, s):
        try:
            ident = provider.identify(request)
        except PermissionError as e:
            raise HTTPException(401, str(e))
        if ident is not None:
            u = s.get(User, ident.subject)
            if u is None:
                s.add(User(subject=ident.subject, email=ident.email, name=ident.name))
            else:
                u.email, u.last_seen_at = ident.email, utcnow()
                if ident.name:
                    u.name = ident.name
        return ident

    def workspace_ctx(request, s, slug, need=Role.VIEWER):
        ws = s.scalar(select(Workspace).where(Workspace.slug == slug))
        if ws is None:
            raise HTTPException(404, "no such workspace")
        ident = identify(request, s)
        role = effective_role(s, settings, ws, ident)
        if role < need:
            if ident is None:
                raise HTTPException(401, "sign in required")
            raise HTTPException(403, f"requires {need.name.lower()} role")
        return ws, ident, role

    def audit(s, ws, ident, collection, item_id, action, changes, note=""):
        s.add(AuditEvent(workspace_id=ws.id, actor=ident.email if ident else "anonymous",
                         collection=collection, item_id=item_id, action=action,
                         changes=changes, note=note))

    # Cross-site request guard for cookie-authenticated writes (with SameSite=Lax
    # cookies). A browser always sends Origin on cross-origin fetches; reject
    # one that doesn't match the host we're served on.
    @app.middleware("http")
    async def same_origin_writes(request: Request, call_next):
        if request.method not in ("GET", "HEAD", "OPTIONS"):
            origin = request.headers.get("origin")
            host = request.headers.get("x-forwarded-host") or request.headers.get("host")
            if origin and urlsplit(origin).netloc != host:
                return JSONResponse({"error": "cross-origin write refused"}, 403)
        return await call_next(request)

    @app.exception_handler(HTTPException)
    async def http_error(request: Request, exc: HTTPException):
        # same {"error": ...} shape edit_server.py returns, which the dashboard reads
        return JSONResponse({"error": exc.detail}, exc.status_code)

    # --------------------------------------------------------------- top level
    @app.get("/healthz")
    def healthz():
        return {"ok": True}

    @app.get("/")
    def root():
        return RedirectResponse(f"/w/{settings.default_workspace}/")

    # --------------------------------------------------------------- auth (OIDC)
    @app.get("/auth/me")
    def me(request: Request):
        with session_scope() as s:
            ident = identify(request, s)
        return {"user": ident and {"email": ident.email, "name": ident.name},
                "provider": provider.name}

    @app.get("/auth/login", response_class=HTMLResponse)
    def login(next: str = "/"):
        if not provider.has_login_page:
            raise HTTPException(404, "sign-in is handled by the platform")
        nxt = next if next.startswith("/") and not next.startswith("//") else "/"
        return LOGIN_PAGE.format(client_id=html.escape(provider.client_id, quote=True),
                                 next=json.dumps(nxt).replace("<", "\\u003c"))

    @app.post("/auth/session")
    def create_session(credential: str = Body(..., embed=True)):
        if not provider.has_login_page:
            raise HTTPException(404, "sign-in is handled by the platform")
        try:
            claims = provider.verify(credential)
        except PermissionError as e:
            raise HTTPException(401, str(e))
        from ..identity.oidc_jwt import SESSION_COOKIE
        r = JSONResponse({"ok": True, "email": claims["email"]})
        r.set_cookie(SESSION_COOKIE, credential, max_age=max(0, int(claims["exp"] - time.time())),
                     httponly=True, secure=settings.secure_cookies, samesite="lax", path="/")
        return r

    @app.post("/auth/logout")
    def logout():
        from ..identity.oidc_jwt import SESSION_COOKIE
        r = JSONResponse({"ok": True})
        r.delete_cookie(SESSION_COOKIE, path="/")
        return r

    # ------------------------------------------------- compatibility: the web/ UI
    @app.get("/w/{slug}")
    def ws_slash(slug: str):
        return RedirectResponse(f"/w/{slug}/")

    @app.get("/w/{slug}/")
    def ws_index(request: Request, slug: str):
        return page(request, slug, "index.html")

    @app.get("/w/{slug}/config.js")
    def ws_config(request: Request, slug: str):
        with session_scope() as s:
            ws, ident, role = workspace_ctx(request, s, slug)
        info = {"workspace": ws.slug, "name": ws.name, "role": role.name.lower(),
                "user": ident.email if ident else None,
                "login": f"/auth/login?next={quote(f'/w/{slug}/')}" if provider.has_login_page else None,
                "logout": provider.has_login_page and ident is not None,
                "admin": role >= Role.ADMIN}
        body = (f"window.RADAR_EDIT = {'true' if role >= Role.EDITOR else 'false'};\n"
                f"window.RADAR_SERVICE = {json.dumps(info).replace('<', chr(92) + 'u003c')};\n"
                + _service_file("service-client.js"))
        return Response(body, media_type="application/javascript",
                        headers={"Cache-Control": "no-store"})

    @app.get("/w/{slug}/data/radar.json")
    def ws_radar_json(request: Request, slug: str):
        with session_scope() as s:
            ws, _, _ = workspace_ctx(request, s, slug)
            items = SqlStore(s, ws.id).all()
        return JSONResponse(radar_payload(items), headers={"Cache-Control": "no-store"})

    @app.get("/w/{slug}/data/learning.json")
    def ws_learning_json(request: Request, slug: str):
        with session_scope() as s:
            ws, _, _ = workspace_ctx(request, s, slug)
            items = all_learning(s, ws.id)
        return JSONResponse({"generated": date.today().isoformat(), "items": items},
                            headers={"Cache-Control": "no-store"})

    @app.get("/w/{slug}/data/{name}.json")
    def ws_collection_json(request: Request, slug: str, name: str):
        """projects.json / people.json: the workspace's opt-in snapshot, or an
        EMPTY document — never 404, so Discover shows nothing rather than
        falling back to its built-in sample people and projects."""
        if name not in ("projects", "people"):
            raise HTTPException(404, "not served by the hosted radar")
        with session_scope() as s:
            ws, _, _ = workspace_ctx(request, s, slug)
            row = s.get(Collection, (ws.id, name))
            doc = dict(row.data) if row else {"generated": date.today().isoformat(), name: []}
        return JSONResponse(doc, headers={"Cache-Control": "no-store"})

    # --- private notes: backs the dashboard's window.storage get/set/delete ---
    def _note_ctx(request, s, slug, key):
        ws, ident, _ = workspace_ctx(request, s, slug)
        if ident is None:
            raise HTTPException(401, "sign in to keep notes")
        if not key or len(key) > 300:
            raise HTTPException(400, "bad note key")
        return ws, ident

    @app.get("/w/{slug}/api/notes/{key:path}")
    def get_note(request: Request, slug: str, key: str):
        with session_scope() as s:
            ws, ident = _note_ctx(request, s, slug, key)
            n = s.get(Note, (ws.id, ident.email, key))
            if n is None:
                raise HTTPException(404, "no note")
            return {"key": key, "value": n.value}

    @app.put("/w/{slug}/api/notes/{key:path}")
    def put_note(request: Request, slug: str, key: str, body: dict = Body(...)):
        value = body.get("value")
        if not isinstance(value, str) or len(value) > MAX_NOTE_CHARS:
            raise HTTPException(400, f"value must be text up to {MAX_NOTE_CHARS} characters")
        with session_scope() as s:
            ws, ident = _note_ctx(request, s, slug, key)
            n = s.get(Note, (ws.id, ident.email, key))
            if n is None:
                s.add(Note(workspace_id=ws.id, email=ident.email, key=key, value=value))
            else:
                n.value = value
        return {"key": key, "value": value}

    @app.delete("/w/{slug}/api/notes/{key:path}")
    def delete_note(request: Request, slug: str, key: str):
        with session_scope() as s:
            ws, ident = _note_ctx(request, s, slug, key)
            n = s.get(Note, (ws.id, ident.email, key))
            if n is not None:
                s.delete(n)
        return {"key": key, "deleted": True}

    @app.post("/w/{slug}/api/promote")
    def ws_promote(request: Request, slug: str, body: dict = Body(...)):
        """Same contract as edit_server.py's POST /api/promote."""
        with session_scope() as s:
            ws, ident, _ = workspace_ctx(request, s, slug, Role.EDITOR)
            item = _patch_tech(s, ws, ident, body.get("id", ""), {"ring": body.get("ring", "")})
        return {"ok": True, "id": item["id"], "ring": item["ring"], "name": item["name"]}

    @app.get("/w/{slug}/{asset}")
    def ws_asset(request: Request, slug: str, asset: str):
        if asset in PAGES:
            return page(request, slug, asset)
        if asset in STATIC_ASSETS:
            with open(os.path.join(settings.web_dir, asset), encoding="utf-8") as f:
                return Response(f.read(), media_type=STATIC_ASSETS[asset],
                                headers={"Cache-Control": "no-cache"})
        if asset == "admin.html":
            return page(request, slug, asset, need=Role.ADMIN, web_dir=SERVICE_WEB)
        if asset in JSX:
            return Response(_browserized(settings.web_dir, asset),
                            media_type="text/babel; charset=utf-8")
        raise HTTPException(404, "not served by the hosted radar")

    def page(request, slug, name, need=Role.VIEWER, web_dir=None):
        with session_scope() as s:
            ws = s.scalar(select(Workspace).where(Workspace.slug == slug))
            if ws is None:
                raise HTTPException(404, "no such workspace")
            ident = identify(request, s)
            role = effective_role(s, settings, ws, ident)
        if role == Role.NONE:
            if ident is None and provider.has_login_page:
                return RedirectResponse(f"/auth/login?next={quote(str(request.url.path))}")
            raise HTTPException(403 if ident else 401, "no access to this workspace")
        if role < need:
            raise HTTPException(403, f"requires {need.name.lower()} role")
        with open(os.path.join(web_dir or settings.web_dir, name), encoding="utf-8") as f:
            return HTMLResponse(f.read(), headers={"Cache-Control": "no-store"})

    # --------------------------------------------------------- REST: workspaces
    @app.get("/api/v1/workspaces")
    def list_workspaces(request: Request):
        with session_scope() as s:
            ident = identify(request, s)
            out = []
            for ws in s.scalars(select(Workspace).order_by(Workspace.slug)):
                role = effective_role(s, settings, ws, ident)
                if role > Role.NONE:
                    out.append({"slug": ws.slug, "name": ws.name,
                                "public_read": ws.public_read, "role": role.name.lower()})
        return out

    @app.post("/api/v1/workspaces", status_code=201)
    def create_workspace(request: Request, body: dict = Body(...)):
        with session_scope() as s:
            ident = identify(request, s)
            if ident is None or ident.email not in settings.superadmins:
                raise HTTPException(403, "only a superadmin can create workspaces")
            slug = str(body.get("slug", "")).lower()
            if not SLUG_RE.match(slug):
                raise HTTPException(400, "slug: lowercase letters, digits, hyphens")
            if s.scalar(select(Workspace).where(Workspace.slug == slug)):
                raise HTTPException(409, "slug taken")
            ws = Workspace(slug=slug, name=str(body.get("name") or slug),
                           public_read=bool(body.get("public_read", False)))
            s.add(ws)
            s.flush()
            audit(s, ws, ident, "workspace", slug, "create", {})
        return {"slug": slug}

    @app.patch("/api/v1/w/{slug}")
    def update_workspace(request: Request, slug: str, body: dict = Body(...)):
        with session_scope() as s:
            ws, ident, _ = workspace_ctx(request, s, slug, Role.ADMIN)
            changes = {}
            if "name" in body:
                changes["name"] = [ws.name, str(body["name"])]
                ws.name = str(body["name"])
            if "public_read" in body:
                changes["public_read"] = [ws.public_read, bool(body["public_read"])]
                ws.public_read = bool(body["public_read"])
            audit(s, ws, ident, "workspace", slug, "update", changes)
            return {"slug": ws.slug, "name": ws.name, "public_read": ws.public_read}

    # -------------------------------------------------------------- REST: tech
    @app.get("/api/v1/w/{slug}/tech")
    def list_tech(request: Request, slug: str, ring: Optional[str] = None,
                  q: Optional[str] = None):
        with session_scope() as s:
            ws, _, _ = workspace_ctx(request, s, slug)
            stmt = select(TechItem).where(TechItem.workspace_id == ws.id)
            if ring:
                stmt = stmt.where(TechItem.ring == ring)
            items = [dict(r.data) for r in s.scalars(stmt.order_by(TechItem.name))]
        if q:
            ql = q.lower()
            items = [i for i in items if ql in i["name"].lower() or ql in (i.get("description") or "").lower()]
        return items

    @app.get("/api/v1/w/{slug}/tech/{item_id:path}")
    def get_tech(request: Request, slug: str, item_id: str):
        with session_scope() as s:
            ws, _, _ = workspace_ctx(request, s, slug)
            item = SqlStore(s, ws.id).get(item_id)
        if item is None:
            raise HTTPException(404, "item not found")
        return item

    @app.patch("/api/v1/w/{slug}/tech/{item_id:path}")
    def patch_tech(request: Request, slug: str, item_id: str, body: dict = Body(...)):
        with session_scope() as s:
            ws, ident, _ = workspace_ctx(request, s, slug, Role.EDITOR)
            return _patch_tech(s, ws, ident, item_id, body)

    @app.post("/api/v1/w/{slug}/tech", status_code=201)
    def create_tech(request: Request, slug: str, body: dict = Body(...)):
        name = str(body.get("name", "")).strip()
        if not name or not body.get("url") or not body.get("description"):
            raise HTTPException(400, "name, url and a real description are required")
        topics, bad = radar_core.normalize_topics(body.get("topics") or [])
        if bad:
            raise HTTPException(400, f"unknown topics: {bad}")
        key = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")
        item = radar_core.new_item("manual", key, name, body["description"], body["url"],
                                   quadrant=body.get("quadrant", "Tools"),
                                   company=body.get("company"), discovered_by="manual",
                                   topics=topics)
        with session_scope() as s:
            ws, ident, _ = workspace_ctx(request, s, slug, Role.EDITOR)
            store = SqlStore(s, ws.id, actor=ident.email if ident else "anonymous")
            if store.exists(item["id"]):
                raise HTTPException(409, f"{item['id']} already exists")
            store.put(item)
            if body.get("ring") and body["ring"] != "Discovered":
                item = _patch_tech(s, ws, ident, item["id"], {"ring": body["ring"]})
        return item

    def _patch_tech(s, ws, ident, item_id, patch):
        store = SqlStore(s, ws.id)
        item = store.get(item_id)
        if item is None:
            raise HTTPException(404, "item not found")
        before = dict(item)
        unknown = set(patch) - TECH_EDITABLE
        if unknown:
            raise HTTPException(400, f"not editable: {sorted(unknown)}")
        if "ring" in patch:
            if patch["ring"] not in radar_core.RINGS:
                raise HTTPException(400, f"ring must be one of {radar_core.RINGS}")
            item["ring"] = patch["ring"]
            # same archived_at rule as radar.py / edit_server.py
            item["archived_at"] = (item.get("archived_at") or date.today().isoformat()) \
                if item["ring"] == "Archived" else None
        if "quadrant" in patch:
            if patch["quadrant"] not in radar_core.QUADRANTS:
                raise HTTPException(400, f"quadrant must be one of {radar_core.QUADRANTS}")
            item["quadrant"] = patch["quadrant"]
        if "topics" in patch:
            topics, bad = radar_core.normalize_topics(patch["topics"] or [])
            if bad:
                raise HTTPException(400, f"unknown topics: {bad}")
            item["topics"] = topics
        for k in ("name", "description", "company", "url"):
            if k in patch:
                item[k] = (str(patch[k]).strip() or None) if patch[k] is not None else None
        if "tags" in patch:
            item["tags"] = [str(t) for t in (patch["tags"] or [])]
        changes = {k: [before.get(k), item.get(k)] for k in item if before.get(k) != item.get(k)}
        if changes:
            store.put(item)
            audit(s, ws, ident, "tech", item_id, "update", changes)
        return item

    # ----------------------------------------------------------- REST: learning
    @app.get("/api/v1/w/{slug}/learning")
    def list_learning(request: Request, slug: str, status: Optional[str] = None):
        with session_scope() as s:
            ws, _, _ = workspace_ctx(request, s, slug)
            items = all_learning(s, ws.id)
        return [i for i in items if not status or i.get("status") == status]

    @app.patch("/api/v1/w/{slug}/learning/{item_id}")
    def patch_learning(request: Request, slug: str, item_id: str, body: dict = Body(...)):
        with session_scope() as s:
            ws, ident, _ = workspace_ctx(request, s, slug, Role.EDITOR)
            row = s.get(LearningItem, (ws.id, item_id))
            if row is None:
                raise HTTPException(404, "item not found")
            item, before = dict(row.data), dict(row.data)
            unknown = set(body) - LEARNING_EDITABLE
            if unknown:
                raise HTTPException(400, f"not editable: {sorted(unknown)}")
            if "status" in body:
                try:
                    learning_core.set_status(item, body["status"])
                except ValueError as e:
                    raise HTTPException(400, str(e))
            if "rating" in body:
                r = body["rating"]
                if r is not None and (not isinstance(r, int) or not 1 <= r <= 5):
                    raise HTTPException(400, "rating must be 1-5 or null")
                item["rating"] = r
            if "pages_read" in body:
                item["pages_read"] = body["pages_read"]
            if "topics" in body:
                topics, bad = learning_core.normalize_topics(body["topics"] or [])
                if bad:
                    raise HTTPException(400, f"unknown topics: {bad}")
                item["topics"] = topics
            if "blurb" in body:
                item["blurb"] = str(body["blurb"] or "")
            changes = {k: [before.get(k), item.get(k)] for k in item if before.get(k) != item.get(k)}
            if changes:
                put_learning(s, ws.id, item)
                audit(s, ws, ident, "learning", item_id, "update", changes)
            return item

    # ----------------------------------------------------- REST: members/audit
    @app.get("/api/v1/w/{slug}/members")
    def list_members(request: Request, slug: str):
        with session_scope() as s:
            ws, _, _ = workspace_ctx(request, s, slug, Role.ADMIN)
            rows = s.scalars(select(Membership).where(Membership.workspace_id == ws.id)
                             .order_by(Membership.email))
            return [{"email": m.email, "role": m.role} for m in rows]

    @app.put("/api/v1/w/{slug}/members/{email}")
    def put_member(request: Request, slug: str, email: str, body: dict = Body(...)):
        try:
            role = Role.parse(body.get("role"))
        except ValueError as e:
            raise HTTPException(400, str(e))
        email = email.strip().lower()
        if "@" not in email:
            raise HTTPException(400, "members are identified by e-mail")
        with session_scope() as s:
            ws, ident, _ = workspace_ctx(request, s, slug, Role.ADMIN)
            m = s.get(Membership, (ws.id, email))
            old = m.role if m else None
            if old == "admin" and role != Role.ADMIN:
                _keep_an_admin(s, ws, ident)
            if m is None:
                s.add(Membership(workspace_id=ws.id, email=email, role=role.name.lower()))
            else:
                m.role = role.name.lower()
            audit(s, ws, ident, "members", email, "grant", {"role": [old, role.name.lower()]})
        return {"email": email, "role": role.name.lower()}

    @app.delete("/api/v1/w/{slug}/members/{email}")
    def delete_member(request: Request, slug: str, email: str):
        email = email.strip().lower()
        with session_scope() as s:
            ws, ident, _ = workspace_ctx(request, s, slug, Role.ADMIN)
            m = s.get(Membership, (ws.id, email))
            if m is None:
                raise HTTPException(404, "not a member")
            if m.role == "admin":
                _keep_an_admin(s, ws, ident)
            audit(s, ws, ident, "members", email, "revoke", {"role": [m.role, None]})
            s.delete(m)
        return {"ok": True}

    @app.get("/api/v1/w/{slug}/audit")
    def list_audit(request: Request, slug: str, limit: int = 100,
                   before: Optional[int] = None, collection: Optional[str] = None):
        """Newest first. Page back with before=<id of the last row seen>."""
        with session_scope() as s:
            ws, _, _ = workspace_ctx(request, s, slug, Role.ADMIN)
            stmt = select(AuditEvent).where(AuditEvent.workspace_id == ws.id)
            if before is not None:
                stmt = stmt.where(AuditEvent.id < before)
            if collection:
                stmt = stmt.where(AuditEvent.collection == collection)
            rows = s.scalars(stmt.order_by(AuditEvent.id.desc()).limit(max(1, min(limit, 1000))))
            return [{"id": e.id, "ts": e.ts.isoformat(), "actor": e.actor, "collection": e.collection,
                     "item_id": e.item_id, "action": e.action, "changes": e.changes}
                    for e in rows]

    def _keep_an_admin(s, ws, ident):
        """Refuse to remove or demote a workspace's last admin membership
        (a superadmin may still do it: they can always get back in)."""
        if ident is not None and ident.email in settings.superadmins:
            return
        admins = s.scalars(select(Membership).where(Membership.workspace_id == ws.id,
                                                    Membership.role == "admin")).all()
        if len(admins) <= 1:
            raise HTTPException(409, "a workspace needs at least one admin")

    return app


@lru_cache(maxsize=8)
def _service_file(name):
    with open(os.path.join(SERVICE_WEB, name), encoding="utf-8") as f:
        return f.read()


TECH_EDITABLE = {"ring", "quadrant", "topics", "name", "description", "company", "url", "tags"}
LEARNING_EDITABLE = {"status", "rating", "pages_read", "topics", "blurb"}


@lru_cache(maxsize=8)
def _browserized_cached(path, mtime, component):
    with open(path, encoding="utf-8") as f:
        return browserize_jsx(f.read(), component)


def _browserized(web_dir, name):
    path = os.path.join(web_dir, name)
    return _browserized_cached(path, os.path.getmtime(path), JSX[name])


LOGIN_PAGE = """<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Sign in — tech radar</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<script src="https://accounts.google.com/gsi/client" async></script>
<style>body{{font-family:system-ui,sans-serif;display:grid;place-items:center;height:100vh;margin:0}}
#err{{color:#b00020;margin-top:1rem}}</style></head>
<body><main><h1>Tech radar</h1><p>Sign in to continue.</p>
<div id="g_id_onload" data-client_id="{client_id}" data-callback="onCredential"></div>
<div class="g_id_signin" data-type="standard"></div><p id="err"></p></main>
<script>
async function onCredential(resp) {{
  const r = await fetch("/auth/session", {{method: "POST",
    headers: {{"Content-Type": "application/json"}},
    body: JSON.stringify({{credential: resp.credential}})}});
  if (r.ok) location.href = {next};
  else document.getElementById("err").textContent = (await r.json()).error || "sign-in failed";
}}
</script></body></html>"""
