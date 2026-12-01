# Changelog — Device Health

## 5.3.0 — upcoming Integration / planowana integracja

- Add Devices summary grouping and sorting with distinct unavailable and no-entity-state counts; compact and tile views can open full diagnostics. Targeted native QA covers English light Sections and Polish dark Panel layouts with synthetic data. / Dodano grupowanie i sortowanie podsumowania Urządzeń z osobnymi licznikami niedostępnych oraz encji bez stanu; widoki compact i tile otwierają pełną diagnostykę. Celowane natywne QA obejmuje układy English light Sections i Polish dark Panel na danych syntetycznych.
- The optional global aggregate entities are default-off. An administrator may opt in to publish Offline devices, Devices with low battery and Problem; Home Assistant Recorder then retains their history and statistics under its own retention/exclusion rules. / Opcjonalne globalne encje agregujące są domyślnie wyłączone. Administrator może jawnie włączyć publikację Offline devices, Devices with low battery i Problem; Recorder Home Assistant przechowuje ich historię i statystyki według własnej retencji i wykluczeń.
- Candidate QA observed natural hourly statistics for both aggregate counts after a real hour boundary, without synthetic backfill. / QA kandydata odczytało naturalne statystyki godzinowe obu liczników po rzeczywistej granicy godziny, bez syntetycznego backfillu.
- Candidate-only documentation: the Integration is not yet announced as available in HACS. The Dashboard transition, exact HACS distribution and the 27 December review remain release gates. / Dokumentacja dotyczy wyłącznie kandydata: Integration nie została jeszcze ogłoszona jako dostępna w HACS. Przejście Dashboard, dokładna dystrybucja HACS i przegląd 27 grudnia pozostają bramkami wydania.
- Retain the root Dashboard asset during the catalog transition; exact stable-release QA in both HACS categories is required before progressing. / Zachowano plik Dashboard w katalogu głównym; przed kolejnym etapem wymagane jest QA dokładnego wydania w obu kategoriach HACS.
- After the Dashboard transition period, migrate using the administrator Repairs flow: remove the old Dashboard installation/resource, confirm the check, and refresh. Existing dashboard cards and unrelated resources remain intact. YAML resources require the manual steps in README.
- Po okresie przejściowym Dashboard użyj Napraw: usuń starą instalację/zasób Dashboard, potwierdź sprawdzenie i odśwież stronę. Istniejące karty i inne zasoby pozostają bez zmian. Dla zasobów YAML wykonaj ręczne kroki z README.

## 4.3.2 (2026-12-05)

- When only times or values in the device table change (for example "last seen"),
  just that text is updated; the table and the phone list are not rebuilt.
- Sensor updates refresh only the open tab, and only when something visible
  changed. Scroll position (page, table and lists), focus, cursor position,
  unsaved choices and opened details stay in place, so the card no longer jumps.
- Lower background work on large installations: each update checks only the
  entities and attributes the card displays, and the theme is re-read only when
  the Home Assistant theme changes.
- Long device names in the Alerts tab wrap within the alert row on narrow
  phones instead of running off the card; button and tab labels wrap between
  words.
- On a dashboard, switching tabs no longer changes the browser address, so
  other cards on the same view and existing address parameters are unaffected.
  As a sidebar panel the address still records the selected tab and now keeps
  its query parameters.
- The card appears only once in the card picker even if its resource is loaded
  twice.

## 4.3.1 (2026-11-26)

- Inform administrators in Polish or English that the Dashboard listing will be
  removed after a transition period and succeeded by an Integration. Update the
  current card as usual; its settings remain. The date and migration instructions
  will be announced later. The notice can be dismissed locally in the browser.
- Keep the existing Dashboard installation and Home Assistant 2024.1 minimum.

## 4.3.0 (2026-10-13)

- Add explicit 7/30-day recorded history per device from Home Assistant Recorder, with source dates, retention/coverage caveats, missing sources and bounded reads. State history survives card recreation under HA retention rules.
- Show battery percent and voltage on separate interactive charts with a matching Data view, keyboard selection and observed availability, connection and low-battery episodes. Battery episodes use the displayed current warning threshold. Missing states never become zero or invented uptime.
- Keep source freshness independent of reduced availability events: a later valid measurement remains the last actual record even when availability is unchanged.
- Adapt tabs, device records and controls to the card width; retain details and actions in narrow Sections, preserve focus and editor values, and improve touch targets and dialog contrast.
- Show durable, localized automation outcomes: Success, Partial, Unconfirmed, Error and Not checked. Prevent duplicate/pending writes, clear results when account, role or Home Assistant instance changes, and keep raw server errors out of the card.
- Require percent units for battery-level summaries and generated percent thresholds. Voltage history remains available separately.

## 4.2.9 (2026-10-09)

- Restore router/connection tracker offline detection without treating GPS absence or ordinary switch off as failure. Resolve conflicting connection evidence conservatively and measure the delay from the last disconnected link.
- Skip unavailable, unknown and malformed signal readings; use valid sibling RSSI readings or numeric attributes, and refresh weak-signal alerts on ordinary attribute updates.
- Offline alerts appear when their configured delay expires, even if no other sensor changes; the pending deadline is cancelled when the card is removed.
- Structured Home Assistant save errors show a readable message or HTTP status, with Polish and English fallback text.

- Classify devices from Home Assistant registries: Bluetooth and Zigbee remain separate; Wi-Fi requires explicit evidence. Count registered physical devices once and show unlinked entity states separately. Refresh on registry events and ordinary state or attribute updates.
- Accept finite 0–100 battery levels from battery device classes or battery names with percent units. Preserve decimals and zero; exclude quantity helpers, humidity and malformed values. Summaries and alerts count each physical device once while individual readings remain visible.
- Keep continuous incidents once in history. Acknowledgement lasts until recovery; a later incident can alert again. Wait for registry identity before creating history or displaying physical alert counts; show loading/errors with explicit retry.
- Measure offline alert delay from connectivity failure. Keep devices without current state unknown, and show unknown elapsed time for invalid dates.
- Preserve background notifications with an explicit administrator preview and Create action. Prevent duplicate writes and stop further writes after account/role changes or disconnect. Display partial-save/reload errors and disabled, unavailable or unknown automation states. Use notification service calls compatible with HA 2024.1.
- Apply configured battery thresholds consistently to colors, summaries, alerts and the generator, including zero and boundary values. Normalize invalid thresholds and refresh alerts immediately after configuration changes.
- Sort the device table by name in both directions through a keyboard-accessible button. Keep the sorting button focus and the current page through ordinary HA updates.
- Keep modal keyboard focus inside the preview, support Escape before saving and return focus to its opener. Preserve YAML, caret, editor drafts and search selection through ordinary updates and language changes.
- Translate first-run guidance, status, network groups, editor, preview, alerts and pagination in English and Polish without changing authored names, models or generated payloads.
- Keep the support link compact, optional and administrator-only, with remembered dismissal and `show_support: false`.
- Document registry evidence, history lifetime, local browser preferences, manual/HACS resource cleanup and the limits of generated background notifications.

## 4.2.8 (2026-08-28)

- Isolation: Bento CSS is component-local and cannot be captured from `window.HAToolsBentoCSS` by load order.
- Isolation: persistence is now card-local, removing `window._haToolsPersistence` load-order coupling while retaining existing localStorage keys.
- Security: remove the suite-wide DOM/shadow-root injector; intro and support UI now render only inside this card.
- Security: normalize non-string values before inherited escaping and harden search/status/alert attribute sinks.
- Lifecycle: cancel deferred renders and scroll restoration on disconnect; add isolation/XSS runtime tests.

## 4.2.7 (2026-07-18)

- Fix (UI): the small accent dot before section titles no longer detaches from the title text (it was pushed to the opposite edge by the header's flex space-between); it is now pinned next to the title.

# Changelog — Device Health

## [4.2.4] - 2026-07-12

### Fixed
- `_drawSignalChart` now guards against a null 2D canvas context (`getContext("2d")` can return null); previously only a missing canvas element was handled.

## [4.2.3] - 2026-06-26

### Fixed
- Battery Health no longer counts Battery+ / Battery Notes helper entities (e.g. *_battery_type, *_battery_quantity) as battery levels. A sensor counts as a battery level only when device_class is "battery" or unit is "%" and the value is 0-100. Fixes #1 (devices wrongly shown at ~2%).

## [4.2.2] - 2026-06-15

- Theme: dark/light now follows the active Home Assistant theme (luminance of --card-background-color) instead of OS prefers-color-scheme.


## [4.2.1] - 2026-06-15

- Theme: dark/light now follows the active Home Assistant theme (luminance of --card-background-color) instead of OS prefers-color-scheme.


## [4.1.3] - 2026-05-12

### Fixed
- Removed Google Fonts CDN @import (1 occurrence(s)); now uses system font stack with Inter as the preferred locally-installed face.
- Normalized bare `font-family: "Inter", sans-serif` declarations to a complete cross-platform system stack.
- Privacy section in README: claim now matches behaviour (no CDN dependencies).

All notable changes to **Device Health** are documented here.

## [4.0.0] - 2026-05-10

### Major
- **Split from `MacSiem/ha-tools` monorepo** into a dedicated standalone HACS plugin.
- Bundled Bento Design System CSS inline — no shared dependency required.
- Inlined `_haToolsEsc` XSS sanitizer.
- Persistence keys migrated to per-tool namespace `ha-device-health-…` (clean break — old data under `ha-tools-…` is **not** migrated automatically).
- Donation/support footer added to the panel.
- Cross-tool discovery banner removed; each tool stands on its own.

### Compatibility

- Home Assistant ≥ 2024.1.0
