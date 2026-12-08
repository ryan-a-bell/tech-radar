"""SqlStore — the database implementation of radar_core's store seam.

radar_core.set_store(SqlStore(session, workspace_id)) makes the unchanged
runner/scrapers, exists/save_new/touch_last_seen/record_also_seen, all read
and write one workspace's rows instead of content/tech/*.md.
"""

from sqlalchemy import select

from .db import AuditEvent, LearningItem, TechItem


def _tech_columns(item):
    return dict(name=item.get("name", ""), ring=item.get("ring", "Discovered"),
                quadrant=item.get("quadrant", "Tools"),
                canonical_url=item.get("canonical_url"), data=item)


class SqlStore:
    def __init__(self, session, workspace_id, actor="system:discover", audit_creates=True):
        self.s = session
        self.ws = workspace_id
        self.actor = actor
        # one audit row per new item (discovery); a bulk import records a
        # single summary row instead (repo_sync.import_repo)
        self.audit_creates = audit_creates

    def exists(self, item_id):
        return self.s.get(TechItem, (self.ws, item_id)) is not None

    def get(self, item_id):
        row = self.s.get(TechItem, (self.ws, item_id))
        return dict(row.data) if row else None

    def put(self, item):
        row = self.s.get(TechItem, (self.ws, item["id"]))
        if row is None:
            self.s.add(TechItem(workspace_id=self.ws, id=item["id"], **_tech_columns(item)))
            if self.audit_creates:
                self.s.add(AuditEvent(workspace_id=self.ws, actor=self.actor, collection="tech",
                                      item_id=item["id"], action="create", changes={}))
        else:
            for k, v in _tech_columns(dict(item)).items():
                setattr(row, k, v)
        self.s.flush()

    def all(self):
        rows = self.s.scalars(select(TechItem).where(TechItem.workspace_id == self.ws))
        return [dict(r.data) for r in rows]


def learning_columns(item):
    return dict(title=item.get("title", ""), type=item.get("type", "book"),
                status=item.get("status", "Discovered"), data=item)


def put_learning(session, workspace_id, item):
    row = session.get(LearningItem, (workspace_id, item["id"]))
    if row is None:
        session.add(LearningItem(workspace_id=workspace_id, id=item["id"], **learning_columns(item)))
    else:
        for k, v in learning_columns(dict(item)).items():
            setattr(row, k, v)
    session.flush()


def all_learning(session, workspace_id):
    rows = session.scalars(select(LearningItem)
                           .where(LearningItem.workspace_id == workspace_id)
                           .order_by(LearningItem.id))
    return [dict(r.data) for r in rows]
