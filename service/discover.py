"""Entrypoint for the scheduled discovery job:

  python -m service.discover [--workspace default] [--dry-run]

Runs the repo's UNCHANGED runner.py scrapers, with radar_core pointed at a
workspace's database rows instead of content/tech/*.md. Same command on
Cloud Run Jobs and Databricks Jobs.
"""

import argparse

import radar_core
import runner
from sqlalchemy import select

from .core.db import Workspace, init_db, make_engine, make_sessionmaker
from .core.settings import Settings
from .core.store import SqlStore


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--workspace", default=Settings().default_workspace)
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args(argv)

    engine = make_engine(Settings())
    init_db(engine)
    with make_sessionmaker(engine)() as s:
        ws = s.scalar(select(Workspace).where(Workspace.slug == args.workspace))
        if ws is None:
            raise SystemExit(f"no workspace {args.workspace!r} — create it with service.cli")
        prev = radar_core.set_store(SqlStore(s, ws.id))
        try:
            runner.run(dry_run=args.dry_run, artifacts=False)
        finally:
            radar_core.set_store(prev)
        if args.dry_run:
            s.rollback()
        else:
            s.commit()


if __name__ == "__main__":
    main()
