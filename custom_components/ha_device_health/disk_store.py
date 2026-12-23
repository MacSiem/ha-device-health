"""A Store that sees a file put back from a backup while Home Assistant runs (5.4.4)."""
import json
from pathlib import Path

from homeassistant.helpers.storage import Store


def _read_file(path, version):
    """The stored data straight from the disk; None when there is no file or no data in it."""
    try:
        content = json.loads(Path(path).read_bytes())
    except FileNotFoundError:
        return None
    if content == {}:
        return None
    if not isinstance(content, dict) or content.get("version") != version or "data" not in content:
        raise ValueError("not a file of this version")
    return content["data"]


class DiskStore(Store):
    """A Store that says "no file" only when there is none.

    Home Assistant lists the storage folder once, at its start, and answers
    ``None`` from that list. A file put back later would look missing, and the
    next save would replace it without a trace.
    """

    async def async_load(self):
        data = await super().async_load()
        if data is None:
            data = await self.hass.async_add_executor_job(_read_file, self.path, self.version)
        return data
