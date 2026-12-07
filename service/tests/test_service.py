"""Service tests — in-memory SQLite, FastAPI TestClient, no network.

  pip install -r service/requirements.txt httpx
  python -m unittest discover -s service/tests -t .
"""

import os
import tempfile
import unittest

from fastapi.testclient import TestClient
from sqlalchemy import select

import radar_core
from service.core.app import create_app
from service.core.db import (AuditEvent, Membership, Workspace, init_db,
                             make_engine, make_sessionmaker)
from service.core.repo_sync import export_repo
from service.core.settings import Settings
from service.core.store import SqlStore, put_learning
from service.identity import Identity


class HeaderProvider:
    """Test double: the caller is whoever X-Test-User names."""
    name, has_login_page = "test", False

    def identify(self, request):
        e = request.headers.get("x-test-user")
        return Identity(subject=f"test:{e}", email=e) if e else None


def tech(item_id="github:acme/widget", name="Widget", ring="Discovered"):
    source, _, key = item_id.partition(":")
    it = radar_core.new_item(source, key, name, "A widget.", f"https://github.com/{key}")
    it["ring"] = ring
    return it


class ServiceTest(unittest.TestCase):
    def setUp(self):
        self.settings = Settings(database_url="sqlite://", identity_provider="none",
                                 superadmins=["root@x.io"])
        self.engine = make_engine(self.settings)
        init_db(self.engine)
        self.Session = make_sessionmaker(self.engine)
        with self.Session() as s:
            pub = Workspace(slug="pub", name="Public", public_read=True)
            priv = Workspace(slug="priv", name="Private", public_read=False)
            s.add_all([pub, priv]); s.flush()
            for ws in (pub, priv):
                SqlStore(s, ws.id).put(tech())
                put_learning(s, ws.id, {"id": "a-book", "type": "book", "title": "A Book",
                                        "status": "Queued", "topics": [], "rating": None,
                                        "blurb": "x"})
            s.add_all([Membership(workspace_id=priv.id, email="ed@x.io", role="editor"),
                       Membership(workspace_id=priv.id, email="vi@x.io", role="viewer"),
                       Membership(workspace_id=pub.id, email="ed@x.io", role="editor")])
            s.commit()
        self.c = TestClient(create_app(self.settings, self.engine, HeaderProvider()))

    def tearDown(self):
        self.engine.dispose()

    def as_(self, who):
        return {"x-test-user": who} if who else {}

    # --- read access -------------------------------------------------------
    def test_public_workspace_is_readable_anonymously_but_not_editable(self):
        r = self.c.get("/w/pub/data/radar.json")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json()["count"], 1)
        self.assertIn("trend", r.json()["items"][0])          # same shape as static build
        self.assertIn("RADAR_EDIT = false", self.c.get("/w/pub/config.js").text)
        r = self.c.post("/w/pub/api/promote", json={"id": "github:acme/widget", "ring": "Trial"})
        self.assertEqual(r.status_code, 401)

    def test_private_workspace_requires_membership(self):
        self.assertEqual(self.c.get("/w/priv/data/radar.json").status_code, 401)
        self.assertEqual(self.c.get("/w/priv/data/radar.json", headers=self.as_("nobody@x.io")).status_code, 403)
        self.assertEqual(self.c.get("/w/priv/data/radar.json", headers=self.as_("vi@x.io")).status_code, 200)

    def test_workspaces_are_isolated(self):
        h = self.as_("ed@x.io")
        self.c.post("/w/priv/api/promote", json={"id": "github:acme/widget", "ring": "Adopted"}, headers=h)
        pub = self.c.get("/w/pub/data/radar.json").json()["items"][0]
        self.assertEqual(pub["ring"], "Discovered")

    # --- editing -------------------------------------------------------------
    def test_editor_promote_matches_edit_server_contract_and_audits(self):
        r = self.c.post("/w/priv/api/promote", json={"id": "github:acme/widget", "ring": "Archived"},
                        headers=self.as_("ed@x.io"))
        self.assertEqual(r.json(), {"ok": True, "id": "github:acme/widget", "ring": "Archived", "name": "Widget"})
        item = self.c.get("/api/v1/w/priv/tech/github:acme/widget", headers=self.as_("vi@x.io")).json()
        self.assertTrue(item["archived_at"])
        with self.Session() as s:
            ev = s.scalars(select(AuditEvent).where(AuditEvent.action == "update")).one()
            self.assertEqual(ev.actor, "ed@x.io")
            self.assertEqual(ev.changes["ring"], ["Discovered", "Archived"])

    def test_viewer_cannot_edit_and_bad_values_are_rejected(self):
        r = self.c.post("/w/priv/api/promote", json={"id": "github:acme/widget", "ring": "Trial"},
                        headers=self.as_("vi@x.io"))
        self.assertEqual(r.status_code, 403)
        r = self.c.patch("/api/v1/w/priv/tech/github:acme/widget", json={"ring": "Bogus"},
                         headers=self.as_("ed@x.io"))
        self.assertEqual(r.status_code, 400)
        r = self.c.patch("/api/v1/w/priv/tech/github:acme/widget", json={"stars": 9},
                         headers=self.as_("ed@x.io"))
        self.assertEqual(r.status_code, 400)

    def test_config_js_unlocks_editor_ui(self):
        self.assertIn("RADAR_EDIT = true", self.c.get("/w/priv/config.js", headers=self.as_("ed@x.io")).text)
        self.assertIn("RADAR_EDIT = false", self.c.get("/w/priv/config.js", headers=self.as_("vi@x.io")).text)

    def test_learning_status_change(self):
        r = self.c.patch("/api/v1/w/priv/learning/a-book", json={"status": "Reading"},
                         headers=self.as_("ed@x.io"))
        self.assertEqual(r.json()["status"], "Reading")
        self.assertTrue(r.json()["started"])

    def test_cross_origin_writes_refused(self):
        r = self.c.post("/w/priv/api/promote", json={"id": "github:acme/widget", "ring": "Trial"},
                        headers={**self.as_("ed@x.io"), "origin": "https://evil.example"})
        self.assertEqual(r.status_code, 403)

    # --- admin ---------------------------------------------------------------
    def test_member_management_is_admin_only(self):
        r = self.c.put("/api/v1/w/priv/members/new@x.io", json={"role": "editor"}, headers=self.as_("ed@x.io"))
        self.assertEqual(r.status_code, 403)
        r = self.c.put("/api/v1/w/priv/members/new@x.io", json={"role": "editor"}, headers=self.as_("root@x.io"))
        self.assertEqual(r.status_code, 200)
        self.assertEqual(self.c.get("/w/priv/config.js", headers=self.as_("new@x.io")).status_code, 200)
        self.assertEqual(self.c.delete("/api/v1/w/priv/members/new@x.io", headers=self.as_("root@x.io")).status_code, 200)
        self.assertEqual(self.c.get("/w/priv/config.js", headers=self.as_("new@x.io")).status_code, 403)

    def test_workspace_listing_reflects_access(self):
        slugs = {w["slug"] for w in self.c.get("/api/v1/workspaces").json()}
        self.assertEqual(slugs, {"pub"})
        slugs = {w["slug"] for w in self.c.get("/api/v1/workspaces", headers=self.as_("vi@x.io")).json()}
        self.assertEqual(slugs, {"pub", "priv"})

    # --- frontend + store seam ------------------------------------------------
    def test_serves_browserized_dashboard(self):
        self.assertEqual(self.c.get("/w/pub/").status_code, 200)
        js = self.c.get("/w/pub/dashboard.jsx").text
        self.assertNotIn("export default function App", js)
        self.assertIn('fetch("api/promote"', js)

    def test_radar_core_runs_against_sql_store(self):
        with self.Session() as s:
            ws = s.scalar(select(Workspace).where(Workspace.slug == "priv"))
            prev = radar_core.set_store(SqlStore(s, ws.id))
            try:
                self.assertTrue(radar_core.exists("github:acme/widget"))
                self.assertTrue(radar_core.save_new(tech("github:acme/gadget", "Gadget")))
                self.assertFalse(radar_core.save_new(tech("github:acme/gadget", "Gadget")))
                radar_core.touch_last_seen("github:acme/gadget", "2026-12-01", stars=42)
                self.assertEqual(len(radar_core.load_all_items()), 2)
            finally:
                radar_core.set_store(prev)
            self.assertEqual(SqlStore(s, ws.id).get("github:acme/gadget")["stars"], 42)
            with tempfile.TemporaryDirectory() as out:
                counts = export_repo(s, ws.id, out)
                self.assertEqual(counts, {"tech": 2, "learning": 1})
                self.assertTrue(os.path.exists(os.path.join(out, "content", "tech", "github", "acme__gadget.md")))


if __name__ == "__main__":
    unittest.main()
