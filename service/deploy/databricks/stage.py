#!/usr/bin/env python3
"""Assemble the Databricks App source folder:  python service/deploy/databricks/stage.py

Databricks Apps deploy a folder of source (no container), with app.yaml and
requirements.txt at its root. The service imports the repo's own modules,
so this copies exactly what it needs into service/deploy/databricks/build/app/
(git-ignored), the same way build_site.py assembles site/.
"""

import os
import shutil

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", "..", ".."))
OUT = os.path.join(HERE, "build", "app")

FILES = ["radar_core.py", "learning_core.py", "runner.py", "build_site.py", "build_learning.py"]
DIRS = ["scrapers", "web", "content/tech", "content/learning"]
IGNORE = shutil.ignore_patterns("__pycache__", "*.pyc", "deploy", "tests", "concept-drawings")


def main():
    if os.path.isdir(OUT):
        shutil.rmtree(OUT)
    os.makedirs(OUT)
    for f in FILES:
        shutil.copy(os.path.join(ROOT, f), OUT)
    for d in DIRS:
        shutil.copytree(os.path.join(ROOT, d), os.path.join(OUT, d), ignore=IGNORE)
    shutil.copytree(os.path.join(ROOT, "service"), os.path.join(OUT, "service"), ignore=IGNORE)
    for f in ("app.yaml", "requirements.txt", "discover_job.py"):
        shutil.copy(os.path.join(HERE, f), OUT)
    print(f"staged Databricks app → {os.path.relpath(OUT, ROOT)}")


if __name__ == "__main__":
    main()
