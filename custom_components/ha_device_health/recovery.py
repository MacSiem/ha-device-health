"""Keep the administrator's settings when the integration is removed (5.4.3).

Feature access is stored per config entry. Before 5.4.3 removing the entry
deleted it, so adding Device Health again started from the defaults. Now the
policy is copied to a recovery Store on removal and restored into the new
entry, like Storage Monitor keeps its data. Since 5.4.4 the copy is also kept
while the entry exists and replaces a damaged access file. Notification settings live in a
Store that is not tied to the entry and are never deleted on removal.
"""
import glob
import logging

_LOGGER = logging.getLogger(__name__)


def valid_access(raw):
    """The stored access shape (policy + revision); the policy is validated when read."""
    return (type(raw) is dict and set(raw) == {"policy", "revision"} and type(raw["revision"]) is int
            and raw["revision"] >= 0 and type(raw["policy"]) is dict)


async def async_damaged(hass, access_store):
    """Whether Home Assistant set aside a damaged access settings file.

    Home Assistant renames a file that is not JSON to "<name>.corrupt.<time>"
    and reads it as if it had never existed.
    """
    path = getattr(access_store, "path", None)
    if not path:
        return False
    return bool(await hass.async_add_executor_job(glob.glob, f"{glob.escape(path)}.corrupt.*"))


async def async_copy(access, recovery_store):
    """Keep a copy of valid access settings, for a damaged file and for adding Device Health again."""
    try:
        if await recovery_store.async_load() != {"access": access}:
            await recovery_store.async_save({"access": access})
    except Exception:  # noqa: BLE001 - the settings themselves are saved
        _LOGGER.warning("Device Health could not save the copy of its access settings", exc_info=True)


async def async_keep(access_store, recovery_store):
    """On removal: copy the entry's access policy to the recovery Store.

    The entry's own file is deleted only after the copy is saved; a damaged
    or unreadable file stays where it is.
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
    await recovery_store.async_save({"access": raw})
    await access_store.async_remove()
    return True


async def async_restore(access_store, recovery_store):
    """An entry without access settings takes the recovered ones; the copy stays."""
    try:
        if await access_store.async_load() is not None:
            return False
        raw = await recovery_store.async_load()
    except Exception:  # noqa: BLE001 - setup continues with the defaults
        _LOGGER.warning("Device Health could not read its recovered access settings", exc_info=True)
        return False
    access = raw.get("access") if isinstance(raw, dict) else None
    if not valid_access(access):
        return False
    await access_store.async_save(access)
    return True
