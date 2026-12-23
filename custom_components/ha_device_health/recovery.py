"""Keep the administrator's settings when the integration is removed (5.4.3).

Feature access is stored per config entry. Before 5.4.3 removing the entry
deleted it, so adding Device Health again started from the defaults. Now the
policy is copied to a recovery Store on removal and restored into the new
entry, like Storage Monitor keeps its data. Since 5.4.4 the copy is also kept
while the entry exists and replaces a damaged access file; only valid settings are
copied and restored, and a copy that cannot be updated is deleted. Notification settings live in a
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
    try:
        await recovery_store.async_save(copy)
        # Home Assistant only logs a failed write, so read it back.
        if await recovery_store.async_load() == copy:
            return True
        _LOGGER.warning("Device Health could not save the copy of its access settings")
    except Exception:  # noqa: BLE001 - the old copy goes instead
        _LOGGER.warning("Device Health could not save the copy of its access settings", exc_info=True)
    try:
        await recovery_store.async_remove()
    except Exception as err:
        raise CopyError("The old copy of the access settings could not be deleted") from err
    return False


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
    if not await async_copy(raw, recovery_store):
        return False
    await access_store.async_remove()
    return True


async def async_restore(access_store, recovery_store):
    """An entry without access settings takes the recovered ones, if valid; the copy stays."""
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
    access = raw.get("access") if isinstance(raw, dict) else None
    if not valid_access(access):
        return False
    await access_store.async_save(access)
    return True
