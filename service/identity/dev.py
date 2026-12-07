"""Local development identity: every request is DEV_USER_EMAIL.

Refuses to start on Cloud Run or Databricks so it can never ship by accident.
"""

import os

from . import Identity


class DevProvider:
    name = "dev"
    has_login_page = False

    def __init__(self, settings):
        if os.environ.get("K_SERVICE") or os.environ.get("DATABRICKS_APP_NAME"):
            raise RuntimeError("IDENTITY_PROVIDER=dev is for local development only")
        if not settings.dev_user_email:
            raise ValueError("IDENTITY_PROVIDER=dev needs DEV_USER_EMAIL")
        self.email = settings.dev_user_email.lower()

    def identify(self, request):
        return Identity(subject=f"dev:{self.email}", email=self.email, name="dev")
