"""Policy API. The existing dashboard remains the resource authority for its data."""
import asyncio
import logging
import voluptuous as vol
from homeassistant.components import websocket_api
from homeassistant.core import callback
from homeassistant.helpers import issue_registry as ir
from homeassistant.helpers.dispatcher import async_dispatcher_connect, async_dispatcher_send
from . import recovery
from .const import DAMAGED_ACCESS_ISSUE, DOMAIN, battery_threshold

ACCESS_SIGNAL = f"{DOMAIN}_access_changed"
from .feature_access import default_feature_access, effective_feature_capabilities, validate_feature_access

_LOGGER = logging.getLogger(__name__)

async def actor(hass, connection):
    uid = getattr(getattr(connection, 'user', None), 'id', None)
    user = await hass.auth.async_get_user(uid) if uid else None
    if not user or not user.is_active:
        raise PermissionError('unauthorized')
    return user

async def read_policy(data):
    raw = await recovery.async_load_access(data['store'])
    if raw is None and data.get('recovery') is not None:
        # Missing file: the copy, if there is one (a damaged file is renamed by Home Assistant).
        if await recovery.async_restore(data['store'], data['recovery']):
            raw = await recovery.async_load_access(data['store'])
            if raw is None:
                # The copy could not be written back: closed, not the defaults.
                raise ValueError('invalid_policy')
            _LOGGER.warning('Device Health restored its access settings from the copy')
        elif await recovery.async_damaged(data['store'].hass, data['store']):
            raise ValueError('invalid_policy')
    if raw is None:
        return {'policy': default_feature_access(), 'revision': 0}
    if (type(raw) is not dict or set(raw) != {'policy', 'revision'} or type(raw['revision']) is not int or raw['revision'] < 0):
        raise ValueError('invalid_policy')
    return {'policy': validate_feature_access(raw['policy']), 'revision': raw['revision']}

async def read_policy_for_admin(data):
    """Damaged settings read as the defaults, so that an administrator can save them anew."""
    try:
        return await read_policy(data)
    except ValueError:
        return {'policy': default_feature_access(), 'revision': 0, 'damaged': True}

def entry_data(hass, entry_id):
    data = hass.data[DOMAIN][entry_id]
    if 'lock' not in data:
        data['lock'] = asyncio.Lock()
    return data

async def access_snapshot(hass, connection):
    """Project only current actor capabilities; no policy or user IDs escape."""
    user = await actor(hass, connection)
    entries = hass.data[DOMAIN]
    if not entries:
        # Added but not running (failed setup, disabled, reloading): the saved
        # restrictions are not known now, so this must not read as "no integration".
        added = hass.config_entries.async_entries(DOMAIN, include_ignore=False)
        return {'status': 'not_loaded' if added else 'absent', 'revision': None, 'features': {}, 'can_manage': user.is_admin}
    if len(entries) != 1:
        raise ValueError('ambiguous_entries')
    entry_id, data = next(iter(entries.items()))
    data = entry_data(hass, entry_id)
    async with data['lock']:
        policy = await read_policy(data)
        user = await actor(hass, connection)
        if hass.data[DOMAIN].get(entry_id) is not data:
            raise LookupError('not_loaded')
        features = effective_feature_capabilities(policy['policy'], user_id=user.id,
            is_active=user.is_active, is_admin=user.is_admin)
        for ops in features.values():
            for operation in ops:
                native = 'control' if operation == 'execute' else 'read'
                ops[operation] = ops[operation] and user.permissions.access_all_entities(native)
        # Whether the device totals are published; lets the card explain an absent total.
        result = {'status': 'active', 'revision': policy['revision'], 'features': features, 'can_manage': user.is_admin,
                  'totals': data.get('platforms_loaded') is True}
        # One low battery threshold (5.4.3): the card counts with the integration's option.
        entry = hass.config_entries.async_get_entry(entry_id)
        if entry is not None:
            result['battery_threshold'] = battery_threshold(entry)
        if user.is_admin:
            result['entry_id'] = entry_id
        return result

@websocket_api.websocket_command({vol.Required('type'): f'{DOMAIN}/access'})
@websocket_api.async_response
async def access(hass, connection, msg):
    try:
        connection.send_result(msg['id'], await access_snapshot(hass, connection))
    except PermissionError:
        connection.send_error(msg['id'], 'unauthorized', 'Access denied')
    except LookupError:
        connection.send_error(msg['id'], 'not_loaded', 'Device Health is not loaded')
    except ValueError:
        # Access stays closed; the card can say why.
        connection.send_error(msg['id'], 'invalid_policy', 'The saved access settings are damaged')

@websocket_api.websocket_command({vol.Required('type'): f'{DOMAIN}/access/subscribe'})
@websocket_api.async_response
async def subscribe_access(hass, connection, msg):
    try:
        await actor(hass, connection)
    except PermissionError:
        connection.send_error(msg['id'], 'unauthorized', 'Access denied')
        return
    subscription_id = msg['id']
    async def forward():
        try:
            await actor(hass, connection)
            if subscription_id in connection.subscriptions:
                connection.send_event(subscription_id, {'changed': True})
        except PermissionError:
            return
    @callback
    def changed():
        hass.async_create_task(forward())
    connection.subscriptions[subscription_id] = async_dispatcher_connect(hass, ACCESS_SIGNAL, changed)
    connection.send_result(subscription_id)

@websocket_api.websocket_command({vol.Required('type'): f'{DOMAIN}/capabilities', vol.Required('entry_id'): str})
@websocket_api.async_response
async def capabilities(hass, connection, msg):
    try:
        data = entry_data(hass, msg['entry_id'])
        async with data['lock']:
            policy = await read_policy(data)
            user = await actor(hass, connection)
            if hass.data[DOMAIN].get(msg['entry_id']) is not data:
                raise PermissionError('entry_unloaded')
            caps = effective_feature_capabilities(policy['policy'], user_id=user.id, is_active=user.is_active, is_admin=user.is_admin)
            # A global aggregate requires all-entity access, not just one permitted entity.
            for ops in caps.values():
                for operation in ops:
                    native = 'control' if operation == 'execute' else 'read'
                    ops[operation] = ops[operation] and user.permissions.access_all_entities(native)
            connection.send_result(msg['id'], {'revision': policy['revision'], 'features': caps, 'can_manage': user.is_admin})
    except (PermissionError, ValueError, KeyError):
        connection.send_error(msg['id'], 'unauthorized', 'Access denied or invalid configuration')

@websocket_api.websocket_command({vol.Required('type'): f'{DOMAIN}/policy/get', vol.Required('entry_id'): str})
@websocket_api.async_response
async def get_policy(hass, connection, msg):
    try:
        data = entry_data(hass, msg['entry_id'])
        async with data['lock']:
            result = await read_policy_for_admin(data)
            if not (await actor(hass, connection)).is_admin or hass.data[DOMAIN].get(msg['entry_id']) is not data:
                raise PermissionError()
            connection.send_result(msg['id'], result)
    except (PermissionError, ValueError, KeyError):
        connection.send_error(msg['id'], 'unauthorized', 'Access denied or invalid configuration')

@websocket_api.websocket_command({vol.Required('type'): f'{DOMAIN}/policy/set', vol.Required('entry_id'): str, vol.Required('policy'): dict, vol.Required('revision'): vol.All(int, vol.Range(min=0))})
@websocket_api.async_response
async def set_policy(hass, connection, msg):
    try:
        policy = validate_feature_access(msg['policy'])
        data = entry_data(hass, msg['entry_id'])
        async with data['lock']:
            current = await read_policy_for_admin(data)
            if not (await actor(hass, connection)).is_admin or hass.data[DOMAIN].get(msg['entry_id']) is not data:
                raise PermissionError()
            if current['revision'] != msg['revision']:
                connection.send_error(msg['id'], 'conflict', 'Policy has changed')
                return
            result = {'policy': policy, 'revision': current['revision'] + 1}
            # While Home Assistant stops, a write is put off and cannot be confirmed.
            if hass.is_stopping or not await recovery.async_save_settings(result, data['store'], data['recovery']):
                _LOGGER.error('Device Health could not confirm that the access settings were saved')
                connection.send_error(msg['id'], 'not_saved', 'The settings were not saved')
                return
            ir.async_delete_issue(hass, DOMAIN, DAMAGED_ACCESS_ISSUE)
            async_dispatcher_send(hass, ACCESS_SIGNAL)
            connection.send_result(msg['id'], {'revision': result['revision']})
    except (PermissionError, ValueError, KeyError):
        connection.send_error(msg['id'], 'unauthorized', 'Access denied or invalid configuration')

async def _admin_notifier(hass, connection):
    """The running notifier, for an active administrator only."""
    if not (await actor(hass, connection)).is_admin:
        raise PermissionError('unauthorized')
    entries = hass.data.get(DOMAIN, {})
    notifier = next((data.get('notifier') for data in entries.values() if data.get('notifier')), None)
    if notifier is None:
        raise LookupError('not_loaded')
    return notifier


async def _notifications_reply(hass, connection, msg, work):
    from .notifications import NotSavedError

    try:
        connection.send_result(msg['id'], await work(await _admin_notifier(hass, connection)))
    except PermissionError:
        connection.send_error(msg['id'], 'unauthorized', 'Only administrators can change notifications')
    except LookupError:
        connection.send_error(msg['id'], 'not_loaded', 'Device Health is not loaded')
    except ValueError as err:
        connection.send_error(msg['id'], 'invalid_format', str(err))
    except NotSavedError as err:
        if err.pending:
            connection.send_error(msg['id'], 'not_saved', 'The save is not confirmed yet', translation_key='not_confirmed')
        else:
            connection.send_error(msg['id'], 'not_saved', 'The settings were not saved')


@websocket_api.websocket_command({vol.Required('type'): f'{DOMAIN}/notifications/get'})
@websocket_api.async_response
async def get_notifications(hass, connection, msg):
    """Notification settings and the notify services an administrator can choose."""
    from .notifications import notify_services

    async def work(notifier):
        return {'settings': await notifier.async_settings(), 'notify_services': notify_services(hass)}
    await _notifications_reply(hass, connection, msg, work)


@websocket_api.websocket_command({vol.Required('type'): f'{DOMAIN}/notifications/set', vol.Required('settings'): dict})
@websocket_api.async_response
async def set_notifications(hass, connection, msg):
    async def work(notifier):
        return {'settings': await notifier.async_save_settings(msg['settings'])}
    await _notifications_reply(hass, connection, msg, work)


@websocket_api.websocket_command({vol.Required('type'): f'{DOMAIN}/notifications/test'})
@websocket_api.async_response
async def test_notification(hass, connection, msg):
    """One test notification through the saved channels: delivered, skipped, failed."""
    async def work(notifier):
        return await notifier.async_send_test()
    await _notifications_reply(hass, connection, msg, work)


def register(hass):
    for command in (access, subscribe_access, capabilities, get_policy, set_policy,
                    get_notifications, set_notifications, test_notification):
        websocket_api.async_register_command(hass, command)
