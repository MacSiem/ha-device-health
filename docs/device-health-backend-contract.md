# Device Health backend candidate (not yet published)

The existing HACS Dashboard channel and `/hacsfiles/ha-device-health/ha-device-health.js` remain untouched. This component is a candidate for an integration distribution; it can register its bundled Lovelace resource when no existing copy is present. Before changing HACS category, qualify the separate integration package and migrate resources only after checking the actual stored and YAML resources. Never add a second copy of the card or remove an existing user-owned URL. Rollback retains the original dashboard and resource.

The singleton config entry exposes offline devices, devices with battery at or below 20%, and problem. Values are `unknown` if there is no relevant measurement; problem is true when either measurement finds a problem, false only when both are known healthy. Offline requires all measured connection links down; unavailable entities alone do not prove a physical outage. Battery measurements require percent and a battery class or unambiguous name, and are grouped by registered device; unlinked sensors are counted separately. Registry and state changes trigger updates; counters use measurement state class and are recorded normally. Entry IDs preserve unique IDs across reloads, not removal/reinstallation.

WebSocket: `ha_device_health/capabilities` takes `entry_id`; `policy/get` and `policy/set` take `entry_id`, with `policy/set` additionally taking `policy` and the last `revision`. The schema follows `feature_access.py`. Admin manages policy; capability results also require HA all-entity read/control permissions. An optimistic revision prevents stale writes. Policy is private. A copy of valid settings is kept in the recovery store (`ha_device_health.recovery`): the next entry takes it over after a removal, and it replaces a damaged file. Only valid settings are copied and restored: invalid content neither replaces a good copy on removal nor comes back from one. `policy/set` writes the settings first and reads them back from disk, twice if the first read fails; what is on disk decides the answer. Only then the copy is updated, or deleted when it cannot be updated, so an old copy that allows more does not come back. When the settings are not on disk, or Home Assistant is stopping, the answer is `not_saved`: nothing else changes, the copy, which may be the last valid version, stays, and so does the Repairs issue. When the old copy can be neither updated nor deleted, the previous settings are written back and the answer is `not_saved`; if there were none (damaged file), the new ones stay and the log has a warning. A failed save therefore never allows more than before, with one exception: when the write worked but both reads after it failed, the answer is `not_saved` although the new settings may already apply; clients must read `policy/get` again, and the next start updates the copy. After a crash between the two writes the settings file decides, and the next start updates the copy. On removal the copy is updated too; when it cannot be written, the settings file is renamed to the copy (its data then has no `access` key; both forms are read). Only when that fails as well, an old copy stays, since the defaults would allow more. A copy that cannot be written back in place of a damaged or missing file keeps access closed (`invalid_policy`). Home Assistant renames a file that is not JSON to `<name>.corrupt.<time>` and reads it as empty; with such a file and no copy every read answers `invalid_policy`. So does a file that is JSON but not a Home Assistant store or not a valid policy, with or without a copy, and an emptied one (`{}` or no data) without a copy. When Device Health is set up with damaged settings, it creates the Repairs issue `damaged_access_settings`, unless Home Assistant's own `storage_corruption` issue for that file is there and not ignored; it is deleted by `policy/set`, by a setup with readable settings and on removal. For damaged settings `policy/get` gives an administrator the defaults with revision 0 and `damaged: true`, and `policy/set` with revision 0 saves them anew; the notification settings and memory (`ha_device_health.notifications`) also stay. The API is a capability contract only: current Dashboard 4.3.0 has no policy enforcement and does not consume it. Native aggregate entities are global HA state and cannot enforce per-user visibility or source permissions; use HA's own entity permissions. They do not provide per-user filtered aggregates. The only service, `ha_device_health.refresh`, is for administrators and automations; it recalculates the totals and returns counts only.

The integrated card uses the capability contract. Release qualification must verify enforcement at every read/action, HA permission changes and stale in-flight operations. Dashboard 4.3.0 does not consume this contract. Test the exact candidate and installed resource on a disposable HA instance before distribution.

`ha_device_health/access` resolves the singleton without an entry ID. It returns `status` (`active`, `not_loaded` when the entry is added but not running, or `absent` when there is no entry), `revision` (null unless active), `features`, `can_manage` and, when active, `totals` (whether the device total entities are published; on by default since 5.4); only admins receive `entry_id`. `ha_device_health/access/subscribe` emits only `{"changed": true}` to still-active authenticated subscribers when configuration, unload or policy changes; clients must call `access` again. Clients keep access closed on `not_loaded` and on every error: `unauthorized` (no active user), `not_loaded` (unloaded meanwhile) or `invalid_policy` (the saved policy is damaged). After a restart Home Assistant does not load a domain whose only entry is disabled, so these commands do not exist and `ha_device_health` is not in `config.components`; `hass.entities` leaves out disabled entities. The card then asks `config_entries/get` for the domain, which every user may read: an entry means not loaded (closed), an empty list means the card on its own. User permissions can change outside this integration, so clients must re-read on reconnect, context change and before operations; subscription does not claim to detect every HA permission change.

## Notification states

What is remembered about one problem (an offline device or a low battery), and what each event does. "Listed" is the notification in Home Assistant; "phones" are the chosen `notify` services. Checks run within 30 seconds of a change and every 5 minutes. Tests: U = `tests/test_v544_notifications.py`, R = `tests_ha/test_v544_review.py`, R2 = `tests_ha/test_v544_review2.py`, S = `tests_ha/test_v544_restart.py`, S2 = `tests_ha/test_v544_restart2.py`, R3 = `tests_ha/test_v544_review3.py`, D = `tests_ha/test_v544_disk.py`.

Each phone is called on its own, in the background, for at most 30 seconds. The notification in Home Assistant, the other phones, saving the settings, a reload and stopping Home Assistant never wait for it.

| State | Event | Result | Test |
|---|---|---|---|
| none | low battery | reported: listed, one message to phones | R `reported` |
| none | offline | waiting: reported after 60 minutes with an offline reading | R `reported` |
| waiting | good reading | forgotten | `tests/test_notifications_model.py` |
| waiting | no reading (missing, unknown, unavailable) | the 60 minutes stop; the time before counts | U `a_gap_does_not_count`, R2 `time_without_a_reading` |
| waiting | offline again after no reading | the 60 minutes go on, so an offline device with short gaps is reported | R2 `short_gaps` |
| waiting | Home Assistant or Device Health not running | as no reading; a reload with an unchanged sensor loses nothing | U `time_not_running`, S2 `time_while_home_assistant_was_off` |
| reported | no reading, any length | stays listed, nothing to phones | R `silent_sensor`, U `reported_offline_device_is_not_changed` |
| reported | good reading | off the list, remembered for an hour | R `back_within_an_hour` |
| fine for less than an hour | low battery again | listed again at once, nothing to phones | R `back_within_an_hour` |
| fine for less than an hour | offline again | listed again after 60 minutes offline, nothing to phones | U `not_yet_due` |
| fine for an hour | any problem | a new problem | `tests/test_notifications_model.py` |
| any | entity ID changed, also while not running or without a reading | the same problem under the new ID, nothing to phones | R2 `new_entity_id` (two), U `new_entity_id` |
| any | device, or a sensor that was registered, removed | forgotten at the next check | R `removed_devices`, R2 `removed_registered_sensor` |
| any | sensor that was never registered disappears | kept for 24 hours, then forgotten | R `deleted_yaml_sensor`, U `missing_everywhere` |
| reported | closed by a user | stays closed, also after a restart | S `closed_by_the_user` |
| closed | new problem, channel on | everything is listed again | S `closed_by_the_user` |
| closed | new problem, channel off, then on | everything is listed when the channel is on | R2 `closed_then_a_new_problem` |
| closed | channel off, then on, nothing new | stays closed | R2 `closed_and_the_channel_off_and_on` |
| reported, not closed | channel off / on | removed at once / listed again, nothing to phones | R `turning_the_channel_off` |
| reported | integration disabled, also after a failed reload | removed; listed again when enabled | R `reload_keeps`, R2 `disabling_after_a_failed_reload` |
| reported | integration removed | removed; still remembered | R `removing_the_integration` |
| reported | restart | listed again, nothing to phones | S `problems_that_last` |
| message on its way to a phone | reload | not sent twice; a problem found meanwhile is sent after it | R2 `reload_during_a_slow_message` |
| message on its way to a phone | new problem | listed and sent to the other phones at once; to this phone after it answers or its time is over | R3 `slow_phone_answers`, `holds_up_nothing_else` |
| message on its way to a phone | answer while a check is saving | not sent again | R3 `answers_while_a_check_saves` |
| message on its way to a phone | error | tried again after 5, 15 and 60 minutes, only that phone, then given up | R `appears_later_or_fails_once`, U `failing_phone_is_given_up` |
| message on its way to a phone | no answer for 30 seconds | the same as an error; one warning in the log with the service name | R3 `holds_up_nothing_else` (called first and last) |
| phone does not answer | reload | not called a second time meanwhile; the others get new problems | R3 `silent_phone_and_a_reload` |
| phone does not answer | settings saved, phone unselected | saved at once; that phone is not tried again | R3 `silent_phone_that_is_unselected` |
| phone does not answer | Home Assistant stops | the call is cancelled; sent again after the start, only to that phone | R3 `silent_phone_when_home_assistant_stops` |
| any | settings saved, disk full or no answer within 15 seconds, or Home Assistant is stopping | the answer is `not_saved`; the previous settings stay in use and on disk. While the write still runs after 15 seconds the answer also has `translation_key: not_confirmed`; if it succeeds later, the new settings apply from then on | D `do_not_reach_the_disk`, `does_not_answer`, `while_home_assistant_stops`, `ends_late_applies` |
| any | the disk hangs | one read or write at a time: the next starts only when the hanging one has ended, and one that waited 15 seconds for its turn never starts. Checks and phones go on with the data in use; a stop of Home Assistant does not wait | D `late_write_never_replaces`, `reported_while_the_disk_hangs`, `stops_while_the_disk_hangs` |
| any | memory cannot be written | kept in use, nothing is sent twice, the next check writes it; one warning in the log | D `full_disk_neither_repeats` |
| any | file put back from a backup while Home Assistant runs | its settings apply and its memory is merged; never overwritten unread | D `put_back_while_running`, `put_back_later` |
| any | file that cannot be used | kept as `<name>.corrupt.<time>`, with a warning; the settings in use or the defaults go on | D `unusable_notification_file` |
| phone does not answer | test message | the others get it at once; the answer names the failed phone after 30 seconds | R3 `test_message_does_not_wait` |

## Packaging and migration validation

The 4.3.0 repository is registered in HACS as Dashboard. That type installs the
root JavaScript file into `www/community/ha-device-health` and legacy HACS may register
`/hacsfiles/ha-device-health/ha-device-health.js` and current HA Marketplace may use `/local/community/ha-device-health/ha-device-health.js`; verify both paths in live migration QA. The integration type installs
only `custom_components/ha_device_health`. The repository's
`content_in_root` setting must be absent for HACS to discover the integration
manifest and install that directory. Its Dashboard filename remains the root
`ha-device-health.js`.

The integration contains a copy of the card under `www`. After editing the
root card, run `node scripts/sync-card.mjs`. CI verifies the two files are
identical. Integration setup serves its copy from
`/ha_device_health/ha-device-health.js` and adds one versioned Lovelace
resource when no other Device Health resource exists. Existing HACS or manual
resources are preserved, including their URL. An integration-owned resource is
removed only when its saved ID, URL and type still match. In YAML resource mode or when the resource collection is unavailable, automatic registration is deferred to avoid duplicating an unknown user resource. Installation and uninstallation must still be checked in real Home Assistant.

The two HACS repository categories use different local paths and installation
logic. Existing Dashboard installations remain Dashboard installations. Adding a
component directory to a release does not install the component into those
systems. Conversely, installing the integration alone does not update an
existing Dashboard resource, which may continue to serve the previously
installed card. Category migration and the default catalog transition require
separate confirmation with HACS and an end-to-end fresh and upgrade test.
Do not describe this draft as an automatic Dashboard-to-integration migration.

The unpublished Integration release target requires HA 2025.2.0. Validate
qualifies its native runtime matrix on 2025.2.0 (minimum), 2026.11.3 (stable),
and 2026.12.0b3 (beta). This does not rewrite the public Dashboard 4.3.1
metadata: it retains its HA 2024.1 minimum and remains the available rollback.

References:
- https://www.hacs.xyz/docs/publish/integration/
- https://www.hacs.xyz/docs/publish/plugin/
- https://github.com/hacs/integration/blob/main/custom_components/hacs/repositories/integration.py
- https://github.com/hacs/integration/blob/main/custom_components/hacs/repositories/plugin.py
- https://contributors.home-assistant.io/blog/2024/06/18/async_register_static_paths/

## Security boundary for global entities

HA entity states do not carry a caller identity. These global counts and their
recorded history include measurements from all sources; granting access to an
aggregate can reveal facts about sources the same user cannot read. Card policy
does not govern native state, Recorder, REST, or another dashboard. Administrators
must restrict access to all three aggregate entities and their history to users
authorized to see the underlying population; standard HA household roles may grant broad entity access, and HA does not automatically couple aggregate access to its sources. This is a deployment requirement,
not a per-user guarantee. A policy change cannot retract previously recorded
history. A future per-user projection must filter the actual source entities
with current HA permissions on every read and invalidate on access changes; it
cannot be represented by one global native entity. Keep the required global
entities and their HA automations, and require explicit security review before
release where source visibility differs between household users.

## Release transition / Okres przejścia wydania (maintainers)

The Integration release must be available before the HACS category change is
submitted. During catalog propagation, the Dashboard entry can still point to
that Integration release. This package retains the root `ha-device-health.js`
and the existing Dashboard resource path for compatibility; their presence
alone does not prove that HACS will install or update both categories correctly.
The candidate’s shared `hacs.json` minimum of 2025.2 can prevent the new
release from being offered or downloaded on HA 2024.1–2025.1 even while the
catalog still calls it Dashboard. The published 4.3.1 tag retains its own 2024.1
minimum and remains the available public rollback; retaining or selecting that
version and its existing resource must be verified in HACS, not assumed. This
compatibility tradeoff requires owner review before release; do not change the
published 4.3.1 metadata.

Before release, test the **exact stable release** in an isolated HA/HACS setup:
update an existing Dashboard installation while the catalog still says Dashboard,
verify its resource URL, card, configuration and rollback, then test a fresh and
migrated Integration installation after the category changes. Block the category
change and release progression if either path fails; resolve HACS packaging or
catalog behavior and repeat both tests before proceeding.

Wydanie Integration musi być dostępne przed zgłoszeniem zmiany kategorii HACS.
Podczas propagacji katalog może nadal wskazywać Dashboard, ale pobierać najnowsze
wydanie Integration. Pakiet zachowuje główny `ha-device-health.js` i dotychczasową
ścieżkę zasobu Dashboard; sama ich obecność nie dowodzi poprawnej instalacji i
aktualizacji w obu kategoriach. Wspólne minimum kandydata 2025.2 w `hacs.json`
może zablokować oferowanie lub
pobranie nowej wersji na HA 2024.1–2025.1 jeszcze pod kategorią Dashboard.
Opublikowany tag 4.3.1 zachowuje własne minimum 2024.1 i pozostaje dostępnym
publicznym powrotem; zachowanie albo wybór tej wersji i jej zasobu trzeba
sprawdzić w HACS. Ten kompromis wymaga oceny ownera przed wydaniem; nie zmieniaj
metadanych opublikowanego 4.3.1.

Przed wydaniem sprawdź **dokładne wydanie stabilne**
w odizolowanym HA/HACS: aktualizację istniejącego Dashboard przy starej kategorii,
jego URL zasobu, działanie i konfigurację karty oraz powrót; następnie świeżą
instalację i migrację Integration po zmianie kategorii. W razie błędu zablokuj
zmianę kategorii i dalsze wydanie, wyjaśnij obsługę pakietu lub katalogu HACS i
powtórz oba testy.
