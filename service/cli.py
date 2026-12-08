"""Admin CLI for the hosted service (runs wherever DATABASE_URL points).

  python -m service.cli init-db
  python -m service.cli create-workspace default --name "My radar" [--public]
  python -m service.cli grant default alice@example.com editor
  python -m service.cli revoke default alice@example.com
  python -m service.cli import default            # content/ -> DB
  python -m service.cli import default --with projects,people   # + opt-in snapshots
  python -m service.cli export default --out ./exported   # DB -> content/
"""

import argparse

from sqlalchemy import select

from .core.db import (AuditEvent, Membership, Workspace, init_db, make_engine,
                      make_sessionmaker)
from .core.rbac import Role
from .core.repo_sync import export_repo, import_collections, import_repo
from .core.settings import Settings


def _ws(s, slug):
    ws = s.scalar(select(Workspace).where(Workspace.slug == slug))
    if ws is None:
        raise SystemExit(f"no workspace {slug!r}")
    return ws


def main(argv=None):
    ap = argparse.ArgumentParser(prog="python -m service.cli")
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("init-db")
    p = sub.add_parser("create-workspace"); p.add_argument("slug"); p.add_argument("--name"); p.add_argument("--public", action="store_true")
    p = sub.add_parser("grant"); p.add_argument("slug"); p.add_argument("email"); p.add_argument("role")
    p = sub.add_parser("revoke"); p.add_argument("slug"); p.add_argument("email")
    p = sub.add_parser("import"); p.add_argument("slug"); p.add_argument("--only", choices=["tech", "learning"])
    p.add_argument("--with", dest="with_", default="", help="also snapshot: projects,people (opt-in: holds people's details)")
    p = sub.add_parser("export"); p.add_argument("slug"); p.add_argument("--out", required=True)
    args = ap.parse_args(argv)

    engine = make_engine(Settings())
    init_db(engine)
    if args.cmd == "init-db":
        print("tables ready")
        return
    with make_sessionmaker(engine)() as s:
        if args.cmd == "create-workspace":
            s.add(Workspace(slug=args.slug, name=args.name or args.slug, public_read=args.public))
            print(f"created workspace {args.slug}")
        elif args.cmd == "grant":
            role = Role.parse(args.role).name.lower()
            ws, email = _ws(s, args.slug), args.email.lower()
            m = s.get(Membership, (ws.id, email))
            if m:
                m.role = role
            else:
                s.add(Membership(workspace_id=ws.id, email=email, role=role))
            s.add(AuditEvent(workspace_id=ws.id, actor="system:cli", collection="members",
                             item_id=email, action="grant", changes={"role": [None, role]}))
            print(f"{email} is now {role} of {args.slug}")
        elif args.cmd == "revoke":
            ws = _ws(s, args.slug)
            m = s.get(Membership, (ws.id, args.email.lower()))
            if m:
                s.delete(m)
            print(f"revoked {args.email}")
        elif args.cmd == "import":
            counts = import_repo(s, _ws(s, args.slug).id,
                                 tech=args.only in (None, "tech"),
                                 learning=args.only in (None, "learning"))
            print(f"imported {counts['tech']} tech, {counts['learning']} learning items")
            extra = [n.strip() for n in args.with_.split(",") if n.strip()]
            if extra:
                got = import_collections(s, _ws(s, args.slug).id, extra)
                print("snapshotted " + ", ".join(f"{v} {k}" for k, v in got.items()))
        elif args.cmd == "export":
            counts = export_repo(s, _ws(s, args.slug).id, args.out)
            print(f"exported {counts['tech']} tech, {counts['learning']} learning items to {args.out}")
        s.commit()


if __name__ == "__main__":
    main()
