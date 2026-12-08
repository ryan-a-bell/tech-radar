"""OIDC ID-token identity — the GCP (or any-cloud) provider.

Defaults to Google Sign-In (issuer accounts.google.com); point OIDC_ISSUER /
OIDC_JWKS_URL at Identity Platform, Okta, Entra ID, etc. to swap IdPs.

The token is read from `Authorization: Bearer <jwt>` (API clients) or from
the HttpOnly session cookie that /auth/session sets after the browser signs
in on /auth/login — so the unchanged static dashboard, which sends no
headers of its own, is authenticated by its same-origin cookie.
"""

import jwt

from . import Identity

SESSION_COOKIE = "radar_session"


class OidcJwtProvider:
    name = "oidc"
    has_login_page = True

    def __init__(self, settings):
        if not settings.oidc_audience:
            raise ValueError("IDENTITY_PROVIDER=oidc needs OIDC_AUDIENCE (your OAuth client id)")
        self.audience = settings.oidc_audience
        self.issuers = settings.oidc_issuers
        self.client_id = settings.oidc_client_id or settings.oidc_audience
        self._jwks = jwt.PyJWKClient(settings.oidc_jwks_url, cache_keys=True)

    def verify(self, token):
        """Validate signature, audience, issuer and expiry; return claims."""
        try:
            key = self._jwks.get_signing_key_from_jwt(token).key
            claims = jwt.decode(token, key, algorithms=["RS256"],
                                audience=self.audience,
                                options={"require": ["exp", "iss", "sub"]})
        except jwt.PyJWTError as e:
            raise PermissionError(f"invalid token: {e}") from e
        if claims["iss"] not in self.issuers:
            raise PermissionError("invalid token: unexpected issuer")
        if not claims.get("email") or claims.get("email_verified") is not True:
            raise PermissionError("invalid token: no verified email")
        return claims

    def identify(self, request):
        auth = request.headers.get("authorization", "")
        token = auth[7:].strip() if auth.lower().startswith("bearer ") else \
            request.cookies.get(SESSION_COOKIE)
        if not token:
            return None
        c = self.verify(token)
        return Identity(subject=f"oidc:{c['sub']}",
                        email=c["email"].lower(), name=c.get("name", ""))
