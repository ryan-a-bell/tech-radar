"""Shared service code — identical on every deploy target.

The service reuses the repo's own modules (radar_core, learning_core,
runner, build_site), so make sure the repo root is importable however the
process was started (python -m service.api, a Databricks job file, tests).
"""

import os
import sys

_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
if _ROOT not in sys.path:
    sys.path.insert(0, _ROOT)
