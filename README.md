# HA Device Health

![Device Health — batteries, offline and weak devices](banner.png)


<!-- marketing-gallery -->
<p align="center">
  <a href="docs/screenshots/marketing/showcase-01.jpg"><img src="docs/screenshots/marketing/showcase-01-800.jpg" alt="Batteries before they die" width="400"></a>
  <a href="docs/screenshots/marketing/showcase-02.jpg"><img src="docs/screenshots/marketing/showcase-02-800.jpg" alt="Problems, flagged" width="400"></a><br>
  <a href="docs/screenshots/marketing/showcase-03.jpg"><img src="docs/screenshots/marketing/showcase-03-800.jpg" alt="Network health" width="400"></a>
  <a href="docs/screenshots/marketing/showcase-04.jpg"><img src="docs/screenshots/marketing/showcase-04-800.jpg" alt="Every device, checked" width="400"></a>
</p>
<!-- /marketing-gallery -->

Monitor the health of your Home Assistant devices from one Lovelace card:
battery levels, availability and alerts. Zero configuration — add the card and it
joins Home Assistant's device and entity registries automatically.

[![Version](https://img.shields.io/github/v/release/MacSiem/ha-device-health)](https://github.com/MacSiem/ha-device-health/releases) [![License](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)

## How it works

**Short version: it works automatically.** The card reads device and entity
registries through your Home Assistant connection — no YAML is needed, with or
without the optional integration:

1. **Batteries.** An entity counts as a battery *level* only when it has
   a `%` unit together with `device_class: battery` (or a battery name when
   no conflicting device class is present), and a
   finite numeric state from 0 to 100. Decimal readings are preserved. Text and
   quantity helpers without battery-level metadata are excluded; humidity
   percentages are not battery readings.
2. **Availability.** Each registered device appears once. A device with no current
   entity state is marked unknown, not failed. A connectivity binary sensor's
   `off` or a router/connection tracker's `not_home` indicates disconnection;
   GPS absence and an ordinary switch's `off` do not. If another explicit
   connection is active, the device stays online. When all known connections
   drop, the offline delay starts at the latest valid disconnection time.
3. **Network evidence.** Bluetooth and Zigbee come from registry connections;
   Wi-Fi needs an explicit Wi-Fi connection type or SSID. A generic MAC or IP
   goes to Other, not Wi-Fi. Entity states without a registered device are
   counted separately and never counted as physical devices.
4. **Alerts.** Low-battery alerts and the needs-attention summary count each
   registered physical device once, using its lowest battery reading. Individual
   readings remain visible in Batteries; readings without a registered device
   remain independent. A continuous incident appears once in history. Dismissal
   lasts until recovery; a later incident can alert again. Live alert history and dismissal
   are held in card memory and reset when the card is recreated or the account
   changes. The separate recorded history below uses Home Assistant Recorder. Counts that need registry identity show a dash while it is unavailable.

Sensor updates refresh the open tab in place, at most once every 5 seconds and
only when something visible changed; scroll position, focus, typed text and
opened details are kept. On a dashboard the card does not change the browser
address. Opened as a sidebar panel, the address records the selected tab.

### What is automatic vs. manual

| Automatic | Manual (optional) |
|---|---|
| Discovering batteries and devices | Adjusting alert thresholds |
| Filtering out Battery+ helper entities | Dismissing/reviewing alerts |
| Availability monitoring | — |

## Screenshots

*Captured from the 5.4.4 card with example data; no real household is shown. See
[how the images were made](docs/screenshots/README.md).*

| View | English, light | Polish, dark, narrow |
|---|---|---|
| Devices | ![Devices: summary, status distribution and table](docs/screenshots/card-devices-light-5.4.4.png) | ![Urządzenia: podsumowanie, rozkład stanów i lista](docs/screenshots/card-devices-dark-5.4.4.png) |
| Batteries | ![Batteries sorted from the lowest reading](docs/screenshots/card-batteries-light-5.4.4.png) | ![Baterie od najsłabszej](docs/screenshots/card-batteries-dark-5.4.4.png) |
| Network | ![Network: connection types and signal strength](docs/screenshots/card-network-light-5.4.4.png) | ![Sieć: rodzaje połączeń i siła sygnału](docs/screenshots/card-network-dark-5.4.4.png) |
| Alerts | ![Alerts with background alerts and problem notifications](docs/screenshots/card-alerts-light-5.4.4.png) | ![Alerty z alertami w tle i powiadomieniami o problemach](docs/screenshots/card-alerts-dark-5.4.4.png) |

Recorded history of one device, with a selected measurement and with observed episodes:

| History chart, English and light | Recorded episodes, Polish and dark |
|---|---|
| ![Battery chart with a selected measurement](docs/screenshots/history-chart-light-5.4.4.png) | ![Zapisane epizody niskiej baterii i niedostępności](docs/screenshots/history-episodes-dark-5.4.4.png) |

Dark mode follows your Home Assistant theme. The signal chart uses available
RSSI readings. Invalid signal entities are skipped in favor of valid sibling
readings, then numeric `rssi` or `signal_strength` attributes. Missing readings
remain unknown and do not become a zero signal value.

## Installation

Current version: **5.4.4**.

Device Health 5.3 and later require Home Assistant 2025.2 or later. Version
4.3.2 remains the release for Home Assistant 2024.1–2025.1.

**New installation.** In HACS, download **Device Health**. When HACS lists it
as an **Integration**, restart Home Assistant and add **Device Health** in
Settings → Devices & services; setup asks no questions. (Where HACS still lists
it as a **Dashboard**, the card is ready after a browser reload and works on its
own; the integration can be added later, see the end of the next section.) The
integration adds the card to your dashboards by itself: reload the browser and
add `custom:ha-device-health`, including in a Sections view.

Without HACS, download the source archive of the latest
[GitHub release](https://github.com/MacSiem/ha-device-health/releases/latest),
copy the folder `custom_components/ha_device_health` to
`/config/custom_components/`, restart Home Assistant and add the integration.

### Nothing to do when you update

- **Installed earlier from HACS as a Dashboard (card only)?** Nothing changes.
  That entry keeps working and keeps getting updates in HACS as before; the
  card on its own shows every device, battery, network and alert view.
- **Want the integration's extras** (per-feature access settings for household
  members kept on the server, device totals as entities, the
  `ha_device_health.refresh` action)? Adding the integration is optional (how:
  see the last paragraph of this section). When both are installed, the card
  loads from exactly one of them – the newer copy, and the integration's copy
  when both have the same version – and switches by itself when either is
  updated or removed. You do not edit resources, there is no repair to confirm,
  and your cards and their settings stay as they are.
- **YAML-managed resources** are never edited. The integration adds the card as
  a frontend module only when your resources do not list a copy that can load.
  To list the integration's copy yourself, use
  `/ha_device_health/ha-device-health.js?v=5.4.4` with `type: module`.
- Removing or disabling the integration hands the card back to the Dashboard
  entry, if it is still installed.

HACS keeps an installed entry in its category. Only if you deliberately want
the Dashboard entry itself to become an Integration entry: remove it in HACS,
restart, download Device Health as an Integration, restart again and add the
integration. Your cards keep their settings.

## Instalacja

Device Health 5.3 i nowsze wymagają Home Assistant 2025.2 lub nowszego; dla HA
2024.1–2025.1 pozostaje wersja 4.3.2.

**Nowa instalacja.** W HACS pobierz **Device Health**. Gdy HACS pokazuje go
jako **Integration**, uruchom Home Assistant ponownie i dodaj **Device Health**
w menu Ustawienia → Urządzenia oraz usługi; konfiguracja nie zadaje pytań. (Tam,
gdzie HACS pokazuje go jeszcze jako **Dashboard**, karta działa samodzielnie po
odświeżeniu przeglądarki, a integrację można dodać później, patrz koniec
następnej sekcji.) Integracja sama dodaje kartę do dashboardów: odśwież
przeglądarkę i dodaj `custom:ha-device-health`, także w widoku Sections.

Bez HACS pobierz archiwum źródeł najnowszego
[wydania na GitHubie](https://github.com/MacSiem/ha-device-health/releases/latest),
skopiuj folder `custom_components/ha_device_health` do
`/config/custom_components/`, uruchom HA ponownie i dodaj integrację.

### Przy aktualizacji nic nie trzeba robić

- **Instalacja z HACS jako Dashboard (sama karta)?** Nic się nie zmienia. Ten
  wpis działa dalej i jak dotąd dostaje aktualizacje w HACS; sama karta
  pokazuje wszystkie widoki urządzeń, baterii, sieci i alertów.
- **Dodatkowe funkcje integracji** (ustawienia dostępu do funkcji dla domowników
  przechowywane na serwerze, sumy urządzeń jako encje, akcja
  `ha_device_health.refresh`) są opcjonalne (jak dodać: ostatni akapit tej
  sekcji). Gdy zainstalowane są obie, karta ładuje się z dokładnie jednej –
  nowszej kopii, a przy tej samej wersji z kopii integracji – i przełącza się
  sama, gdy którąś zaktualizujesz albo usuniesz. Nie edytujesz zasobów, nie ma
  naprawy do zatwierdzenia, a karty i ich ustawienia zostają bez zmian.
- **Zasoby zarządzane w YAML** nie są edytowane. Integracja dodaje kartę jako
  moduł frontendu tylko wtedy, gdy zasoby nie wskazują działającej kopii.
  Kopię integracji możesz wpisać sam:
  `/ha_device_health/ha-device-health.js?v=5.4.4` z `type: module`.
- Usunięcie albo wyłączenie integracji oddaje kartę wpisowi Dashboard, jeśli
  jest zainstalowany.

HACS zostawia zainstalowany wpis w jego kategorii. Tylko jeśli świadomie chcesz
zmienić sam wpis Dashboard na Integration: usuń go w HACS, uruchom HA ponownie,
pobierz Device Health jako Integration, uruchom ponownie i dodaj integrację.
Karty zachowują ustawienia.

### Device totals as entities

Out of the box the integration publishes its totals as entities you can use in
your own buttons and automations, on a Device Health service device:
**Problem** (binary sensor), **Offline devices**, **Devices with low battery**,
**Devices with problems** (offline or low battery, each device counted once), a
diagnostic **Last refresh** timestamp and a **Refresh now** button. They hold
counts only, never device names or IDs. Anyone who can see these entities sees
totals for all devices. Recorder keeps their history and statistics under its
own retention and exclusion settings.

An administrator can turn them off in the integration options with **Publish
device totals as entities**; that removes the live entities but not recorded
history. Upgrading from 5.3 keeps a choice you saved in the options. If you
never saved the options, the totals are published after the upgrade.
Their entity IDs are the same in every language: `sensor.device_health_offline`,
`sensor.device_health_low_battery`, `sensor.device_health_problem_devices`,
`sensor.device_health_last_refresh`, `binary_sensor.device_health_problem` and
`button.device_health_refresh`.

**Low battery threshold** (default 20 %) sets when a battery counts as low. It
is the one threshold for the entities, the notifications and the card: with
the integration installed, the card, its small sizes and the editor preview
count with it. Change it in **Settings → Devices & services → Device Health →
Configure**. The card's own `battery_warning` (same default, 20 %) applies only
to the card without the integration; `battery_critical` only colours the
lowest batteries and never exceeds the low battery threshold.

Administrators and automations can call `ha_device_health.refresh` to
recalculate the totals. With *Return response* it answers with counts only:

```yaml
action: ha_device_health.refresh
response_variable: health
# health.offline, health.low_battery, health.problem_devices, health.problem
```

With the totals turned off the service still answers an administrator but
creates no entities.

### Who can use which feature

With the integration, administrators can open **Feature access** in the card and
limit diagnostics, history and automation actions to the household, administrators
or selected users. These limits apply inside Home Assistant's own permissions; they
do not hide entities elsewhere in Home Assistant. The access settings are stored
and enforced by the integration on the Home Assistant server, not in the browser;
the card on its own (Dashboard install) has no access settings.

Household members (non-admin users) get the card through the integration without
any administrator request. **Feature access** and "Add to my dashboard" are hidden
for them. Since 5.4.3 the automation generator and **Notification settings** are
shown greyed, with the reason ("Only an administrator can …") next to them.

If the integration is added but not loaded (disabled, or its setup failed), the
card stays closed: small sizes say "Unavailable · Device Health is not loaded",
and the full card tells an administrator what to do and a household member to ask
an administrator. It opens again by itself when the integration is back. This also
holds after a restart of Home Assistant with the integration disabled, when the card
comes from its own Dashboard download: the card asks Home Assistant whether Device
Health is still added. If you removed the integration, the card works on its own.
One failed check of access does not close an open card; a second one in a row does.

If the file with the access settings is damaged (not valid JSON), Home Assistant sets
it aside as `….access.corrupt.…` and Device Health brings the settings back from its
own copy. Without a copy, or when the file can be read but its content is not valid,
access stays closed for everyone, and the card asks an administrator to open
**Feature access** and save the settings again. **Settings → System → Repairs** says
so too, until the settings are saved or the integration is removed. The copy is
changed only after the settings themselves are safely on disk; if it cannot be updated then,
it is deleted. If the settings cannot be written to disk, or an old copy cannot be deleted,
the previous settings stay in force and their copy is kept; the card says
"Settings were not saved. Check the free disk space and the Home Assistant log, then save again."
and keeps your choices. If the file cannot be read back at that moment, the new settings may
already apply: open **Feature access** again to see them. A new installation has no settings
file, which is not damage; a file that is simply gone, with no copy and nothing set
aside, looks the same, so access then starts with the defaults. Damaged settings without a copy
do not come back when you remove and add the integration: the new one starts with
the defaults, so save them again first.

If you remove the integration, its settings are kept: adding Device Health again
brings back the feature access and notification settings. To delete them, see
[Privacy and data](#privacy-and-data).

## Notifications

With the integration, Device Health tells you about device problems out of the
box. Nothing to set up: no blueprint and no YAML.

- **One notification for all devices.** When a device needs attention, one Home
  Assistant notification lists them ("Device Health: devices need attention (3)").
  It is replaced when the list changes, never duplicated, and removed when every
  device is fine again. With many problems at once (for example on the first
  install) it is still one notification, listing the first 10 and "…and N more".
- **What counts as a problem.** The same as the totals: a device that is offline
  (all of its connection sensors say disconnected) for more than 60 minutes, the
  card's default offline alert time, so short drops are not reported. Time
  without a reading, for example while a network controller or Home Assistant is
  down, does not count towards the 60 minutes, but the time before it does. And a
  battery at or below the **Low battery threshold** from the integration options
  (default 20 %). Both are on by default.
- **No reading is not a repair.** While a reported device or battery is missing,
  unknown or unavailable, it stays on the list. It leaves the list after a good
  reading, or when the device or its sensor is removed from Home Assistant. Only a
  sensor without a unique ID (for example from YAML) stays for 24 hours after it
  disappears, because it may just be late. Changing an entity ID changes nothing.
- **No repeats.** A problem is reported once. A device that keeps going offline
  and back, or a battery around the threshold, is not reported again until it has
  been fine for an hour. If it comes back sooner, the Home Assistant notification
  lists it again, without a new message to phones: a low battery at once, an
  offline device after it has been offline for 60 minutes again.
- **After a restart.** Home Assistant clears its notifications on a restart. Device
  Health then shows the problems that still last again, without a message to
  phones. A sensor that has not reported yet stays on the list until its first
  good reading. A notification you closed stays closed, also after a restart,
  until there is a new problem, also one found while the Home Assistant
  notification was turned off. After updating to 5.4.4, one you closed earlier can
  come back once.
- **Who sees it.** Every Home Assistant user can see the notification in Home
  Assistant with the device names, also a household member without diagnostics
  access in the card. If that is a problem, turn off **Notification in Home
  Assistant** and choose phones instead.
- **Phones.** An administrator opens the **Alerts** tab, **Notification settings**,
  and chooses phones or other `notify` services (for example
  `notify.mobile_app_pixel`). The same summary goes to them. A service that no
  longer exists is skipped with a warning in the log; one failing phone does not
  stop the others. A service that does not answer within 30 seconds counts as failed;
  meanwhile the other phones, the Home Assistant notification and saving the settings
  do not wait for it. If it did deliver the message without confirming it, the message
  can arrive again. A phone that did not get the message is tried again, alone:
  after a failure three times within about an hour and a half, and as soon as a
  missing service appears, as long as the problem lasts.
- **Saved means on disk.** The card says "Saved." only after the settings were read
  back from the disk. If that fails (for example a full disk), it says "Settings were not
  saved, the previous ones still apply. Check the free disk space and the Home Assistant
  log, then save again." and keeps your choices on screen. If the disk does not answer
  within 15 seconds, it says "The save is not confirmed. If the disk still finishes it,
  the new settings apply after the next check."; that check runs every 5 minutes.
- **Test.** **Save and send a test** saves the settings shown, sends a test through
  them and shows what was sent, skipped or failed.
- **Turn off.** Each problem type (offline, low battery) and the Home Assistant
  notification itself can be turned off in the same place. Turning off the Home
  Assistant notification, or disabling or removing the integration, also removes
  the notification that is shown; reloading the integration keeps it.

### Powiadomienia

Z integracją Device Health od razu powiadamia o problemach z urządzeniami, bez
blueprintów i YAML. Jedno powiadomienie w Home Assistant wymienia wszystkie
urządzenia wymagające uwagi: urządzenia offline dłużej niż 60 minut i z niską
baterią (próg z opcji integracji, domyślnie 20 %). Powiadomienie jest zastępowane,
a nie dublowane, i znika, gdy wszystko jest w porządku. Brak odczytu (encji nie
ma, jest nieznana lub niedostępna) nie oznacza naprawy: zgłoszone urządzenie
zostaje na liście, a czas bez odczytu nie liczy się do 60 minut offline. Ten sam
problem nie jest zgłaszany ponownie. Po restarcie Home Assistant
powiadomienie z problemami, które nadal trwają, wraca bez wiadomości na telefony;
zamknięte przez Ciebie wróci dopiero przy nowym problemie.
Powiadomienie w Home Assistant z nazwami urządzeń widzi każdy użytkownik Home
Assistant, także ten bez dostępu do diagnostyki w tej karcie. Administrator w zakładce **Alerty →
Ustawienia powiadomień** może wybrać telefony (usługi `notify`), wyłączyć
poszczególne rodzaje powiadomień i wysłać powiadomienie testowe. Usługa, która nie
odpowie w ciągu 30 sekund, jest traktowana jak błąd i próbowana ponownie; pozostałe
telefony, powiadomienie w Home Assistant i zapis ustawień na nią nie czekają.
Karta pisze „Zapisano.” dopiero po odczytaniu ustawień z dysku; gdy zapis się nie uda,
mówi, że nadal działają poprzednie i co sprawdzić, a Twój wybór zostaje na ekranie.
Gdy dysk nie odpowie w ciągu 15 sekund, karta pisze: „Nie potwierdzono zapisu. Jeśli dysk
dokończy zapis, nowe ustawienia zaczną działać po następnej kontroli.” (kontrola jest co 5 minut).

Gdy zapisanych ustawień dostępu nie da się odczytać ani przywrócić, karta jest zamknięta
dla wszystkich, a komunikat w menu Ustawienia → System → Naprawy mówi, co zrobić:
administrator otwiera w karcie **Dostęp do funkcji** i zapisuje ustawienia ponownie.

### Unknown totals

A total is *unknown* when nothing can be measured: no device reports its
connection (a connectivity sensor or a router-tracked device tracker) or no
battery sensor in % exists. The entity then has the attribute **Why the value is
unknown** with the reason and what to do. If Device Health is not loaded, the
entities are unavailable and the card says "Device Health is not loaded".

## Quick start

```yaml
type: custom:ha-device-health
```

That's it — no options are required.

### Small sizes for dashboards

Without `variant` the card shows the full diagnostics, as before. For a Sections
dashboard you can choose a smaller size; tapping it opens the full card:

```yaml
type: custom:ha-device-health
variant: button        # button | tile | compact | full
appearance: pill       # card | flat | pill
tap_target: more-info  # full | more-info | navigate
tap_entity: binary_sensor.device_health_problem
```

`button` is one row with the summary; `tile` and `compact` add a second line
with the totals, for example "3 problems · 1 offline · 2 low batteries". The
summary turns amber for low batteries and red for offline devices or critical
batteries. The card counts only devices you can see in it; a card bound to a
Device Health entity shows that entity's totals. A user without access to the
diagnostics sees the published totals; when an administrator turned them off,
the card says "Totals off · Ask an administrator to turn them on" (an
administrator sees "Enable in Device Health options"). If access or the device
list could not be read, the card says "Could not read" and tries again by itself.
If an entity set in the card, for example `tap_entity`, does not exist, the card
names it. If the area set in the card (`area_id`) no longer exists, the card says so
and where to change it.

The default heading and visual editor follow your Home Assistant language
(English or Polish). Set `title` to keep your own heading in either language;
leave it unset to use the translated default. Changing language preserves your
editor draft, thresholds and text selection.
Device status and network group captions use the same language; device names,
authored models and connection classifications are retained.

## Recorded device history

On **Devices**, choose a device and a **7-day or 30-day** range, then select
**Load / refresh**. The card reads state updates retained by Home Assistant
Recorder. Reopening the card or restarting HA does not erase Recorder records;
what remains available depends on your Recorder retention and exclusions.

Switch between **Chart** and **Data** to inspect the same records. Select a point
or use Previous/Next to see its source, value, unit and exact timestamp. Percent
battery levels and voltage have separate charts; zero remains a measurement.
Reported unavailable/unknown states and measured connection changes appear as
separate events. Availability, measured disconnection and low battery readings
are grouped into observed episodes. Battery episodes use the current warning
threshold shown beside them (percent only), and update when that setting changes.
Recovery or unknown endings are stated explicitly. This is not a measurement of continuous uptime.

The source panel shows the requested range, display time zone, first/last actual
record, missing sources and limits. Quiet intervals do not prove missing data or
an offline device. The card does not backfill, interpolate or alter Recorder.
Reads are explicit and bounded to 16 visible entity sources, 12,000 input records
and 2,400 projected rows; partial results and omitted sources remain visible.

History requires History/Recorder. Administrators can read it on HA versions
supported by the installed release; household history access requires HA 2026.5.0
or newer and
follows HA permissions. Changing device, account, instance or connection clears
incompatible results. A failed read does not retry automatically.

## Background notifications

Since 5.4.3 the integration sends device problem notifications on its own (see
[Notifications](#notifications)). The automations below are an optional,
per-entity alternative, for example for the card without the integration.

The Alerts tab works while the card is open. An administrator can choose
**Generate automations…**, review the YAML and choose **Create** to keep native
Home Assistant notifications running with the card closed. Opening or cancelling
the preview does not save anything. Household users can view health information
and dismiss local card alerts; they cannot create or reload automations.

Create saves or updates `ha_device_health_battery_alert` and
`ha_device_health_offline_alert`, then reloads Home Assistant automations.
The standard UI automation configuration must be available, usually through
`automation: !include automations.yaml`. Both automation states and partial save
or reload errors are shown in the card; review an error before retrying.

The battery automation triggers when a reading drops to the low battery threshold
or below it, like the card. The offline automation lists the entities that belong
to a device in the card: `device_tracker`, `binary_sensor` (also connection sensors),
`switch`, `light`, `climate` and `sensor`. It leaves out battery and signal readings
(entity IDs with `_battery` or `_signal`), entities without a device, the sun and
Device Health itself. It counts differently from the card: it reports an entity
that stays `unavailable` for the configured
duration, and does not report a connection sensor that says disconnected (`off`)
or a tracker that is away (`not_home`); the card and the problem notifications do.
Each entity sends its own notification, so a device with several entities sends
several; a new one replaces the previous one of that entity. Existing
low readings do not by themselves trigger a newly created numeric-state automation.

The generator uses one shared pair of automation IDs for the HA instance.
Creating from another card updates that pair.
Re-run it after adding devices. This updates the entity list and keeps everything
else: the threshold and time, name, mode, conditions, your own texts, and triggers or
actions you added. To use another threshold or time, change it in the automation, or
delete the automation and create it again. The card finds its own trigger by the ID
`device_health_battery` or `device_health_offline`; in automations from before 5.4.4 it
is the only trigger for these entities with the default threshold or time or the one set in
the card, or else the only trigger for these entities at all, and nothing in it shows that
it is yours. In every other case the card changes none of them and adds its own. If another
trigger has an entity in common with it, the card says that the automation may send a
notification twice. If the card
cannot check whether the automation exists, nothing is written. The preview shows exactly
what will be saved, or, when it cannot read existing automations, says that they keep
your changes. The battery list is limited to the first 150
readings, with a warning when it is truncated. Review the preview before saving.

## FAQ

**Do I have to configure anything?**
No. The card discovers batteries and devices from your existing entities.

**Why is a device marked unknown?**
The device is registered in HA but has no current entity state to measure.
The card will not invent a health result or Wi-Fi classification.

**Why doesn't my battery show up?**
It needs a `%` unit and `device_class: battery`, or a battery name with no
conflicting device class, plus a finite numeric 0–100 state. Text states ("low"/"ok") and quantity helpers without this
metadata are excluded.

**Does this send data anywhere?**
The card does not upload your states or registries. It uses your existing Home
Assistant connection and has no telemetry or CDN dependencies. Optional support
links open an external website only when you choose them.

## Changelog

See [CHANGELOG.md](CHANGELOG.md).

## Support

- [Buy Me a Coffee](https://buymeacoffee.com/macsiem)
- [PayPal](https://www.paypal.com/donate/?hosted_button_id=Y967H4PLRBN8W)

The optional in-card support link is shown only to administrators. Dismiss it in the card or set `show_support: false` in the card configuration.

## License

MIT, see [LICENSE](LICENSE).

## Privacy and data

The card reads Home Assistant states and device/entity registry metadata to show
health information. Live alert history, acknowledgements, loaded history results
and registry data remain in card memory. Recorded source history stays in Home
Assistant Recorder under its own retention settings. The selected tab and instruction/support dismissal are remembered
in this browser for the plugin; those preferences are shared across its cards
and accounts on the same HA origin. Browser storage contains no device names,
addresses or alert history from this implementation.

The optional integration keeps these files in the `.storage` folder of the Home
Assistant configuration: the feature access settings (with the IDs of selected
users) and a copy of them, the notification settings with a list of reported
problems (device and entity IDs, no names), and a record of the dashboard resource it created.
Removing the integration deletes that record, unless a dashboard resource it created
could not be removed, and the file with the feature access settings
(`ha_device_health.<entry ID>.access`), once the copy of them
(`ha_device_health.recovery`) is saved. If the copy cannot be saved, the file itself
takes its place; a damaged file stays. The copy and the notification file
(`ha_device_health.notifications`) stay, so that adding Device Health again restores them.
A notification or access file you put back from a backup while Home Assistant is running
is read, not overwritten. A notification file that cannot
be used is kept next to it as `….corrupt.<time>`, and Device Health goes on with
the settings in use or the defaults. To delete them too: remove the integration, delete the files whose
names start with `ha_device_health.` from `.storage`, and restart Home Assistant.
Recorded history of the device total entities stays in Recorder until it expires
or you purge it. Every Home Assistant user can read the Home Assistant
notification, which contains device names.

Po usunięciu integracji zostają ustawienia dostępu do funkcji i powiadomień oraz
lista zgłoszonych problemów, aby wróciły po ponownym dodaniu. Aby je usunąć, usuń
integrację, skasuj z folderu `.storage` pliki o nazwach zaczynających się od
`ha_device_health.` i uruchom Home Assistant ponownie.

Only an explicit administrator Create action saves the two native automations
and reloads them. Their configuration contains entity IDs and thresholds in your
Home Assistant instance; notifications can include entity names. Device and
entity labels can identify your home. Remove labels, identifiers and addresses
from screenshots or bug reports.

See [SECURITY.md](SECURITY.md) for safe vulnerability reporting and [NOTICE](NOTICE) for licensing notices.

## Independent project

Device Health is an independent community project and is not affiliated with or
endorsed by Home Assistant or HACS. Their names identify compatibility.
