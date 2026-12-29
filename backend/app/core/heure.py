from datetime import UTC, datetime
from zoneinfo import ZoneInfo

from app.core.config import settings


def locale(d: datetime | None) -> datetime | None:
    """Heure du fuseau réglé (FUSEAU), sans fuseau attaché. Date sans fuseau (SQLite) : UTC."""
    if d is None:
        return None
    d = d if d.tzinfo else d.replace(tzinfo=UTC)
    return d.astimezone(ZoneInfo(settings.FUSEAU)).replace(tzinfo=None)
