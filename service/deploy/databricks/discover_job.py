"""Databricks Job entrypoint for scheduled discovery.

A spark_python_task runs a FILE, not `python -m`, so this shim puts the
staged app root on sys.path and calls the same service.discover.main the
Cloud Run Job uses. `--lakebase-instance NAME` is turned into the
LAKEBASE_INSTANCE variable core/db.py reads to mint Lakebase credentials.
"""

import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

from service.discover import main  # noqa: E402

if __name__ == "__main__":
    args = sys.argv[1:]
    if "--lakebase-instance" in args:
        i = args.index("--lakebase-instance")
        os.environ["LAKEBASE_INSTANCE"] = args[i + 1]
        del args[i:i + 2]
    main(args)
