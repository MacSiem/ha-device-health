"""Keep the administrator's settings when the integration is removed (5.4.3).

Feature access is stored per config entry. Before 5.4.3 removing the entry
deleted it, so adding Device Health again started from the defaults. Now the
policy is copied to a recovery Store on removal and restored into the new
entry, like Storage Monitor keeps its data. Since 5.4.4 the copy is also kept
while the entry exists and replaces a damaged access file; only valid settings are
copied and restored, and after a save a copy that cannot be updated is deleted. Notification settings live in a
Store that is not tied to the entry and are never deleted on removal.
"""
import glob
import logging
import os

from .feature_access import validate_feature_access

_LOGGER = logging.getLogger(__name__)


class CopyError(Exception):
    """The copy could neither be updated nor deleted, so an old one is still there."""


def valid_access(raw):
    """Whether these are complete stored access settings: revision and a valid policy."""
    if (type(raw) is not dict or set(raw) != {"policy", "revision"} or type(raw["revision"]) is not int
            or raw["revision"] < 0):
        return False
    try:
        validate_feature_access(raw["policy"])
    except ValueError:
        return False
    return True


async def async_load_access(access_store):
    """The stored access settings; ValueError when the file is JSON, but not a Home Assistant store.

    Home Assistant reads "version" and "data" without checking that they are there.
    """
    try:
        return await access_store.async_load()
    except (LookupError, TypeError, AttributeError, ValueError):
        raise ValueError("invalid_policy") from None


async def async_damaged(hass, access_store):
    """Whether access settings that read as missing are really damaged.

    Home Assistant renames a file that is not JSON to "<name>.corrupt.<time>"
    and reads it as if it had never existed, like a file without data ({}).
    """
    path = getattr(access_store, "path", None)
    if not path:
        return False

    def check():
        return os.path.exists(path) or bool(glob.glob(f"{glob.escape(path)}.corrupt.*"))

    return await hass.async_add_executor_job(check)


async def _async_on_disk(store, data):
    """Whether the file holds data; read once more when the first answer is not yes."""
    for _ in range(2):
        try:
            if await store.async_load() == data:
                return True
        except Exception:  # noqa: BLE001 - reported by the caller
            _LOGGER.debug("Device Health could not read back %s", getattr(store, "key", ""), exc_info=True)
    return False


async def async_save(store, data):
    """Save and read back; whether data is really on disk.

    Home Assistant only logs a failed write. The file is read in a worker thread.
    """
    try:
        await store.async_save(data)
    except Exception:  # noqa: BLE001 - what is on disk decides
        _LOGGER.warning("Device Health could not write its settings", exc_info=True)
    return await _async_on_disk(store, data)


async def async_copy(access, recovery_store):
    """Keep a copy of valid access settings, for a damaged file and for adding Device Health again.

    Returns whether it is saved. Otherwise the old copy is deleted, since it may
    allow more than the settings do now; CopyError when that fails too.
    """
    copy = {"access": access}
    try:
        if await recovery_store.async_load() == copy:
            return True
    except Exception:  # noqa: BLE001 - an unreadable copy is replaced
        _LOGGER.debug("Device Health replaces an unreadable copy of its access settings")
    if await async_save(recovery_store, copy):
        return True
    _LOGGER.warning("Device Health could not save the copy of its access settings")
    await async_delete_copy(recovery_store)
    return False


async def async_delete_copy(recovery_store):
    try:
        await recovery_store.async_remove()
    except Exception as err:
        raise CopyError("The old copy of the access settings could not be deleted") from err


def _copied(raw):
    """The settings in the copy; on removal the settings file itself may have become the copy."""
    return raw.get("access", raw) if isinstance(raw, dict) else None


async def _async_valid(store):
    """The valid access settings in a file or its copy, or None."""
    try:
        raw = await store.async_load()
    except Exception:  # noqa: BLE001 - damaged or unreadable
        return None
    access = _copied(raw)
    return access if valid_access(access) else None


async def async_save_settings(access, access_store, recovery_store):
    """Save new access settings and their copy; whether the new ones apply now.

    The settings first, and the copy only when they are confirmed on disk: until
    then the copy may be the last valid version. After a crash in between, the
    next start updates the copy.
    """
    before = await _async_valid(access_store)
    kept = await _async_valid(recovery_store)
    if not await async_save(access_store, access):
        return False
    try:
        await async_copy(access, recovery_store)
        return True
    except CopyError:
        _LOGGER.warning("Device Health could not update or delete the copy of its access settings", exc_info=True)
    if kept is None or kept["policy"] == access["policy"] or before is None:
        # Nothing that could come back, or nothing to go back to: before, access was closed.
        return True
    # The old copy may allow more than the new settings: go back to the settings it belongs to.
    return not await async_save(access_store, before) and await _async_on_disk(access_store, access)


async def async_keep(access_store, recovery_store):
    """On removal: copy the entry's access policy to the recovery Store.

    The entry's own file is deleted only after the copy is saved; a damaged
    or unreadable file stays where it is and does not replace the copy.
    """
    try:
        raw = await access_store.async_load()
    except Exception:  # noqa: BLE001 - removal must not fail on a damaged file
        _LOGGER.warning("Device Health kept its access settings file, it could not be read", exc_info=True)
        return False
    if raw is None:
        return False
    if not valid_access(raw):
        _LOGGER.warning("Device Health kept its access settings file, it is not valid")
        return False
    if not await _async_on_disk(recovery_store, {"access": raw}) and not await async_save(recovery_store, {"access": raw}):
        # The file itself becomes the copy: that works on a full disk too, and an
        # old copy, which may allow more, does not come back.
        try:
            await access_store.hass.async_add_executor_job(os.replace, access_store.path, recovery_store.path)
            return True
        except Exception:  # noqa: BLE001 - an old copy is still stricter than the defaults
            _LOGGER.warning("Device Health kept its access settings file, it could not be copied", exc_info=True)
            return False
    await access_store.async_remove()
    return True


async def async_restore(access_store, recovery_store):
    """An entry without access settings takes the recovered ones; the copy stays.

    Returns whether there was a valid copy; it may still not be written (full disk).
    """
    try:
        if await async_load_access(access_store) is not None:
            return False
    except ValueError:
        return False  # Damaged, not missing: reported where the settings are read.
    except Exception:  # noqa: BLE001 - access stays closed while they cannot be read
        _LOGGER.warning("Device Health could not read its access settings", exc_info=True)
        return False
    try:
        raw = await recovery_store.async_load()
    except Exception:  # noqa: BLE001 - setup continues without the copy
        _LOGGER.warning("Device Health could not read its recovered access settings", exc_info=True)
        return False
    access = _copied(raw)
    if not valid_access(access):
        return False
    await async_save(access_store, access)
    return True
