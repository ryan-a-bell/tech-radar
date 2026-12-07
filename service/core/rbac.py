"""Role-based access control, per workspace.

  anonymous  read, only if the workspace is public_read
  viewer     read
  editor     + change rings / items / learning entries
  admin      + manage members and workspace settings

The frontend's edit switch (config.js) is cosmetic; every write endpoint
checks the role here, server-side.
"""

from enum import IntEnum

from .db import Membership


class Role(IntEnum):
    NONE = 0
    VIEWER = 1
    EDITOR = 2
    ADMIN = 3

    @classmethod
    def parse(cls, value):
        try:
            r = cls[str(value).upper()]
        except KeyError:
            raise ValueError("role must be viewer, editor or admin") from None
        if r is cls.NONE:
            raise ValueError("role must be viewer, editor or admin")
        return r


def effective_role(session, settings, workspace, identity):
    """The caller's role in `workspace` (Role.NONE = no access)."""
    if identity is not None:
        if identity.email in settings.superadmins:
            return Role.ADMIN
        m = session.get(Membership, (workspace.id, identity.email))
        if m is not None:
            return Role.parse(m.role)
    return Role.VIEWER if workspace.public_read else Role.NONE
