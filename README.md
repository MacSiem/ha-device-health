# HA Device Health

![Device Health — batteries, offline and weak devices](banner.png)

Monitor the health of your Home Assistant devices from one Lovelace card:
battery levels, availability and alerts. Zero configuration — add the card and it
joins Home Assistant's device and entity registries automatically.

[![Version](https://img.shields.io/github/v/release/MacSiem/ha-device-health)](https://github.com/MacSiem/ha-device-health/releases) [![License](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)

## HACS Dashboard transition

HACS lists Device Health today as a Dashboard (plugin), so updating it in HACS
updates only the card. Install the Integration as described in
[Installing the Integration today](#installing-the-integration-today), or, with
the card already installed, follow
[Migrating from the Dashboard (card-only) install – no downtime](#migrating-from-the-dashboard-card-only-install--no-downtime). The HACS
category changes once the listing is moved in the HACS catalog.

HACS ma dziś Device Health jako Dashboard (plugin), więc aktualizacja w HACS
odświeża tylko kartę. Integrację zainstaluj wg
[Instalacja integracji dziś](#instalacja-integracji-dziś), a przy już
zainstalowanej karcie wg
[Migracja z instalacji Dashboard (sama karta) – bez przerwy](#migracja-z-instalacji-dashboard-sama-karta--bez-przerwy). Kategoria w HACS
zmieni się po przeniesieniu wpisu w katalogu HACS.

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

Version 4.3 adds recorded history with selectable measurements and observed
episodes. These two frames show actual Recorder records from synthetic QA sensors
in Home Assistant 2026.10.1; the short test sequence is clustered near the end of
the seven-day range. No older measurements have been invented to fill the chart.

| History chart, English and light | Recorded episodes, Polish and dark |
|---|---|
| ![Selected battery measurement with timestamp and separate voltage chart](docs/screenshots/history-chart-light.png) | ![Recorded low-battery and availability episodes with recovery dates](docs/screenshots/history-episodes-dark.png) |

The earlier overview frames below were captured for 4.2.9; they illustrate the
existing tabs and are not evidence of the new history features.

### Device summary in 5.3

These native Home Assistant frames were captured from a 5.3 pre-release build
with synthetic QA devices. They show the separate unavailable and
no-entity-state counts, area grouping and sorting. See
[the provenance](docs/screenshots/README.md) for the exact build.

| English, light, Sections 12 | Polish, dark, Panel at 390 px |
|---|---|
| ![Device summary in English light Sections 12](docs/screenshots/device-summary-en-light.png) | ![Device groups in Polish dark Panel](docs/screenshots/device-groups-pl-dark.png) |

These are native Home Assistant screenshots with synthetic QA devices and
reserved test addresses. They show the English light theme and Polish dark
theme; the device table is filtered to the three QA devices.

| View | English, light | Polish, dark, narrow |
|---|---|---|
| Devices | ![Devices in native HA](docs/screenshots/card-devices-light.png) | ![Urządzenia w natywnym HA](docs/screenshots/card-devices-dark.png) |
| Batteries | ![Battery readings in native HA](docs/screenshots/card-batteries-light.png) | ![Baterie w natywnym HA](docs/screenshots/card-batteries-dark.png) |
| Network | ![Two Wi-Fi devices, one BLE device and a real synthetic signal reading](docs/screenshots/card-network-light.png) | ![Sieć w natywnym HA](docs/screenshots/card-network-dark.png) |
| Alerts | ![Device alerts and history in native HA](docs/screenshots/card-alerts-light.png) | ![Alerty w natywnym HA](docs/screenshots/card-alerts-dark.png) |

Additional native checks show [router disconnection with GPS and another connected device staying online](docs/screenshots/review-router-connectivity.png), and [a valid −95 dBm attribute reading when signal entities are damaged](docs/screenshots/review-rssi-fallback.png). Screenshot source commits and test scope are recorded in [the provenance](docs/screenshots/README.md).

Dark mode follows your Home Assistant theme. The signal chart uses available
RSSI readings. Invalid signal entities are skipped in favor of valid sibling
readings, then numeric `rssi` or `signal_strength` attributes. Missing readings
remain unknown and do not become a zero signal value.

## Installation

Current version: **5.4.1**.

Device Health 5.3 and later require Home Assistant 2025.2 or later. Version
4.3.2 remains the release for Home Assistant 2024.1–2025.1.

The same card is delivered in two ways:

- **Integration (recommended).** The integration serves the card itself, adds
  its dashboard resource for you and adds per-feature access settings and
  device totals as entities for your own buttons and automations.
- **Dashboard card.** The card on its own, as in 4.3.x. Update it in HACS as
  usual; nothing else changes.

### Installing the Integration today

HACS lists Device Health in the **Dashboard** category, and HACS keeps a
repository in one category only. Installing or updating Device Health through
HACS therefore updates the card but does not install the Integration. Until the
HACS listing moves to **Integration**, install the Integration manually:

1. Back up Home Assistant.
2. Download `ha-device-health-<version>.zip` from the latest
   [GitHub release](https://github.com/MacSiem/ha-device-health/releases/latest).
3. Copy the folder `custom_components/ha_device_health` from the archive to
   `/config/custom_components/` (create `custom_components` if it does not
   exist).
4. Restart Home Assistant, go to Settings → Devices & services → Add
   integration and choose **Device Health**. Setup asks no questions.
5. If the Dashboard card was installed before, follow
   [Migrating from the Dashboard (card-only) install – no downtime](#migrating-from-the-dashboard-card-only-install--no-downtime)
   instead, so that only one copy of the card is loaded. Otherwise refresh the browser and add `custom:ha-device-health`
   to a dashboard, including a Sections view.

For a later version repeat steps 2–4.

On storage-mode dashboards the integration adds the resource
`/ha_device_health/ha-device-health.js?v=5.4.1` once. If your resources are
managed in YAML, add that URL with `type: module` to `lovelace.resources`
yourself, restart Home Assistant and refresh the browser. Never load two Device
Health resources at the same time.

### Instalacja integracji dziś

HACS ma Device Health w kategorii **Dashboard**, a jedno repozytorium może mieć
w HACS tylko jedną kategorię. Instalacja lub aktualizacja przez HACS odświeża
więc kartę, ale nie instaluje integracji. Dopóki wpis w HACS nie zmieni się na
**Integration**, zainstaluj integrację ręcznie:

1. Zrób kopię zapasową Home Assistant.
2. Pobierz `ha-device-health-<wersja>.zip` z najnowszego
   [wydania na GitHubie](https://github.com/MacSiem/ha-device-health/releases/latest).
3. Skopiuj folder `custom_components/ha_device_health` z archiwum do
   `/config/custom_components/` (utwórz `custom_components`, jeśli go nie ma).
4. Uruchom Home Assistant ponownie i dodaj **Device Health** w Ustawienia →
   Urządzenia oraz usługi → Dodaj integrację. Konfiguracja nie zadaje pytań.
5. Jeśli wcześniej była zainstalowana karta Dashboard, wykonaj zamiast tego
   [Migracja z instalacji Dashboard (sama karta) – bez przerwy](#migracja-z-instalacji-dashboard-sama-karta--bez-przerwy),
   aby ładowała się tylko jedna kopia karty. W przeciwnym razie odśwież przeglądarkę i dodaj
   `custom:ha-device-health` do dashboardu, także w widoku Sections.

Przy kolejnej wersji powtórz kroki 2–4.

### Migrating from the Dashboard (card-only) install – no downtime

Your cards keep working at every step, and their settings carry over: the card
configuration lives in your dashboards and the card's own preferences (closed
hints, remembered tab) in the browser, and neither depends on how the card is
installed. Your dashboard cards are not edited at any step.

1. Back up Home Assistant. Download `ha-device-health-<version>.zip` from the
   latest [GitHub release](https://github.com/MacSiem/ha-device-health/releases/latest)
   and copy the folder `custom_components/ha_device_health` to
   `/config/custom_components/`. Do not touch the Dashboard entry in HACS yet.
2. Restart Home Assistant and add **Device Health** in Settings → Devices &
   services → Add integration. Your cards keep working from the old resource:
   the integration leaves it in place, does not add a second copy and opens a
   repair.
3. Open Settings → System → Repairs, select **Switch the Device Health
   resource** and submit it. The same resource entry now points to the
   integration's copy (`/ha_device_health/ha-device-health.js?v=5.4.1`) in one step, so there is no moment without the
   card. Refresh the browser.
4. Remove the Device Health **Dashboard** entry in HACS. It now deletes only its
   own files; the resource stays with the integration.
5. Restart Home Assistant. Once HACS lists Device Health as an **Integration**,
   download it there to get updates through HACS.

The repair switches only a resource at
`/hacsfiles/ha-device-health/ha-device-health.js` or
`/local/community/ha-device-health/ha-device-health.js`. A copy at another path
(for example a manual `/local` copy) is left to you: remove that entry on the
Resources screen and add exactly `/ha_device_health/ha-device-health.js?v=5.4.1` as a **JavaScript module**. For
YAML-managed resources, replace the old Device Health entry in
`lovelace.resources` with that URL and `type: module`, restart Home Assistant
and refresh the browser. Keep all other entries; the integration never changes
a resource of another card.

**HACS only (with a short break).** Remove the Dashboard entry in HACS, restart,
download Device Health as an Integration in HACS, restart and add the
integration. Between removing the Dashboard entry and adding the integration
your Device Health cards show an error ("Custom element doesn't exist"); they
work again once the integration is added and the browser is refreshed.

To go back, remove the Integration (this also removes its resource), reinstall
the Dashboard card in HACS and refresh the browser.

Administrators see a notice at the top of the full card while the migration is
not finished: without the integration it says that HACS installed only the card
and links here; with the integration and a copy still loading from outside it,
it names that copy and points to Settings → Repairs. The × in its corner hides
it in this browser.

### Migracja z instalacji Dashboard (sama karta) – bez przerwy

Device Health 5.3 wymaga Home Assistant 2025.2 lub nowszego; dla HA 2024.1–2025.1
pozostaje wersja 4.3.2. Karty działają na każdym kroku, a ustawienia przechodzą
bez zmian: konfiguracja karty jest w dashboardach, a preferencje karty (zamknięte
podpowiedzi, zapamiętana zakładka) w przeglądarce i żadne z nich nie zależy od
sposobu instalacji. Karty nie są edytowane.

1. Zrób kopię zapasową HA. Pobierz `ha-device-health-<wersja>.zip` z najnowszego
   [wydania na GitHubie](https://github.com/MacSiem/ha-device-health/releases/latest)
   i skopiuj folder `custom_components/ha_device_health` do
   `/config/custom_components/`. Wpisu Dashboard w HACS jeszcze nie ruszaj.
2. Uruchom HA ponownie i dodaj **Device Health** w Ustawienia → Urządzenia oraz
   usługi → Dodaj integrację. Karty działają dalej ze starego zasobu: integracja
   go zostawia, nie dodaje drugiej kopii i otwiera naprawę.
3. Otwórz Ustawienia → System → Naprawy, wybierz **Przełącz zasób Device Health**
   i zatwierdź. Ten sam wpis zasobu wskazuje teraz kopię integracji
   (`/ha_device_health/ha-device-health.js?v=5.4.1`) w jednym kroku, więc karta nie znika ani na chwilę. Odśwież
   przeglądarkę.
4. Usuń wpis Device Health **Dashboard** w HACS. Usuwa on już tylko własne pliki;
   zasób zostaje przy integracji.
5. Uruchom HA ponownie. Gdy HACS pokaże Device Health jako **Integration**,
   pobierz ją tam, żeby dostawać aktualizacje przez HACS.

Naprawa przełącza tylko zasób pod `/hacsfiles/ha-device-health/ha-device-health.js`
albo `/local/community/ha-device-health/ha-device-health.js`. Kopię pod inną
ścieżką (np. ręczną kopię w `/local`) usuń sam na ekranie Zasoby i dodaj jako
**moduł JavaScript** dokładnie `/ha_device_health/ha-device-health.js?v=5.4.1`. Dla zasobów YAML zastąp stary
wpis Device Health w `lovelace.resources` tym adresem z `type: module`, uruchom
HA ponownie i odśwież przeglądarkę. Pozostałe wpisy zostaw; integracja nie
zmienia zasobów innych kart.

**Tylko przez HACS (z krótką przerwą).** Usuń wpis Dashboard w HACS, uruchom HA
ponownie, pobierz Device Health w HACS jako Integration, uruchom ponownie i dodaj
integrację. Od usunięcia wpisu Dashboard do dodania integracji karty Device
Health pokazują błąd („Custom element doesn't exist”); działają znowu po dodaniu
integracji i odświeżeniu przeglądarki.

Aby wrócić, usuń integrację (usuwa też swój zasób), zainstaluj ponownie kartę
Dashboard w HACS i odśwież przeglądarkę.

Dopóki migracja nie jest skończona, administratorzy widzą na górze pełnej karty
komunikat: bez integracji, że HACS zainstalował tylko kartę, z odnośnikiem do tej
sekcji; z integracją i kopią karty ładowaną spoza niej – ścieżkę tej kopii i
wskazanie na Ustawienia → Naprawy. Przycisk × w jego rogu ukrywa go w tej
przeglądarce.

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

**Low battery threshold** (default 20 %) sets when a battery counts as low for
these entities. The card keeps its own warning and critical thresholds: a tile
bound to a Device Health entity uses the integration threshold, while the
card's own count uses `battery_warning`.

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
any administrator request. Administrator actions — **Feature access**, the
automation generator and "Add to my dashboard" — are hidden for them instead of
shown disabled, and so is the migration notice.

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
the card says "Totals off · Enable in Device Health options".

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

The battery automation triggers when a reading crosses **below** the warning
threshold. The offline automation watches the generated entity list for
`unavailable` for the configured duration. These are per-entity notifications;
the card's physical device alerts also understand connectivity sensors and
router/connection trackers. Existing
low readings do not by themselves trigger a newly created numeric-state automation.

The generator uses one shared pair of automation IDs for the HA instance.
Creating from another card updates that pair with its thresholds and entity list.
Re-run it after adding devices. The battery list is limited to the first 150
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

The optional integration stores its feature access settings and a record of the
dashboard resource it created in Home Assistant's private storage. Removing the
integration deletes both; recorded history of the device total entities stays in
Recorder until it expires or you purge it.

Only an explicit administrator Create action saves the two native automations
and reloads them. Their configuration contains entity IDs and thresholds in your
Home Assistant instance; notifications can include entity names. Device and
entity labels can identify your home. Remove labels, identifiers and addresses
from screenshots or bug reports.

See [SECURITY.md](SECURITY.md) for safe vulnerability reporting and [NOTICE](NOTICE) for licensing notices.

## Independent project

Device Health is an independent community project and is not affiliated with or
endorsed by Home Assistant or HACS. Their names identify compatibility.
