"""Databricks Apps identity — trust the platform's forwarded headers.

Databricks Apps puts workspace SSO in front of the app and forwards the
signed-in user as X-Forwarded-Email / X-Forwarded-User /
X-Forwarded-Preferred-Username. Those headers are only trustworthy BEHIND
that proxy: anywhere else a client could set them itself. So this provider
refuses to start unless the Databricks Apps runtime variables are present.
(Verify header names against the current Databricks Apps docs.)
"""

import os

from . import Identity


class DatabricksHeaderProvider:
    name = "databricks"
    has_login_page = False      # the platform already signed the user in

    def __init__(self):
        if not (os.environ.get("DATABRICKS_APP_NAME") or os.environ.get("DATABRICKS_APP_PORT")):
            raise RuntimeError(
                "IDENTITY_PROVIDER=databricks is only safe inside Databricks Apps "
                "(DATABRICKS_APP_NAME / DATABRICKS_APP_PORT not set)")

    def identify(self, request):
        email = request.headers.get("x-forwarded-email", "").strip().lower()
        if not email:
            return None
        user = request.headers.get("x-forwarded-user", "").strip() or email
        name = request.headers.get("x-forwarded-preferred-username", "").strip()
        return Identity(subject=f"databricks:{user}", email=email, name=name)
