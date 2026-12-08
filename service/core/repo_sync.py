"""Round-trip between the repo's Markdown sources and a workspace.

  import: content/tech/**/*.md + content/learning/*.md  ->  database
  export: database  ->  <out>/content/tech/... + <out>/content/learning/...

Export writes the exact same files radar.py / learning.py would, so a hosted
workspace can be committed back into git (backup, or leaving the service).
"""

import os

import learning_core
import radar_core

from .db import AuditEvent, Collection
from .store import SqlStore, all_learning, put_learning

# Collections the hosted pages read but the service does not edit. They hold
# people's names and project details, so they are imported only on request.
COLLECTIONS = ("projects", "people")


def import_repo(session, workspace_id, tech=True, learning=True):
    counts = {"tech": 0, "learning": 0}
    if tech:
        store = SqlStore(session, workspace_id, actor="system:import", audit_creates=False)
        for item in radar_core.FileStore().all():
            store.put(item)
            counts["tech"] += 1
    if learning:
        for item in learning_core.load_items():
            put_learning(session, workspace_id, item)
            counts["learning"] += 1
    session.add(AuditEvent(workspace_id=workspace_id, actor="system:import", collection="workspace",
                           item_id="content/", action="import",
                           changes={k: [None, v] for k, v in counts.items() if v}))
    return counts


def import_collections(session, workspace_id, names):
    """Snapshot data/projects.json and/or data/people.json into a workspace,
    built from content/ by the repo's own builders. Re-run to refresh."""
    import datetime as _dt
    counts = {}
    for name in names:
        if name == "projects":
            from build_projects import build_project_records
            doc = {"projects": build_project_records()}
        elif name == "people":
            from build_people import build_person_records
            doc = {"people": build_person_records()}
        else:
            raise ValueError(f"unknown collection {name!r} (choose from {COLLECTIONS})")
        doc = {"generated": _dt.date.today().isoformat(), **doc}
        row = session.get(Collection, (workspace_id, name))
        if row is None:
            session.add(Collection(workspace_id=workspace_id, name=name, data=doc))
        else:
            row.data = doc
        counts[name] = len(doc[name])
    session.add(AuditEvent(workspace_id=workspace_id, actor="system:import", collection="workspace",
                           item_id="content/", action="import",
                           changes={k: [None, v] for k, v in counts.items()}))
    session.flush()
    return counts


def export_repo(session, workspace_id, out_dir):
    tech_root = os.path.join(out_dir, "content", "tech")
    learn_root = os.path.join(out_dir, "content", "learning")
    n_tech = n_learn = 0
    for item in SqlStore(session, workspace_id).all():
        rel = os.path.relpath(radar_core.id_to_path(item["id"]), radar_core.ITEMS_DIR)
        path = os.path.join(tech_root, rel)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "w", encoding="utf-8") as f:
            f.write(radar_core.dump_item_md(item))
        n_tech += 1
    os.makedirs(learn_root, exist_ok=True)
    for item in all_learning(session, workspace_id):
        with open(os.path.join(learn_root, f"{item['id']}.md"), "w", encoding="utf-8") as f:
            f.write(learning_core.serialize_item(item))
        n_learn += 1
    return {"tech": n_tech, "learning": n_learn}
