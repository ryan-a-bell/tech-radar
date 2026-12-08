"""Pluggable identity: who is making this request?

One interface, one implementation per platform. RBAC never sees which
provider answered — only the resulting Identity (subject + verified email).

  IDENTITY_PROVIDER=oidc        GCP (or anywhere): verify an OIDC ID token
  IDENTITY_PROVIDER=databricks  Databricks Apps: trust the platform's
                                X-Forwarded-* headers (only on Databricks)
  IDENTITY_PROVIDER=dev         local only: a fixed user from DEV_USER_EMAIL
  IDENTITY_PROVIDER=none        anonymous only (public-read workspaces)
"""

from dataclasses import dataclass
from typing import Optional, Protocol


@dataclass(frozen=True)
class Identity:
    subject: str          # stable provider-scoped id, e.g. "oidc:1234..."
    email: str            # verified, lower-cased — memberships key on this
    name: str = ""


class IdentityProvider(Protocol):
    name: str
    # True when this provider serves its own sign-in UI at /auth/login
    has_login_page: bool

    def identify(self, request) -> Optional[Identity]:
        """Return the caller's Identity, or None for an anonymous request.
        Raise PermissionError for a credential that is present but invalid."""
        ...


class AnonymousProvider:
    name = "none"
    has_login_page = False

    def identify(self, request):
        return None


def build_provider(settings) -> IdentityProvider:
    kind = settings.identity_provider
    if kind == "oidc":
        from .oidc_jwt import OidcJwtProvider
        return OidcJwtProvider(settings)
    if kind == "databricks":
        from .databricks_headers import DatabricksHeaderProvider
        return DatabricksHeaderProvider()
    if kind == "dev":
        from .dev import DevProvider
        return DevProvider(settings)
    if kind == "none":
        return AnonymousProvider()
    raise ValueError(f"unknown IDENTITY_PROVIDER {kind!r}")
